// 本机后台：24 小时按排班让 AI 员工干活，数据存在 cockpit/data/world.json，网页通过 /api 读写。
// 启动：npm run server（会先读 cockpit/.env 里的 ANTHROPIC_API_KEY；没有就用模拟模式）
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';
import type { NetworkInterfaceInfo } from 'node:os';
import type { LLM, World } from '../src/engine/types.ts';
import { makeWorld, WORLD_VERSION } from '../src/engine/seed.ts';
import { dueJobs, jobsOf } from '../src/engine/schedule.ts';
import { refreshKb } from '../src/engine/kb.ts';
import { addField, addNote, approve, dropField, log, reject, runFollowUps, runJob, runRound, saveConfig, setManual, setTodo, submit } from '../src/engine/agents.ts';
import { dropGoods, hasStock, importGoods, setGood } from '../src/engine/stock.ts';
import * as UP from './uploads.ts';
import type { RunEnv } from '../src/engine/agents.ts';
import { simLLM } from '../src/engine/llm.ts';
import { claudeAvailable, claudeLLM } from './claude.ts';
import * as AC from './accounts.ts';
import type { Account } from './accounts.ts';
import * as WX from './wx.ts';
import * as MAIL from './mail.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(join(root, '.env')); } catch { /* 没有 .env 就用模拟模式 */ }

const DATA = join(root, 'data');
const FILE = join(DATA, 'world.json');
const PORT = Number(process.env.PORT) || 8787;
// 默认监听所有网卡，现场负责人用手机开 http://<本机局域网 IP>:8787/staff 上报；
// 只想本机能开就启动前设 HOST=127.0.0.1
const HOST = process.env.HOST || '0.0.0.0';
const lanIPs = () => Object.values(networkInterfaces()).flat().filter((n): n is NetworkInterfaceInfo => !!n && n.family === 'IPv4' && !n.internal).map((n) => n.address);

function load(): World {
  try {
    const w = JSON.parse(readFileSync(FILE, 'utf8')) as World;
    if (w.v === WORLD_VERSION) { refreshKb(w); return w; } // 知识库卡片上的数按真实数据重算
  } catch { /* 第一次运行 */ }
  return makeWorld();
}
let world = load();

// 账号：第一次启动会自动建创始人账号，随机初始密码只在下面的启动日志里出现一次
const firstRun = AC.openAccounts(DATA, world.company.founder);

let saveTimer: NodeJS.Timeout | undefined;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    mkdirSync(DATA, { recursive: true });
    writeFileSync(FILE + '.tmp', JSON.stringify(world));
    renameSync(FILE + '.tmp', FILE);
  }, 400);
}

// ---------- Claude 还是模拟 ----------
const status = { mode: 'sim' as 'claude' | 'sim', reason: '正在检查 Claude 凭据', busy: null as string | null, startedAt: new Date().toISOString() };
let llm: LLM = simLLM;
const env = (): RunEnv => ({ llm, collect: { canFetch: true } });
claudeAvailable().then((r) => {
  if (r.ok) { llm = claudeLLM(() => world.company.model); status.mode = 'claude'; status.reason = ''; }
  else { status.reason = r.reason ?? ''; }
  console.log(r.ok ? `Claude 已连接，模型 ${world.company.model}` : `模拟模式：${r.reason}`);
  changed();
});

// ---------- 推送给网页 ----------
// 每个连上来的网页按自己的身份拿数据：现场负责人只拿得到自己那个点位
interface Client { res: ServerResponse; acc: Account; tok?: string }
const clients = new Set<Client>();
/** 票据被退出的设备：立刻断开推送，网页重连时拿到 401 就回登录页 */
const dropDead = () => { for (const c of clients) if (!AC.accOfToken(c.tok)) { clients.delete(c); c.res.end(); } };
let pushTimer: NodeJS.Timeout | undefined;
const payload = (acc: Account) => `data: ${JSON.stringify({ world: AC.viewFor(world, acc), status, me: AC.selfView(acc) })}\n\n`;
function changed() {
  save();
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    for (const c of clients) c.res.write(payload(c.acc));
  }, 150);
}

// ---------- 任务队列：同一时间只跑一件事 ----------
let chain: Promise<unknown> = Promise.resolve();
function enqueue(label: string, fn: () => Promise<unknown> | unknown) {
  chain = chain.then(async () => {
    status.busy = label; changed();
    try { await fn(); } catch (e) { log(world, 'CEO', `${label}出错：${e instanceof Error ? e.message : e}`); }
    status.busy = null; changed();
  });
  return chain;
}

let queued = new Set<string>();
setInterval(() => {
  for (const job of dueJobs(world)) {
    if (queued.has(job.key)) continue;
    queued.add(job.key);
    enqueue(`${job.role}·${job.task}`, () => runJob(world, job, env())).finally(() => queued.delete(job.key));
  }
}, 20_000);


// ---------- HTTP ----------
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon' };

function body(req: IncomingMessage): Promise<any> {
  return new Promise((resolve, reject2) => {
    let s = '';
    req.on('data', (c) => { s += c; if (s.length > 2_000_000) req.destroy(); });
    req.on('end', () => { try { resolve(s ? JSON.parse(s) : {}); } catch (e) { reject2(e); } });
  });
}
const json = (res: ServerResponse, code: number, data: unknown) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(data)); };

async function action(a: any, acc: Account) {
  const who = acc.name;
  // 原始创始人（founder 账号）：删上报项、补报这两种待办只有他能批；他自己删项、补报也不用批
  const orig = AC.isOriginal(acc);
  if (acc.role !== 'founder') {
    // 现场负责人只能发自己点位的上报；点位和署名一律以账号为准，不信网页传上来的
    // 店长另外能给自己的点位加上报项、申请删项（删项要原始创始人批）
    // 店长还能管自己店的货品清单和库存（导入清单 / 进货 / 盘点、设提醒线、申请删货品）
    const spot = a.type === 'submit' ? a.sub : a.type === 'fieldAdd' ? a.field : a.type === 'goodsImport' ? a.imp : a;
    if (a.type === 'fieldAdd' || a.type === 'fieldDrop' || a.type === 'goodsImport' || a.type === 'goodsSet' || a.type === 'goodsDrop') {
      if (acc.role !== 'lead') throw new Error('只有店长能管上报项和货品清单');
    } else if (a.type !== 'submit') throw new Error('你的账号只能上报');
    if (spot?.dept !== acc.dept || spot?.item !== acc.item) throw new Error('只能管自己负责的点位');
    if (a.type === 'submit') a = { ...a, sub: { ...a.sub, by: acc.name } };
  }
  // 设置里的内容（公司、部门、模型、手动填数）只有原始创始人能改；别的创始人只能改自己的邮箱和密码
  if ((a.type === 'saveConfig' || a.type === 'setManual') && !orig) throw new Error('设置只有原始创始人能改');
  const kindTodo = (id: unknown) => world.todos.find((t) => t.id === id)?.kind;
  switch (a.type) {
    case 'approve': if (kindTodo(a.id)) { approve(world, a.id, orig); break; } approve(world, a.id); changed(); enqueue('CEO·安排执行', () => runFollowUps(world, env())); break;
    case 'reject': reject(world, a.id, orig); break;
    case 'fieldAdd': addField(world, a.field, acc.name); break;
    case 'fieldDrop': dropField(world, a, acc.name, orig); break;
    case 'note': addNote(world, a.id, a.to, a.text, who); if (a.to === 'AI') enqueue('CEO·读备注', () => runFollowUps(world, env())); break;
    case 'setTodo': setTodo(world, a.todo); break;
    case 'runRound': enqueue('全员跑一轮', () => runRound(world, env(), changed)); break;
    case 'runJob': { const job = jobsOf(world).find((j) => j.key === a.key); if (job) enqueue(`${job.role}·${job.task}`, () => runJob(world, job, env())); break; }
    case 'saveConfig': saveConfig(world, a); break;
    case 'setManual': setManual(world, a.dept, a.item, Number(a.num)); break;
    case 'submit': submit(world, a.sub, orig); break;
    case 'goodsImport': importGoods(world, { ...a.imp, file: UP.recOf(world, a.imp?.file?.id, a.imp) }, acc.name, orig); break;
    case 'goodsSet': setGood(world, a, acc.name); break;
    case 'goodsDrop': dropGoods(world, a, acc.name, orig); break;
    default: throw new Error('未知操作');
  }
  changed();
}

/* ---------------- 登录票据：随机串放在 HttpOnly Cookie 里，网页上的脚本读不到 ---------------- */
const COOKIE = 'juwon';
const MAXAGE = Math.floor(AC.KEEP_IDLE / 1000); // 勾了「保持登录」：90 天，用一次续一次
function cookieOf(req: IncomingMessage, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}
// 经过公网地址（https 隧道）进来时，票据只走 https
const secure = (req: IncomingMessage) => (String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() === 'https' ? '; Secure' : '');
// keep＝在这台设备上保持登录：带 Max-Age，关浏览器、重启后台都还在；不勾就是会话 Cookie，关了浏览器就没了
const setCookie = (res: ServerResponse, token: string, req: IncomingMessage, keep = true) =>
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax${keep ? `; Max-Age=${MAXAGE}` : ''}${secure(req)}`);
/** 登录时新开一张票据，顺手记下是什么设备（只用来在「登录的设备」里给本人看） */
const signInAs = (res: ServerResponse, req: IncomingMessage, id: string, keep = true) =>
  setCookie(res, AC.newSession(id, keep, String(req.headers['user-agent'] ?? '')), req, keep);

/* ---------------- 防猜密码：同一个账号 15 分钟内输错 8 次、同一个网络来源输错 30 次，先锁 15 分钟 ----------------
   （来源放宽一些：同一个店的手机常常共用一个出口 IP） */
const failMax = (k: string) => (k.startsWith('who:') ? 8 : 30);
const FAIL_WIN = 15 * 60_000;
const fails = new Map<string, { n: number; t: number }>();
const ipOf = (req: IncomingMessage) => String(req.headers['cf-connecting-ip'] ?? req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0].trim();
const failKeys = (req: IncomingMessage, who: string) => [`ip:${ipOf(req)}`, `who:${who.trim().toLowerCase()}`];
function locked(keys: string[]) {
  const now = Date.now();
  return keys.some((k) => { const f = fails.get(k); if (f && now - f.t > FAIL_WIN) { fails.delete(k); return false; } return !!f && f.n >= failMax(k); });
}
function failed(keys: string[]) {
  const now = Date.now();
  for (const k of keys) { const f = fails.get(k); fails.set(k, f && now - f.t <= FAIL_WIN ? { n: f.n + 1, t: f.t } : { n: 1, t: now }); }
  if (fails.size > 5000) for (const [k, f] of fails) if (now - f.t > FAIL_WIN) fails.delete(k);
}
/** 公网地址：环境变量 PUBLIC_URL，或者 npm run share 开隧道时写进 data/public-url 的那个 */
function publicUrl(): string | null {
  const v = (process.env.PUBLIC_URL || (() => { try { return readFileSync(join(DATA, 'public-url'), 'utf8'); } catch { return ''; } })()).trim().replace(/\/+$/, '');
  return /^https:\/\/[\w.-]+(:\d+)?$/.test(v) ? v : null;
}
/** 给店长看等授权的人：邮箱只露一点，够认人就行 */
const maskEmail = (e?: string) => (e ? e.replace(/^(.{0,2})[^@]*(@.*)$/, (_, a: string, b: string) => `${a}***${b}`) : undefined);
const dropCookie = (res: ServerResponse) => res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
const go = (res: ServerResponse, to: string) => { res.writeHead(302, { Location: to }); res.end(); };
const sendHtml = (res: ServerResponse, s: string) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(s); };
const home = (a: Account) => (a.role === 'founder' ? '/' : '/staff');
/** 一个账号挂在哪个点位上，用来写日志 */
const spotOf = (a: { dept?: string; item?: string }) => {
  const d = world.depts.find((x) => x.id === a.dept);
  const it = d?.items.find((x) => x.id === a.item);
  return { role: d?.role, name: it ? it.name : '（还没定点位）' };
};
/** 从微信跳回来时，把一句话带给网页显示 */
const tip = (where: string, kind: 'ok' | 'err', text: string) => `${where}?${kind}=${encodeURIComponent(text)}`;

const dist = join(root, 'dist');
createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const path = url.pathname;
  try {
    const tok = cookieOf(req, COOKIE);
    const me = AC.accOfToken(tok);
    // 保持登录的票据：用着就往后顺延，Cookie 的有效期也一起续上（一小时最多续一次）
    if (me && AC.touchSession(tok)) setCookie(res, tok!, req);

    /* ----- 不需要登录 ----- */
    // 网页一打开先问这个：知道要不要显示登录框，也用来判断有没有本机后台
    // 没登录也要给：登录页、注册页上显示的公司名、创始人名跟着设置走（只给这三项，不给别的运行数据）
    if (path === '/api/me') {
      const { name, founder, initials } = world.company;
      return json(res, 200, { me: me ? AC.selfView(me) : null, wx: WX.wxOn(), wxMock: WX.wxMock(), mail: MAIL.mailOn(), status, publicUrl: publicUrl(), company: { name, founder, initials } });
    }
    if (path === '/api/login' && req.method === 'POST') {
      const { who, pw, keep } = await body(req);
      const keys = failKeys(req, String(who ?? ''));
      if (locked(keys)) return json(res, 429, { error: '密码输错太多次了，15 分钟后再试' });
      const r = AC.login(String(who ?? ''), String(pw ?? ''));
      if (!r.ok) { failed(keys); return json(res, 401, { error: r.why }); }
      signInAs(res, req, r.acc.id, keep !== false); // 没传 keep 按「保持登录」
      return json(res, 200, { me: AC.selfView(r.acc) });
    }
    // 现场的人自己注册（名字 + 邮箱 + 密码）。注册完直接登进来，但看不到任何数据，要等创始人或店长授权
    if (path === '/api/register' && req.method === 'POST') {
      const keys = [`reg:${ipOf(req)}`];
      if (locked(keys)) return json(res, 429, { error: '注册太频繁了，过一会儿再试' });
      failed(keys); // 同一个来源 15 分钟最多注册 8 次
      const b = await body(req);
      const acc = AC.selfRegister({ name: String(b.name ?? ''), email: String(b.email ?? ''), pw: String(b.pw ?? ''), phone: String(b.phone ?? '') });
      log(world, 'CEO', `${acc.name} 注册了，等你授权`);
      changed();
      signInAs(res, req, acc.id);
      return json(res, 200, { me: AC.selfView(acc) });
    }
    // 忘记密码 ①：填邮箱或绑定的手机号 → 往这个账号的邮箱发 6 位验证码（短信还没接，验证码都走邮箱）
    if (path === '/api/forgot' && req.method === 'POST') {
      const keys = [`fg:${ipOf(req)}`];
      if (locked(keys)) return json(res, 429, { error: '操作太频繁了，过一会儿再试' });
      failed(keys); // 同一个来源 15 分钟最多要 30 次
      const who = String((await body(req)).who ?? '').trim();
      const a = who ? AC.accByLoginOrPhone(who) : undefined;
      if (!a) return json(res, 404, { error: '没找到这个邮箱或手机号' });
      if (a.off) return json(res, 403, { error: '这个账号已经停用了，找创始人' });
      if (!a.email) return json(res, 400, { error: '这个账号没绑邮箱，找创始人帮你重置密码' });
      if (!MAIL.mailOn()) return json(res, 503, { error: '找回密码还没开通，找创始人帮你重置密码' });
      const code = AC.newResetCode(a);
      const brand = world.company.name;
      const text = `${a.name}，你好：\n\n你在 ${brand} 申请找回密码，验证码是：${code}\n\n10 分钟内有效。不是你本人操作的话，不用理这封邮件，密码不会变。`;
      try { await MAIL.sendMail(a.email, `${brand} 找回密码验证码 ${code}`, text, brand); }
      catch (e) {
        AC.dropResetCode(a);
        console.error('发验证码邮件失败：', e instanceof Error ? e.message : e);
        return json(res, 502, { error: '验证码邮件没发出去，过一会儿再试，或者找创始人重置' });
      }
      return json(res, 200, { to: maskEmail(a.email) });
    }
    // 忘记密码 ②：验证码 + 新密码 → 改好直接登进来，别的设备上的登录都踢掉
    if (path === '/api/forgot/reset' && req.method === 'POST') {
      const keys = [`fr:${ipOf(req)}`];
      if (locked(keys)) return json(res, 429, { error: '输错太多次了，过一会儿再试' });
      const b = await body(req);
      const a = AC.accByLoginOrPhone(String(b.who ?? ''));
      if (!a || a.off) { failed(keys); return json(res, 400, { error: '验证码过期了，重新发一个' }); }
      try { AC.resetWithCode(a, String(b.code ?? ''), String(b.pw ?? '')); } catch (e) { failed(keys); throw e; }
      log(world, 'CEO', `${a.name} 用邮箱验证码重设了密码`);
      changed();
      signInAs(res, req, a.id, b.keep !== false);
      return json(res, 200, { me: AC.selfView(a) });
    }
    if (path === '/api/logout' && req.method === 'POST') {
      AC.killSession(cookieOf(req, COOKIE));
      dropCookie(res);
      return json(res, 200, { ok: true });
    }
    // 点「微信登录」走这里：配了就跳微信，没配但开了 WX_MOCK=1 就跳本地模拟页
    if (path === '/api/login/wx') {
      const c = WX.wxConf();
      if (!c && !WX.wxMock()) return go(res, tip('/staff', 'err', '微信登录还没配置，先用工号密码登录'));
      const state = WX.newState({ use: 'login' });
      if (c) return go(res, WX.authUrl(c, state));
      const who = AC.allAccounts().filter((a) => a.wx && !a.off).map((a) => ({ openid: a.wx!, name: a.name }));
      return sendHtml(res, WX.mockPage(`/api/wx/cb?state=${state}`, who));
    }
    // 微信授权完回到这里（真微信和模拟页都回这里）
    if (path === '/api/wx/cb') {
      const p = WX.takeState(url.searchParams.get('state'));
      const code = url.searchParams.get('code');
      if (!p || !code) return go(res, tip('/staff', 'err', '微信这次授权过期了，重来一次'));
      const openid = code.startsWith('mock:') ? code.slice(5) : await WX.openidOf(WX.wxConf()!, code);
      if (p.use === 'bind') { AC.bindWx(p.id, openid); return go(res, tip('/staff', 'ok', '微信绑好了，下次可以直接用微信登录')); }
      const acc = AC.accByWx(openid);
      if (!acc) return go(res, tip('/staff', 'err', '这个微信还没绑账号。先用工号密码登录，再点「绑定微信」'));
      signInAs(res, req, acc.id);
      return go(res, home(acc));
    }

    /* ----- 以下都要登录 ----- */
    if (path.startsWith('/api/')) {
      if (!me) return json(res, 401, { error: '请先登录' });

      if (path === '/api/world') return json(res, 200, { world: AC.viewFor(world, me), status, me: AC.selfView(me) });
      if (path === '/api/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
        res.write(payload(me));
        const c: Client = { res, acc: me, tok };
        clients.add(c);
        const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
        req.on('close', () => { clients.delete(c); clearInterval(ping); });
        return;
      }
      if (path === '/api/action' && req.method === 'POST') { await action(await body(req), me); return json(res, 200, { ok: true }); }
      // 自己改自己的密码：别的设备上的登录全部退出，只留这一台
      if (path === '/api/password' && req.method === 'POST') {
        const { old, pw } = await body(req);
        AC.changeOwnPassword(me, String(old ?? ''), String(pw ?? ''), tok);
        dropDead();
        return json(res, 200, { ok: true });
      }
      // 登录的设备：看自己在哪些设备上登着；退出某一台（do:'out', sid）或除这台以外全部（do:'others'）
      if (path === '/api/devices') {
        if (req.method === 'POST') {
          const b = await body(req);
          if (b.do === 'others') AC.killOtherDevices(me, tok);
          else if (b.do === 'out') {
            if (AC.killDevice(me, String(b.sid ?? ''), tok)) { dropDead(); dropCookie(res); return json(res, 200, { out: true }); }
          } else throw new Error('未知操作');
          dropDead();
        }
        return json(res, 200, { devices: AC.devicesOf(me, tok) });
      }
      // 自己改登录邮箱（要输当前密码）
      if (path === '/api/email' && req.method === 'POST') {
        const { email, pw } = await body(req);
        AC.changeOwnEmail(me, String(email ?? ''), String(pw ?? ''));
        return json(res, 200, { me: AC.selfView(me) });
      }
      // 自己绑 / 换 / 解绑手机号（要输当前密码；手机号空＝解绑）
      if (path === '/api/phone' && req.method === 'POST') {
        const { phone, pw } = await body(req);
        AC.changeOwnPhone(me, String(phone ?? ''), String(pw ?? ''));
        return json(res, 200, { me: AC.selfView(me) });
      }
      // 绑定 / 解绑自己的微信
      if (path === '/api/wx/bind') {
        const c = WX.wxConf();
        if (!c && !WX.wxMock()) return go(res, tip(home(me), 'err', '微信登录还没配置'));
        const state = WX.newState({ use: 'bind', id: me.id });
        if (c) return go(res, WX.authUrl(c, state));
        return go(res, `/api/wx/cb?state=${state}&code=${encodeURIComponent('mock:' + WX.mockOpenid(me.login))}`);
      }
      if (path === '/api/wx/unbind' && req.method === 'POST') { AC.unbindWx(me.id); return json(res, 200, { ok: true }); }

      /* ----- 上传文档：原文件存在 data/uploads，记进这个点位的文件列表；PDF 顺便取出文字 -----
         创始人能传、能下载任何点位的；店长、店员只能传、只能下载自己点位的 */
      const mySpot = (dept: string, item: string) => me.role === 'founder' || (dept === me.dept && item === me.item);
      if (path === '/api/upload' && req.method === 'POST') {
        const dept = url.searchParams.get('dept') ?? '', item = url.searchParams.get('item') ?? '';
        if (!mySpot(dept, item)) return json(res, 403, { error: '只能传自己负责的点位' });
        const d = world.depts.find((x) => x.id === dept);
        const it = d?.items.find((x) => x.id === item);
        if (!d || !it || !hasStock(d, it)) return json(res, 400, { error: '这个点位不是购物店' });
        const buf = await UP.readBody(req);
        const r = await UP.save(DATA, buf, { name: url.searchParams.get('name') ?? '文件', use: url.searchParams.get('use') ?? '', by: me.name });
        d.items = d.items.map((x) => (x.id === it.id ? { ...x, files: [...(x.files ?? []), r.rec].slice(-100) } : x));
        log(world, d.role, `${it.name} ${me.name} 上传了${r.rec.use}「${r.rec.name}」（原文件已存档）`);
        changed();
        return json(res, 200, r);
      }
      if (path.startsWith('/api/upload/') && req.method === 'GET') {
        const id = path.slice('/api/upload/'.length);
        const f = UP.find(world, id);
        if (!f || !mySpot(f.dept, f.item)) return json(res, 404, { error: '没有这个文件' });
        return UP.send(DATA, res, f.rec);
      }
      // 表头认不出、PDF / Word 正文：交给大模型整理成一行一件。只有接了 Claude（或 DeepSeek）才能用
      if (path === '/api/parse' && req.method === 'POST') {
        if (me.role !== 'founder' && !me.item) return json(res, 403, { error: '还没授权点位' });
        if (status.mode !== 'claude') return json(res, 503, { error: `现在没有接 AI（${status.reason || '模拟模式'}），请传带表头的 Excel / CSV` });
        if (!UP.allowParse(me.id)) return json(res, 429, { error: '今天让 AI 认文件的次数用完了，明天再试，或者传带表头的 Excel' });
        const b = await body(req);
        const out = await llm.call(UP.parseCall(b));
        return json(res, 200, { out });
      }

      /* ----- 管账号：创始人管全部，店长只管自己拉的人 ----- */
      if (path === '/api/accounts') {
        if (me.role === 'staff') return json(res, 403, { error: '你的账号只能上报' });
        // 授权列表只有原始创始人管；别的创始人只能改自己的邮箱和密码（走 /api/email、/api/password）
        if (me.role === 'founder' && !AC.isOriginal(me)) return json(res, 403, { error: '授权只有原始创始人能管' });
        // 店长看得到的只有自己、自己拉的人，和等授权的人（邮箱打码，只够认人）
        const visible = () => (me.role === 'founder'
          ? AC.allAccounts().map(AC.view)
          : AC.allAccounts().filter((a) => a.id === me.id || a.by === me.id || (AC.isPending(a) && !a.off))
            .map((a) => (AC.isPending(a) ? { ...AC.view(a), email: maskEmail(a.email), login: '', last: undefined } : AC.view(a))));
        if (req.method === 'GET') return json(res, 200, { accounts: visible(), seats: AC.SEATS });
        if (req.method === 'POST') {
          const b = await body(req);
          const guard = (id: string) => { if (!AC.canManage(me, id)) throw new Error('你管不了这个人'); };
          const onlyFounder = () => { if (me.role !== 'founder') throw new Error('这件事只有创始人能做'); };

          // 店长把注册了、在等授权的人授权进自己的店（不替人建账号：本人自己注册）
          if (b.do === 'take') {
            const t = AC.leadTake(me, String(b.id ?? ''));
            const s = spotOf(t);
            log(world, s.role ?? 'CEO', `${me.name} 把 ${t.name} 授权进${s.name}的上报（店员）`);
            changed();
            return json(res, 200, { ok: true });
          }
          if (b.do === 'grant') {
            onlyFounder();
            AC.grant(b.id, { role: b.role, dept: b.dept, item: b.item });
            const t = AC.accById(b.id);
            if (t?.role === 'founder') { log(world, 'CEO', `${me.name} 把 ${t.name} 设为创始人，他能看整个看板、拍板、授权别人`); changed(); }
            else if (t) { const s = spotOf(t); log(world, s.role ?? 'CEO', `${me.name} 把 ${t.name} 定为${s.name}的${t.role === 'lead' ? '店长' : '店员'}`); changed(); }
            return json(res, 200, { ok: true });
          }
          if (b.do === 'seats') { onlyFounder(); AC.setSeats(b.id, Number(b.n)); return json(res, 200, { ok: true }); }
          // 店长只能改自己拉的人的姓名和邮箱，改不了点位
          if (b.do === 'edit') { guard(b.id); AC.editStaff(b.id, me.role === 'founder' ? b : { name: b.name, email: b.email }); return json(res, 200, { ok: true }); }
          if (b.do === 'reset') { guard(b.id); return json(res, 200, { password: AC.resetPassword(b.id) }); }
          if (b.do === 'off') { guard(b.id); AC.setOff(b.id, !!b.off); return json(res, 200, { ok: true }); }
          if (b.do === 'unbindWx') { guard(b.id); AC.unbindWx(b.id); return json(res, 200, { ok: true }); }
          if (b.do === 'remove') {
            guard(b.id);
            const t = AC.accById(b.id);
            const s = t ? spotOf(t) : null;
            const who = t?.name ?? '';
            AC.removeStaff(b.id);
            if (s) { log(world, s.role ?? 'CEO', `${me.name} 把 ${who} 从${s.name}的上报里移出`); changed(); }
            return json(res, 200, { ok: true });
          }
          throw new Error('未知操作');
        }
      }
      return json(res, 404, { error: '没有这个接口' });
    }

    // 静态文件（npm run build 之后的网页）。网页本身不含数据，数据都要带票据从 /api 拿
    let p = normalize(join(dist, decodeURIComponent(path)));
    const isFile = (f: string) => { try { return statSync(f).isFile(); } catch { return false; } };
    if (!p.startsWith(dist) || !isFile(p)) p = join(dist, 'index.html');
    if (!isFile(p)) return json(res, 404, { error: '还没构建网页，先运行 npm run build' });
    const buf = readFileSync(p);
    res.writeHead(200, { 'Content-Type': MIME[extname(p)] ?? 'application/octet-stream' });
    res.end(buf);
  } catch (e) {
    if (!res.headersSent) json(res, 400, { error: e instanceof Error ? e.message : String(e) });
    else res.end();
  }
}).listen(PORT, HOST, () => {
  console.log(`JUWON OS 后台已启动：http://localhost:${PORT}`);
  if (HOST === '0.0.0.0') for (const ip of lanIPs()) console.log(`  同一 WiFi 的手机可以开：http://${ip}:${PORT}/staff`);
  console.log('  要发给外面的人：另开一个窗口跑 npm run share，会给一个 https 公网地址');
  if (firstRun.firstPassword) {
    console.log('');
    console.log('  ┌─ 第一次启动，已经建好创始人账号 ──────────────');
    console.log('  │  账号：founder（登录后到 设置 → 我的账号 绑定你的邮箱，以后用邮箱登录）');
    console.log(`  │  初始密码：${firstRun.firstPassword}`);
    console.log('  │  这串密码只会出现这一次，登录后到设置里改掉。');
    console.log('  └───────────────────────────────────────────────');
    console.log('');
  }
});

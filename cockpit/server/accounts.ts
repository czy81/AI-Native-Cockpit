// 账号、密码、登录票据。只在本机后台这一套里用（在线版和演示模式没有后台，不要求登录）。
// 账号存 data/accounts.json，登录票据存 data/sessions.json：两个文件都不进 world.json，也不推送给网页。
import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Dept, World } from '../src/engine/types.ts';

// 三层：创始人 → 店长 → 店员。创始人可以有几个（最早那个是「原始创始人」，工号 founder），
// 店长能把注册了的人授权进自己店，店员不能再拉。
// 账号就是邮箱：本人用 名字 + 邮箱 + 密码 注册。没有 item 的店长/店员＝「等授权」：能登录，但还没分到点位。
export type Role = 'founder' | 'lead' | 'staff';
export const SEATS = 3; // 一个店长默认能拉几个人，创始人可以单独调
export interface Account {
  id: string;
  name: string;          // 王磊
  role: Role;
  login: string;         // 内部登录名，小写唯一：新账号就是邮箱；原始创始人是 founder（绑了邮箱后两个都能登）
  email?: string;        // 邮箱，登录用，小写唯一
  phone?: string;        // 绑定的手机号（只留数字，开头可带 +），忘了密码时能用它找回；唯一
  dept?: string;         // 管哪个部门
  item?: string;         // 管哪个点位；没有＝等创始人授权
  seats?: number;        // 只对店长：能拉几个人，不填按 SEATS
  by?: string;           // 谁拉进来的（店长的 id）；创始人建的为空
  pass?: { salt: string; hash: string };
  wx?: string;           // 绑定的微信 openid
  off?: boolean;         // 停用
  at: string;
  last?: string;         // 最后一次登录
}
/** 给网页看的账号（没有密码、没有 openid） */
export interface AccountView { id: string; name: string; role: Role; login: string; email?: string; dept?: string; item?: string; seats?: number; by?: string; byName?: string; wx: boolean; off?: boolean; last?: string; }

/** 一张登录票据。keep＝「在这台设备上保持登录」：长期有效、用一次续一次；不勾的只在这次浏览器会话里有效 */
interface Ses { id: string; at: number; seen?: number; keep?: boolean; ua?: string }
export const KEEP_IDLE = 90 * 24 * 3600_000; // 保持登录：90 天没用过才过期，每次用都往后顺延
const TEMP_IDLE = 24 * 3600_000;             // 不保持：浏览器关了票据就没了；后台这边也只认 1 天
const TOUCH_GAP = 3600_000;                  // 「最后使用时间」最多一小时记一次，免得每个请求都写文件
let DIR = '';
let accounts: Account[] = [];
let sessions: Record<string, Ses> = {};
// 以前的票据没有 keep 字段：那时都是 30 天长期票据，当成「保持登录」继续认，没人会因为升级被踢下线
const isKeep = (s: Ses) => s.keep !== false;
const expired = (s: Ses, now = Date.now()) => now - (s.seen ?? s.at) > (isKeep(s) ? KEEP_IDLE : TEMP_IDLE);

const readJson = <T>(f: string, fallback: T): T => { try { return JSON.parse(readFileSync(f, 'utf8')) as T; } catch { return fallback; } };
function writeJson(f: string, v: unknown) {
  mkdirSync(DIR, { recursive: true });
  writeFileSync(f + '.tmp', JSON.stringify(v, null, 2));
  renameSync(f + '.tmp', f);
}
const accFile = () => join(DIR, 'accounts.json');
const sesFile = () => join(DIR, 'sessions.json');
const saveAcc = () => writeJson(accFile(), accounts);
const saveSes = () => writeJson(sesFile(), sessions);

/* ---------------- 密码 ---------------- */
const norm = (s: string) => s.trim().toLowerCase();
const hash = (pw: string, salt: string) => scryptSync(pw, salt, 64).toString('hex');
function setPassword(a: Account, pw: string) {
  const salt = randomBytes(16).toString('hex');
  a.pass = { salt, hash: hash(pw, salt) };
}
function passOk(a: Account, pw: string) {
  if (!a.pass) return false;
  const want = Buffer.from(a.pass.hash, 'hex');
  const got = Buffer.from(hash(pw, a.pass.salt), 'hex');
  return want.length === got.length && timingSafeEqual(want, got);
}
// 去掉了容易看错的 0O1lI，方便口头念给现场负责人
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const newPassword = (n = 10) => Array.from(randomBytes(n)).map((b) => ALPHABET[b % ALPHABET.length]).join('');
const uid = () => 'ac-' + randomBytes(5).toString('hex');

/* ---------------- 启动 ---------------- */
/** 读账号；一个都没有时建创始人账号，返回随机初始密码（只有这一次能看到） */
export function openAccounts(dataDir: string, founderName: string): { firstPassword?: string } {
  DIR = dataDir;
  accounts = readJson<Account[]>(accFile(), []);
  sessions = readJson<Record<string, Ses>>(sesFile(), {});
  let dirty = false;
  for (const [t, s] of Object.entries(sessions)) if (expired(s)) { delete sessions[t]; dirty = true; }
  if (dirty) saveSes();
  if (accounts.length) return {};
  const pw = newPassword();
  const a: Account = { id: uid(), name: founderName, role: 'founder', login: 'founder', at: new Date().toISOString() };
  setPassword(a, pw);
  accounts = [a];
  saveAcc();
  return { firstPassword: pw };
}

/* ---------------- 查 ---------------- */
export const allAccounts = () => accounts;
export const accById = (id: string) => accounts.find((a) => a.id === id);
export const accByWx = (openid: string) => accounts.find((a) => a.wx === openid && !a.off);
/** 邮箱登录（原始创始人没绑邮箱前也能用 founder 登） */
export const accByLogin = (who: string) => { const w = norm(who); return accounts.find((a) => a.login === w || (a.email && a.email === w)); };
/** 用邮箱或绑定的手机号找账号（忘记密码用） */
export const accByLoginOrPhone = (who: string) => accByLogin(who) ?? (() => { const p = normPhone(who); return p ? accounts.find((a) => a.phone === p) : undefined; })();
/** 自己看自己：比别人看到的多一个手机号 */
export const selfView = (a: Account) => ({ ...view(a), phone: a.phone });
export const view = (a: Account): AccountView => ({
  id: a.id, name: a.name, role: a.role, login: a.login, email: a.email, dept: a.dept, item: a.item,
  seats: a.role === 'lead' ? (a.seats ?? SEATS) : undefined,
  by: a.by, byName: a.by ? accById(a.by)?.name : undefined,
  wx: !!a.wx, off: a.off, last: a.last,
});
/** 某个店长名下还在用的人 */
export const matesOf = (leadId: string) => accounts.filter((a) => a.by === leadId && !a.off);
export const seatsOf = (a: Account) => a.seats ?? SEATS;
/** 原始创始人：第一次启动时建的那个，谁都停不了、删不了 */
export const isOriginal = (a: Account) => a.role === 'founder' && a.login === 'founder';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function checkEmail(raw: string, selfId?: string) {
  const email = norm(raw);
  if (!EMAIL.test(email) || email.length > 80) throw new Error('邮箱格式不对');
  if (accounts.some((a) => a.id !== selfId && (a.email === email || a.login === email))) throw new Error(`邮箱 ${email} 已经注册过了`);
  return email;
}

/** 手机号：去掉空格、横线、括号；国内 11 位或带国家码的 7–15 位数字。不像手机号返回空串 */
export function normPhone(raw: string) {
  const p = String(raw ?? '').replace(/[\s\-()]/g, '');
  return /^\+?\d{7,15}$/.test(p) ? p : '';
}
function checkPhone(raw: string, selfId?: string) {
  const phone = normPhone(raw);
  if (!phone) throw new Error('手机号格式不对');
  if (accounts.some((a) => a.id !== selfId && a.phone === phone)) throw new Error('这个手机号已经被别的账号绑定了');
  return phone;
}

/* ---------------- 登录 ---------------- */
export function login(who: string, pw: string): { ok: true; acc: Account } | { ok: false; why: string } {
  const a = accByLogin(who);
  // 账号不存在时也跑一遍哈希，避免从响应快慢上猜出哪些账号存在
  if (!a) { hash(pw, 'x'.repeat(32)); return { ok: false, why: '邮箱或密码不对' }; }
  if (!passOk(a, pw)) return { ok: false, why: '邮箱或密码不对' };
  if (a.off) return { ok: false, why: '这个账号已经停用了，找创始人' };
  return { ok: true, acc: a };
}
export function newSession(id: string, keep = true, ua = ''): string {
  const token = randomBytes(32).toString('hex');
  const now = Date.now();
  sessions[token] = { id, at: now, seen: now, keep, ua: String(ua).slice(0, 300) };
  const a = accById(id);
  if (a) { a.last = new Date().toISOString(); saveAcc(); }
  saveSes();
  return token;
}
export function accOfToken(token?: string): Account | null {
  if (!token) return null;
  const s = sessions[token];
  if (!s) return null;
  if (expired(s)) { delete sessions[token]; saveSes(); return null; }
  const a = accById(s.id);
  return a && !a.off ? a : null;
}
/** 记一下「最后使用时间」（一小时最多一次）。返回 true＝这是保持登录的票据、刚续了期，后台要把 Cookie 也续上 */
export function touchSession(token?: string): boolean {
  const s = token ? sessions[token] : undefined;
  if (!s) return false;
  const now = Date.now();
  if (now - (s.seen ?? s.at) < TOUCH_GAP) return false;
  s.seen = now;
  saveSes();
  return isKeep(s);
}
export function killSession(token?: string) { if (token && sessions[token]) { delete sessions[token]; saveSes(); } }
/** 把这个人所有登录都踢掉；but＝留下这一张（自己改密码时，留住正在用的这台设备） */
const killAllOf = (id: string, but?: string) => { for (const [t, s] of Object.entries(sessions)) if (s.id === id && t !== but) delete sessions[t]; saveSes(); };

/* ---------------- 登录的设备 ---------------- */
// 票据本身不给网页；列表里用票据的哈希前 16 位当编号，拿着编号只能退出自己的设备
const sidOf = (token: string) => createHash('sha256').update(token).digest('hex').slice(0, 16);
export interface DeviceView { sid: string; ua: string; at: string; seen: string; keep: boolean; me: boolean }
export function devicesOf(a: Account, cur?: string): DeviceView[] {
  return Object.entries(sessions)
    .filter(([, s]) => s.id === a.id && !expired(s))
    .map(([t, s]) => ({ sid: sidOf(t), ua: s.ua ?? '', at: new Date(s.at).toISOString(), seen: new Date(s.seen ?? s.at).toISOString(), keep: isKeep(s), me: t === cur }))
    .sort((x, y) => (x.me ? -1 : y.me ? 1 : y.seen.localeCompare(x.seen)));
}
/** 退出自己的某一台设备；返回退出的是不是正在用的这台 */
export function killDevice(a: Account, sid: string, cur?: string): boolean {
  const t = Object.keys(sessions).find((k) => sessions[k].id === a.id && sidOf(k) === sid);
  if (!t) throw new Error('这台设备已经退出了');
  delete sessions[t];
  saveSes();
  return t === cur;
}
/** 除了正在用的这台，别的设备全部退出 */
export const killOtherDevices = (a: Account, cur?: string) => killAllOf(a.id, cur);

/* ---------------- 注册 ---------------- */
/** 本人自己注册：名字、邮箱、自己设的密码。建出来没有点位，就是「等授权」，看不到任何数据 */
export function selfRegister(p: { name: string; email: string; pw: string; phone?: string }): Account {
  const pw = String(p.pw ?? '');
  const name = String(p.name ?? '').trim();
  if (!name) throw new Error('要填名字');
  if (name.length > 20) throw new Error('名字太长了');
  if (pw.length < 6) throw new Error('密码至少 6 位');
  if (pw.length > 72) throw new Error('密码太长了');
  const email = checkEmail(String(p.email ?? ''));
  const phone = String(p.phone ?? '').trim() ? checkPhone(String(p.phone)) : undefined;
  const acc: Account = { id: uid(), name, role: 'staff', login: email, email, ...(phone ? { phone } : {}), at: new Date().toISOString() };
  setPassword(acc, pw);
  accounts.push(acc);
  saveAcc();
  return acc;
}
/** 自己改登录邮箱（要输当前密码）。原始创始人绑了邮箱后，founder 照样能登 */
export function changeOwnEmail(a: Account, raw: string, pw: string) {
  if (!passOk(a, pw)) throw new Error('密码不对');
  const email = checkEmail(raw, a.id);
  if (a.login === a.email || !a.email && a.login.includes('@')) a.login = email; // 普通账号：登录名就是邮箱，跟着改
  a.email = email;
  saveAcc();
}

/** 自己绑 / 换 / 解绑手机号（要输当前密码）。phone 空＝解绑 */
export function changeOwnPhone(a: Account, raw: string, pw: string) {
  if (!passOk(a, pw)) throw new Error('密码不对');
  if (String(raw ?? '').trim()) a.phone = checkPhone(raw, a.id);
  else delete a.phone;
  saveAcc();
}

/* ---------------- 忘记密码：发到邮箱的 6 位验证码 ---------------- */
// 只放内存：后台重启就作废，重新要一个就行
const codes = new Map<string, { code: string; exp: number; tries: number; sent: number[] }>();
const CODE_LIVE = 10 * 60_000;   // 10 分钟内有效
const CODE_GAP = 60_000;         // 60 秒内不能重发
const CODE_PER_HOUR = 5;         // 一个账号一小时最多发 5 次
const CODE_TRIES = 5;            // 一个验证码最多输错 5 次
/** 给这个账号出一个新验证码（会把旧的作废）。发太勤会报错 */
export function newResetCode(a: Account): string {
  const now = Date.now();
  const old = codes.get(a.id);
  const sent = (old?.sent ?? []).filter((t) => now - t < 3600_000);
  if (sent.length && now - sent[sent.length - 1] < CODE_GAP) throw new Error(`刚发过，${Math.ceil((CODE_GAP - (now - sent[sent.length - 1])) / 1000)} 秒后再发`);
  if (sent.length >= CODE_PER_HOUR) throw new Error('这个小时发得太多了，过一会儿再试');
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  codes.set(a.id, { code, exp: now + CODE_LIVE, tries: 0, sent: [...sent, now] });
  return code;
}
/** 发邮件失败时撤回刚出的验证码（不占发送次数） */
export function dropResetCode(a: Account) { const c = codes.get(a.id); if (c) { c.sent.pop(); c.code = ''; } }
/** 用验证码重设密码。成功后这个人已经登录的地方都踢下来 */
export function resetWithCode(a: Account, code: string, pw: string) {
  const c = codes.get(a.id);
  if (!c || !c.code || Date.now() > c.exp) throw new Error('验证码过期了，重新发一个');
  if (c.tries >= CODE_TRIES) throw new Error('验证码输错太多次了，重新发一个');
  const want = Buffer.from(c.code), got = Buffer.from(String(code ?? '').replace(/\s/g, ''));
  if (want.length !== got.length || !timingSafeEqual(want, got)) { c.tries++; throw new Error(c.tries >= CODE_TRIES ? '验证码输错太多次了，重新发一个' : '验证码不对'); }
  if (pw.length < 8) throw new Error('新密码至少 8 位');
  if (pw.length > 72) throw new Error('密码太长了');
  setPassword(a, pw);
  saveAcc();
  killAllOf(a.id);
  codes.delete(a.id);
}

/* ---------------- 授权 ---------------- */
/** 创始人给一个人定身份和点位（「等授权」的人就是从这里转正的）；也可以把他设成创始人 */
export function grant(id: string, p: { role: Role; dept?: string; item?: string }) {
  const a = accById(id);
  if (!a) throw new Error('没有这个账号');
  if (a.role === 'founder') throw new Error('他已经是创始人了');
  if (p.role === 'founder') {
    if (matesOf(id).length > 0) throw new Error('他名下还有人，先把那些人移走再设成创始人');
    a.role = 'founder';
    a.dept = a.item = a.by = a.seats = undefined;
    saveAcc();
    return;
  }
  if (p.role !== 'lead' && p.role !== 'staff') throw new Error('只能设成创始人、店长或店员');
  if (!p.dept || !p.item) throw new Error('要选一个点位');
  if (p.role === 'lead' && a.by) throw new Error('这个人是店长拉进来的，要先把他移出来才能升店长');
  if (a.role === 'lead' && p.role === 'staff' && matesOf(id).length > 0) throw new Error('他名下还有人，先把那些人移走再降成店员');
  a.role = p.role;
  a.dept = p.dept || undefined;
  a.item = p.item || undefined;
  saveAcc();
}

/** 创始人给某个店长单独调名额 */
export function setSeats(id: string, n: number) {
  const a = accById(id);
  if (!a || a.role !== 'lead') throw new Error('只有店长有名额');
  if (!Number.isInteger(n) || n < 0 || n > 20) throw new Error('名额填 0~20 之间的整数');
  const used = matesOf(id).length;
  if (n < used) throw new Error(`他名下已经有 ${used} 个人，名额不能比这个小`);
  a.seats = n;
  saveAcc();
}

/** 等授权的人（注册了，还没有点位） */
export const isPending = (a: Account) => a.role !== 'founder' && !a.item;

/** 店长把一个注册了、还在等授权的人授权进自己的店（就是这个店的店员） */
export function leadTake(lead: Account, id: string) {
  if (lead.role !== 'lead') throw new Error('只有店长能授权同事');
  if (!lead.item || !lead.dept) throw new Error('你还没有点位，等创始人授权');
  const a = accById(id);
  if (!a || !isPending(a) || a.off) throw new Error('这个人已经有点位了，或者不在等授权');
  const used = matesOf(lead.id).length;
  const max = seatsOf(lead);
  if (used >= max) throw new Error(`名额满了（${used}/${max}），要加人找创始人`);
  Object.assign(a, { role: 'staff', dept: lead.dept, item: lead.item, by: lead.id });
  saveAcc();
  return a;
}

/** 能不能动这个人：创始人能动店长和店员；别的创始人只有原始创始人能动（原始创始人谁都动不了，也不能动自己）；
 *  店长只能动自己拉的人 */
export function canManage(actor: Account, targetId: string): boolean {
  const t = accById(targetId);
  if (!t || t.id === actor.id) return false;
  if (t.role === 'founder') return isOriginal(actor) && !isOriginal(t);
  if (actor.role === 'founder') return true;
  return actor.role === 'lead' && t.by === actor.id;
}
export function editStaff(id: string, p: { name?: string; email?: string; dept?: string; item?: string }) {
  const a = accById(id);
  if (!a) throw new Error('没有这个账号');
  if (p.name !== undefined) { if (!p.name.trim()) throw new Error('要填姓名'); a.name = p.name.trim(); }
  if (p.email !== undefined && norm(p.email) !== a.email) {
    // 账号就是邮箱：改邮箱就是改登录账号（原始创始人另外还能用 founder 登）
    const email = checkEmail(p.email, id);
    if (a.login === a.email) a.login = email;
    a.email = email;
  }
  if (p.dept !== undefined) a.dept = p.dept;
  if (p.item !== undefined) a.item = p.item;
  saveAcc();
}
export function resetPassword(id: string): string {
  const a = accById(id);
  if (!a) throw new Error('没有这个账号');
  const pw = newPassword();
  setPassword(a, pw);
  saveAcc();
  killAllOf(id); // 重置密码后把这个人已经登录的地方都踢下来
  return pw;
}
/** 自己改密码：改完别的设备上的登录全部退出，只留正在用的这台（cur） */
export function changeOwnPassword(a: Account, oldPw: string, newPw: string, cur?: string) {
  if (!passOk(a, oldPw)) throw new Error('原密码不对');
  if (newPw.length < 8) throw new Error('新密码至少 8 位');
  if (newPw.length > 72) throw new Error('密码太长了');
  setPassword(a, newPw);
  saveAcc();
  killAllOf(a.id, cur);
}
/** 停用店长时，他拉的人一起停；恢复时一起恢复 */
export function setOff(id: string, off: boolean) {
  const a = accById(id);
  if (!a) throw new Error('没有这个账号');
  if (isOriginal(a) && off) throw new Error('原始创始人账号不能停用');
  a.off = off || undefined;
  if (off) killAllOf(id);
  for (const m of accounts.filter((x) => x.by === id)) {
    m.off = off || undefined;
    if (off) killAllOf(m.id);
  }
  saveAcc();
}
/** 删店长时，他拉的人一起删（界面上会先告诉创始人一共删几个） */
export function removeStaff(id: string) {
  const a = accById(id);
  if (!a) throw new Error('没有这个账号');
  if (isOriginal(a)) throw new Error('原始创始人账号不能删');
  const ids = [id, ...accounts.filter((x) => x.by === id).map((x) => x.id)];
  accounts = accounts.filter((x) => !ids.includes(x.id));
  saveAcc();
  for (const x of ids) killAllOf(x);
}
export function bindWx(id: string, openid: string) {
  const other = accounts.find((a) => a.wx === openid && a.id !== id);
  if (other) throw new Error(`这个微信已经绑在「${other.name}」上了`);
  const a = accById(id);
  if (!a) throw new Error('没有这个账号');
  a.wx = openid;
  saveAcc();
}
export function unbindWx(id: string) {
  const a = accById(id);
  if (!a) throw new Error('没有这个账号');
  a.wx = undefined;
  saveAcc();
}

/* ---------------- 按身份裁剪要推给网页的数据 ---------------- */
/** 现场负责人只拿得到自己那个点位和自己发过的上报，公司其它数据后台根本不发给他 */
export function viewFor(w: World, a: Account): World {
  if (a.role === 'founder') return w;
  const d = w.depts.find((x) => x.id === a.dept);
  const it = d?.items.find((x) => x.id === a.item);
  const bare: Dept[] = d && it
    ? [{ ...d, big: '', bigLabel: '', last: '', next: '', down: '', up: '', series: [], metrics: [], note: '', issues: [], items: [it] }]
    : [];
  return {
    ...w,
    ceo: { ...w.ceo, lastReport: undefined, status: '' },
    depts: bare,
    todos: [], issues: [], logs: [], knowledge: [], runs: {},
    subs: (w.subs ?? []).filter((s) => s.item === a.item),
  };
}

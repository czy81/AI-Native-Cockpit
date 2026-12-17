// 网页的数据层。三种运行方式，打开时自动判断：
//  local  —— 本机后台在跑（npm run server）：数据和 AI 都在后台，网页只负责看和拍板
//  online —— 在 claude.ai 的外部链接里打开：数据存在线上（跨设备），点按钮时用你的 Claude 账号让 AI 干活
//  demo   —— 都没有：浏览器里用模拟数据自己跑，画面照样是活的
import { useSyncExternalStore } from 'react';
import type { Dept, Note, SubmitInput, Todo, World } from './engine/types';
import { makeWorld } from './engine/seed';
import * as A from './engine/agents';
import * as S from './engine/stock';
import type { FileRec, LlmCall } from './engine/types';
import { aiCall } from './engine/parse';
import type { Purpose } from './engine/parse';
import type { RunEnv } from './engine/agents';
import { simLLM } from './engine/llm';
import { dueJobs, jobsOf } from './engine/schedule';
import { mockTick } from './engine/connectors';
import { hm, weekAxis } from './engine/util';
import { onlineAccounts, startOnline } from './online';
import type { CrewData } from './crew';

export type { Dept, DeptId, Item, Todo, TodoStatus, Note, IconName, LogLine, Report, Job, Connector, Submission, SubmitInput } from './engine/types';
export { hm, weekAxis, jobsOf };

export type Mode = 'demo' | 'local' | 'online';
export interface Status { ai: 'claude' | 'claude.ai' | 'sim'; reason: string; busy: string | null; canWrite: boolean; }
/** 当前登录的人。本机后台用工号 / 邮箱 / 微信登录；在线版用 claude.ai 账号，创始人那一边是 null，现场的人注册后才有；演示模式永远是 null。
 *  role：创始人 / 店长（能拉人） / 店员。没有 item ＝ 还没被授权点位 */
export interface Me { id: string; name: string; role: 'founder' | 'lead' | 'staff'; login: string; email?: string; phone?: string; dept?: string; item?: string; seats?: number; by?: string; byName?: string; wx: boolean; off?: boolean; last?: string; }
export interface State extends World {
  now: number;
  privacy: boolean;
  pulse: Record<string, number>;
  toast: { id: number; text: string; undo?: () => void } | null;
  mode: Mode;
  status: Status;
  me: Me | null;
  wxOn: boolean; // 微信登录配好了没有
  mailOn: boolean; // 能发邮件了没有（忘记密码靠它发验证码）
  publicUrl: string | null; // 本机后台开了公网地址（npm run share 或 PUBLIC_URL）时，发给外面的人用这个
  /** 在线版的人员和授权（本机版、演示模式是 null）。admin＝创始人那一边，看整个看板 */
  crew: (CrewData & { self: string; admin: boolean }) | null;
  /** 在线版刚打开、还没判断出是创始人还是现场的人：先不显示看板 */
  booting: boolean;
}

export type Action =
  | { type: 'approve' | 'reject'; id: string }
  | { type: 'note'; id: string; to: Note['to']; text: string }
  | { type: 'setTodo'; todo: Todo }
  | { type: 'runRound' }
  | { type: 'runJob'; key: string }
  | { type: 'saveConfig'; company?: World['company']; depts?: Dept[] }
  | { type: 'setManual'; dept: string; item: string; num: number }
  | { type: 'submit'; sub: SubmitInput; orig?: boolean } // orig：演示 / 在线版里看板那一边自己报（本机后台不信这个，按账号判断）
  | { type: 'fieldAdd'; field: A.FieldAddInput; by?: string }
  | { type: 'fieldDrop'; dept: string; item: string; key: string; why?: string; by?: string }
  | { type: 'goodsImport'; imp: S.GoodsImport; by?: string; orig?: boolean }
  | { type: 'goodsSet'; dept: string; item: string; name: string; low?: number | null; price?: number | null; by?: string }
  | { type: 'goodsDrop'; dept: string; item: string; names: string[]; by?: string; orig?: boolean }
  | { type: 'reset' };

/** act 返回 true＝这一下确实做成了，界面可以据此就地提示失败 */
export interface Backend { act(a: Action): Promise<boolean>; stop(): void; }

// 默认显示数字；想隐藏时点顶栏的眼睛按钮。每次换键名，之前存下的"隐藏"状态都会作废，重新从"显示"开始。
const HIDE_KEY = 'juwon.hideNumbers.v3';
const privacy0 = (() => { try { return localStorage.getItem(HIDE_KEY) === '1'; } catch { return false; } })();
let state: State = {
  ...makeWorld(), now: Date.now(), privacy: privacy0, pulse: {}, toast: null, mode: 'demo',
  status: { ai: 'sim', reason: '演示模式', busy: null, canWrite: true },
  me: null, wxOn: false, mailOn: false, publicUrl: null, crew: null,
  booting: !!(window as unknown as { claude?: { use?: unknown } }).claude?.use,
};
const subs = new Set<() => void>();
function set(patch: Partial<State>) { state = { ...state, ...patch }; subs.forEach((f) => f()); }
export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => sel(state));
}
export const getState = () => state;

/** 后台/线上传来新的 World：换上，并让刚有动静的部门亮一下 */
export function setWorld(w: World, extra: Partial<State> = {}) {
  const lastId = state.logs[state.logs.length - 1]?.id ?? 0;
  const pulse = { ...state.pulse };
  const now = Date.now();
  for (const l of w.logs) {
    if (l.id <= lastId) continue;
    if (l.role === 'CEO') pulse.ceo = now;
    const d = w.depts.find((x) => x.role === l.role || (l.role === '知识管家' && x.special === 'knowledge'));
    if (d) pulse[d.id] = now;
  }
  set({ ...w, ...extra, pulse });
}
export const setStatus = (p: Partial<Status>) => set({ status: { ...state.status, ...p } });
export const setMode = (mode: Mode) => set({ mode });
/** 在线版用：直接改几项状态（人员、点位、本人） */
export const patchState = (p: Partial<State>) => set(p);
export const worldOf = (s: State): World => {
  const { now, privacy, pulse, toast, mode, status, me, wxOn, mailOn, publicUrl, crew, booting, ...w } = s;
  void now; void privacy; void pulse; void toast; void mode; void status; void me; void wxOn; void mailOn; void publicUrl; void crew; void booting;
  return w as World;
};

/* ---------------- 演示模式：浏览器里自己跑 ---------------- */
function startDemo(): Backend {
  const live: World = structuredClone(worldOf(state));
  const env: RunEnv = { llm: simLLM, collect: { canFetch: false } };
  const push = () => setWorld(structuredClone(live));
  let running = false;
  const run = async (label: string, fn: () => Promise<unknown> | unknown) => {
    if (running) return; running = true; setStatus({ busy: label });
    try { await fn(); } finally { running = false; setStatus({ busy: null }); push(); }
  };
  // 按排班到点就跑（模拟模式不花钱）
  const sched = setInterval(() => {
    const j = dueJobs(live)[0];
    if (j) run(`${j.role}·${j.task}`, () => A.runJob(live, j, env));
  }, 15_000);
  // 画面上的"活气"：数据小幅变化、零星日志
  const pool: [string, string[]][] = [
    ['콘텐츠', ['수집: 숏폼 본계정 팔로워 +3, 조회 +412', '수집: 롱폼 채널 팔로워 +1, 조회 +36', '수집: 라이브 계정 조회 +18']],
    ['이커머스', ['수집: 해외몰 매장 A 방문 +23', '수집: 자사몰 매장 C 장바구니 +1', '확인: 위탁 생산 원가 갱신']],
    ['관광지', ['순회: 눈꽃랜드 입장 +86명', '순회: 옛성마을 해설 예약 마감', '순회: 별모래만 해상 체험 계속 중단']],
    ['비서', ['점검: 업계 대회 1개 새로 발견', '알림: 14:00 업계 포럼 온라인 세션', '협업 기회: 1개 지역 검색 완료']],
    ['매장', ['수집: 기념품점 구매 +3건', '수집: 찻집 방문 +42명', '확인: 신상품 가격표 갱신']],
    ['知识管家', ['조회: 이커머스 Agent가 「매장별 이익 계산법」을 읽음', '조회: CEO가 어제 상태 스냅숏을 읽음']],
  ];
  let k = 0;
  const ambient = setInterval(() => {
    if (running) return;
    const [role, texts] = pool[Math.floor(Math.random() * pool.length)];
    A.log(live, role, texts[Math.floor(Math.random() * texts.length)]);
    const d = live.depts.find((x) => x.role === role);
    if (d) d.items = d.items.map((it, i) => (i === 0 ? mockTick(it) : it));
    // 每 6 次让 CEO 巡视一轮（会处理部门报上来的问题）
    if (++k % 6 === 0) { run('CEO·巡视', () => A.runPatrol(live, env)); return; }
    if (k % 9 === 0) { run(`${d?.role ?? '이커머스'}·上岗`, () => A.runDept(live, d?.id ?? 'ecom', env)); return; }
    push();
  }, 2800);
  return {
    async act(a) {
      applyLocal(live, a);
      push();
      if (a.type === 'runRound') await run('全员跑一轮', () => A.runRound(live, env, push));
      if (a.type === 'runJob') { const j = jobsOf(live).find((x) => x.key === a.key); if (j) await run(`${j.role}·${j.task}`, () => A.runJob(live, j, env)); }
      if (a.type === 'approve' || (a.type === 'note' && a.to === 'AI')) await run('CEO·安排执行', () => A.runFollowUps(live, env));
      return true;
    },
    stop() { clearInterval(sched); clearInterval(ambient); },
  };
}

/** 不需要 AI 的操作：直接改数据（演示和在线版共用） */
export function applyLocal(w: World, a: Action) {
  const who = w.company.founder;
  if (a.type === 'approve') A.approve(w, a.id);
  if (a.type === 'reject') A.reject(w, a.id);
  if (a.type === 'note') A.addNote(w, a.id, a.to, a.text, who);
  if (a.type === 'setTodo') A.setTodo(w, a.todo);
  if (a.type === 'saveConfig') A.saveConfig(w, a);
  if (a.type === 'setManual') A.setManual(w, a.dept, a.item, a.num);
  if (a.type === 'submit') A.submit(w, a.sub, !!a.orig);
  if (a.type === 'fieldAdd') A.addField(w, a.field, a.by || who);
  if (a.type === 'fieldDrop') A.dropField(w, a, a.by || who);
  if (a.type === 'goodsImport') S.importGoods(w, a.imp, a.by || who, !!a.orig);
  if (a.type === 'goodsSet') S.setGood(w, a, a.by || who);
  if (a.type === 'goodsDrop') S.dropGoods(w, a, a.by || who, !!a.orig);
  if (a.type === 'reset') Object.assign(w, makeWorld());
}

/* ---------------- 本机后台 ---------------- */
function startLocal(): Backend {
  const es = new EventSource('/api/events');
  es.onmessage = (e) => {
    const { world, status, me } = JSON.parse(e.data) as { world: World; status: { mode: 'claude' | 'sim'; reason: string; busy: string | null }; me?: Me };
    setWorld(world, { status: { ai: status.mode, reason: status.reason, busy: status.busy, canWrite: true }, ...(me ? { me } : {}) });
  };
  es.onerror = () => {
    setStatus({ reason: '和本机后台的连接断了，正在重连' });
    // 这台设备被退出了（别处改了密码、在「登录的设备」里被退掉、被停用）：推送会断，问一下还在不在登录状态，不在就回登录页
    fetch('/api/me', { cache: 'no-store' }).then((r) => r.json()).then((j) => { if (!j.me && backend) dropped(); }, () => {});
  };
  return {
    async act(a) {
      const r = await fetch('/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(a) });
      if (r.status === 401) { dropped(); return false; }
      if (!r.ok) { toast(`没做成：${(await r.json().catch(() => ({}))).error ?? r.status}`); return false; }
      return true;
    },
    stop() { es.close(); },
  };
}

/* ---------------- 登录（只有本机后台这一套有） ---------------- */
/** 票据过期或被创始人踢下线：回到登录页 */
function dropped() {
  backend?.stop();
  backend = null;
  set({ me: null });
  toast('这台设备的登录已失效（过期了，或在别处退出、改了密码），重新登录一下');
}
/* 记住的账号：勾了「在这台设备上保持登录」的人，这台浏览器只记他的邮箱和名字（绝不存密码），
   退出后再来，登录页直接帮他填好邮箱或列出头像点选 */
export interface Known { who: string; name: string }
const KNOWN = 'juwon-known';
export function knownAccounts(): Known[] {
  try { const v = JSON.parse(localStorage.getItem(KNOWN) ?? '[]'); return Array.isArray(v) ? v.filter((x) => x && typeof x.who === 'string').slice(0, 5) : []; } catch { return []; }
}
function saveKnown(list: Known[]) { try { localStorage.setItem(KNOWN, JSON.stringify(list.slice(0, 5))); } catch { /* 隐私模式存不了就算了 */ } }
export function forgetKnown(who: string) { saveKnown(knownAccounts().filter((k) => k.who !== who)); }
/** 登录成功后：保持登录＝记到最前面；不保持（比如公用电脑）＝这台浏览器上把他忘掉 */
function remember(me: Me, typed: string, keep: boolean) {
  const who = me.email ?? typed;
  const rest = knownAccounts().filter((k) => k.who !== who && k.who !== typed);
  saveKnown(keep ? [{ who, name: me.name }, ...rest] : rest);
}
export async function signIn(who: string, pw: string, keep = true): Promise<void> {
  const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ who, pw, keep }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? '登录没成功');
  remember(j.me as Me, who, keep);
  backend?.stop();
  set({ me: j.me as Me });
  backend = startLocal();
}
/** 现场的人自己注册。注册完就算登进来了，但要等创始人授权点位才看得到东西 */
export async function register(p: { name: string; email: string; pw: string; phone?: string }): Promise<void> {
  const r = await fetch('/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? '注册没成功');
  remember(j.me as Me, p.email, true);
  backend?.stop();
  set({ me: j.me as Me });
  backend = startLocal();
}
export async function signOut() {
  if (state.mode === 'online') return; // 在线版用的是 claude.ai 账号，在 claude.ai 里退出
  await fetch('/api/logout', { method: 'POST' }).catch(() => {});
  leftHere();
}
/** 这台设备已经退出了（自己点退出，或在「登录的设备」里退了这一台）：回登录页 */
function leftHere() {
  backend?.stop();
  backend = null;
  set({ me: null });
  // 现场的人退出后留在上报页，别被丢到看板的登录页
  location.href = location.pathname.startsWith('/staff') ? '/staff' : '/';
}
/** 登录的设备：列表、退出某一台、除这台以外全部退出 */
export interface Device { sid: string; ua: string; at: string; seen: string; keep: boolean; me: boolean }
export async function devicesApi(b?: { do: 'out'; sid: string } | { do: 'others' }): Promise<Device[]> {
  const r = await fetch('/api/devices', b ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) } : { cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? '没弄成');
  if (j.out) { leftHere(); return []; }
  return j.devices as Device[];
}
export async function changePassword(old: string, pw: string): Promise<void> {
  const r = await fetch('/api/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ old, pw }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? '改密码没成功');
}
/** 自己改登录邮箱（要输当前密码） */
export async function changeEmail(email: string, pw: string): Promise<void> {
  const r = await fetch('/api/email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, pw }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? '没改成');
  set({ me: j.me as Me });
}
/** 自己绑 / 换 / 解绑手机号（要输当前密码；phone 空＝解绑） */
export async function changePhone(phone: string, pw: string): Promise<void> {
  const r = await fetch('/api/phone', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, pw }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? '没改成');
  set({ me: j.me as Me });
}
/** 忘记密码 ①：往账号的邮箱发验证码，返回打了码的邮箱（a***@qq.com） */
export async function forgotSend(who: string): Promise<string> {
  const r = await fetch('/api/forgot', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ who }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? '验证码没发出去');
  return String(j.to ?? '');
}
/** 忘记密码 ②：验证码 + 新密码，成功就直接登进来 */
export async function forgotReset(who: string, code: string, pw: string): Promise<void> {
  const r = await fetch('/api/forgot/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ who, code, pw }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? '没重设成');
  remember(j.me as Me, who, true);
  backend?.stop();
  set({ me: j.me as Me });
  backend = startLocal();
}
export async function unbindWx(): Promise<void> {
  const r = await fetch('/api/wx/unbind', { method: 'POST' });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? '解绑没成功');
}
/** 创始人管账号：列表、加人、重置密码、停用、删除 */
export async function accountsApi<T = any>(b?: Record<string, unknown>): Promise<T> {
  if (state.mode === 'online') return (await onlineAccounts(b)) as T;
  const r = b
    ? await fetch('/api/accounts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })
    : await fetch('/api/accounts', { cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? '没做成');
  return j as T;
}

/* ---------------- 发出去能打开的链接 ---------------- */
/** 在 claude.ai 里打开时，页面的正式网址（打包时写进页面；没写就看是从哪个网址进来的）；本机运行时为 null */
function artifactUrl(): string | null {
  const m = document.querySelector('meta[name="juwon:url"]')?.getAttribute('content') ?? '';
  if (/^https:\/\/claude\.ai\/artifact\/[\w-]+$/.test(m)) return m;
  if (/^https:\/\/claude\.ai\/artifact\//.test(document.referrer)) return document.referrer.split('#')[0];
  return null;
}
/**
 * 现场上报页的链接：`http://…/staff`，或者开了公网地址之后的 `https://…/staff`。
 * 打开它用的是我们自己的登录：邮箱 + 密码，不需要 claude 账号。
 * 只有本机后台给得出这种链接，所以在线版（claude.ai）返回 null：那边的网址谁打开都要先登录
 * claude.ai，而且页面被套在 claude.ai 的框里，外面网址上的 #staff 传不进来——发出去就是个打不开的链接。
 */
export function staffUrl(): string | null {
  if (state.mode !== 'local') return null;
  return `${state.publicUrl || location.origin}/staff`;
}
/** 看板的链接（现场上报页右上角「看板 →」用） */
export function boardUrl() {
  const a = artifactUrl();
  // 在线版在 claude.ai 的框里：换个 # 就回到看板，不用整页跳走
  return state.mode === 'online' ? '#board' : state.mode !== 'local' && a ? a : '/';
}

/* ---------------- 启动：判断在哪种环境 ---------------- */
let backend: Backend | null = null;
export async function boot() {
  const clock = setInterval(() => set({ now: Date.now() }), 1000);
  backend = startDemo();
  const w = window as unknown as { claude?: { use?: unknown } };
  if (w.claude?.use) {
    backend.stop(); // 在线版先不跑演示：现场的人不该看到看板，哪怕是假数据
    const online = await startOnline().catch(() => null);
    if (online) { backend = online; setMode('online'); if (state.crew?.admin !== false) set({ booting: false }); }
    else { backend = startDemo(); set({ booting: false }); }
  } else {
    try {
      // 先问后台"我是谁"：有后台就切到 local；没登录就先不连 SSE，页面显示登录框
      const r = await fetch('/api/me', { cache: 'no-store' });
      if (r.ok && (r.headers.get('content-type') ?? '').includes('json')) {
        const { me, wx, mail, publicUrl, company } = (await r.json()) as { me: Me | null; wx: boolean; mail?: boolean; publicUrl?: string | null; company?: Pick<World['company'], 'name' | 'founder' | 'initials'> };
        backend.stop();
        backend = null;
        setMode('local');
        set({ me, wxOn: !!wx, mailOn: !!mail, publicUrl: publicUrl ?? null, ...(company?.name ? { company: { ...state.company, ...company } } : {}) });
        if (me) backend = startLocal();
      }
    } catch { /* 没有后台 → 演示模式 */ }
  }
  readUrlTip();
  return () => { clearInterval(clock); backend?.stop(); };
}

/** 从微信跳回来时网址上带的一句话：显示出来再把网址擦干净 */
function readUrlTip() {
  const q = new URLSearchParams(location.search);
  const ok = q.get('ok');
  const err = q.get('err');
  if (!ok && !err) return;
  toast(ok ?? err ?? '');
  q.delete('ok'); q.delete('err');
  const rest = q.toString();
  history.replaceState(null, '', location.pathname + (rest ? '?' + rest : ''));
}

export async function act(a: Action): Promise<boolean> {
  if (!state.status.canWrite && a.type !== 'reset') { toast('你在这个页面只有查看权限'); return false; }
  return (await backend?.act(a)) ?? false;
}

/* ---------------- 给界面用的操作 ---------------- */
export async function approve(id: string) {
  const prev = state.todos.find((t) => t.id === id);
  if (!(await actSafe({ type: 'approve', id }))) return;
  if (prev?.kind === 'proposal') toast(`已同意 ${prev.code}，写进知识库了`);
  else if (prev?.kind) toast(`已批准 ${prev.code}，马上生效`);
  else toast(`已同意 ${prev?.code}，CEO 去安排执行`, prev ? () => act({ type: 'setTodo', todo: prev }) : undefined);
}
export async function reject(id: string) {
  const prev = state.todos.find((t) => t.id === id);
  if (!(await actSafe({ type: 'reject', id }))) return;
  toast(`已驳回 ${prev?.code}`, prev && !prev.kind ? () => act({ type: 'setTodo', todo: prev }) : undefined);
}
/** 会报错的操作（加项名字重了、只有原始创始人能批……）：把原因提示出来，返回做成没有 */
export async function actSafe(a: Action): Promise<boolean> {
  try { return await act(a); } catch (e) { toast(e instanceof Error ? e.message : String(e)); return false; }
}
/** 当前的人能不能批删项、补报：本机后台只有原始创始人（founder）；在线版和演示模式里看板那一边就是 */
export const canBatch = (s: State) => (s.mode === 'local' ? s.me?.login === 'founder' : !s.crew || s.crew.admin);
export function addNote(id: string, to: Note['to'], text: string) {
  act({ type: 'note', id, to, text });
  toast(to === 'AI' ? '备注已交给 AI，CEO 会按备注安排' : '备注已留给相关人员');
}
/** 现场上报：员工页点"发布"走这里 */
export const submitReport = (sub: SubmitInput) => act({ type: 'submit', sub, orig: state.mode !== 'local' && canBatch(state) });
export const runRound = () => act({ type: 'runRound' });
/** 货品清单 / 进货 / 盘点、删货品：在线版和演示里看板那一边就是原始创始人，直接生效 */
export const importGoods = (imp: S.GoodsImport, by: string) => actSafe({ type: 'goodsImport', imp, by, orig: state.mode !== 'local' && canBatch(state) });
export const dropGoods = (p: { dept: string; item: string; names: string[] }, by: string) => actSafe({ type: 'goodsDrop', ...p, by, orig: state.mode !== 'local' && canBatch(state) });

/* ---------------- 上传文档 ---------------- */
/** 本机版：原文件存到后台（留档），PDF 顺便取出文字。在线版、演示模式不留原件 */
export async function uploadFile(file: File, spot: { dept: string; item: string }, use: string): Promise<{ rec: FileRec; text?: string } | null> {
  if (state.mode !== 'local') return null;
  if (file.size > 10 * 1024 * 1024) throw new Error('文件太大了，最多 10MB');
  const q = new URLSearchParams({ dept: spot.dept, item: spot.item, use, name: file.name });
  const r = await fetch(`/api/upload?${q}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { dropped(); throw new Error('登录过期了'); }
  if (!r.ok) throw new Error(j.error ?? `上传没成功（${r.status}）`);
  return j as { rec: FileRec; text?: string };
}
/** 原文件的下载地址（只有本机版有） */
export const fileUrl = (id: string) => `/api/upload/${encodeURIComponent(id)}`;
/** 在线版把 claude.ai 的 AI 借给「让 AI 认」用 */
let onlineAi: ((c: LlmCall) => Promise<unknown>) | null = null;
export const setOnlineAi = (f: typeof onlineAi) => { onlineAi = f; };
export const canAiParse = (s: State) => (s.mode === 'local' ? s.status.ai === 'claude' : s.mode === 'online' ? !!onlineAi && s.status.ai === 'claude.ai' : false);
export async function aiParse(text: string, purpose: Purpose): Promise<unknown> {
  if (state.mode === 'local') {
    const r = await fetch('/api/parse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, purpose }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error ?? `AI 没认出来（${r.status}）`);
    return j.out;
  }
  if (onlineAi) return onlineAi(aiCall(text, purpose));
  throw new Error('演示模式没有 AI，请传带表头的 Excel / CSV');
}
export const runJob = (key: string) => act({ type: 'runJob', key });

let toastId = 0;
export function toast(text: string, undo?: () => void) {
  const id = ++toastId;
  set({ toast: { id, text, undo } });
  setTimeout(() => { if (state.toast?.id === id) set({ toast: null }); }, 5000);
}
export const closeToast = () => set({ toast: null });
export const togglePrivacy = () => {
  const v = !state.privacy;
  try { localStorage.setItem(HIDE_KEY, v ? '1' : '0'); } catch { /* 无痕模式 */ }
  set({ privacy: v });
  toast(v ? '已隐藏金额、收益等敏感数字，再点一下眼睛就显示' : '敏感数字已显示');
};

/** 日志里每个岗位的颜色 */
export function colorOf(role: string, depts: Dept[] = state.depts) {
  if (role === 'CEO') return '#36c6ff';
  if (role === '你') return '#ff6a2c';
  if (role === '知识管家') return '#c08bff';
  return depts.find((d) => d.role === role)?.color ?? '#8592a8';
}

export const waitingCount = (s: State) => s.todos.filter((t) => t.status === 'wait').length;
export const ceoCount = (s: State) => s.todos.filter((t) => t.status === 'ceo' || t.status === 'approved').length;
export const TODAY = weekAxis().today;
export const nowHm = () => hm();

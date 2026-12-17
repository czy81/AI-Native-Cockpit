// 在线版（claude.ai 外部链接）：数据存在这个页面的线上数据库里，手机电脑看到的是同一份；
// 点"让 AI 跑一轮"、同意或给 AI 留备注时，用打开页面的人自己的 Claude 账号让 AI 干活。
// 平台规定在线页面不能用定时器自动调用 Claude，所以 24 小时自动排班只在本机版里有。
//
// 谁能看什么（数据库规则在发布时声明，见 crew.ts 开头）：
//  创始人（这个页面的所有者，以及分享时设成「编辑者」的人）：整个看板。
//  其他人：只有现场上报页。先注册（写个名字），创始人授权或店长拉进店后，才变成自己点位的上报表单。
import type { LLM, LlmCall, SubmitInput, World } from './engine/types';
import { makeWorld, WORLD_VERSION } from './engine/seed';
import * as A from './engine/agents';
import type { RunEnv } from './engine/agents';
import { jobsOf } from './engine/schedule';
import { refreshKb } from './engine/kb';
import { dateKey } from './engine/util';
import { applyLocal, getState, patchState, setOnlineAi, setStatus, setWorld, toast, worldOf } from './store';
import type { Backend, Me } from './store';
import {
  cleanGrants, cleanPerson, cleanPicks, cleanSent, deptsFromForm, effective, formOf, pendingOf, sentToSub, shortCode, SEATS, usedSeats,
} from './crew';
import type { CrewData, Grant, SentSub } from './crew';

type SampleFn = { json: (input: string, opts?: Record<string, unknown>) => Promise<unknown> };
type DocSnap = { id: string; exists: boolean; data(): Record<string, any> | undefined; metadata?: { fromCache?: boolean } };
type QuerySnap = { docs: DocSnap[]; metadata?: { fromCache?: boolean } };
type DocRef = {
  get(): Promise<DocSnap>;
  set(d: Record<string, unknown>): Promise<void>;
  delete(): Promise<void>;
  onSnapshot(next: (s: DocSnap) => void, err?: (e: unknown) => void): () => void;
  acquire(o: { holder: string; ttlMs?: number }): Promise<{ acquired: boolean }>;
};
type ColRef = { onSnapshot(next: (s: QuerySnap) => void, err?: (e: unknown) => void): () => void };
type Db = { doc(path: string): DocRef; collection(path: string): ColRef };
type ClaudeRT = { use(name: string): Promise<any> };
type UserNs = { id(): Promise<string | null>; canEdit(): Promise<boolean | null>; can(n: string): Promise<boolean | null> };

const DOC = 'cockpit/world';
const LOCK = 'cockpit/lock';
const FORM = 'pub/form';
const GRANTS = 'pub/grants';

const errText: Record<string, string> = {
  not_granted: '你没有允许这个页面使用 Claude',
  sampling_disabled: '这个账号现在不能使用 Claude',
  rate_limited: 'Claude 用量到上限了，过一会儿再试',
  session_expired: '登录过期了，请重新登录 claude.ai',
  invalid_json: 'Claude 返回的格式不对',
  refused: 'Claude 拒绝了这次请求',
  prompt_too_large: '要处理的内容太多了',
};

function sampleLLM(sample: SampleFn, onDenied: (why: string) => void): LLM {
  let denied = '';
  return {
    name: 'claude.ai',
    async call(c: LlmCall) {
      if (denied) throw new Error(denied);
      try {
        return await sample.json(`${c.prompt}\n\n只回复一个 JSON 对象，不要别的文字。它必须符合这个 JSON Schema：\n${JSON.stringify(c.schema)}`, {
          // 部门日报、知识卡是例行整理，用快速档；CEO 的决定用默认档
          modelTier: c.task === 'dept' || c.task === 'knowledge' ? 'quick' : 'default',
          cache: false,
        });
      } catch (e) {
        const code = (e as { code?: string })?.code ?? '';
        if (code === 'not_granted' || code === 'sampling_disabled') { denied = errText[code]; onDenied(denied); }
        throw new Error(errText[code] ?? ((e as { message?: string })?.message || 'Claude 暂时不可用'));
      }
    },
  };
}

/* ---------------- 人员：注册、授权、店长拉人（创始人和现场的人都订阅） ---------------- */
interface Ctx { db: Db; self: string; admin: boolean; crew: CrewData; sent: SentSub[] }
let ctx: Ctx | null = null;
const nowIso = () => new Date().toISOString();

function watchCrew(db: Db, onChange: () => void) {
  const crew: CrewData = { people: {}, grants: {}, leads: {} };
  const got = new Set<string>();
  const mark = (k: string, fromCache?: boolean) => { if (!fromCache) got.add(k); onChange(); };
  const quiet = () => { /* 连接问题由平台自己重试 */ };
  const stops = [
    db.collection('people').onSnapshot((s) => {
      crew.people = Object.fromEntries(s.docs.filter((d) => d.exists).map((d) => [d.id, cleanPerson(d.data())]));
      mark('people', s.metadata?.fromCache);
    }, quiet),
    db.doc(GRANTS).onSnapshot((s) => { crew.grants = cleanGrants(s.exists ? s.data() : {}); mark('grants', s.metadata?.fromCache); }, quiet),
    db.collection('leads').onSnapshot((s) => {
      crew.leads = Object.fromEntries(s.docs.filter((d) => d.exists).map((d) => [d.id, cleanPicks(d.data())]));
      mark('leads', s.metadata?.fromCache);
    }, quiet),
  ];
  return { crew, ready: () => got.size === 3, stop: () => stops.forEach((f) => f()) };
}

/** 一个人在界面上的样子（和本机版的账号同一个形状，设置页、上报页直接复用） */
function meOf(c: CrewData, id: string): Me {
  const e = effective(c, id);
  const p = c.people[id];
  return {
    id, name: p?.name || '（没写名字）', login: shortCode(id), wx: false, role: e?.role ?? 'staff',
    ...(e ? { dept: e.dept, item: e.item, seats: e.seats, off: e.off } : {}),
    ...(e?.by ? { by: e.by, byName: c.people[e.by]?.name || '店长' } : {}),
    ...(p?.at ? { last: p.at } : {}),
  };
}

let grantChain: Promise<unknown> = Promise.resolve();
function saveGrants(next: Record<string, Grant>) {
  const c = ctx!;
  c.crew.grants = next; // 先在本页生效，快照随后会带回同样的内容
  grantChain = grantChain.then(() => c.db.doc(GRANTS).set(JSON.parse(JSON.stringify({ g: next }))));
  return grantChain;
}
const savePicks = (lead: string, g: Record<string, unknown>) => ctx!.db.doc(`leads/${lead}`).set(JSON.parse(JSON.stringify({ g })));
const refused = (e: unknown) => ((e as { code?: string })?.code === 'invalid_argument' ? new Error('你在这个页面没有改动的权限') : e);

/** 设置页「现场的人」和店长的「我店里的人」：和本机版 /api/accounts 一样的用法 */
export async function onlineAccounts(b?: Record<string, unknown>): Promise<any> {
  const c = ctx;
  if (!c) throw new Error('还没连上在线数据库');
  const ids = [...new Set([...Object.keys(c.crew.people), ...Object.keys(c.crew.grants)])];
  if (!b) return { accounts: ids.map((id) => meOf(c.crew, id)) };
  const id = String(b.id ?? '');
  const crew = c.crew;
  try {
    if (c.admin) {
      const grants = structuredClone(crew.grants);
      if (b.do === 'grant') {
        const role = b.role === 'lead' ? 'lead' : 'staff';
        grants[id] = { role, dept: String(b.dept), item: String(b.item), at: nowIso(), ...(role === 'lead' ? { seats: crew.grants[id]?.seats ?? SEATS } : {}) };
        await saveGrants(grants);
      } else if (b.do === 'seats') {
        if (!grants[id]) throw new Error('这个人不是你授权的店长');
        grants[id].seats = Math.max(0, Math.min(50, Number(b.n) || 0));
        await saveGrants(grants);
      } else if (b.do === 'off') {
        const e = effective(crew, id);
        if (grants[id]) { grants[id] = { ...grants[id], off: !!b.off }; if (!b.off) delete grants[id].off; await saveGrants(grants); }
        else if (e?.by) { const g = structuredClone(crew.leads[e.by] ?? {}); if (g[id]) { g[id].off = !!b.off; if (!b.off) delete g[id].off; await savePicks(e.by, g); } }
      } else if (b.do === 'remove') {
        // 删人：授权、注册、上报都删掉；删的是店长，他拉的人一起删
        const gone = [id, ...(crew.grants[id]?.role === 'lead' ? Object.keys(crew.leads[id] ?? {}).filter((x) => !crew.grants[x]) : [])];
        for (const x of gone) delete grants[x];
        await saveGrants(grants);
        for (const [lead, picks] of Object.entries(crew.leads)) {
          if (gone.includes(lead)) continue;
          if (gone.some((x) => picks[x])) { const g = structuredClone(picks); gone.forEach((x) => delete g[x]); await savePicks(lead, g); }
        }
        for (const x of gone) {
          await c.db.doc(`people/${x}`).delete();
          await c.db.doc(`subs/${x}`).delete();
          await c.db.doc(`leads/${x}`).delete();
        }
      } else throw new Error('没有这个操作');
      return {};
    }
    // 店长：只能动自己店里的人
    const mine = effective(crew, c.self);
    if (!mine || mine.role !== 'lead' || mine.off) throw new Error('只有店长能拉人');
    const g = structuredClone(crew.leads[c.self] ?? {});
    if (b.do === 'take') {
      if (!crew.people[id] || effective(crew, id)) throw new Error('这个人已经有点位了');
      if (usedSeats(crew, c.self) >= mine.seats) throw new Error(`名额满了（${mine.seats} 个），还要加人找创始人`);
      g[id] = { at: nowIso() };
    } else if (b.do === 'off') {
      if (!g[id]) throw new Error('这个人不是你拉的');
      if (b.off) g[id].off = true; else delete g[id].off;
    } else if (b.do === 'remove') {
      delete g[id];
    } else throw new Error('没有这个操作');
    await savePicks(c.self, g);
    return {};
  } catch (e) {
    throw refused(e);
  }
}

/** 现场的人自己注册：写个名字就行（身份就是现在登录的 claude.ai 账号） */
export async function onlineRegister(name: string) {
  const c = ctx;
  if (!c) throw new Error('还没连上在线数据库');
  const n = name.trim().slice(0, 20);
  if (!n) throw new Error('写一下名字');
  try { await c.db.doc(`people/${c.self}`).set({ name: n, at: c.crew.people[c.self]?.at || nowIso() }); }
  catch (e) { throw refused(e); }
}

/* ---------------- 入口 ---------------- */
export async function startOnline(): Promise<Backend | null> {
  const claude = (window as unknown as { claude: ClaudeRT }).claude;
  const db = (await claude.use('db')) as Db | null;
  if (!db) return null;
  const [sample, user] = (await Promise.all([claude.use('sample'), claude.use('user')])) as [SampleFn | null, UserNs | null];
  const canWrite = user ? (await user.can('data.write').catch(() => null)) !== false : true;
  const self = user ? await user.id().catch(() => null) : null;
  // 编辑者及以上＝创始人那一边，看整个看板；平台没告诉（null）就按创始人处理，读不到的数据库规则会挡住
  const admin = user ? (await user.canEdit().catch(() => null)) !== false : true;
  if (!admin && self) return startCrewOnly(db, self, canWrite);
  return startFounder(db, sample, self, canWrite);
}

/* ---------------- 现场的人：只有上报页 ---------------- */
async function startCrewOnly(db: Db, self: string, canWrite: boolean): Promise<Backend> {
  setStatus({ ai: 'sim', reason: '现场上报', busy: null, canWrite });
  let formDepts = getState().depts;
  let formName = '';
  let formSeen = false;
  const c: Ctx = { db, self, admin: false, crew: { people: {}, grants: {}, leads: {} }, sent: [] };
  ctx = c;
  patchState({ crew: { ...c.crew, self, admin: false }, booting: true }); // 先占住：在人员数据到之前不显示看板
  let sentSeen = false;
  const push = () => {
    if (!w?.ready() || !formSeen || !sentSeen) return;
    const me = meOf(c.crew, self);
    const spot = (d: string, i: string) => formDepts.find((x) => x.id === d)?.items.find((x) => x.id === i)?.name ?? '';
    patchState({
      me: c.crew.people[self] || effective(c.crew, self) ? me : null,
      crew: { ...structuredClone(c.crew), self, admin: false },
      depts: formDepts,
      subs: c.sent.map((x) => sentToSub(x, me.name, spot(x.dept, x.item))),
      company: { ...getState().company, ...(formName ? { name: formName } : {}) },
      booting: false,
    });
  };
  let w: ReturnType<typeof watchCrew> | null = null;
  w = watchCrew(db, () => { if (w) { c.crew = w.crew; push(); } });
  const quiet = () => { /* 平台自己重试 */ };
  const stopForm = db.doc(FORM).onSnapshot((s) => {
    const d = s.exists ? s.data() : undefined;
    formDepts = deptsFromForm(d);
    formName = typeof d?.name === 'string' ? d.name.slice(0, 40) : '';
    formSeen = true; push();
  }, quiet);
  const stopSent = db.doc(`subs/${self}`).onSnapshot((s) => { c.sent = cleanSent(s.exists ? s.data() : {}); sentSeen = true; push(); }, quiet);
  // 网络慢：10 秒还没拿全也先把页面放出来
  const slow = setTimeout(() => { formSeen = sentSeen = true; if (!w?.ready()) toast('在线数据库连得有点慢，显示的可能不是最新的'); patchState({ booting: false }); push(); }, 10_000);

  let chain: Promise<unknown> = Promise.resolve();
  return {
    async act(a) {
      if (a.type !== 'submit') { toast('只有创始人能做这个'); return false; }
      const e = effective(c.crew, self);
      if (!e || e.off || e.dept !== a.sub.dept || e.item !== a.sub.item) { toast('你还没有这个点位的上报权限'); return false; }
      const sub: SubmitInput = a.sub;
      const entry: SentSub = {
        key: `${shortCode(self)}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        at: nowIso(), day: sub.day || dateKey(), dept: sub.dept, item: sub.item, nums: sub.nums, text: sub.text, ...(sub.ask ? { ask: sub.ask } : {}),
        ...(sub.texts ? { texts: sub.texts } : {}), ...(sub.lines ? { lines: sub.lines } : {}),
      };
      const list = [...c.sent, entry].slice(-40);
      try {
        chain = chain.then(() => db.doc(`subs/${self}`).set(JSON.parse(JSON.stringify({ list }))));
        await chain;
        c.sent = list; push();
        return true;
      } catch (err) {
        chain = Promise.resolve();
        if ((err as { code?: string })?.code === 'invalid_argument') { setStatus({ canWrite: false }); toast('你在这个页面只有查看权限，发不出去'); }
        else toast('没发出去，再试一次');
        return false;
      }
    },
    stop() { clearTimeout(slow); w?.stop(); stopForm(); stopSent(); ctx = null; },
  };
}

/* ---------------- 创始人：整个看板 ---------------- */
async function startFounder(db: Db, sample: SampleFn | null, self: string | null, canWrite: boolean): Promise<Backend> {
  const me = Math.random().toString(36).slice(2);
  const ref = db.doc(DOC);
  const llm = sample ? sampleLLM(sample, (why) => setStatus({ ai: 'sim', reason: why })) : null;
  setOnlineAi(llm ? (c) => llm.call(c) : null);
  setStatus({ ai: llm ? 'claude.ai' : 'sim', reason: llm ? '' : '这个页面现在不能使用 Claude', busy: null, canWrite });

  let live: World = structuredClone(worldOf(getState()));
  let running = false;
  let remoteDuringRun: World | null = null;
  let seen: string[] = []; // 已经收进看板的现场上报（按 key），防止重复收

  // 给现场的人看的部门和点位：配置变了才写
  let formSaved = '';
  let formBusy: Promise<unknown> = Promise.resolve();
  const syncForm = () => {
    if (!canWrite) return;
    const body = { name: live.company.name, depts: formOf(live.depts) };
    const j = JSON.stringify(body);
    if (j === formSaved) return;
    formSaved = j;
    formBusy = formBusy.then(() => db.doc(FORM).set(JSON.parse(j))).catch(() => { formSaved = ''; });
  };

  let chain: Promise<void> = Promise.resolve();
  const write = () => {
    const body = JSON.parse(JSON.stringify({ world: live, writer: me, at: new Date().toISOString(), seen: seen.slice(-1000) }));
    chain = chain.then(() => ref.set(body)).catch((e) => {
      const code = (e as { code?: string })?.code;
      if (code === 'invalid_argument') { setStatus({ canWrite: false }); toast('你在这个页面只有查看权限，改动没有保存'); }
      else if (code === 'quota_exceeded') toast('在线存储满了，改动没有保存');
    });
    syncForm();
    return chain;
  };
  const commit = () => { setWorld(structuredClone(live)); return write(); };

  // 第一次打开：线上没有数据就用初始数据建一份
  const first = await ref.get().catch(() => null);
  const firstData = first?.exists ? first.data() : undefined;
  const saved = firstData?.world as World | undefined;
  if (Array.isArray(firstData?.seen)) seen = (firstData!.seen as unknown[]).map(String);
  if (saved?.v === WORLD_VERSION) { live = saved; refreshKb(live); setWorld(structuredClone(live)); }
  else if (canWrite) { live = makeWorld(); await commit(); }
  db.doc(FORM).get().then((s) => { if (s.exists) formSaved = JSON.stringify(s.data()); syncForm(); }).catch(() => {});

  const unsub = ref.onSnapshot((s) => {
    const d = s.exists ? s.data() : undefined;
    if (!d || d.writer === me || (d.world as World | undefined)?.v !== WORLD_VERSION) return;
    if (Array.isArray(d.seen)) seen = [...new Set([...seen, ...(d.seen as unknown[]).map(String)])];
    if (running) { remoteDuringRun = d.world as World; return; }
    live = d.world as World;
    setWorld(structuredClone(live));
  }, () => { /* 连接问题由平台自己重试 */ });

  // 人员和授权 + 现场的人发来的上报
  const c: Ctx = { db, self: self ?? '', admin: true, crew: { people: {}, grants: {}, leads: {} }, sent: [] };
  ctx = c;
  let inbox: DocSnap[] = [];
  let inboxReady = false;
  const takeSubs = () => {
    // 授权信息没拿全之前不收，免得把有权限的人的上报当成没权限丢掉
    if (!w?.ready() || !inboxReady || !canWrite) return;
    const had = new Set(seen);
    let n = 0;
    let fresh = 0;
    for (const d of inbox) {
      const who = c.crew.people[d.id];
      const e = effective(c.crew, d.id);
      for (const x of cleanSent(d.data())) {
        if (had.has(x.key)) continue;
        had.add(x.key); seen.push(x.key); fresh++;
        if (!who || !e || e.off || e.dept !== x.dept || e.item !== x.item) continue; // 没权限的上报不进看板
        try { A.submit(live, { dept: x.dept, item: x.item, by: who.name || '现场', nums: x.nums, text: x.text, day: x.day, ...(x.ask ? { ask: x.ask } : {}), ...(x.texts ? { texts: x.texts } : {}), ...(x.lines ? { lines: x.lines } : {}) }, false, x.at); } catch { continue; } // 日期不对的不收
        n++;
      }
    }
    if (fresh) void commit(); // 没进看板的也要记下「看过了」，下次不再看
  };
  let w: ReturnType<typeof watchCrew> | null = null;
  w = watchCrew(db, () => {
    if (!w) return;
    c.crew = w.crew;
    patchState({ crew: { ...structuredClone(c.crew), self: c.self, admin: true } });
    takeSubs();
  });
  const stopInbox = db.collection('subs').onSnapshot((s) => {
    inbox = s.docs.filter((d) => d.exists);
    if (!s.metadata?.fromCache) inboxReady = true;
    takeSubs();
  }, () => { /* 平台自己重试 */ });

  const env = (): RunEnv => ({ llm: llm!, collect: { canFetch: false } });
  async function run(label: string, fn: () => Promise<unknown>) {
    if (!llm) { toast('这个页面现在不能使用 Claude'); return; }
    if (running) { toast('AI 正在干活，等这一轮结束'); return; }
    const lock = await db.doc(LOCK).acquire({ holder: me, ttlMs: 600_000 }).catch(() => ({ acquired: true }));
    if (!lock.acquired) { toast('另一台设备正在让 AI 干活，稍后再试'); return; }
    running = true; setStatus({ busy: label });
    try { await fn(); } finally {
      running = false; setStatus({ busy: null });
      // 跑的过程中别的设备拍过板：把那边的拍板和备注合进来
      const r = remoteDuringRun as World | null;
      if (r) {
        for (const t of r.todos) {
          const mine = live.todos.find((x) => x.id === t.id);
          if (mine && mine.status === 'wait' && t.status !== 'wait') Object.assign(mine, { status: t.status, owner: t.owner });
          if (mine && t.notes.length > mine.notes.length) mine.notes = t.notes;
        }
        remoteDuringRun = null;
      }
      await commit();
    }
  }

  return {
    async act(a) {
      if (a.type === 'runRound') { await run('全员跑一轮', () => A.runRound(live, env(), () => { commit(); }, true)); return true; }
      if (a.type === 'runJob') {
        const j = jobsOf(live).find((x) => x.key === a.key);
        if (!j) return false;
        if (j.kind === 'snapshot') { await A.runJob(live, j, env()); await commit(); return true; }
        await run(`${j.role}·${j.task}`, () => A.runJob(live, j, env()));
        return true;
      }
      applyLocal(live, a);
      await commit();
      if (llm && (a.type === 'approve' || (a.type === 'note' && a.to === 'AI'))) await run('CEO·安排执行', () => A.runFollowUps(live, env()));
      return true;
    },
    stop() { unsub(); w?.stop(); stopInbox(); ctx = null; },
  };
}

// 知识库：知识卡、知识提案、状态快照。「运营 · 知识库」卡片上的数都从这里按真实数据算，不写死。
import type { Item, Knowledge, Snap, Todo, World } from './types.ts';
import { clip, dateKey, hm, md, pad, weekAxis } from './util.ts';
import { nextSlot, SNAPSHOT_TIMES } from './schedule.ts';

export const KB_MAX = 60; // 知识库最多留多少张卡（超出删最老的）
const DAY = 86400_000;

export const opsOf = (w: World) => w.depts.find((d) => d.special === 'knowledge');
export const isToday = (iso?: string, now = new Date()) => !!iso && new Date(iso).toDateString() === now.toDateString();

/** 「今天 22:30」「昨天 23:30」「12/03 22:30」 */
export function whenText(iso?: string) {
  if (!iso) return '还没跑过';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const day = isToday(iso) ? '今天' : isToday(iso, new Date(Date.now() - DAY)) ? '昨天' : `${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
  return `${day} ${hm(d)}`;
}

/** 14 天坐标上，每天有几件 */
function perDay(isos: (string | undefined)[]) {
  const { days, today } = weekAxis();
  const keys = isos.filter((x): x is string => !!x).map((x) => dateKey(new Date(x)));
  return days.map((d, i) => (i > today ? 0 : keys.filter((k) => k === d.key).length));
}

export const proposals = (w: World) => w.todos.filter((t) => t.kind === 'proposal');

/* ---------------- 知识提案 ---------------- */
/** 知识管家提一份提案：变成一条等创始人拍板的待办。同名的还在等批就不重复提。返回编号，没提返回 null */
export function addProposal(w: World, p: { title: string; body: string; why: string }, code: string): Todo | null {
  const title = clip(p.title.trim(), 24);
  const body = clip(p.body.trim(), 160);
  if (!title || !body) return null;
  if (proposals(w).some((t) => t.status === 'wait' && t.prop?.title === title)) return null;
  if (w.knowledge.some((k) => k.title === title)) return null;
  const ops = opsOf(w);
  w.seq++;
  const t: Todo = {
    id: `t${w.seq}`, code, pri: 'P2', title: clip(`知识提案：${title}`, 70), dept: ops?.id ?? 'ops', status: 'wait', owner: '等你拍板',
    due: md(3), dueKind: '到期', kind: 'proposal', prop: { title, body }, at: new Date().toISOString(),
    notes: [{ by: '知识管家', to: '相关人员', text: `同意后写进知识库，所有 Agent 以后照这条做：\n${body}${p.why.trim() ? `\n为什么：${clip(p.why.trim(), 100)}` : ''}`, t: hm(), handled: true }],
  };
  w.todos.unshift(t);
  return t;
}

/** 批了提案：同意＝这条规则写进知识库；驳回＝只归档 */
export function decideProposal(w: World, t: Todo, ok: boolean) {
  t.status = ok ? 'done' : 'rejected';
  t.actAt = new Date().toISOString();
  t.owner = ok ? '已通过 · 写进知识库了' : '已驳回 · 不写进知识库';
  if (ok && t.prop) addCards(w, [{ title: t.prop.title, body: t.prop.body, from: t.code }]);
}

export function addCards(w: World, list: Omit<Knowledge, 'id' | 'at'>[]) {
  for (const e of list) { w.seq++; w.knowledge.push({ id: `k${w.seq}`, at: new Date().toISOString(), ...e }); }
  if (w.knowledge.length > KB_MAX) w.knowledge.splice(0, w.knowledge.length - KB_MAX);
}

/* ---------------- 状态快照 ---------------- */
/** 部门有没有在 26 小时内交过日报（排了班的才算） */
const staleDepts = (w: World, now = Date.now()) => w.depts
  .filter((d) => d.special !== 'knowledge' && d.times.length && (!d.report || now - Date.parse(d.report.at) > 26 * 3600_000))
  .map((d) => d.role);

/** 给全公司拍一张快照，第二天 CEO 巡视拿它当基线 */
export function takeSnap(w: World): Snap {
  const t0 = Date.now();
  const watched = w.depts.filter((d) => d.special !== 'knowledge' && d.times.length);
  const stale = staleDepts(w, t0);
  const prev = w.snap?.days ?? [];
  const today = dateKey();
  const snap: Snap = {
    at: new Date().toISOString(),
    ms: 0,
    wait: w.todos.filter((t) => t.status === 'wait').length,
    doing: w.todos.filter((t) => t.status === 'ceo' || t.status === 'approved').length,
    open: w.issues.filter((i) => i.status === 'open').length,
    depts: w.depts.filter((d) => d.special !== 'knowledge').map((d) => ({ id: d.id, role: d.role, big: d.big })),
    total: watched.length,
    stale,
    days: [...prev.filter((x) => x !== today), today].slice(-14),
  };
  snap.ms = Date.now() - t0;
  w.snap = snap;
  return snap;
}

/** 现在和最近一次快照比，变了什么。没有快照返回 null */
export function snapDiff(w: World): string | null {
  const s = w.snap;
  if (!s) return null;
  const n = (a: number, b: number) => (a === b ? '没变' : `${a > b ? '+' : '−'}${Math.abs(a - b)}`);
  const wait = w.todos.filter((t) => t.status === 'wait').length;
  const doing = w.todos.filter((t) => t.status === 'ceo' || t.status === 'approved').length;
  const open = w.issues.filter((i) => i.status === 'open').length;
  const moved = s.depts.map((x) => {
    const d = w.depts.find((y) => y.id === x.id);
    return d && d.big !== x.big ? `${x.role} ${x.big}→${d.big}` : '';
  }).filter(Boolean);
  const stale = staleDepts(w);
  return `比${whenText(s.at)} 的快照：等拍板 ${s.wait}→${wait}（${n(wait, s.wait)}），CEO 在做 ${s.doing}→${doing}，没处理的问题 ${s.open}→${open}`
    + `${moved.length ? `；${clip(moved.join('，'), 80)}` : '；各部门大数字没变'}`
    + `${stale.length ? `；超过一天没交日报：${stale.join('、')}` : ''}`;
}

/* ---------------- 卡片上的统计 ---------------- */
/** 按真实数据重算「运营 · 知识库」卡片和三个子项上的数。读到数据、每次跑任务、拍板提案后都调一次 */
export function refreshKb(w: World) {
  const ops = opsOf(w);
  if (!ops) return;
  const now = Date.now();
  const cards = w.knowledge;
  const at = ops.times[0] ?? '22:30';
  const lastRun = w.runs[`dept.${ops.id}`];
  // 上次沉淀入库的（提案通过的卡另算）
  const fresh = lastRun ? cards.filter((k) => !k.from && Date.parse(k.at) >= Date.parse(lastRun)) : [];
  const added = fresh.length;
  const week = cards.filter((k) => now - Date.parse(k.at) < 7 * DAY).length;
  const fromProp = cards.filter((k) => k.from).length;

  const ps = proposals(w);
  const waitP = ps.filter((t) => t.status === 'wait');
  const month = dateKey().slice(0, 7);
  const thisMonth = (t: Todo) => !!t.actAt && dateKey(new Date(t.actAt)).slice(0, 7) === month;
  const passed = ps.filter((t) => t.status === 'done' && thisMonth(t)).length;
  const rejected = ps.filter((t) => t.status === 'rejected' && thisMonth(t)).length;
  const took = ps.filter((t) => t.at && t.actAt).map((t) => (Date.parse(t.actAt!) - Date.parse(t.at!)) / DAY);
  const avg = took.length ? `${(took.reduce((a, b) => a + b, 0) / took.length).toFixed(1)} 天` : '—';
  const newest = waitP[0]?.prop?.title;

  const s = w.snap;
  const snapAt = SNAPSHOT_TIMES[0];

  const kb1: Partial<Item> = {
    name: '知识沉淀', sub: `每晚 ${at} · 入库`, value: `+${added}`, delta: '条',
    series: perDay(cards.map((k) => k.at)),
    metrics: [['上次', whenText(lastRun)], ['新增', `${added} 条`], ['7 天新增', `${week} 条`], ['总条目', `${cards.length} / ${KB_MAX}`]],
    note: lastRun ? (added ? `上次入库 ${added} 条：${fresh.map((k) => k.title).join('、')}` : '上次没有需要入库的新东西。') : `还没跑过，每晚 ${at} 自动跑。`,
  };
  const kb2: Partial<Item> = {
    name: '知识提案', sub: '等你拍板 · 同意就写进知识库', value: String(waitP.length), delta: '份',
    series: perDay(ps.map((t) => t.at)),
    metrics: [['待审', `${waitP.length} 份`], ['本月通过', `${passed} 份`], ['本月驳回', `${rejected} 份`], ['平均多久批', avg]],
    note: newest ? `等你看：${newest}（在待办里点同意 / 驳回）` : '没有等你看的提案。知识管家每晚沉淀时，发现值得改的规则会提一份。',
  };
  const kb3: Partial<Item> = {
    name: '状态快照', sub: `每晚 ${snapAt}`, value: s ? hm(new Date(s.at)) : '—', delta: s ? (isToday(s.at) ? '今天跑完' : whenText(s.at).split(' ')[0] + '跑完') : '还没跑过',
    series: (() => { const { days, today } = weekAxis(); const set = new Set(s?.days ?? []); return days.map((d, i) => (i <= today && set.has(d.key) ? 1 : 0)); })(),
    metrics: s
      ? [['上次', whenText(s.at)], ['耗时', s.ms < 1000 ? '不到 1 秒' : `${(s.ms / 1000).toFixed(1)} 秒`], ['交了日报', `${s.total - s.stale.length}/${s.total} 个岗位`], ['异常', s.stale.length ? `${s.stale.length}（${clip(s.stale.join('、'), 20)}）` : '0']]
      : [['上次', '还没跑过'], ['耗时', '—'], ['交了日报', '—'], ['异常', '—']],
    note: s ? `${whenText(s.at)}：等拍板 ${s.wait} 件、CEO 在做 ${s.doing} 件、没处理的问题 ${s.open} 个。CEO 每次巡视都拿它比，看变了什么。` : `每晚 ${snapAt} 给全公司拍一张快照，第二天 CEO 巡视以它为基线。`,
  };
  const byId: Record<string, Partial<Item>> = { kb1, kb2, kb3 };
  ops.items = ops.items.map((it) => (byId[it.id] ? { ...it, ...byId[it.id] } : it));
  ops.last = whenText(lastRun);
  const nx = nextSlot(ops.times);
  ops.next = nx ? `${nx.tomorrow ? '明天 ' : ''}${nx.t}` : '—';
  ops.big = String(added);
  ops.up = `入库 ${added} 条`;
  ops.series = kb1.series!;
  ops.metrics = [['上次沉淀', whenText(lastRun).split(' ')[0], at], ['新增条目', String(added), `7 天 ${week} 条`], ['知识卡', String(cards.length), fromProp ? `其中提案通过 ${fromProp} 张` : '张'], ['待审提案', String(waitP.length), `本月通过 ${passed} 份`]];
  ops.note = `每晚 ${at} 把当天各部门的日报和你的拍板沉淀进知识库，值得改的规则提成「知识提案」等你拍板；各部门上岗和 CEO 巡视前都会读最近的知识卡。`;
}

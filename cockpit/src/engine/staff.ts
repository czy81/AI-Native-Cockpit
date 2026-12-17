// 现场上报：景区和购物店的负责人在手机上填当天的数据和情况，发布后驾驶舱立刻显示。
// 这个文件也会被 Node 直接运行（本机后台），所以只用 import type、相对路径带 .ts 后缀。
import type { CustomField, Dept, FieldDrop, FieldType, Item, Line, Submission, Template, World } from './types.ts';
import { applyCollected } from './connectors.ts';
import { dateKey, fmtNum, itemSeries } from './util.ts';

export type Unit = string;
/** 上报表单里的一项。main＝写进看板图表的主数字；lock＝不能删；calc＝系统自动算，不让人填；keep＝自动带上次填的数 */
export interface Field {
  key: string; label: string; unit: Unit; main?: boolean; hint?: string;
  type?: FieldType; lock?: boolean; keep?: boolean;
  calc?: (n: Record<string, number>) => number | null;
  section?: string; // 分两段的点位（별모래만）：属于哪一段
  custom?: CustomField; // 店长加的
  drop?: FieldDrop; // 在删：等批准 / 已删
}
/** 表单的种类：部门的页面类型，外加餐厅（餐厅不是单独的部门，是별모래만里的一段） */
export type FormKind = Template | 'restaurant';

const F = (key: string, label: string, unit: Unit, more: Partial<Field> = {}): Field => ({ key, label, unit, ...more });
const div = (a: number | undefined, b: number | undefined, k = 1) => (a != null && b ? Math.round((a / b) * k * 100) / 100 : null);
const add = (...xs: (number | undefined)[]) => (xs.some((x) => x != null) ? xs.reduce<number>((s, x) => s + (x ?? 0), 0) : null);

/** 每种点位要填哪些数（景区、餐厅、购物店按经营口径；网店、内容、通用保持原样） */
export const FIELDS: Record<FormKind, Field[]> = {
  scenic: [
    F('visitors', '入园人数', '人', { main: true, lock: true, hint: '按闸机计数' }),
    F('groupPeople', '其中团队游客', '人', { hint: '选填，散客＝入园 − 团队' }),
    F('ticket', '门票收入', '元'),
    F('extra', '二次消费', '元', { hint: '餐饮、索道、文创等' }),
    F('revenue', '营业额', '元', { calc: (n) => add(n.ticket, n.extra), hint: '门票 + 二次消费' }),
    F('perHead', '人均营业额', '元', { calc: (n) => div(add(n.ticket, n.extra) ?? undefined, n.visitors), hint: '营业额 ÷ 入园人数' }),
    F('score', '游客评分', '分', { hint: '0–5 分' }),
    F('bad', '差评条数', '条'),
    F('complaint', '投诉', '条'),
    F('weather', '天气和停开项目', '', { type: 'text', hint: '例：大风，海上项目停开' }),
  ],
  restaurant: [
    F('r_sales', '营业额', '元', { main: true, lock: true }),
    F('r_diners', '就餐人数', '人'),
    F('r_tables', '开台数', '桌'),
    F('r_cap', '桌位数', '桌', { keep: true, hint: '一共几张桌，不变就不用改，自动带上次的' }),
    F('r_per', '人均消费', '元', { calc: (n) => div(n.r_sales, n.r_diners), hint: '营业额 ÷ 就餐人数' }),
    F('r_turn', '翻台率', '次', { calc: (n) => div(n.r_tables, n.r_cap), hint: '开台数 ÷ 桌位数' }),
    F('r_takeN', '外卖单数', '单'),
    F('r_take', '外卖金额', '元'),
    F('r_lines', '菜品明细', '份', { type: 'lines', hint: '一行一个菜：菜名、份数、金额' }),
    F('r_waste', '食材损耗', '元'),
    F('r_score', '评分', '分', { hint: '0–5 分' }),
    F('r_bad', '差评条数', '条'),
  ],
  shop: [
    F('sales', '销售额', '元', { main: true, lock: true, hint: '不填就按货品明细自动加总' }),
    F('visits', '进店人数', '人'),
    F('orders', '成交单数', '单'),
    F('groups', '带团数', '个', { hint: '选填，旅行团进店几个团' }),
    F('lines', '货品明细', '件', { type: 'lines', hint: '一行一个货品：名称、销量、金额' }),
    F('perHead', '人均营业额', '元', { calc: (n) => div(n.sales, n.visits), hint: '销售额 ÷ 进店人数' }),
    F('perOrder', '客单价', '元', { calc: (n) => div(n.sales, n.orders), hint: '销售额 ÷ 成交单数' }),
    F('conv', '成交率', '%', { calc: (n) => div(n.orders, n.visits, 100), hint: '成交单数 ÷ 进店人数' }),
    F('refund', '退货笔数', '笔'),
    F('refundAmt', '退货金额', '元'),
  ],
  ecom: [
    F('sales', '今日销售额', '元', { main: true, lock: true }),
    F('orders', '今日订单数', '单'),
    F('visits', '今日访问', '次'),
  ],
  content: [
    F('fans', '粉丝数', '人', { main: true, lock: true, hint: '现在的总数，不是增量' }),
    F('views', '今日播放 / 阅读', '次'),
    F('posts', '今天发了几条', '条'),
  ],
  generic: [
    F('num', '今天的数', '', { main: true, lock: true }),
  ],
};
/** 明细项填了、对应的合计没填：合计＝明细金额加总 */
const SUM_TO: Record<string, string> = { lines: 'sales', r_lines: 'r_sales' };

/** 一个点位分几段：有板块（별모래만＝관광지 + 레스토랑）就按板块分，名字带「餐」「레스토랑」「식당」的是餐厅 */
export function sectionsOf(d: Dept | undefined, it: Item | undefined): { name: string | null; kind: FormKind }[] {
  const t = d?.template ?? 'generic';
  if (!it?.parts?.length) return [{ name: null, kind: t }];
  return it.parts.map((p) => ({ name: p.name, kind: /餐|레스토랑|식당/.test(p.name) ? 'restaurant' : t }));
}

/** 这个点位的全部上报项：默认项 + 店长加的。all＝连已删的也要（看历史用） */
export function formFields(d: Dept | undefined, it: Item | undefined, all = false): Field[] {
  const out: Field[] = [];
  const secs = sectionsOf(d, it);
  const secOf = (c: CustomField) => secs.find((x) => x.name === (c.section ?? null)) ?? secs[0];
  secs.forEach((sec, i) => {
    for (const f of FIELDS[sec.kind] ?? FIELDS.generic) out.push({ ...f, section: sec.name ?? undefined, main: i === 0 ? f.main : undefined });
    for (const c of it?.extra ?? []) if (secOf(c) === sec) out.push({ key: c.key, label: c.label, unit: c.unit, type: c.type, hint: c.hint, section: sec.name ?? undefined, custom: c });
  });
  return out
    .map((f) => (it?.drops?.[f.key] && !f.lock ? { ...f, drop: it.drops[f.key] } : f))
    .filter((f) => all || f.drop?.state !== 'off');
}
export const fieldsOf = (t: Template | undefined): Field[] => FIELDS[t ?? 'generic'] ?? FIELDS.generic;
export const mainField = (d: Dept | undefined, it?: Item): Field | undefined => formFields(d, it).find((f) => f.main);
/** 按 key 找一项（连已删的、上报时还在的都找得到）。没给点位就按部门类型的默认项找 */
export function fieldOf(d: Dept | undefined, it: Item | string | undefined, key: string): Field | undefined {
  const item = typeof it === 'string' ? d?.items.find((x) => x.id === it) : it;
  return formFields(d, item, true).find((f) => f.key === key) ?? Object.values(FIELDS).flat().find((f) => f.key === key);
}

/** 自动算的项（人均、客单价、成交率、翻台率）和明细合计：发上来的时候由系统算，不信手填的 */
export function withCalc(fields: Field[], nums: Record<string, number>, lines: Record<string, Line[]> = {}): Record<string, number> {
  const n = { ...nums };
  for (const [k, to] of Object.entries(SUM_TO)) {
    const ls = lines[k];
    if (ls?.length && n[to] == null && fields.some((f) => f.key === to)) n[to] = Math.round(ls.reduce((a, l) => a + l.amt, 0) * 100) / 100;
  }
  for (const f of fields) {
    if (!f.calc) continue;
    delete n[f.key];
    const v = f.calc(n);
    if (v != null && Number.isFinite(v)) n[f.key] = v;
  }
  return n;
}

/* ---------------- 加项、删项 ---------------- */
/** 刚加的项：10 分钟内、还没人填过，店长可以直接删 */
export const FRESH_MIN = 10;
export function freshField(w: World, it: Item, key: string, now = Date.now()): boolean {
  const c = it.extra?.find((x) => x.key === key);
  if (!c || now - Date.parse(c.at) > FRESH_MIN * 60_000) return false;
  return !(w.subs ?? []).some((s) => s.item === it.id && (s.nums[key] != null || s.texts?.[key] || s.lines?.[key]?.length));
}
/** 店长加一项能用的单位 */
export const UNITS = ['', '人', '元', '单', '件', '份', '桌', '个', '次', '条', '笔', '分', '%', '小时', '公斤'];
export const MAX_EXTRA = 30;
/** 一条明细最多收几行（기념품점这种上百件货品的店也够用） */
export const MAX_LINES = 500;

/* ---------------- 补报 ---------------- */
export const LATE_DAYS = 7;
/** 能选的上报日期：今天 + 前 7 天 */
export function dayChoices(now = new Date()): string[] {
  return Array.from({ length: LATE_DAYS + 1 }, (_, i) => { const d = new Date(now); d.setDate(d.getDate() - i); return dateKey(d); });
}

/** 一个上报数字怎么显示：钱按万元收，评分留一位小数，其余加单位 */
export function showNum(f: Field | undefined, n: number, withUnit = true): string {
  if (!Number.isFinite(n)) return '—';
  if (f?.unit === '元') return n >= 10000 ? `¥${(n / 10000).toFixed(1)}万` : `¥${Math.round(n).toLocaleString('en-US')}`;
  if (f?.unit === '分') return n.toFixed(1);
  if (f?.unit === '%') return `${n.toFixed(1)}%`;
  const s = Number.isInteger(n) ? n.toLocaleString('en-US') : n.toFixed(1);
  return withUnit && f?.unit ? `${s}${f.unit}` : s;
}

/** 这条上报念出来是什么样：「入园 2,184人，门票 ¥18.6万」 */
/** 已经批准删掉的项：以前填的数留在数据里，但看板和表单上不再显示 */
export function isOff(d: Dept | undefined, itemId: string, key: string): boolean {
  return d?.items.find((x) => x.id === itemId)?.drops?.[key]?.state === 'off';
}
/** 一条上报里还要显示的部分（去掉已删的项） */
export function shownOf(sub: Submission, d: Dept | undefined) {
  const keep = <T,>(o: Record<string, T> | undefined) => Object.entries(o ?? {}).filter(([k]) => !isOff(d, sub.item, k));
  return { nums: keep(sub.nums), texts: keep(sub.texts), lines: keep(sub.lines) };
}
export function subText(sub: Submission, d: Dept | undefined): string {
  const it = d?.items.find((x) => x.id === sub.item);
  const sh = shownOf(sub, d);
  const short = (f: Field | undefined, k: string) => (f?.label ?? k).replace(/^今日|^今天的/, '').replace(/人数$|条数$|单数$|笔数$/, (m) => m.slice(0, -2));
  const nums = sh.nums.map(([k, v]) => { const f = fieldOf(d, it, k); return `${short(f, k)} ${showNum(f, v)}`; });
  const texts = sh.texts.filter(([, v]) => v).map(([k, v]) => `${short(fieldOf(d, it, k), k)}：${v}`);
  const lines = sh.lines.filter(([, v]) => v.length).map(([k, v]) => `${short(fieldOf(d, it, k), k)} ${v.length} 样（${topLines(v, 3).map((l) => l.name).join('、')}）`);
  return [...nums, ...texts, ...lines].join('，');
}
/** 明细按金额排前几名 */
export const topLines = (ls: Line[], n = 5) => [...ls].sort((a, b) => b.amt - a.amt || b.qty - a.qty).slice(0, n);
/** 一条上报里的明细，按名字合并（同一个货品写了两行） */
export function mergeLines(subs: Submission[], key: string): Line[] {
  const m = new Map<string, Line>();
  for (const s of subs) for (const l of s.lines?.[key] ?? []) {
    const o = m.get(l.name) ?? { name: l.name, qty: 0, amt: 0 };
    m.set(l.name, { name: l.name, qty: o.qty + l.qty, amt: o.amt + l.amt });
  }
  return [...m.values()];
}

/** 卡片、大数字用的短格式：¥28.8万 / 2.21万 */
export function shortNum(n: number, unit = ''): string {
  if ((unit === '¥' || unit === '$') && Math.abs(n) >= 10000) return `${unit}${(n / 10000).toFixed(1)}万`;
  return fmtNum(n, unit);
}

/** 把主数字写进点位：今天这一天按上报的数走，之前的日子保持原样 */
export function applySubmitted(it: Item, num: number, day = dateKey()): Item {
  const base = day === dateKey() ? applyCollected({ ...it, manual: num }, num) : { ...it, points: { ...(it.points ?? {}), [day]: num } };
  if ((it.kind ?? 'flow') === 'level') return base;
  // 流量型（游客、销售额）：卡片上的「本周」＝本周已有的数 + 今天上报的数
  const week = itemSeries(base).slice(7).reduce((a, b) => a + b, 0);
  const unit = it.unit ?? '';
  if (day !== dateKey()) return { ...base, value: shortNum(week, unit) }; // 补报的是以前的日子：「今天」那行小字不动
  return { ...base, value: shortNum(week, unit), delta: `今天 ${shortNum(num, unit)}`, deltaTone: 'muted' };
}

/** 韩语指标名 → 表单字段名（长的在前） */
const KO_LABEL: [string, string][] = [['오늘 입장', '入园'], ['입장권', '门票'], ['평점', '评分'], ['오늘 식사', '就餐'], ['방문객 수', '进店人数'], ['방문', '访问'], ['팔로워', '粉丝'], ['구매', '成交']];

/** 点位卡片上「今日入园」「进店人数」这类小数，跟着上报一起更新（本周、累计的不动） */
export function mergeMetrics(it: { metrics: Item['metrics']; value: string }, nums: Record<string, number>, fields: Field[]): Item['metrics'] {
  // 示例数据的指标名是韩语：先换成表单里的中文字段名再比对
  const ko = (s: string) => KO_LABEL.find(([k]) => s.includes(k))?.[1] ?? s;
  const norm = (s: string) => ko(s).replace(/今日|今天的|当天/g, '').trim();
  // 第一条「本周…」就是这个点位的主指标，换成混合算出来的本周合计，别和卡片右上角对不上
  let weekDone = false;
  return it.metrics.map(([label, value, sub]) => {
    if (!weekDone && /^(本周|이번 주)/.test(label)) { weekDone = true; return [label, it.value, sub] as Item['metrics'][number]; }
    if (/本周|上周|累计|承载|客单|成交率|毛利|이번 주|지난주|누적|수용|객단가|전환율|총이익/.test(label)) return [label, value, sub] as Item['metrics'][number];
    const n = norm(label);
    if (n.length < 2) return [label, value, sub] as Item['metrics'][number];
    const f = fields.find((x) => { if (x.type === 'text' || x.type === 'lines') return false; const fn = norm(x.label); return fn === n || fn.includes(n) || n.includes(fn); });
    if (!f || nums[f.key] == null) return [label, value, sub] as Item['metrics'][number];
    return [label, showNum(f, nums[f.key], f.unit === '元' || f.unit === '分'), sub] as Item['metrics'][number];
  });
}

/** 有上报之后，部门卡上的大数字＝各点位本周合计（演示数据 + 上报混合） */
export function recalcBigFromSubs(d: Dept) {
  if (!d.items.some((i) => i.points && Object.keys(i.points).length)) return;
  if (d.items.some((i) => (i.kind ?? 'flow') === 'level')) return; // 粉丝这类是累计值，不做合计
  const tot = d.items.reduce((a, it) => a + itemSeries(it).slice(7).reduce((x, y) => x + y, 0), 0);
  d.big = shortNum(tot, d.items[0]?.unit ?? '');
}

/* ---------------- 查询（看板和员工页共用） ---------------- */
/** 已生效的上报（等批准、被驳回的补报不算） */
export const subsOf = (w: World): Submission[] => (w.subs ?? []).filter((s) => !s.state);
export const todaySubs = (w: World, deptId?: string): Submission[] => {
  const day = dateKey();
  return subsOf(w).filter((s) => s.day === day && (!deptId || s.dept === deptId));
};
/** 今天该报还没报的点位 */
export function missingSpots(w: World, deptId?: string): { dept: Dept; item: Item }[] {
  const done = new Set(todaySubs(w, deptId).map((s) => s.item));
  return w.depts
    .filter((d) => (!deptId ? d.template === 'scenic' || d.template === 'shop' : d.id === deptId))
    .flatMap((d) => d.items.filter((it) => !done.has(it.id)).map((it) => ({ dept: d, item: it })));
}
/** 上报页里的点位名（子项的副标题是会变的数，不能当名字） */
export const spotName = (it: Item) => it.name;

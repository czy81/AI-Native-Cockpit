// 在线版（claude.ai 外部链接）的人员和授权：谁注册了、创始人授权了谁、店长拉了谁。
// 身份用 claude.ai 账号（页面拿到的是一个不透明的 id），不设密码。
// 数据库里的位置：
//   people/<id>  本人注册时自己写：{ name, at }
//   pub/grants   创始人写：{ g: { <id>: Grant } }（店长、店员、名额、停用）
//   leads/<id>   店长自己写：{ g: { <id>: { at, off? } } }（店长拉进自己店里的人）
//   subs/<id>    本人的上报，只有本人和创始人读得到；创始人的页面收进看板
// 店长拉的人算不算数，由创始人的授权决定：店长被停用或删掉，他拉的人跟着失效；超出名额的不算。
import type { CustomField, Dept, FieldDrop, Goods, Item, Line, Submission } from './engine/types';

export interface Grant { role: 'lead' | 'staff'; dept: string; item: string; seats?: number; off?: boolean; at: string }
export interface LeadPick { at: string; off?: boolean }
export interface CrewData {
  people: Record<string, { name: string; at: string }>;
  grants: Record<string, Grant>;
  leads: Record<string, Record<string, LeadPick>>;
}
/** 一个人最终的身份：创始人直接授权的，或者店长拉进来的 */
export interface Eff { role: 'lead' | 'staff'; dept: string; item: string; seats: number; off: boolean; by?: string; at: string }

export const SEATS = 3;
const str = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : {});

/** 别人写进数据库的内容不可信：只留认得的字段 */
export function cleanPerson(v: unknown) { const o = obj(v); return { name: str(o.name, 20), at: str(o.at, 40) }; }
export function cleanGrants(v: unknown): Record<string, Grant> {
  const out: Record<string, Grant> = {};
  for (const [id, g0] of Object.entries(obj(obj(v).g))) {
    const g = obj(g0);
    if (g.role !== 'lead' && g.role !== 'staff') continue;
    out[id] = { role: g.role, dept: str(g.dept, 60), item: str(g.item, 60), at: str(g.at, 40), ...(typeof g.seats === 'number' ? { seats: Math.max(0, Math.min(50, Math.round(g.seats))) } : {}), ...(g.off ? { off: true } : {}) };
  }
  return out;
}
export function cleanPicks(v: unknown): Record<string, LeadPick> {
  const out: Record<string, LeadPick> = {};
  for (const [id, p0] of Object.entries(obj(obj(v).g))) { const p = obj(p0); out[id] = { at: str(p.at, 40), ...(p.off ? { off: true } : {}) }; }
  return out;
}

/** 店长拉的人里，按拉进来的先后，名额内的才算数 */
function countedPicks(c: CrewData, lead: string): string[] {
  const g = c.grants[lead];
  if (!g || g.role !== 'lead' || g.off) return [];
  return Object.entries(c.leads[lead] ?? {})
    .filter(([id, p]) => !p.off && id !== lead && !c.grants[id])
    .sort((a, b) => a[1].at.localeCompare(b[1].at))
    .slice(0, g.seats ?? SEATS)
    .map(([id]) => id);
}

export function effective(c: CrewData, id: string): Eff | null {
  const g = c.grants[id];
  if (g) return { role: g.role, dept: g.dept, item: g.item, seats: g.seats ?? SEATS, off: !!g.off, at: g.at };
  // 店长拉的：几个店长都拉了同一个人，算最早拉的那个
  let best: Eff | null = null;
  for (const lead of Object.keys(c.leads)) {
    const lg = c.grants[lead];
    if (!lg || lg.role !== 'lead') continue;
    const p = c.leads[lead][id];
    if (!p) continue;
    const counted = countedPicks(c, lead).includes(id);
    const e: Eff = { role: 'staff', dept: lg.dept, item: lg.item, seats: 0, off: !counted || !!lg.off || !!p.off, by: lead, at: p.at };
    if (!best || (best.off && !e.off) || (best.off === e.off && e.at < best.at)) best = e;
  }
  return best;
}

/** 店长现在用了几个名额 */
export const usedSeats = (c: CrewData, lead: string) => countedPicks(c, lead).length;

/** 注册了但还没人给开点位的人 */
export const pendingOf = (c: CrewData) => Object.keys(c.people).filter((id) => !effective(c, id));

/** 给人看的短编号：同名的时候靠它分清 */
export const shortCode = (id: string) => {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h.toString(36).toUpperCase().padStart(6, '0').slice(-6);
};

/** 给现场的人看的部门和点位（不含任何数字）：创始人的页面写到 pub/form */
export function formOf(depts: Dept[]) {
  return depts.map((d) => ({ id: d.id, name: d.name, role: d.role, color: d.color, icon: d.icon, template: d.template, items: d.items.map((i) => ({ id: i.id, name: i.name, ...(i.parts?.length ? { parts: i.parts.map((p) => p.name) } : {}), ...(i.extra?.length ? { extra: i.extra } : {}), ...(i.drops ? { drops: i.drops } : {}),
    // 货品清单：现场填销量时看得到还有几件、上次单价
    ...(i.goods?.length ? { goods: i.goods.filter((g) => !g.drop).map((g) => ({ name: g.name, stock: g.stock, ...(g.price != null ? { price: g.price } : {}) })) } : {}) })) }));
}
export function deptsFromForm(v: unknown): Dept[] {
  const list = Array.isArray(obj(v).depts) ? (obj(v).depts as unknown[]) : [];
  return list.map((d0) => {
    const d = obj(d0);
    const items: Item[] = (Array.isArray(d.items) ? d.items : []).map((i0: unknown) => {
      const i = obj(i0);
      const parts = Array.isArray(i.parts) ? (i.parts as unknown[]).map((p) => str(p, 20)).filter(Boolean).slice(0, 4) : [];
      const extra: CustomField[] = (Array.isArray(i.extra) ? (i.extra as unknown[]) : []).slice(0, 60).map((c0) => {
        const c = obj(c0);
        return { key: str(c.key, 20), label: str(c.label, 16), unit: str(c.unit, 4), type: c.type === 'text' || c.type === 'lines' ? c.type : 'num', by: str(c.by, 20), at: str(c.at, 40), ...(str(c.section, 20) ? { section: str(c.section, 20) } : {}), ...(str(c.hint, 40) ? { hint: str(c.hint, 40) } : {}) } as CustomField;
      }).filter((c) => /^c\d+$/.test(c.key) && c.label);
      const drops: Record<string, FieldDrop> = {};
      for (const [k, v0] of Object.entries(obj(i.drops))) { const v = obj(v0); if (v.state === 'wait' || v.state === 'off') drops[str(k, 20)] = { state: v.state, by: str(v.by, 20), at: str(v.at, 40) }; }
      const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);
      const goods: Goods[] = (Array.isArray(i.goods) ? (i.goods as unknown[]) : []).slice(0, 1000).map((g0) => {
        const g = obj(g0);
        return { name: str(g.name, 30), stock: num(g.stock) ?? null, ...(num(g.price) != null ? { price: num(g.price) } : {}), at: '', by: '' };
      }).filter((g) => g.name);
      return { id: str(i.id, 60), name: str(i.name, 60), sub: '', value: '', delta: '', series: [], metrics: [], note: '', connector: { type: 'manual' }, ...(goods.length ? { goods } : {}),
        ...(parts.length ? { parts: parts.map((name) => ({ name, metrics: [], series: [], note: '' })) } : {}), ...(extra.length ? { extra } : {}), ...(Object.keys(drops).length ? { drops } : {}) };
    });
    return {
      id: str(d.id, 60), name: str(d.name, 40), role: str(d.role, 20), color: /^#[0-9a-f]{3,8}$/i.test(String(d.color)) ? String(d.color) : '#8592a8',
      icon: str(d.icon, 20) as Dept['icon'], template: str(d.template, 20) as Dept['template'], items,
      big: '', bigLabel: '', last: '', next: '', down: '', up: '', series: [], metrics: [], note: '', duty: '', times: [],
    } as Dept;
  });
}

/** 自己发过的上报（subs/<id>），给本人看「我最近的上报」 */
export interface SentSub { key: string; at: string; day: string; dept: string; item: string; nums: Record<string, number>; text: string; ask?: { title: string; pri: 'P0' | 'P1' | 'P2' }; texts?: Record<string, string>; lines?: Record<string, Line[]> }
export function cleanSent(v: unknown): SentSub[] {
  const list = Array.isArray(obj(v).list) ? (obj(v).list as unknown[]) : [];
  return list.map((x0) => {
    const x = obj(x0);
    const nums: Record<string, number> = {};
    for (const [k, n] of Object.entries(obj(x.nums))) if (typeof n === 'number' && Number.isFinite(n)) nums[str(k, 30)] = n;
    const a = obj(x.ask);
    const ask = str(a.title, 200) ? { title: str(a.title, 200), pri: (['P0', 'P1', 'P2'].includes(a.pri) ? a.pri : 'P1') as 'P0' | 'P1' | 'P2' } : undefined;
    const texts: Record<string, string> = {};
    for (const [k, t] of Object.entries(obj(x.texts))) if (str(t, 200)) texts[str(k, 30)] = str(t, 200);
    const lines: Record<string, Line[]> = {};
    for (const [k, ls] of Object.entries(obj(x.lines))) if (Array.isArray(ls)) lines[str(k, 30)] = ls.slice(0, 500).map((l0) => { const l = obj(l0); const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0); return { name: str(l.name, 30), qty: n(l.qty), amt: n(l.amt) }; }).filter((l) => l.name);
    return { key: str(x.key, 60), at: str(x.at, 40), day: str(x.day, 10), dept: str(x.dept, 60), item: str(x.item, 60), nums, text: str(x.text, 400), ...(ask ? { ask } : {}),
      ...(Object.keys(texts).length ? { texts } : {}), ...(Object.keys(lines).length ? { lines } : {}) };
  }).filter((x) => x.key);
}
export const sentToSub = (x: SentSub, by: string, spot: string): Submission => ({ id: x.key, at: x.at, day: x.day, dept: x.dept, item: x.item, spot, by, nums: x.nums, text: x.text, ...(x.ask ? { ask: x.ask } : {}), ...(x.texts ? { texts: x.texts } : {}), ...(x.lines ? { lines: x.lines } : {}) });

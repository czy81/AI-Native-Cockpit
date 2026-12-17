// 购物店的货品清单和库存：清单 / 进货单 / 盘点表导入，每天上报卖了几件自动减，低于提醒线报给 CEO。
// 这个文件也会被 Node 直接运行（本机后台），所以只用 import type、相对路径带 .ts 后缀。
import type { Dept, FileRec, Goods, Item, StockMove, StockReq, Submission, Todo, World } from './types.ts';
import { log, nextCode } from './agents.ts';
import { sectionsOf } from './staff.ts';
import { clip, dateKey, hm, md } from './util.ts';

/** 库存跟着哪一项明细走：购物店的「货品明细」 */
export const GOODS_KEY = 'lines';
/** 一个店最多记几件货品 */
export const MAX_GOODS = 1000;
/** 盘点差多少要原始创始人批：一件差 20% 以上（且至少差 2 件），或整张表合计差 20% 以上 */
export const COUNT_RATE = 0.2;
export const COUNT_MIN = 2;
/** 多少天没卖算「卖得慢」 */
export const SLOW_DAYS = 7;

const iso = () => new Date().toISOString();
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown): number | undefined => { if (v === null || v === undefined || v === '') return undefined; const n = Number(v); return Number.isFinite(n) ? r2(n) : undefined; };

/** 这个点位有没有库存（有购物店那一段才有） */
export const hasStock = (d: Dept | undefined, it: Item | undefined) => !!it && sectionsOf(d, it).some((s) => s.kind === 'shop');
const NO_GOODS: Goods[] = [];
export const goodsOf = (it: Item | undefined): Goods[] => it?.goods ?? NO_GOODS;

/** 导入的一行：清单 / 盘点用 stock，进货用 qty */
export interface GoodsRow { name: string; stock?: number | null; qty?: number; price?: number; low?: number; }
export type ImportMode = 'list' | 'in' | 'count';
export const MODE_NAME: Record<ImportMode, string> = { list: '货品清单', in: '进货单', count: '盘点表' };
export interface GoodsImport { dept: string; item: string; mode: ImportMode; rows: GoodsRow[]; file?: FileRec; }
export interface ImportResult { added: number; changed: number; wait: number; todo?: string; }

function find(w: World, p: { dept: string; item: string }) {
  const d = w.depts.find((x) => x.id === p.dept);
  const it = d?.items.find((x) => x.id === p.item);
  if (!d || !it) throw new Error('找不到这个点位');
  if (!hasStock(d, it)) throw new Error('这个点位不是购物店，没有库存');
  return { d, it };
}
function put(d: Dept, id: string, f: (it: Item) => Item) { d.items = d.items.map((x) => (x.id === id ? f(x) : x)); }
const pushMoves = (it: Item, ms: StockMove[]) => [...(it.moves ?? []), ...ms].slice(-500);
const pushFile = (it: Item, f?: FileRec) => (f && !it.files?.some((x) => x.id === f.id) ? [...(it.files ?? []), cleanFile(f)].slice(-100) : it.files);
function cleanFile(f: FileRec): FileRec {
  return { id: clip(String(f.id ?? ''), 40), name: clip(String(f.name ?? '文件'), 80), size: Number(f.size) || 0, at: f.at || iso(), by: clip(String(f.by ?? ''), 20), use: clip(String(f.use ?? ''), 10), kept: !!f.kept };
}
function cleanRows(rows: unknown): GoodsRow[] {
  if (!Array.isArray(rows)) return [];
  const m = new Map<string, GoodsRow>();
  for (const x of rows.slice(0, MAX_GOODS)) {
    const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    const name = clip(String(o.name ?? '').trim(), 30);
    if (!name) continue;
    const stock = num(o.stock), qty = num(o.qty), price = num(o.price), low = num(o.low);
    const prev = m.get(name);
    // 同一件写了两行：进货数量加起来，其余以后面的为准
    m.set(name, { name, ...(stock != null ? { stock: Math.max(0, stock) } : {}), ...(qty != null || prev?.qty != null ? { qty: Math.max(0, (prev?.qty ?? 0) + (qty ?? 0)) } : {}),
      ...(price != null ? { price: Math.max(0, price) } : prev?.price != null ? { price: prev.price } : {}), ...(low != null ? { low: Math.max(0, low) } : prev?.low != null ? { low: prev.low } : {}) });
  }
  return [...m.values()];
}

/** 上传的清单 / 进货单 / 盘点表确认导入。direct＝原始创始人：盘点差得多也直接改 */
export function importGoods(w: World, p: GoodsImport, by: string, direct = false): ImportResult {
  const { d, it } = find(w, p);
  const mode: ImportMode = p.mode === 'in' || p.mode === 'count' ? p.mode : 'list';
  const rows = cleanRows(p.rows);
  if (!rows.length) throw new Error('没有认出货品');
  const who = clip(by, 20);
  const now = iso();
  const goods = [...goodsOf(it)];
  const moves: StockMove[] = [];
  const file = p.file ? cleanFile({ ...p.file, use: MODE_NAME[mode], by: who }) : undefined;
  const counts: { name: string; from: number | null; to: number }[] = [];
  let added = 0;
  const touched = new Set<string>();
  for (const r of rows) {
    let g = goods.find((x) => x.name === r.name);
    if (!g) {
      if (goods.length >= MAX_GOODS) throw new Error(`一个店最多记 ${MAX_GOODS} 件货品`);
      const stock = mode === 'in' ? r.qty ?? null : r.stock ?? null;
      g = { name: r.name, stock, at: now, by: who, ...(r.price != null ? { price: r.price } : {}), ...(r.low != null ? { low: r.low } : {}) };
      goods.push(g);
      moves.push({ at: now, kind: 'new', name: r.name, qty: stock ?? 0, to: stock, by: who, ...(file ? { file: file.id } : {}) });
      added++;
      continue;
    }
    const i = goods.indexOf(g);
    const next: Goods = { ...g, ...(r.price != null ? { price: r.price } : {}), ...(r.low != null ? { low: r.low } : {}) };
    if (mode === 'in' && r.qty) {
      next.stock = r2((g.stock ?? 0) + r.qty);
      moves.push({ at: now, kind: 'in', name: r.name, qty: r.qty, to: next.stock, by: who, ...(file ? { file: file.id } : {}) });
    }
    if (mode !== 'in' && r.stock != null && r.stock !== g.stock) counts.push({ name: r.name, from: g.stock, to: r.stock });
    if (next.price !== g.price || next.low !== g.low || next.stock !== g.stock) touched.add(r.name);
    goods[i] = next;
  }

  // 盘点：差得不多的直接改；一件差得多的要原始创始人批；一件件都差一点、加起来差得多（整张表差 20% 以上），整张都要批
  const big = (c: { from: number | null; to: number }) => c.from != null && Math.abs(c.to - c.from) >= COUNT_MIN && Math.abs(c.to - c.from) > COUNT_RATE * Math.max(c.from, 1);
  const base = rows.reduce((a, r) => a + (r.stock != null ? Math.max(0, goods.find((x) => x.name === r.name)?.stock ?? 0) : 0), 0);
  const smallDiff = counts.filter((c) => c.from != null && !big(c)).reduce((a, c) => a + Math.abs(c.to - (c.from ?? 0)), 0);
  const wholeBig = !direct && smallDiff >= COUNT_MIN && smallDiff > COUNT_RATE * Math.max(base, 1);
  const waitRows = direct ? [] : counts.filter((c) => c.from != null && (wholeBig || big(c)));
  const sumDiff = waitRows.reduce((a, c) => a + Math.abs(c.to - (c.from ?? 0)), 0);
  for (const c of counts) {
    if (waitRows.includes(c)) continue;
    const i = goods.findIndex((x) => x.name === c.name);
    goods[i] = { ...goods[i], stock: c.to };
    moves.push({ at: now, kind: 'count', name: c.name, qty: r2(c.to - (c.from ?? 0)), to: c.to, by: who, ...(file ? { file: file.id } : {}) });
    touched.add(c.name);
  }
  let todo: Todo | undefined;
  let req: StockReq | undefined;
  if (waitRows.length) {
    w.seq++;
    req = { id: `k${w.seq}`, todo: '', kind: 'count', rows: waitRows, by: who, at: now, ...(file ? { file: file.id } : {}) };
    todo = stockTodo(w, d, it, req, `${it.name} 盘点差得多的 ${waitRows.length} 件要改库存`,
      `${wholeBig ? `一件件差得不多，但整张表加起来差 ${sumDiff} 件（盘的这些账上共 ${base} 件），` : ''}要改的：${waitRows.slice(0, 12).map((c) => `${c.name} ${c.from}→${c.to}`).join('，')}${waitRows.length > 12 ? ` 等 ${waitRows.length} 件` : ''}。同意后按盘点的数改，驳回就保持账上的数。`, who);
  }
  const changed = touched.size;
  put(d, it.id, (x) => ({ ...x, goods, moves: pushMoves(x, moves), files: pushFile(x, file), ...(req ? { stockReq: [...(x.stockReq ?? []), req] } : {}) }));
  log(w, d.role, `${it.name} ${who} 导入${MODE_NAME[mode]}${file ? `「${clip(file.name, 24)}」` : ''}：新货品 ${added} 件，更新 ${changed} 件${waitRows.length ? `，盘点差得多的 ${waitRows.length} 件等你批（${todo!.code}）` : ''}`);
  return { added, changed, wait: waitRows.length, ...(todo ? { todo: todo.code } : {}) };
}

function stockTodo(w: World, d: Dept, it: Item, req: StockReq, title: string, note: string, who: string): Todo {
  const code = nextCode(w);
  w.seq++;
  const t: Todo = {
    id: `t${w.seq}`, code, pri: 'P2', title: clip(title, 70), dept: d.id, status: 'wait', owner: '等原始创始人批', due: md(2), dueKind: '到期',
    kind: 'stock', ref: { dept: d.id, item: it.id, key: req.id }, notes: [{ by: who, to: '相关人员', text: clip(note, 500), t: hm(), handled: true }],
  };
  req.todo = t.id;
  w.todos.unshift(t);
  return t;
}

/** 一件货品的提醒线、单价（每件单独设） */
export function setGood(w: World, p: { dept: string; item: string; name: string; low?: number | null; price?: number | null }, by: string) {
  const { d, it } = find(w, p);
  const g = goodsOf(it).find((x) => x.name === p.name);
  if (!g) throw new Error('清单里没有这件货品');
  const low = p.low === null ? undefined : num(p.low) ?? g.low;
  const price = p.price === null ? undefined : num(p.price) ?? g.price;
  put(d, it.id, (x) => ({ ...x, goods: goodsOf(x).map((y) => (y.name === g.name ? { ...y, low, price } : y)) }));
  log(w, d.role, `${it.name} ${clip(by, 20)} 改了「${g.name}」${low != null ? `提醒线 ${low} 件` : '不设提醒线'}${price != null ? `，单价 ¥${price}` : ''}`);
}

/** 从清单删货品：要原始创始人批（direct＝原始创始人自己删）。以前卖的数留着 */
export function dropGoods(w: World, p: { dept: string; item: string; names: string[] }, by: string, direct = false): 'done' | 'wait' {
  const { d, it } = find(w, p);
  const names = [...new Set((Array.isArray(p.names) ? p.names : []).map(String))];
  const gs = goodsOf(it).filter((g) => names.includes(g.name) && !g.drop);
  if (!gs.length) throw new Error('没有要删的货品（可能已经在等批准）');
  const who = clip(by, 20);
  if (direct) {
    removeGoods(it, d, gs.map((g) => g.name), who);
    log(w, d.role, `${who} 从 ${it.name} 的清单删了 ${gs.length} 件货品：${clip(gs.map((g) => g.name).join('、'), 60)}`);
    return 'done';
  }
  w.seq++;
  const req: StockReq = { id: `k${w.seq}`, todo: '', kind: 'drop', rows: gs.map((g) => ({ name: g.name, from: g.stock, to: null })), by: who, at: iso() };
  const t = stockTodo(w, d, it, req, `${it.name} 申请从清单删 ${gs.length} 件货品`,
    `删：${gs.slice(0, 12).map((g) => `${g.name}${g.stock != null ? `（账上 ${g.stock} 件）` : ''}`).join('，')}${gs.length > 12 ? ` 等 ${gs.length} 件` : ''}。同意后清单里不再显示，以前卖的数留着。`, who);
  put(d, it.id, (x) => ({ ...x, goods: goodsOf(x).map((g) => (names.includes(g.name) ? { ...g, drop: 'wait' as const } : g)), stockReq: [...(x.stockReq ?? []), req] }));
  log(w, d.role, `${it.name} ${who} 申请从清单删 ${gs.length} 件货品，等你批（${t.code}）`);
  return 'wait';
}
function removeGoods(it: Item, d: Dept, names: string[], who: string) {
  const now = iso();
  put(d, it.id, (x) => ({ ...x, goods: goodsOf(x).filter((g) => !names.includes(g.name)),
    moves: pushMoves(x, goodsOf(x).filter((g) => names.includes(g.name)).map((g) => ({ at: now, kind: 'drop' as const, name: g.name, qty: -(g.stock ?? 0), to: null, by: who }))) }));
}

/** 批准 / 驳回盘点、删货品。返回找没找到这张单 */
export function stockNow(w: World, t: Todo, ok: boolean): boolean {
  const d = w.depts.find((x) => x.id === t.ref?.dept);
  const it = d?.items.find((x) => x.id === t.ref?.item);
  const req = it?.stockReq?.find((r) => r.id === t.ref?.key);
  if (!d || !it || !req) return false;
  const rest = (x: Item) => (x.stockReq ?? []).filter((r) => r.id !== req.id);
  if (req.kind === 'drop') {
    const names = req.rows.map((r) => r.name);
    if (ok) removeGoods(it, d, names, req.by);
    put(d, it.id, (x) => ({ ...x, stockReq: rest(x), goods: goodsOf(x).map((g) => (names.includes(g.name) ? { ...g, drop: undefined } : g)) }));
    return true;
  }
  if (ok) {
    const now = iso();
    const moves: StockMove[] = [];
    put(d, it.id, (x) => ({ ...x, goods: goodsOf(x).map((g) => {
      const r = req.rows.find((y) => y.name === g.name);
      if (!r || r.to == null) return g;
      // 批之前又卖了几件：按盘点的数，再减掉盘点之后卖的
      const sold = r.from != null && g.stock != null ? r.from - g.stock : 0;
      const to = r2(Math.max(0, r.to - Math.max(0, sold)));
      moves.push({ at: now, kind: 'count', name: g.name, qty: r2(to - (g.stock ?? 0)), to, by: req.by, ...(req.file ? { file: req.file } : {}) });
      return { ...g, stock: to };
    }) }));
    put(d, it.id, (x) => ({ ...x, moves: pushMoves(x, moves) }));
  }
  put(d, it.id, (x) => ({ ...x, stockReq: rest(x) }));
  return true;
}

/** 一条上报生效：按货品明细减库存（同一天再报＝按差多少调整），清单里没有的货品加进去；跌破提醒线报给 CEO */
export function applySales(w: World, d: Dept, it: Item, sub: Submission, old?: Submission) {
  if (!hasStock(d, it)) return;
  const qty = (s?: Submission) => {
    const m = new Map<string, number>();
    for (const l of s?.lines?.[GOODS_KEY] ?? []) m.set(l.name, (m.get(l.name) ?? 0) + l.qty);
    return m;
  };
  const now = qty(sub), before = qty(old);
  const names = new Set([...now.keys(), ...before.keys()]);
  if (!names.size) return;
  const cur = d.items.find((x) => x.id === it.id) ?? it;
  const goods = [...goodsOf(cur)];
  const lows: string[] = [];
  for (const name of names) {
    const delta = (now.get(name) ?? 0) - (before.get(name) ?? 0);
    let i = goods.findIndex((g) => g.name === name);
    if (i < 0) {
      if (!now.get(name) || goods.length >= MAX_GOODS) continue;
      const l = sub.lines?.[GOODS_KEY]?.find((x) => x.name === name);
      goods.push({ name, stock: null, at: iso(), by: clip(sub.by, 20), ...(l?.qty ? { price: r2(l.amt / l.qty) } : {}) });
      i = goods.length - 1;
    }
    const g = goods[i];
    if (g.stock == null || !delta) continue;
    const to = r2(g.stock - delta);
    if (g.low != null && g.stock > g.low && to <= g.low) lows.push(`${name} 剩 ${to} 件`);
    goods[i] = { ...g, stock: to };
  }
  put(d, it.id, (x) => ({ ...x, goods }));
  if (lows.length) {
    const title = clip(`${it.name} 库存快没了：${lows.join('，')}（到提醒线了，要不要进货）`, 120);
    w.seq++;
    w.issues.push({ id: `i${w.seq}`, dept: d.id, title, pri: 'P1', at: iso(), status: 'open' });
    log(w, d.role, title);
  }
}

/* ---------------- 看板用 ---------------- */
export interface StockView { name: string; stock: number | null; price?: number; low?: number; value: number; sold7: number; lastSale?: string; }
/** 一个店的库存概况：每件货品的库存、库存值、近 7 天卖了几件、最后一次卖出 */
export function stockView(w: World, it: Item): StockView[] {
  const since = dateKey(new Date(Date.now() - SLOW_DAYS * 86400_000));
  const sold = new Map<string, number>(), last = new Map<string, string>();
  for (const s of w.subs ?? []) {
    if (s.item !== it.id || s.state) continue;
    for (const l of s.lines?.[GOODS_KEY] ?? []) {
      if (s.day > since) sold.set(l.name, (sold.get(l.name) ?? 0) + l.qty);
      if (!last.has(l.name) || s.day > last.get(l.name)!) last.set(l.name, s.day);
    }
  }
  return goodsOf(it).map((g) => ({ name: g.name, stock: g.stock, price: g.price, low: g.low, value: Math.max(0, g.stock ?? 0) * (g.price ?? 0), sold7: sold.get(g.name) ?? 0, lastSale: last.get(g.name) }));
}
export const isLow = (g: { stock: number | null; low?: number }) => g.stock != null && g.low != null && g.stock <= g.low;

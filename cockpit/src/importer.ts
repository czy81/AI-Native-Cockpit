// 上传文档自动识别：Excel（.xlsx）、CSV、Word（.docx）在浏览器里直接读表格，按表头认出名称、数量、金额、单价、库存；
// PDF 交给本机后台取文字。表头认不出、或者是一段文字的，再交给 AI 整理（要点一下「让 AI 认」才花钱）。
import type { GoodsRow } from './engine/stock';
import type { Purpose } from './engine/parse';
import { MAX_ROWS } from './engine/parse';
export type { Purpose };

export interface SaleRow { name: string; qty: number; amt?: number }
export interface Parsed {
  goods: GoodsRow[]; // 清单 / 进货 / 盘点用
  sales: SaleRow[]; // 销售单用
  totals: { sales?: number; orders?: number; visits?: number };
  skipped: string[]; // 没认出来的行（给人看一眼）
  how: string; // 怎么认的：表格 / 文字 / AI
  text: string; // 原文（AI 认的时候用）
}
export const MAX_FILE = 10 * 1024 * 1024;
export const ACCEPT = '.xlsx,.csv,.txt,.docx,.pdf';

/* ---------------- 读文件：拆成一行一行的格子 ---------------- */
export interface Sheet { rows: string[][]; text: string; kind: 'xlsx' | 'csv' | 'docx' | 'pdf' | 'txt' }
export async function readFile(file: File, pdfText?: (f: File) => Promise<string>): Promise<Sheet> {
  if (file.size > MAX_FILE) throw new Error('文件太大了，最多 10MB');
  const ext = (file.name.split('.').pop() ?? '').toLowerCase();
  const buf = new Uint8Array(await file.arrayBuffer());
  if (ext === 'xls' || ext === 'doc') throw new Error(`.${ext} 是老格式，请在 Excel / Word 里「另存为」.${ext}x 再传`);
  if (ext === 'xlsx' || ext === 'xlsm') { const rows = await xlsxRows(buf); return { rows, text: rows.map((r) => r.join('\t')).join('\n'), kind: 'xlsx' }; }
  if (ext === 'docx') return docxRows(buf);
  if (ext === 'pdf') {
    if (!pdfText) throw new Error('PDF 要在本机版（有后台的）上传；在这里请传 Excel 或 CSV');
    const text = await pdfText(file);
    return { rows: textRows(text), text, kind: 'pdf' };
  }
  if (ext === 'csv' || ext === 'txt' || file.type.startsWith('text/')) {
    const text = decodeText(buf);
    return { rows: ext === 'csv' ? csvRows(text) : textRows(text), text, kind: ext === 'csv' ? 'csv' : 'txt' };
  }
  throw new Error('认不了这种文件：请传 Excel（.xlsx）、CSV、Word（.docx）或 PDF');
}

/** 国内的 Excel 导出的 CSV 常常是 GBK 编码：先按 UTF-8 读，读出乱码就按 GB18030 读 */
export function decodeText(buf: Uint8Array): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, ''); }
  catch { return new TextDecoder('gb18030').decode(buf); }
}
export function csvRows(text: string): string[][] {
  const out: string[][] = [];
  const sep = (text.split('\n')[0].match(/\t/g)?.length ?? 0) > (text.split('\n')[0].match(/,/g)?.length ?? 0) ? '\t' : ',';
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); out.push(row); row = []; cell = ''; }
    else cell += c;
    if (out.length > MAX_ROWS + 20) break;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
}
/** 一段文字（PDF、Word 正文）：一行一条，名称后面跟着数字 */
export function textRows(text: string): string[][] {
  return text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const parts = l.split(/\t|\s{2,}|,|，/).map((x) => x.trim()).filter(Boolean);
    if (parts.length > 1) return parts;
    // 只有单个空格隔开：把末尾的数字拆出来
    const sp = l.split(/\s+/);
    const nums: string[] = [];
    while (sp.length > 1 && isNum(sp[sp.length - 1])) nums.unshift(sp.pop()!);
    return [sp.join(' '), ...nums];
  });
}

/* ---- .xlsx / .docx 都是 zip 包：用浏览器自带的解压读出里面的 XML，不装额外的组件 ---- */
async function unzip(buf: Uint8Array, want: (name: string) => boolean): Promise<Record<string, string>> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('文件打不开，可能已经损坏');
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out: Record<string, string> = {};
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    const off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + el + cl;
    if (!want(name)) continue;
    const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
    const raw = buf.subarray(start, start + size);
    let data: Uint8Array;
    if (method === 0) data = raw;
    else if (method === 8) data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else continue;
    out[name] = new TextDecoder().decode(data);
  }
  return out;
}
const unxml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');
const tagText = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => unxml(m[1])).join('');

async function xlsxRows(buf: Uint8Array): Promise<string[][]> {
  const files = await unzip(buf, (n) => n === 'xl/sharedStrings.xml' || n === 'xl/workbook.xml' || n === 'xl/_rels/workbook.xml.rels' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const shared = [...(files['xl/sharedStrings.xml'] ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => tagText(m[1], 't'));
  // 第一张表（按工作簿里的顺序）
  const first = files['xl/workbook.xml']?.match(/<sheet\b[^>]*r:id="([^"]+)"/)?.[1];
  const target = first && files['xl/_rels/workbook.xml.rels']?.match(new RegExp(`Id="${first}"[^>]*Target="([^"]+)"|Target="([^"]+)"[^>]*Id="${first}"`));
  const path = target ? 'xl/' + (target[1] ?? target[2]).replace(/^\/?xl\//, '') : '';
  const sheet = files[path] ?? Object.entries(files).filter(([k]) => /worksheets/.test(k)).sort()[0]?.[1];
  if (!sheet) throw new Error('这个 Excel 里没有表格');
  const rows: string[][] = [];
  for (const rm of sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = [];
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1], inner = cm[2] ?? '';
      const col = colIdx(attrs.match(/r="([A-Z]+)\d+"/)?.[1] ?? '') ?? row.length;
      const t = attrs.match(/t="(\w+)"/)?.[1];
      const v = tagText(inner, 'v');
      const val = t === 's' ? shared[Number(v)] ?? '' : t === 'inlineStr' ? tagText(inner, 't') : v;
      while (row.length < col) row.push('');
      row[col] = val.trim();
    }
    if (row.some(Boolean)) rows.push(row);
    if (rows.length > MAX_ROWS + 20) break;
  }
  return rows;
}
const colIdx = (s: string) => (s ? [...s].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1 : null);

async function docxRows(buf: Uint8Array): Promise<Sheet> {
  const xml = (await unzip(buf, (n) => n === 'word/document.xml'))['word/document.xml'];
  if (!xml) throw new Error('这个 Word 文件打不开');
  const para = (x: string) => [...x.matchAll(/<w:p\b[\s\S]*?<\/w:p>/g)].map((m) => tagText(m[0], 'w:t')).join(' ').trim();
  // 表格：一行一行取；正文：一段一行
  const rows: string[][] = [];
  for (const tm of xml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>/g)) for (const tr of tm[0].matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/g)) {
    const cells = [...tr[0].matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map((c) => para(c[0]));
    if (cells.some(Boolean)) rows.push(cells);
  }
  const body = xml.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, '');
  const text = [...body.matchAll(/<w:p\b[\s\S]*?<\/w:p>/g)].map((m) => tagText(m[0], 'w:t')).filter((x) => x.trim()).join('\n');
  return { rows: rows.length ? rows : textRows(text), text: [text, ...rows.map((r) => r.join('\t'))].filter(Boolean).join('\n'), kind: 'docx' };
}

/* ---------------- 认表头 ---------------- */
const isNum = (s: string) => /^[-+]?[¥$￥]?\s*[\d,]+(\.\d+)?\s*(元|件|个|份|%)?$/.test(s.trim());
export const toNum = (s: string | undefined) => { if (!s) return undefined; const n = Number(s.replace(/[¥$￥,\s元件个份]/g, '')); return Number.isFinite(n) ? n : undefined; };
const HEAD = {
  name: /^(货品|商品|产品|品名|名称|货品名称|商品名称|产品名称|品项|款式|款名|名字|菜名|item|name|product|description)/i,
  code: /(编号|编码|货号|条码|款号|sku|code|barcode)/i,
  qty: /(销量|销售数量|售出|数量|件数|qty|quantity|pcs)/i,
  stock: /(库存|结存|在库|现存|实盘|盘点数|账存|stock|inventory|on ?hand)/i,
  inQty: /(进货|入库|到货|采购数)/i,
  amt: /(金额|销售额|实收|成交额|小计|合计金额|总价|amount|total|subtotal)/i,
  price: /(单价|售价|零售价|标价|价格|price)/i,
  low: /(提醒|预警|最低|安全库存|下限)/i,
  order: /(单号|订单号|小票号|流水号|order|receipt)/i,
};
type Col = keyof typeof HEAD;
const SKIP = /^(合计|总计|小计|共计|总数|总额|total|sum)/i;
const skipRow = (r: string[]) => r.some((x) => SKIP.test(x.replace(/\s/g, '')));

function findHeader(rows: string[][]): { at: number; cols: Partial<Record<Col, number>> } | null {
  let best: { at: number; cols: Partial<Record<Col, number>>; score: number } | null = null;
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const cols: Partial<Record<Col, number>> = {};
    rows[i].forEach((c, j) => {
      const h = c.replace(/\s/g, '');
      if (!h || h.length > 16) return;
      // 一列只认一种；先认特殊的（库存、进货、单价、提醒线），再认一般的（数量、金额）
      for (const k of ['low', 'price', 'amt', 'stock', 'inQty', 'order', 'code', 'qty', 'name'] as Col[]) if (cols[k] == null && HEAD[k].test(h)) { cols[k] = j; break; }
    });
    const score = Object.keys(cols).length + (cols.name != null ? 2 : 0);
    if (cols.name != null || cols.code != null) if (!best || score > best.score) best = { at: i, cols, score };
  }
  return best && best.score >= 3 ? best : null;
}

/** 把表格认成货品 / 销售明细。认不出表头就按「名称 数字 数字」一行一条猜 */
export function mapRows(sheet: Sheet, purpose: Purpose): Parsed {
  const out: Parsed = { goods: [], sales: [], totals: {}, skipped: [], how: '', text: sheet.text.slice(0, 40000) };
  const head = findHeader(sheet.rows);
  const orders = new Set<string>();
  if (head) {
    const c = head.cols;
    out.how = `按表头认（${Object.keys(c).length} 列）`;
    for (const r of sheet.rows.slice(head.at + 1, head.at + 1 + MAX_ROWS)) {
      const name = (r[c.name ?? -1] || r[c.code ?? -1] || '').trim();
      if (skipRow(r)) continue;
      if (!name) { if (r.some(Boolean)) out.skipped.push(r.join(' ')); continue; }
      const g = (k: Col) => (c[k] != null ? toNum(r[c[k]!]) : undefined);
      if (c.order != null && r[c.order]) orders.add(r[c.order]);
      if (purpose === 'sales') {
        const qty = g('qty') ?? (c.qty == null && g('price') && g('amt') ? Math.round(g('amt')! / g('price')!) : undefined);
        const amt = g('amt') ?? (qty != null && g('price') != null ? qty * g('price')! : undefined);
        if (!qty && !amt) { out.skipped.push(r.join(' ')); continue; }
        out.sales.push({ name: name.slice(0, 30), qty: qty ?? 0, ...(amt != null ? { amt } : {}) });
      } else {
        const stock = g('stock') ?? (purpose !== 'in' ? g('qty') : undefined);
        const qty = purpose === 'in' ? g('inQty') ?? g('qty') ?? g('stock') : undefined;
        out.goods.push({ name: name.slice(0, 30), ...(stock != null ? { stock } : {}), ...(qty != null ? { qty } : {}),
          ...(g('price') != null ? { price: g('price') } : {}), ...(g('low') != null ? { low: g('low') } : {}) });
      }
    }
  } else {
    out.how = '没有表头，按「名称 数字」一行一条猜';
    for (const r of sheet.rows.slice(0, MAX_ROWS)) {
      const name = r.find((x) => x && !isNum(x))?.trim();
      const ns = r.filter(isNum).map((x) => toNum(x)!);
      if (skipRow(r)) continue;
      if (!name || !ns.length) { if (r.some(Boolean)) out.skipped.push(r.join(' ')); continue; }
      if (purpose === 'sales') out.sales.push({ name: name.slice(0, 30), qty: ns[0], ...(ns[1] != null ? { amt: ns[ns.length - 1] } : {}) });
      else if (purpose === 'in') out.goods.push({ name: name.slice(0, 30), qty: ns[0], ...(ns[1] != null ? { price: ns[1] } : {}) });
      else out.goods.push({ name: name.slice(0, 30), stock: ns[0], ...(ns[1] != null ? { price: ns[1] } : {}) });
    }
  }
  if (purpose === 'sales') {
    const sum = out.sales.reduce((a, l) => a + (l.amt ?? 0), 0);
    if (sum) out.totals.sales = Math.round(sum * 100) / 100;
    if (orders.size) out.totals.orders = orders.size;
    // 同一件货品出现几行（一张小票一行）：合并
    const m = new Map<string, SaleRow>();
    for (const l of out.sales) { const o = m.get(l.name); m.set(l.name, o ? { name: l.name, qty: o.qty + l.qty, amt: (o.amt ?? 0) + (l.amt ?? 0) } : { ...l }); }
    out.sales = [...m.values()];
  }
  out.skipped = out.skipped.slice(0, 30);
  return out;
}

/* ---------------- 交给 AI 认：提示词在 engine/parse.ts（本机后台也用） ---------------- */
/** AI 返回的结果 → 和表格认出来的一样的格式 */
export function fromAi(raw: unknown, purpose: Purpose, text: string): Parsed {
  const o = (raw && typeof raw === 'object' ? raw : {}) as { rows?: unknown[]; totals?: Record<string, unknown> };
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  const out: Parsed = { goods: [], sales: [], totals: {}, skipped: [], how: 'AI 认的', text };
  for (const x of (Array.isArray(o.rows) ? o.rows : []).slice(0, MAX_ROWS)) {
    const r = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    const name = String(r.name ?? '').trim().slice(0, 30);
    if (!name) continue;
    if (purpose === 'sales') { if (n(r.qty) || n(r.amt)) out.sales.push({ name, qty: n(r.qty) ?? 0, ...(n(r.amt) != null ? { amt: n(r.amt) } : {}) }); continue; }
    out.goods.push({ name, ...(n(r.stock) != null ? { stock: n(r.stock) } : {}), ...(n(r.qty) != null ? { qty: n(r.qty) } : {}), ...(n(r.price) != null ? { price: n(r.price) } : {}), ...(n(r.low) != null ? { low: n(r.low) } : {}) });
  }
  for (const k of ['sales', 'orders', 'visits'] as const) { const v = n(o.totals?.[k]); if (v != null) out.totals[k] = v; }
  return out;
}
export const parsedCount = (p: Parsed, purpose: Purpose) => (purpose === 'sales' ? p.sales.length : p.goods.length);

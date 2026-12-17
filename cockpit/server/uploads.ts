// 上传的原文件：存在 cockpit/data/uploads/年-月/，不进代码仓库（data/ 整个不上传）。
// PDF 用 unpdf 取出文字（扫描件、照片取不出来，暂时不做）；大模型整理用 engine/parse.ts 的提示词。
import type { IncomingMessage, ServerResponse } from 'node:http';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { FileRec, LlmCall, World } from '../src/engine/types.ts';
import { aiCall, PURPOSES } from '../src/engine/parse.ts';
import type { Purpose } from '../src/engine/parse.ts';

export const MAX_FILE = 10 * 1024 * 1024;
const USE: Record<string, string> = { list: '货品清单', in: '进货单', count: '盘点表', sales: '销售单' };
const TYPES: Record<string, string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf', csv: 'text/csv; charset=utf-8', txt: 'text/plain; charset=utf-8',
};
const extOf = (name: string) => (name.split('.').pop() ?? '').toLowerCase();

export function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (Number(req.headers['content-length']) > MAX_FILE) { req.resume(); reject(new Error('文件太大了，最多 10MB')); return; }
    const parts: Buffer[] = [];
    let n = 0;
    // 超了就不再收（读完丢掉，连接不断，网页能收到原因）
    req.on('data', (c: Buffer) => { n += c.length; if (n <= MAX_FILE) parts.push(c); });
    req.on('end', () => (n > MAX_FILE ? reject(new Error('文件太大了，最多 10MB')) : resolve(Buffer.concat(parts))));
    req.on('error', reject);
  });
}

/** 存一份原文件，返回记录；PDF 顺便取文字 */
export async function save(dataDir: string, buf: Buffer, p: { name: string; use: string; by: string }): Promise<{ rec: FileRec; text?: string }> {
  if (!buf.length) throw new Error('文件是空的');
  const name = p.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 80) || '文件';
  const ext = extOf(name);
  if (!TYPES[ext]) throw new Error('只收 Excel（.xlsx）、CSV、Word（.docx）、PDF');
  const now = new Date();
  const id = `${now.toISOString().slice(0, 10).replace(/-/g, '')}-${randomBytes(6).toString('hex')}`;
  const dir = join(dataDir, 'uploads', now.toISOString().slice(0, 7));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${id}.${ext}`), buf);
  const rec: FileRec = { id, name, size: buf.length, at: now.toISOString(), by: p.by.slice(0, 20), use: USE[p.use] ?? '文件', kept: true };
  return { rec, ...(ext === 'pdf' ? { text: await pdfText(buf) } : {}) };
}

async function pdfText(buf: Buffer): Promise<string> {
  let mod: typeof import('unpdf');
  try { mod = await import('unpdf'); } catch { throw new Error('后台没装读 PDF 的组件（npm install），请先传 Excel'); }
  const pdf = await mod.getDocumentProxy(new Uint8Array(buf));
  const out: string[] = [];
  for (let i = 1; i <= Math.min(pdf.numPages, 50); i++) {
    const page = await pdf.getPage(i);
    const tc = await page.getTextContent();
    // 按行拼：同一行（y 坐标差不多）的字用 Tab 隔开，表格就还是一格一格的
    const items = (tc.items as { str: string; transform: number[]; width: number; height: number }[]).filter((x) => x.str?.trim());
    const rows = new Map<number, { x: number; w: number; h: number; s: string }[]>();
    for (const it of items) {
      const y = Math.round(it.transform[5] / 3);
      (rows.get(y) ?? rows.set(y, []).get(y)!).push({ x: it.transform[4], w: it.width, h: it.height || 10, s: it.str.trim() });
    }
    for (const y of [...rows.keys()].sort((a, b) => b - a)) {
      // 挨着的字拼在一起；隔得远（超过一个字宽）才算下一格
      let line = '', end = -Infinity, h = 10;
      for (const c of rows.get(y)!.sort((a, b) => a.x - b.x)) {
        const gap = c.x - end;
        line += !line ? c.s : gap > h * 0.5 ? '\t' + c.s : gap > h * 0.15 ? ' ' + c.s : c.s;
        end = c.x + c.w; h = c.h;
      }
      out.push(line);
    }
  }
  const text = out.join('\n').slice(0, 200_000);
  if (!text.trim()) throw new Error('这个 PDF 里取不出文字（可能是扫描件或照片），请传 Excel 或电子版 PDF');
  return text;
}

/** 按 id 找文件（在哪个点位）：下载时用来判断能不能看 */
export function find(w: World, id: string): { dept: string; item: string; rec: FileRec } | null {
  if (!/^[\w-]{6,40}$/.test(id)) return null;
  for (const d of w.depts) for (const it of d.items) { const rec = it.files?.find((f) => f.id === id); if (rec) return { dept: d.id, item: it.id, rec }; }
  return null;
}
/** 导入时引用的文件：只认这个点位上传过的，不信网页传上来的记录 */
export function recOf(w: World, id: unknown, p: { dept?: string; item?: string } | undefined): FileRec | undefined {
  const f = typeof id === 'string' ? find(w, id) : null;
  return f && f.dept === p?.dept && f.item === p?.item ? f.rec : undefined;
}
export function send(dataDir: string, res: ServerResponse, rec: FileRec) {
  const ext = extOf(rec.name);
  const file = join(dataDir, 'uploads', `${rec.id.slice(0, 4)}-${rec.id.slice(4, 6)}`, `${rec.id}.${ext}`);
  try { statSync(file); } catch { res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ error: '原文件找不到了' })); return; }
  res.writeHead(200, { 'Content-Type': TYPES[ext] ?? 'application/octet-stream', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(rec.name)}`, 'X-Content-Type-Options': 'nosniff' });
  res.end(readFileSync(file));
}

/** 让 AI 认文件：每个账号每天最多 40 次（防止误点刷钱） */
const used = new Map<string, { day: string; n: number }>();
export function allowParse(who: string): boolean {
  const day = new Date().toDateString();
  const u = used.get(who);
  const n = u?.day === day ? u.n : 0;
  if (n >= 40) return false;
  used.set(who, { day, n: n + 1 });
  return true;
}
export function parseCall(b: { text?: unknown; purpose?: unknown }): LlmCall {
  const text = String(b.text ?? '').trim();
  if (!text) throw new Error('文件里没有内容');
  const purpose = (PURPOSES.includes(b.purpose as Purpose) ? b.purpose : 'list') as Purpose;
  return aiCall(text, purpose);
}

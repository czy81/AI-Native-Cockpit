// 货品清单和库存（购物店）：上传清单 / 进货单 / 盘点表，先预览再确认；每件货品单独设提醒线；删货品要原始创始人批。
// 上报页的「上传销售单」也用这里的 ImportBox：认出来先给人看，确认后填进表单。
import { useMemo, useRef, useState } from 'react';
import { aiParse, canAiParse, canBatch, dropGoods, fileUrl, importGoods, toast, actSafe, uploadFile, useStore } from './store';
import type { Dept, Item } from './store';
import type { FileRec, Goods } from './engine/types';
import type { GoodsRow, ImportMode } from './engine/stock';
import { goodsOf, isLow, MODE_NAME } from './engine/stock';
import { ACCEPT, fromAi, mapRows, parsedCount, readFile } from './importer';
import type { Parsed, Purpose } from './importer';

const PURPOSE_NAME: Record<Purpose, string> = { ...MODE_NAME, sales: '销售单' };
const money = (n?: number) => (n == null ? '—' : `¥${Math.round(n).toLocaleString('en-US')}`);
const n0 = (n: number | null | undefined) => (n == null ? '—' : Number.isInteger(n) ? String(n) : n.toFixed(1));

/* ---------------- 上传 + 识别 + 预览（清单、进货、盘点、销售单共用） ---------------- */
export function ImportBox({ purpose, dept, item, by, goods, onApply, onClose }: {
  purpose: Purpose; dept: Dept; item: Item; by: string; goods: Goods[];
  onApply: (p: Parsed, rec: FileRec | null) => Promise<boolean> | boolean; onClose: () => void;
}) {
  const aiOn = useStore(canAiParse);
  const mode = useStore((x) => x.mode);
  const inp = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [p, setP] = useState<Parsed | null>(null);
  const [rec, setRec] = useState<FileRec | null>(null);
  const [fname, setFname] = useState('');
  const [drop, setDrop] = useState<Set<number>>(new Set());

  async function pick(file: File) {
    setErr(''); setP(null); setDrop(new Set()); setFname(file.name);
    try {
      setBusy(mode === 'local' ? '上传、存档…' : '读文件…');
      const up = await uploadFile(file, { dept: dept.id, item: item.id }, purpose);
      setRec(up?.rec ?? null);
      setBusy('识别…');
      const sheet = await readFile(file, up ? async () => up.text ?? '' : undefined);
      const r = mapRows(sheet, purpose);
      setP(r);
      if (!parsedCount(r, purpose)) setErr(aiOn ? '按表头没认出来，点「让 AI 认」试试' : '没认出来：请传第一行是表头（名称、数量、金额…）的 Excel 或 CSV');
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(''); if (inp.current) inp.current.value = ''; }
  }
  async function ai() {
    if (!p?.text.trim()) return;
    setErr(''); setBusy('AI 在认…');
    try { const r = fromAi(await aiParse(p.text, purpose), purpose, p.text); setP(r); setDrop(new Set()); if (!parsedCount(r, purpose)) setErr('AI 也没认出货品'); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(''); }
  }
  async function apply() {
    if (!p) return;
    const keep = <T,>(xs: T[]) => xs.filter((_, i) => !drop.has(i));
    setBusy('导入…');
    try { if (await onApply({ ...p, goods: keep(p.goods), sales: keep(p.sales) }, rec)) onClose(); }
    finally { setBusy(''); }
  }

  const byName = useMemo(() => new Map(goods.map((g) => [g.name, g])), [goods]);
  const rows = p ? (purpose === 'sales' ? p.sales : p.goods) : [];
  const kept = rows.length - drop.size;
  const fresh = p ? rows.filter((r, i) => !drop.has(i) && !byName.has(r.name)).length : 0;
  const toggle = (i: number) => setDrop((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; });

  return (
    <div className="acc-add imp">
      <div className="staff-group-h">上传{PURPOSE_NAME[purpose]}</div>
      <div className="staff-hint">
        {purpose === 'sales' ? '收银系统导出的当天销售单：认出每件货品卖了几件、多少钱，确认后填进下面的表单，你再看一眼点发布。'
          : purpose === 'in' ? '进货单：认出每件货品进了几件，确认后加到库存上。'
            : purpose === 'count' ? '盘点表：按实际数改库存。一件差 20% 以上、或整张表差得多，要原始创始人批。'
              : '货品清单 / 库存表：新货品加进清单；已有的更新单价，库存数不一样的按盘点处理（差得多要原始创始人批）。'}
        Excel、CSV、Word 带表格的最准；PDF 要电子版（能选中文字的）。{mode === 'local' ? '原文件会存档。' : '这里不留原文件。'}
      </div>
      <input ref={inp} id={`imp-${purpose}`} type="file" accept={ACCEPT} style={{ display: 'none' }} onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} />
      <div className="row">
        <button className="btn pri-o" disabled={!!busy} onClick={() => inp.current?.click()}>{fname ? '换一个文件' : '选文件'}</button>
        {p && aiOn && <button className="btn" disabled={!!busy} onClick={ai}>{parsedCount(p, purpose) ? '认得不对？让 AI 认' : '让 AI 认'}</button>}
        <button className="btn" onClick={onClose}>取消</button>
      </div>
      {busy && <div className="staff-hint">{busy}</div>}
      {err && <div className="login-err">{err}</div>}
      {p && rows.length > 0 && (
        <>
          <div className="staff-hint">「{fname}」· {p.how} · 认出 {rows.length} 件{purpose !== 'sales' ? `，其中清单里没有的 ${fresh} 件` : ''}{p.skipped.length ? ` · 没认出 ${p.skipped.length} 行` : ''}。点 × 去掉不要的。</div>
          <div className="imp-table">
            <div className="imp-row imp-h"><span>名称</span>{purpose === 'sales' ? <><span>件数</span><span>金额</span></> : <><span>{purpose === 'in' ? '进货' : '库存'}</span><span>单价</span></>}<span /></div>
            {rows.slice(0, 300).map((r, i) => {
              const g = byName.get(r.name);
              const off = drop.has(i);
              if (purpose === 'sales') {
                const s = r as Parsed['sales'][number];
                const short = g?.stock != null && s.qty > g.stock;
                return (
                  <div key={i} className={'imp-row' + (off ? ' off' : '') + (!g ? ' new' : '')}>
                    <span>{s.name}{!g && <i className="staff-tag">新货品</i>}</span>
                    <span className={short ? 'stock-low' : ''} title={short ? `账上只有 ${g?.stock} 件` : ''}>{n0(s.qty)}</span>
                    <span className="mono">{money(s.amt)}</span>
                    <button className="line-x" onClick={() => toggle(i)}>{off ? '↺' : '×'}</button>
                  </div>
                );
              }
              const gr = r as GoodsRow;
              const v = purpose === 'in' ? gr.qty : gr.stock;
              const chg = purpose !== 'in' && g && gr.stock != null && g.stock !== gr.stock;
              return (
                <div key={i} className={'imp-row' + (off ? ' off' : '') + (!g ? ' new' : chg ? ' chg' : '')}>
                  <span>{gr.name}{!g && <i className="staff-tag">新</i>}</span>
                  <span>{chg ? <>{n0(g!.stock)} → <b>{n0(gr.stock)}</b></> : purpose === 'in' ? `+${n0(v)}` : n0(v)}</span>
                  <span className="mono">{gr.price != null ? money(gr.price) : g?.price != null ? <span className="muted">{money(g.price)}</span> : '—'}</span>
                  <button className="line-x" onClick={() => toggle(i)}>{off ? '↺' : '×'}</button>
                </div>
              );
            })}
            {rows.length > 300 && <div className="staff-hint">……还有 {rows.length - 300} 件没列出来，一起导入</div>}
          </div>
          {p.skipped.length > 0 && <details className="staff-hint"><summary>没认出来的 {p.skipped.length} 行</summary>{p.skipped.map((l, i) => <div key={i} className="mono">{l}</div>)}</details>}
          {purpose === 'sales' && (p.totals.sales != null || p.totals.orders != null) && <div className="staff-hint">合计 {money(p.totals.sales)}{p.totals.orders != null ? ` · ${p.totals.orders} 单` : ''}{p.totals.visits != null ? ` · 进店 ${p.totals.visits} 人` : ''}</div>}
          <div className="row"><button className="btn pri-o" disabled={!!busy || !kept} onClick={apply}>{purpose === 'sales' ? `填进表单（${kept} 件）` : `确认导入 ${kept} 件`}</button></div>
        </>
      )}
    </div>
  );
}

/* ---------------- 店长管货品清单：库存、单价、提醒线（每件单独设），上传、删除 ---------------- */
const PAGE = 30;
export function GoodsManager({ dept, item, by }: { dept: Dept; item: Item; by: string }) {
  const s = useStore((x) => x);
  const orig = canBatch(s);
  const goods = goodsOf(item);
  const [open, setOpen] = useState(false);
  const [imp, setImp] = useState<ImportMode | null>(null);
  const [q, setQ] = useState('');
  const [only, setOnly] = useState<'all' | 'low'>('all');
  const [more, setMore] = useState(false);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [edit, setEdit] = useState<{ name: string; low: string; price: string } | null>(null);

  const lowN = goods.filter(isLow).length;
  const total = goods.reduce((a, g) => a + Math.max(0, g.stock ?? 0) * (g.price ?? 0), 0);
  let list = goods.filter((g) => (only === 'low' ? isLow(g) : true) && (!q.trim() || g.name.toLowerCase().includes(q.trim().toLowerCase())));
  const hidden = !more && list.length > PAGE ? list.length - PAGE : 0;
  if (hidden) list = list.slice(0, PAGE);

  async function save() {
    if (!edit) return;
    const num = (v: string) => (v.trim() === '' ? null : Number(v));
    const low = num(edit.low), price = num(edit.price);
    if ((low != null && !(low >= 0)) || (price != null && !(price >= 0))) { toast('提醒线、单价要填数字'); return; }
    if (await actSafe({ type: 'goodsSet', dept: dept.id, item: item.id, name: edit.name, low, price, by })) setEdit(null);
  }
  async function drop() {
    const names = [...pick];
    if (!names.length) return;
    if (await dropGoods({ dept: dept.id, item: item.id, names }, by)) { toast(orig ? `删了 ${names.length} 件货品` : `已申请删 ${names.length} 件货品，等原始创始人批`); setPick(new Set()); }
  }
  async function doImport(p: Parsed, rec: FileRec | null, mode: ImportMode) {
    return importGoods({ dept: dept.id, item: item.id, mode, rows: p.goods, ...(rec ? { file: rec } : {}) }, by).then((ok) => {
      if (ok) toast(`${MODE_NAME[mode]}导入好了${mode !== 'in' ? '；盘点差得多的会变成待办，等原始创始人批' : ''}`);
      return ok;
    });
  }

  if (!open) return <button className="staff-more" onClick={() => setOpen(true)}>货品清单和库存（{goods.length} 件{lowN ? ` · ${lowN} 件快没了` : ''}）</button>;
  return (
    <div className="staff-mates">
      <div className="staff-group-h">{item.name} 的货品清单</div>
      <div className="staff-hint">共 {goods.length} 件 · 库存值 {money(total)}{lowN ? ` · ${lowN} 件到提醒线了` : ''}。每天上报卖了几件会自动减库存；提醒线每件单独设，跌到线上 CEO 会收到提醒。删货品要原始创始人批。</div>
      {imp ? <ImportBox purpose={imp} dept={dept} item={item} by={by} goods={goods} onApply={(p, rec) => doImport(p, rec, imp)} onClose={() => setImp(null)} />
        : <div className="row imp-btns">
            <button className="btn sm pri-o" onClick={() => setImp('list')}>上传货品清单 / 库存表</button>
            <button className="btn sm" onClick={() => setImp('in')}>上传进货单</button>
            <button className="btn sm" onClick={() => setImp('count')}>上传盘点表</button>
          </div>}
      {(item.stockReq ?? []).map((r) => (
        <div className="staff-warn" key={r.id}>{r.kind === 'drop' ? `申请删 ${r.rows.length} 件货品` : `盘点差得多的 ${r.rows.length} 件`}，等原始创始人批（{r.by}）</div>
      ))}
      {goods.length > 0 && (
        <>
          {goods.length > 8 && (
            <div className="line-tools">
              <input id="goods-q" value={q} placeholder="搜货品" onChange={(e) => setQ(e.target.value)} />
              <div className="seg"><button className={only === 'all' ? 'on' : ''} onClick={() => setOnly('all')}>全部</button><button className={only === 'low' ? 'on' : ''} onClick={() => setOnly('low')}>快没了 {lowN}</button></div>
            </div>
          )}
          <div className="imp-table goods">
            <div className="imp-row imp-h"><span>名称</span><span>库存</span><span>提醒线</span><span>单价</span></div>
            {list.map((g) => (
              edit?.name === g.name ? (
                <div className="imp-row edit" key={g.name}>
                  <span>{g.name}</span><span>{n0(g.stock)}</span>
                  <input id="goods-low" type="number" min="0" inputMode="numeric" value={edit.low} placeholder="不设" onChange={(e) => setEdit({ ...edit, low: e.target.value })} />
                  <input id="goods-price" type="number" min="0" inputMode="decimal" value={edit.price} placeholder="—" onChange={(e) => setEdit({ ...edit, price: e.target.value })} />
                  <div className="row"><button className="btn sm" onClick={() => setEdit(null)}>取消</button><button className="btn sm pri-o" onClick={save}>存</button></div>
                </div>
              ) : (
                <div className={'imp-row' + (isLow(g) ? ' low' : '') + (g.drop ? ' off' : '')} key={g.name}>
                  <label className="goods-name"><input type="checkbox" disabled={!!g.drop} checked={pick.has(g.name)} onChange={() => setPick((s0) => { const n = new Set(s0); if (n.has(g.name)) n.delete(g.name); else n.add(g.name); return n; })} />
                    {g.name}{g.drop && <i className="staff-tag">等批准删除</i>}</label>
                  <span className={isLow(g) || (g.stock ?? 0) < 0 ? 'stock-low' : ''}>{n0(g.stock)}</span>
                  <span className="muted">{g.low != null ? n0(g.low) : '不设'}</span>
                  <button className="link mono" onClick={() => setEdit({ name: g.name, low: g.low != null ? String(g.low) : '', price: g.price != null ? String(g.price) : '' })}>{money(g.price)} ✎</button>
                </div>
              )
            ))}
          </div>
          {hidden > 0 && <button className="staff-more" onClick={() => setMore(true)}>还有 {hidden} 件，展开全部（或者用上面的搜索）</button>}
          {pick.size > 0 && <div className="row"><button className="btn sm" onClick={() => setPick(new Set())}>不选了</button><button className="btn sm danger" onClick={drop}>{orig ? `删掉选中的 ${pick.size} 件` : `申请删选中的 ${pick.size} 件`}</button></div>}
        </>
      )}
      <FileList files={item.files ?? []} />
      <button className="staff-more" onClick={() => setOpen(false)}>收起</button>
    </div>
  );
}

/** 上传过的原文件（本机版能下载） */
export function FileList({ files }: { files: FileRec[] }) {
  const mode = useStore((x) => x.mode);
  const [all, setAll] = useState(false);
  if (!files.length) return null;
  const list = [...files].reverse().slice(0, all ? 100 : 5);
  return (
    <div className="file-list">
      <div className="staff-hint">上传过的原文件</div>
      {list.map((f) => (
        <div className="file-row" key={f.id}>
          <span className="mono">{f.at.slice(5, 10)}</span><span className="acc-tag">{f.use}</span>
          {mode === 'local' && f.kept ? <a href={fileUrl(f.id)} download={f.name}>{f.name}</a> : <span>{f.name}</span>}
          <span className="muted">{f.by}</span>
        </div>
      ))}
      {files.length > 5 && !all && <button className="link" onClick={() => setAll(true)}>全部 {files.length} 个</button>}
    </div>
  );
}

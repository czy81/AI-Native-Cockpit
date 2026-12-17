// 员工上报页（手机为主）：各景区、购物店的负责人填当天的数据和情况，点一下发布，驾驶舱立刻显示。
// 打开方式：驾驶舱网址后面加 /staff。第一次选一次自己负责的点位，之后打开就直接是自己的表单。
import { useEffect, useMemo, useState } from 'react';
import { accountsApi, actSafe, boardUrl, canBatch, changePhone, closeToast, signOut, staffUrl, submitReport, toast, useStore } from './store';
import { PasswordInput } from './ui';
import { onlineRegister } from './online';
import { pendingOf, shortCode, usedSeats } from './crew';
import type { Dept, Item, Me as Acc, Submission } from './store';
import Login from './Login';
import Devices from './Devices';
import type { FieldType, Line, Pri } from './engine/types';
import type { Field } from './engine/staff';
import { dayChoices, formFields, FRESH_MIN, freshField, MAX_EXTRA, showNum, spotName, subText, UNITS, withCalc } from './engine/staff';
import { dateKey } from './engine/util';
import { BrandMark, Icon } from './ui';
import { GoodsManager, ImportBox } from './Goods';
import type { Parsed } from './importer';
import { GOODS_KEY, goodsOf, hasStock } from './engine/stock';

const KEY = 'juwon.staff.v1';
interface Me { dept: string; item: string; by: string; }
const loadMe = (): Me | null => { try { const r = localStorage.getItem(KEY); return r ? (JSON.parse(r) as Me) : null; } catch { return null; } };
const saveMe = (m: Me) => { try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* 无痕模式 */ } };
const NONE: Submission[] = [];
const pris: [Pri, string][] = [['P0', '很急 · 今天要定'], ['P1', '本周内要定'], ['P2', '不急，排队']];
const dayText = () => new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' });

export default function StaffApp() {
  const s = useStore((x) => x);
  const [me, setMe] = useState<Me | null>(loadMe);
  const [picking, setPicking] = useState(!loadMe());

  // 本机后台这一套要登录；在线版用 claude.ai 账号，不是创始人那一边的人要先注册、等授权；演示模式不登录
  if (s.mode === 'local' && !s.me) return <Login what="staff" />;
  const crewOnly = s.mode === 'online' && !!s.crew && !s.crew.admin;

  // 登录的是店长或店员：点位和署名一律跟着账号走，不能自己改
  const acc = s.me;
  const pending = !!(acc && acc.role !== 'founder' && !acc.item); // 账号能用了，但创始人还没分点位
  const fixed = !!(acc && acc.role !== 'founder' && acc.dept && acc.item);
  const who: Me | null = fixed ? { dept: acc!.dept!, item: acc!.item!, by: acc!.name } : me;
  const dept = s.depts.find((d) => d.id === who?.dept);
  const item = dept?.items.find((i) => i.id === who?.item);
  const ready = !!(who && dept && item) && (fixed || !picking);

  return (
    <div className="staff">
      <header className="staff-top">
        <BrandMark />
        <div>
          <div className="brand-name">{s.company.name}</div>
          <div className="brand-sub">部门上报 · {dayText()}</div>
        </div>
        {crewOnly ? (acc && <span className="staff-back" title="用的是你现在登录的 claude.ai 账号">{acc.name}</span>)
          : acc ? <button className="staff-back" onClick={signOut} title={`${acc.name} · 退出登录`}>退出</button>
            : <a className="staff-back" href={boardUrl()} title="回驾驶舱">看板 →</a>}
      </header>

      {crewOnly && !acc
        ? <Register canWrite={s.status.canWrite} />
        : acc?.off && acc.role !== 'founder'
          ? <Stopped acc={acc} online={crewOnly} />
          : pending
        ? <Waiting acc={acc!} online={crewOnly} />
        : ready && dept && item
          ? <Form me={who!} acc={acc} dept={dept} item={item} onSwitch={fixed ? null : () => setPicking(true)} />
          : crewOnly ? <Waiting acc={acc!} online /> // 授权的点位被删了：当成还没授权
            : <Pick me={me} depts={s.depts} onDone={(m) => { saveMe(m); setMe(m); setPicking(false); }} />}

      {s.toast && <div className="toast" key={s.toast.id} onClick={closeToast}>{s.toast.text}</div>}
    </div>
  );
}

/* ---------------- 第一次：选点位 + 写名字（只选一次，之后记在这台手机上） ---------------- */
function Pick({ me, depts, onDone }: { me: Me | null; depts: Dept[]; onDone: (m: Me) => void }) {
  const [by, setBy] = useState(me?.by ?? '');
  const [sel, setSel] = useState<{ dept: string; item: string } | null>(me ? { dept: me.dept, item: me.item } : null);
  const [more, setMore] = useState(false);
  const order = [...depts].sort((a, b) => rank(a) - rank(b));
  const main = order.filter((d) => rank(d) < 2);
  const rest = main.length ? order.filter((d) => rank(d) === 2) : [];
  const ok = !!sel && by.trim().length > 0;
  const group = (d: Dept) => (
    <div key={d.id} className="staff-group" style={{ ['--c' as string]: d.color }}>
      <div className="staff-group-h"><Icon name={d.icon} color={d.color} />{d.name}</div>
      <div className="staff-spots">
        {d.items.map((it) => (
          <button key={it.id} className={'staff-spot' + (sel?.item === it.id ? ' on' : '')} onClick={() => setSel({ dept: d.id, item: it.id })}>
            {spotName(it)}
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <div className="staff-body">
      <div className="staff-h1">你负责哪个点位？</div>
      <div className="staff-tip">选一次就行，以后打开这个网址直接是你的上报表单。</div>
      {(main.length ? main : order).map(group)}
      {rest.length > 0 && !more && <button className="staff-more" onClick={() => setMore(true)}>其他点位（网店、账号、内部岗位）</button>}
      {more && rest.map(group)}
      <label className="staff-field">你的名字<input id="staff-by" value={by} onChange={(e) => setBy(e.target.value)} placeholder="上报人，比如 王磊" /></label>
      <button className="staff-send" disabled={!ok} onClick={() => sel && onDone({ ...sel, by: by.trim() })}>
        {ok ? '开始上报' : '选点位、写名字'}
      </button>
    </div>
  );
}
const rank = (d: Dept) => (d.template === 'scenic' ? 0 : d.template === 'shop' ? 1 : 2);

/* ---------------- 每天的上报表单 ---------------- */
type Row = { name: string; qty: string; amt: string };
const blankRow = (): Row => ({ name: '', qty: '', amt: '' });
const dayLabel = (k: string, today: string) => {
  const d = new Date(`${k}T12:00:00`);
  const md2 = `${d.getMonth() + 1}/${d.getDate()} 周${'日一二三四五六'[d.getDay()]}`;
  return k === today ? `今天 ${md2}` : md2;
};
const shortLabel = (f: Field | undefined, k: string) => (f?.label ?? k).replace(/^今日|^今天的/, '');

function Form({ me, acc, dept, item, onSwitch }: { me: Me; acc: Acc | null; dept: Dept; item: Item; onSwitch: (() => void) | null }) {
  const fields = useMemo(() => formFields(dept, item), [dept, item]);
  const subs = useStore((x) => x.subs) ?? NONE;
  const canWrite = useStore((x) => x.status.canWrite);
  const wxOn = useStore((x) => x.wxOn);
  const mode = useStore((x) => x.mode);
  const crewOnly = useStore((x) => x.mode === 'online' && !!x.crew && !x.crew.admin);
  const today = dateKey();
  const [day, setDay] = useState(today);
  const mine = useMemo(() => subs.filter((x) => x.item === item.id).slice().reverse(), [subs, item.id]);
  // 这一天已经生效的；补报还在等批的
  const done = mine.find((x) => x.day === day && !x.state);
  const waiting = mine.find((x) => x.day === day && x.state === 'wait');
  const shown = waiting ?? done;
  const last = mine.find((x) => !x.state);

  const [nums, setNums] = useState<Record<string, string>>({});
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [rows, setRows] = useState<Record<string, Row[]>>({});
  const [text, setText] = useState('');
  const [ask, setAsk] = useState('');
  const [pri, setPri] = useState<Pri>('P1');
  const [sending, setSending] = useState(false);
  const [sendErr, setSendErr] = useState('');
  // 货品清单：这个店填过的货品 / 菜品，最近卖过的排前面，带上次的单价（金额不填就按它算）
  const goods = goodsOf(item);
  const catalog = useMemo(() => {
    const m: Record<string, { name: string; price: number }[]> = {};
    // 购物店：货品清单里的先排（带单价），再加上报过、清单里还没有的
    if (goods.length) m[GOODS_KEY] = goods.filter((g) => !g.drop).map((g) => ({ name: g.name, price: g.price ?? 0 }));
    for (const x of mine) for (const [k, ls] of Object.entries(x.lines ?? {})) {
      const list = (m[k] ??= []);
      for (const l of ls) {
        const c = list.find((y) => y.name === l.name);
        if (!c) list.push({ name: l.name, price: l.qty ? l.amt / l.qty : 0 });
        else if (!c.price && l.qty) c.price = l.amt / l.qty;
      }
    }
    return m;
  }, [mine, goods]);
  // 「存 N」：这一天已经报过的，库存里已经减掉了，改报时要加回来看
  const stockOf = useMemo(() => {
    const back = new Map<string, number>();
    for (const l of done?.lines?.[GOODS_KEY] ?? []) back.set(l.name, (back.get(l.name) ?? 0) + l.qty);
    return new Map(goods.map((g) => [g.name, g.stock == null ? null : g.stock + (back.get(g.name) ?? 0)]));
  }, [goods, done]);
  const [saleImp, setSaleImp] = useState(false);
  // 销售单认出来了：填进货品明细（清单里有的填数，没有的加一行），成交单数、进店人数没填的也填上
  function fillSales(p: Parsed) {
    setRows((r) => {
      const cur = [...(r[GOODS_KEY] ?? [])];
      for (const l of p.sales) {
        const row = { name: l.name, qty: l.qty ? String(l.qty) : '', amt: l.amt != null ? String(Math.round(l.amt * 100) / 100) : '' };
        const i = cur.findIndex((x) => x.name.trim() === l.name);
        if (i >= 0) cur[i] = row; else cur.push(row);
      }
      return { ...r, [GOODS_KEY]: cur };
    });
    const t = p.totals;
    setNums((n) => ({ ...n, ...(t.orders != null && !n.orders?.trim() ? { orders: String(t.orders) } : {}), ...(t.visits != null && !n.visits?.trim() ? { visits: String(t.visits) } : {}) }));
    toast(`销售单填进去了：${p.sales.length} 件货品。看一眼没问题再点发布`);
    return true;
  }
  // 清单变了（数据刚到、别人报了新货品）才重新铺表格
  const catalogSig = Object.entries(catalog).map(([k, v]) => `${k}:${v.length}`).join(',');
  // 这一天已经报过：把报过的数填回表单，改一下再发就是更正。「桌位数」这类不常变的，自动带上次的
  useEffect(() => {
    const n: Record<string, string> = shown ? Object.fromEntries(Object.entries(shown.nums).map(([k, v]) => [k, String(v)])) : {};
    if (!shown && last) for (const f of fields) if (f.keep && last.nums[f.key] != null) n[f.key] = String(last.nums[f.key]);
    setNums(n);
    setTexts(shown?.texts ?? {});
    // 明细：报过的照填回去；清单里其他货品也列出来（空着），只填今天卖了的
    const r0: Record<string, Row[]> = {};
    for (const f of fields) if (f.type === 'lines') {
      const had = (shown?.lines?.[f.key] ?? []).map((l) => ({ name: l.name, qty: String(l.qty || ''), amt: String(l.amt || '') }));
      r0[f.key] = [...had, ...(catalog[f.key] ?? []).filter((c) => !had.some((h) => h.name === c.name)).map((c) => ({ name: c.name, qty: '', amt: '' }))];
    }
    setRows(r0);
    setText(shown?.text ?? '');
  }, [shown?.id, item.id, day, catalogSig]); // eslint-disable-line react-hooks/exhaustive-deps

  const parsedLines = useMemo(() => {
    const out: Record<string, Line[]> = {};
    for (const [k, rs] of Object.entries(rows)) {
      const price = (n: string) => catalog[k]?.find((c) => c.name === n)?.price ?? 0;
      const ls = rs.map((r) => {
        const name = r.name.trim(), qty = Number(r.qty) || 0;
        const amt = r.amt.trim() ? Number(r.amt) || 0 : Math.round(qty * price(name) * 100) / 100; // 金额没填：件数 × 上次单价
        return { name, qty, amt };
      }).filter((l) => l.name && (l.qty || l.amt));
      if (ls.length) out[k] = ls;
    }
    return out;
  }, [rows, catalog]);
  const parsedNums = useMemo(() => {
    const out: Record<string, number> = {};
    for (const f of fields) {
      if (f.calc || f.type === 'text' || f.type === 'lines') continue;
      const v = Number(nums[f.key]);
      if (nums[f.key]?.trim() && Number.isFinite(v)) out[f.key] = v;
    }
    return out;
  }, [fields, nums]);
  const live = useMemo(() => withCalc(fields, parsedNums, parsedLines), [fields, parsedNums, parsedLines]);
  const main = fields.find((f) => f.main);
  const filled = Object.keys(parsedNums).length > 0 || Object.keys(parsedLines).length > 0 || Object.values(texts).some((v) => v.trim());
  const ok = (filled || text.trim().length > 0) && !sending;
  const late = day !== today;
  const orig = useStore(canBatch); // 原始创始人：任何以前的日子都能改，不用批
  const needOk = late && !orig;

  async function send() {
    if (!ok) return;
    setSending(true);
    setSendErr('');
    const tx = Object.fromEntries(Object.entries(texts).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
    try {
      const r = await submitReport({ dept: dept.id, item: item.id, by: me.by, nums: parsedNums, text: text.trim(), day,
        ...(Object.keys(tx).length ? { texts: tx } : {}), ...(Object.keys(parsedLines).length ? { lines: parsedLines } : {}),
        ask: ask.trim() ? { title: ask.trim(), pri } : undefined });
      if (r) { setAsk(''); if (needOk) toast(`${dayLabel(day, today)} 的补报发出去了，原始创始人批准后才进看板`); else if (late) toast(`${dayLabel(day, today)} 的数改好了，看板已经更新`); }
      else setSendErr('没发出去，填的内容还在，再点一次试试');
    } catch {
      // 网络断了之类：不能让按钮一直卡在「发布中…」
      setSendErr('没发出去，可能是网络断了。填的内容还在，连上再点一次');
    } finally {
      setSending(false);
    }
  }

  const secs = [...new Set(fields.map((f) => f.section ?? ''))];
  const sumOf = (k: string) => (parsedLines[k] ?? []).reduce((a, l) => a + l.amt, 0);
  const canManage = mode === 'local' ? acc?.role === 'lead' || acc?.role === 'founder' : !crewOnly;

  return (
    <div className="staff-body">
      <div className="staff-spot-h" style={{ ['--c' as string]: dept.color }}>
        <Icon name={dept.icon} color={dept.color} />
        <div>
          <div className="staff-h1">{spotName(item)}</div>
          <div className="staff-tip">{me.by} · {dept.name}</div>
        </div>
        {onSwitch && <button className="staff-switch" onClick={onSwitch}>换点位</button>}
      </div>

      <label className="staff-field">上报日期
        <select id="staff-day" value={day} onChange={(e) => setDay(e.target.value)}>
          {[...dayChoices(), ...(dayChoices().includes(day) ? [] : [day])].map((k) => <option key={k} value={k}>{dayLabel(k, today)}{k !== today ? ' · 补报' : ''}</option>)}
        </select>
        {orig && <span className="staff-hint">更早的日子：<input id="staff-day-any" type="date" max={today} value={day} onChange={(e) => e.target.value && e.target.value <= today && setDay(e.target.value)} /></span>}
        {late && <span className="staff-hint">{orig ? '你是原始创始人：改以前的数直接生效，不用批' : '补报和改以前的数，要原始创始人批准后才进看板'}</span>}
      </label>

      {waiting && <div className="staff-warn">这一天的补报已经发了，等原始创始人批（{waiting.todoCode}）。再发一次会替换掉这条。</div>}
      {done && !waiting && <div className="staff-ok">{late ? '这一天已报 ✓' : '今天已报 ✓'} {new Date(done.at).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })} 发布{done.todoCode && !done.late ? ` · 已请创始人拍板 ${done.todoCode}` : ''}<span>{needOk ? '改了再发要原始创始人批' : late ? '改一下再发就是更正这一天的数' : '改一下再发就是更正今天的数'}</span></div>}
      {!canWrite && <div className="staff-warn">这个页面现在只能查看，发不出去。</div>}

      {secs.map((sec) => (
        <div key={sec} className={sec ? 'staff-sec' : undefined}>
          {sec && <div className="staff-group-h">{sec}</div>}
          <div className="staff-nums">
            {fields.filter((f) => (f.section ?? '') === sec && f.type !== 'lines' && f.type !== 'text').map((f) => (
              <label className={'staff-field' + (f.calc ? ' calc' : '')} key={f.key}>
                {f.label}{f.main && <b> · 看板用这个数</b>}{f.custom && <i className="staff-tag">店里加的</i>}{f.drop && <i className="staff-tag">等批准删除</i>}
                {f.calc
                  ? <div className="staff-calc">{live[f.key] != null ? showNum(f, live[f.key]) : '—'}</div>
                  : <input id={'f-' + f.key} type="number" inputMode="decimal" step="any" min="0" value={nums[f.key] ?? ''}
                      placeholder={f.main && SUM_HINT[f.key] && parsedLines[SUM_HINT[f.key]] ? `不填＝明细合计 ${showNum(f, sumOf(SUM_HINT[f.key]))}` : f.unit ? `单位：${f.unit}` : ''}
                      onChange={(e) => setNums((n) => ({ ...n, [f.key]: e.target.value }))} />}
                {(f.hint || f.calc) && <span className="staff-hint">{f.calc ? `自动算：${f.hint}` : f.hint}</span>}
              </label>
            ))}
          </div>
          {fields.filter((f) => (f.section ?? '') === sec && f.type === 'text').map((f) => (
            <label className="staff-field" key={f.key}>{f.label}{f.custom && <i className="staff-tag">店里加的</i>}{f.drop && <i className="staff-tag">等批准删除</i>}
              <input id={'f-' + f.key} value={texts[f.key] ?? ''} maxLength={200} placeholder={f.hint ?? ''} onChange={(e) => setTexts((t) => ({ ...t, [f.key]: e.target.value }))} />
            </label>
          ))}
          {fields.filter((f) => (f.section ?? '') === sec && f.type === 'lines').map((f) => (
            <div key={f.key}>
              <Lines f={f} rows={rows[f.key] ?? []} catalog={catalog[f.key] ?? []} total={sumOf(f.key)}
                set={(rs) => setRows((r) => ({ ...r, [f.key]: rs }))}
                stock={f.key === GOODS_KEY && hasStock(dept, item) ? stockOf : undefined}
                onUpload={f.key === GOODS_KEY && hasStock(dept, item) && !saleImp ? () => setSaleImp(true) : undefined} />
              {f.key === GOODS_KEY && saleImp && <ImportBox purpose="sales" dept={dept} item={item} by={me.by} goods={goods} onApply={fillSales} onClose={() => setSaleImp(false)} />}
            </div>
          ))}
        </div>
      ))}

      <label className="staff-field">{late ? '那天的情况' : '今天的情况'}<span className="staff-hint">天气、客流、项目停运、投诉、团队情况，想到什么写什么</span>
        <textarea id="staff-text" value={text} onChange={(e) => setText(e.target.value)} placeholder="例：风大，海上项目全天停运，只开沙滩和观景台；两个团队投诉排队久。" />
      </label>

      <label className="staff-field ask">要创始人拍板的事<span className="staff-hint">填了就直接送到创始人那里等拍板，不填就不送</span>
        <textarea id="staff-ask" value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="例：周六预计超承载，想加开 2 个检票口，需要加 4 个临时人员。" />
      </label>
      {ask.trim() && <div className="seg staff-pri">{pris.map(([p, l]) => <button key={p} className={pri === p ? 'on' : ''} onClick={() => setPri(p)}>{p} {l}</button>)}</div>}

      {sendErr && <div className="login-err">{sendErr}</div>}
      <button className="staff-send" disabled={!ok || !canWrite} onClick={send}>
        {sending ? '发布中…' : needOk ? `发补报 · ${dayLabel(day, today)} · 等批准` : late ? `改 ${dayLabel(day, today)} 的数` : done ? '更新今天的上报' : `发布${main && live[main.key] != null ? ` · ${shortLabel(main, main.key)} ${showNum(main, live[main.key])}` : ''}`}
      </button>
      <div className="staff-tip center">{needOk ? '原始创始人批准后才进看板' : crewOnly ? '发布后创始人一打开看板就能看到' : '发布后创始人的看板上立刻就能看到'}</div>

      {canManage && <FieldManager dept={dept} item={item} by={me.by} />}
      {canManage && hasStock(dept, item) && <GoodsManager dept={dept} item={item} by={me.by} />}

      {acc && wxOn && !acc.wx && <a className="staff-bind" href="/api/wx/bind">绑定微信 · 以后扫一下就能登录</a>}
      {acc?.wx && <div className="staff-tip center">已绑微信，下次可以直接用微信登录</div>}
      {acc && !crewOnly && <PhoneBind acc={acc} />}
      {acc && !crewOnly && <Devices fold />}

      {acc?.role === 'lead' && (crewOnly ? <OnlineMates acc={acc} spot={spotName(item)} /> : <Mates acc={acc} spot={spotName(item)} />)}

      {mine.length > 0 && (
        <div className="staff-past">
          <div className="staff-group-h">{acc && !crewOnly ? '这个店最近的上报' : '我最近的上报'}</div>
          {mine.slice(0, 8).map((x) => (
            <div className="staff-past-row" key={x.id}>
              <span className="mono">{x.day.slice(5)}</span>
              <div>
                {acc && !crewOnly && <div className="staff-by">{x.by} 发的{x.late && ' · 补报'}{x.state === 'wait' && <i className="staff-tag">等批准</i>}{x.state === 'no' && <i className="staff-tag no">被驳回</i>}</div>}
                <div>{subText(x, dept) || '（没填数）'}</div>
                {x.text && <div className="muted">{x.text}</div>}
                {x.ask && <div className="staff-asked">请创始人拍板：{x.ask.title}</div>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
/** 主数字没填时用哪个明细加总（和 engine/staff.ts 的 SUM_TO 反过来） */
const SUM_HINT: Record<string, string> = { sales: 'lines', r_sales: 'r_lines' };

/* ---------------- 明细行：货品 / 菜品，一行一个 ----------------
   货品多的店（기념품점上百件）：清单自动记住，只填今天卖了的；超过 8 件有搜索，超过 30 件先收起；可以从收银表格整段粘贴 */
const PAGE = 30;
function Lines({ f, rows, catalog, total, set, stock, onUpload }: { f: Field; rows: Row[]; catalog: { name: string; price: number }[]; total: number; set: (r: Row[]) => void;
  stock?: Map<string, number | null>; onUpload?: () => void }) {
  const [q, setQ] = useState('');
  const [onlyFilled, setOnlyFilled] = useState(false);
  const [more, setMore] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [paste, setPaste] = useState('');
  const list = rows.length ? rows : [blankRow()];
  const isFilled = (r: Row) => !!(r.qty.trim() || r.amt.trim());
  const filledN = list.filter((r) => r.name.trim() && isFilled(r)).length;
  const price = (n: string) => catalog.find((c) => c.name === n.trim())?.price ?? 0;
  const put = (i: number, p: Partial<Row>) => set(list.map((r, k) => (k === i ? { ...r, ...p } : r)));
  const big = list.length > 8;
  // 显示哪些行：搜索 / 只看已填；新加的空行（没名字）一直显示
  let idx = list.map((_, i) => i).filter((i) => {
    const r = list[i];
    if (!r.name.trim()) return true;
    if (onlyFilled && !isFilled(r)) return false;
    return !q.trim() || r.name.toLowerCase().includes(q.trim().toLowerCase());
  });
  const hidden = !more && !q.trim() && !onlyFilled && idx.length > PAGE ? idx.length - PAGE : 0;
  if (hidden) idx = idx.slice(0, PAGE);
  const qtyName = f.unit === '份' ? '份数' : '件数';

  function doPaste() {
    // 每行：名称 数量 金额（金额可以不写）。用 Tab、逗号或空格隔开都行
    const next = [...list.filter((r) => r.name.trim() || isFilled(r))];
    let n = 0;
    for (const line of paste.split(/\r?\n/)) {
      const parts = line.trim().split(/\t|,|，|\s{1,}/).filter(Boolean);
      if (!parts.length) continue;
      const nums = [] as string[];
      while (parts.length > 1 && /^[\d.]+$/.test(parts[parts.length - 1]) && nums.length < 2) nums.unshift(parts.pop()!.replace(/,/g, ''));
      const name = parts.join(' ').slice(0, 30);
      if (!name || !nums.length) continue;
      const row = { name, qty: nums[0] ?? '', amt: nums[1] ?? '' };
      const i = next.findIndex((r) => r.name.trim() === name);
      if (i >= 0) next[i] = row; else next.push(row);
      n++;
    }
    set(next);
    setPaste(''); setPasting(false);
    toast(n ? `认出 ${n} 件货品，已经填进去了` : '没认出来：每行写「名称 数量 金额」');
  }

  return (
    <div className="staff-field staff-lines">
      <div>{f.label}{f.custom && <i className="staff-tag">店里加的</i>}{f.drop && <i className="staff-tag">等批准删除</i>}
        <span className="staff-hint">{rows.length > 1 ? `清单 ${list.filter((r) => r.name.trim()).length} 件 · 今天填了 ${filledN} 件 · 只填卖了的，没卖的空着` : f.hint}</span></div>
      {big && (
        <div className="line-tools">
          <input id={`${f.key}-q`} value={q} placeholder="搜货品名称" onChange={(e) => setQ(e.target.value)} />
          <div className="seg"><button className={!onlyFilled ? 'on' : ''} onClick={() => setOnlyFilled(false)}>全部</button><button className={onlyFilled ? 'on' : ''} onClick={() => setOnlyFilled(true)}>已填 {filledN}</button></div>
        </div>
      )}
      <div className="line-row line-h"><span>名称</span><span>{qtyName}</span><span>金额（元）</span><span /></div>
      {idx.map((i) => {
        const r = list[i];
        const p = price(r.name);
        const known = catalog.some((c) => c.name === r.name.trim());
        return (
          <div className={'line-row' + (isFilled(r) ? ' filled' : '')} key={i}>
            {known ? <span className="line-name">{r.name}{stock?.get(r.name.trim()) != null && <small className={(Number(r.qty) || 0) > (stock.get(r.name.trim()) ?? 0) ? 'stock-low' : ''}>存 {stock.get(r.name.trim())}</small>}</span>
              : <input id={`${f.key}-n${i}`} value={r.name} maxLength={30} placeholder={f.unit === '份' ? '菜名' : '货品名称'} onChange={(e) => put(i, { name: e.target.value })} />}
            <input id={`${f.key}-q${i}`} type="number" inputMode="decimal" min="0" step="any" value={r.qty} placeholder={f.unit || '数量'} onChange={(e) => put(i, { qty: e.target.value })} />
            <input id={`${f.key}-a${i}`} type="number" inputMode="decimal" min="0" step="any" value={r.amt}
              placeholder={p && r.qty ? `≈${Math.round(p * Number(r.qty))}` : p ? `单价${Math.round(p)}` : '¥'} onChange={(e) => put(i, { amt: e.target.value })} />
            <button className="line-x" aria-label={known ? '清空这一行' : '删这一行'} onClick={() => (known ? put(i, { qty: '', amt: '' }) : set(list.filter((_, k) => k !== i)))}>×</button>
          </div>
        );
      })}
      {hidden > 0 && <button className="staff-more" onClick={() => setMore(true)}>还有 {hidden} 件，展开全部（或者用上面的搜索）</button>}
      {q.trim() && !idx.some((i) => list[i].name.trim()) && <div className="staff-hint">清单里没有「{q.trim()}」，点「＋新货品」加一行</div>}
      {pasting && (
        <div className="acc-add">
          <div className="staff-hint">从收银系统或表格复制，每行一件：名称 数量 金额（金额可以不写，按上次单价算）。清单里有的货品会更新，没有的会加进去。</div>
          <textarea id={`${f.key}-paste`} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'엽서\t3\t8400\n에코백\t1\t12600'} />
          <div className="row"><button className="btn" onClick={() => setPasting(false)}>取消</button><button className="btn pri-o" disabled={!paste.trim()} onClick={doPaste}>填进去</button></div>
        </div>
      )}
      <div className="line-foot">
        <div className="row">
          <button className="btn sm" onClick={() => { set([...list, blankRow()]); setQ(''); setOnlyFilled(false); }}>＋新货品</button>
          {!pasting && <button className="btn sm" onClick={() => setPasting(true)}>从表格粘贴</button>}
          {onUpload && <button className="btn sm" onClick={onUpload}>上传销售单</button>}
        </div>
        {total > 0 && <span className="mono">合计 ¥{Math.round(total).toLocaleString('en-US')}</span>}
      </div>
    </div>
  );
}

/* ---------------- 店长管上报项目：加项马上生效；删项要原始创始人批 ---------------- */
const typeNames: [FieldType, string][] = [['num', '数字'], ['text', '文字'], ['lines', '明细（名称 + 数量 + 金额）']];
function FieldManager({ dept, item, by }: { dept: Dept; item: Item; by: string }) {
  const s = useStore((x) => x);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState('');
  const [type, setType] = useState<FieldType>('num');
  const [unit, setUnit] = useState('');
  const [section, setSection] = useState(item.parts?.[0]?.name ?? '');
  const [hint, setHint] = useState('');
  const [dropping, setDropping] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  const fields = formFields(dept, item);
  const orig = canBatch(s);
  const extra = fields.filter((f) => f.custom).length;

  async function add() {
    if (!label.trim()) return;
    const r = await actSafe({ type: 'fieldAdd', by, field: { dept: dept.id, item: item.id, label: label.trim(), unit: type === 'text' ? '' : unit, type, section: section || undefined, hint: hint.trim() || undefined } });
    if (r) { toast(`加好了「${label.trim()}」，表单里马上就有`); setLabel(''); setHint(''); setAdding(false); }
  }
  async function drop(f: Field) {
    const now = f.custom && freshField(s, item, f.key);
    const r = await actSafe({ type: 'fieldDrop', by, dept: dept.id, item: item.id, key: f.key, why: why.trim() || undefined });
    if (r) toast(now || orig ? `「${f.label}」删了` : `已申请删「${f.label}」，等原始创始人批`);
    setDropping(null); setWhy('');
  }

  if (!open) return <button className="staff-more" onClick={() => setOpen(true)}>管理上报项目（加项、删项）</button>;
  return (
    <div className="staff-mates">
      <div className="staff-group-h">{spotName(item)} 的上报项目</div>
      <div className="staff-hint">加项马上生效；删项要原始创始人批准（刚加 {FRESH_MIN} 分钟内、还没人填过的可以直接删）。加了不能改名、改单位，要改就再加一项。</div>
      {[...new Set(fields.map((f) => f.section ?? ''))].map((sec) => (
        <div key={sec}>
          {sec && <div className="staff-hint" style={{ margin: '8px 0 4px' }}>{sec}</div>}
          {fields.filter((f) => (f.section ?? '') === sec).map((f) => (
            <div className="mate-row" key={f.key}>
              <div className="acc-name">{f.label}{f.unit && <span className="mono">{f.unit}</span>}
                {f.calc && <span className="acc-tag">自动算</span>}{f.type === 'lines' && <span className="acc-tag">明细</span>}{f.type === 'text' && <span className="acc-tag">文字</span>}
                {f.custom && <span className="acc-tag">{f.custom.by} 加的</span>}{f.drop && <span className="acc-tag">等批准删除</span>}</div>
              {f.lock ? <span className="staff-hint">主数字，不能删</span>
                : f.drop ? <span className="staff-hint">等原始创始人批</span>
                  : dropping === f.key
                    ? <div className="row">
                        <input id={`why-${f.key}`} value={why} maxLength={100} placeholder="原因（选填）" onChange={(e) => setWhy(e.target.value)} />
                        <button className="btn sm danger" onClick={() => drop(f)}>{(f.custom && freshField(s, item, f.key)) || orig ? '真的删' : '提交申请'}</button>
                        <button className="btn sm" onClick={() => setDropping(null)}>取消</button>
                      </div>
                    : <button className="btn sm" onClick={() => { setDropping(f.key); setWhy(''); }}>{(f.custom && freshField(s, item, f.key)) || orig ? '删除' : '申请删除'}</button>}
            </div>
          ))}
        </div>
      ))}
      {adding ? (
        <div className="acc-add">
          <label className="staff-field">名称<input id="fa-label" value={label} maxLength={16} placeholder="比如 索道人数、导游人数、停车收入" onChange={(e) => setLabel(e.target.value)} /></label>
          <label className="staff-field">类型
            <select id="fa-type" value={type} onChange={(e) => setType(e.target.value as FieldType)}>{typeNames.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </label>
          {type !== 'text' && (
            <label className="staff-field">单位{type === 'lines' && <span className="staff-hint">数量的单位，金额固定是元</span>}
              <select id="fa-unit" value={unit} onChange={(e) => setUnit(e.target.value)}>{UNITS.map((u) => <option key={u} value={u}>{u || '（没有单位）'}</option>)}</select>
            </label>
          )}
          {!!item.parts?.length && (
            <label className="staff-field">加在哪一段
              <select id="fa-sec" value={section} onChange={(e) => setSection(e.target.value)}>{item.parts.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}</select>
            </label>
          )}
          <label className="staff-field">填写说明<span className="staff-hint">选填，显示在输入框下面</span><input id="fa-hint" value={hint} maxLength={40} onChange={(e) => setHint(e.target.value)} /></label>
          <div className="staff-tip">加了以后不能改名、改单位，确认没写错再点。</div>
          <div className="row">
            <button className="btn" onClick={() => setAdding(false)}>取消</button>
            <button className="btn pri-o" disabled={!label.trim()} onClick={add}>加上</button>
          </div>
        </div>
      ) : extra < MAX_EXTRA
        ? <button className="staff-bind" onClick={() => setAdding(true)}>＋加一项</button>
        : <div className="staff-tip center">已经加了 {MAX_EXTRA} 项，到上限了</div>}
      <button className="staff-more" onClick={() => setOpen(false)}>收起</button>
    </div>
  );
}

/* ---------------- 账号能用了，但创始人还没分点位 ---------------- */
function Waiting({ acc, online }: { acc: Acc; online: boolean }) {
  if (online) {
    return (
      <div className="staff-body">
        <div className="staff-h1">注册好了，等授权</div>
        <div className="staff-tip">把你的名字和下面的编号告诉创始人或你们店长。他们点一下「授权」，这个页面会自己变成你点位的上报表单，不用刷新。</div>
        <div className="staff-wait">
          <div className="muted">你的编号</div>
          <div className="mono big">{acc.login}</div>
          <div className="muted">{acc.name}</div>
        </div>
        <Rename name={acc.name} />
      </div>
    );
  }
  return (
    <div className="staff-body">
      <div className="staff-h1">注册好了，等授权</div>
      <div className="staff-tip">你的账号已经能用了，只是还没定你管哪个店。把你的名字和邮箱告诉创始人或你们店长，他们点一下「授权」，这个页面会自己变成你的上报表单，不用刷新。</div>
      <div className="staff-wait">
        <div className="muted">你的账号</div>
        <div className="mono big">{acc.email ?? acc.login}</div>
        <div className="muted">{acc.name}</div>
      </div>
    </div>
  );
}

/* ---------------- 在线版：第一次打开，写个名字注册 ---------------- */
function Register({ canWrite }: { canWrite: boolean }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ok = name.trim().length > 0 && !busy && canWrite;
  async function go() {
    if (!ok) return;
    setBusy(true); setErr('');
    try { await onlineRegister(name); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }
  return (
    <div className="staff-body">
      <div className="staff-h1">第一次来？注册一下</div>
      <div className="staff-tip">用的是你现在登录的 claude.ai 账号，不用另设密码。写上你的名字，注册完等创始人或店长给你开点位。</div>
      {!canWrite && <div className="staff-warn">你现在打开这个页面只有「查看」权限，注册不了。请创始人在 claude.ai 的「分享」里把你设成「参与者」（Contributor）。</div>}
      <label className="staff-field">你的名字<input id="reg-name" value={name} maxLength={20} placeholder="比如 王磊" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && go()} /></label>
      {err && <div className="login-err">{err}</div>}
      <button className="staff-send" disabled={!ok} onClick={go}>{busy ? '注册中…' : '注册'}</button>
    </div>
  );
}

function Rename({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(name);
  if (!open) return <button className="staff-more" onClick={() => setOpen(true)}>名字写错了？改一下</button>;
  return (
    <div className="acc-add">
      <label className="staff-field">你的名字<input id="re-name" value={v} maxLength={20} onChange={(e) => setV(e.target.value)} /></label>
      <div className="row">
        <button className="btn" onClick={() => setOpen(false)}>取消</button>
        <button className="btn pri-o" disabled={!v.trim()} onClick={() => onlineRegister(v).then(() => setOpen(false), (e) => toast(e instanceof Error ? e.message : String(e)))}>保存</button>
      </div>
    </div>
  );
}

function Stopped({ acc, online }: { acc: Acc; online: boolean }) {
  return (
    <div className="staff-body">
      <div className="staff-h1">这个账号暂停上报了</div>
      <div className="staff-tip">{acc.byName ? `${acc.byName}（店长）` : '创始人'}暂时停了你的上报权限{online ? '，或者店长的名额满了' : ''}。有问题直接找他，恢复后这个页面会自己变回上报表单。</div>
      <div className="staff-wait"><div className="muted">你的编号</div><div className="mono big">{acc.login}</div><div className="muted">{acc.name}</div></div>
    </div>
  );
}

/* ---------------- 在线版：店长把注册了的人拉进自己店 ---------------- */
function OnlineMates({ acc, spot }: { acc: Acc; spot: string }) {
  const crew = useStore((x) => x.crew);
  const [kick, setKick] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [err, setErr] = useState('');
  if (!crew) return null;
  const mine = Object.entries(crew.leads[acc.id] ?? {}).filter(([id]) => crew.people[id] && !crew.grants[id]).sort((a, b) => a[1].at.localeCompare(b[1].at));
  const used = usedSeats(crew, acc.id);
  const max = acc.seats ?? 3;
  const waiting = pendingOf(crew).filter((id) => id !== acc.id);
  const run = (b: Record<string, unknown>) => { setErr(''); accountsApi(b).catch((e) => setErr(e instanceof Error ? e.message : String(e))); };

  return (
    <div className="staff-mates">
      <div className="staff-group-h">{spot} 的人（{used}/{max}）<span className="staff-hint">你拉进来的人，和你一样能填这个店的上报</span></div>
      {err && <div className="login-err">{err}</div>}
      {mine.map(([id, p]) => (
        <div className={'mate-row' + (p.off ? ' off' : '')} key={id}>
          <div className="acc-name">{crew.people[id]?.name}<span className="mono">{shortCode(id)}</span>{p.off && <span className="acc-tag">已停用</span>}</div>
          <div className="row">
            <button className="btn sm" onClick={() => run({ do: 'off', id, off: !p.off })}>{p.off ? '恢复' : '停用'}</button>
            {kick === id
              ? <button className="btn sm danger" onClick={() => { setKick(null); run({ do: 'remove', id }); }}>真的移出</button>
              : <button className="btn sm" onClick={() => setKick(id)}>移出</button>}
          </div>
        </div>
      ))}

      {picking ? (
        <div className="acc-add">
          <div className="staff-tip">让同事先打开同一个链接、写名字注册，他就会出现在这里。核对名字和编号再点。</div>
          {waiting.length === 0 && <div className="staff-tip center">现在没有等授权的人</div>}
          {waiting.map((id) => (
            <div className="mate-row" key={id}>
              <div className="acc-name">{crew.people[id]?.name}<span className="mono">{shortCode(id)}</span></div>
              <button className="btn sm pri-o" onClick={() => { run({ do: 'take', id }); setPicking(false); }}>拉进 {spot}</button>
            </div>
          ))}
          <div className="row"><button className="btn" onClick={() => setPicking(false)}>收起</button></div>
        </div>
      ) : used < max
        ? <button className="staff-bind" onClick={() => setPicking(true)}>授权一个同事 · 还能加 {max - used} 个</button>
        : <div className="staff-tip center">名额满了（{used}/{max}），还要加人找创始人</div>}
    </div>
  );
}

/* ---------------- 店长管自己店里的人：把注册了的同事授权进店 ---------------- */
function Mates({ acc, spot }: { acc: Acc; spot: string }) {
  const [list, setList] = useState<Acc[] | null>(null);
  const [picking, setPicking] = useState(false);
  const [shown, setShown] = useState<{ name: string; login: string; pw: string } | null>(null);
  const [kick, setKick] = useState<string | null>(null);
  const [err, setErr] = useState('');

  const reload = () => accountsApi<{ accounts: Acc[] }>().then((r) => setList(r.accounts)).catch((e) => setErr(e instanceof Error ? e.message : String(e)));
  useEffect(() => { void reload(); }, []);
  useEffect(() => { if (picking) void reload(); }, [picking]); // 打开时再拉一次，刚注册的人也看得到

  const mates = (list ?? []).filter((a) => a.by === acc.id);
  const waiting = (list ?? []).filter((a) => a.id !== acc.id && !a.item && a.role !== 'founder');
  const used = mates.filter((a) => !a.off).length;
  const max = acc.seats ?? 3;

  async function run(b: Record<string, unknown>, after?: (r: { password?: string }) => void) {
    setErr('');
    try {
      const r = await accountsApi<{ password?: string }>(b);
      after?.(r);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div className="staff-mates">
      <div className="staff-group-h">{spot} 的人（{used}/{max}）<span className="staff-hint">你授权进来的人，和你一样能填这个店的上报</span></div>
      {err && <div className="login-err">{err}</div>}

      {shown && (
        <div className="pw-shown">
          <div><b>{shown.name}</b> 的新密码 —— 只显示这一次</div>
          <div className="mono pw-line">账号 {shown.login}　新密码 {shown.pw}</div>
          <div className="row">
            <button className="btn sm pri-o" onClick={() => { void navigator.clipboard?.writeText(`上报地址：${staffUrl()}\n账号：${shown.login}\n新密码：${shown.pw}`); toast('已复制，直接发给本人'); }}>复制地址和密码</button>
            <button className="btn sm" onClick={() => setShown(null)}>知道了</button>
          </div>
        </div>
      )}

      {mates.map((m) => (
        <div className={'mate-row' + (m.off ? ' off' : '')} key={m.id}>
          <div className="acc-name">{m.name}<span className="mono">{m.email ?? m.login}</span>{m.off && <span className="acc-tag">已停用</span>}</div>
          <div className="row">
            <button className="btn sm" onClick={() => run({ do: 'reset', id: m.id }, (r) => { if (r.password) setShown({ name: m.name, login: m.email ?? m.login, pw: r.password }); })}>重置密码</button>
            <button className="btn sm" onClick={() => run({ do: 'off', id: m.id, off: !m.off })}>{m.off ? '恢复' : '停用'}</button>
            {kick === m.id
              ? <button className="btn sm danger" onClick={() => { setKick(null); void run({ do: 'remove', id: m.id }); }}>真的移出</button>
              : <button className="btn sm" onClick={() => setKick(m.id)}>移出</button>}
          </div>
        </div>
      ))}

      {picking ? (
        <div className="acc-add">
          <div className="staff-tip">让同事先打开上报链接、用邮箱注册，他就会出现在这里。核对名字和邮箱再点。</div>
          {waiting.length === 0 && <div className="staff-tip center">现在没有等授权的人</div>}
          {waiting.map((w) => (
            <div className="mate-row" key={w.id}>
              <div className="acc-name">{w.name}<span className="mono">{w.email}</span></div>
              <button className="btn sm pri-o" onClick={() => { void run({ do: 'take', id: w.id }); setPicking(false); }}>授权进 {spot}</button>
            </div>
          ))}
          <div className="row"><button className="btn" onClick={() => setPicking(false)}>收起</button></div>
        </div>
      ) : used < max
        ? <button className="staff-bind" onClick={() => setPicking(true)}>授权一个同事 · 还能加 {max - used} 个</button>
        : <div className="staff-tip center">名额满了（{used}/{max}），还要加人找创始人</div>}
    </div>
  );
}

/** 138****8000：自己看也只露头尾，旁边有人也不怕 */
export const maskPhone = (p?: string) => (p ? (p.length > 7 ? `${p.slice(0, 3)}****${p.slice(-4)}` : p) : '');
/** 绑手机号：忘了密码时能用手机号找回。点开才出表单，不占地方 */
function PhoneBind({ acc }: { acc: Acc }) {
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const p = phone.replace(/[\s\-()]/g, '');
  const bad = p.length > 0 && !/^\+?\d{7,15}$/.test(p);
  const ok = p.length > 0 && !bad && pw.length > 0 && !busy;
  async function go() {
    setBusy(true); setErr('');
    try { await changePhone(p, pw); setOpen(false); setPhone(''); setPw(''); toast('手机号绑好了，忘了密码可以用它找回'); }
    catch (e) { setErr(e instanceof Error ? e.message : '没绑成'); }
    finally { setBusy(false); }
  }
  if (!open) {
    return acc.phone
      ? <div className="staff-tip center">已绑手机 {maskPhone(acc.phone)} · <button className="link-btn" onClick={() => setOpen(true)}>换一个</button></div>
      : <button className="staff-bind phone" onClick={() => setOpen(true)}>绑定手机号 · 忘了密码时能用它找回</button>;
  }
  return (
    <div className="staff-phone">
      <label className="staff-field">手机号
        <input id="my-phone" type="tel" inputMode="tel" autoComplete="tel" value={phone} className={bad ? 'bad' : ''} placeholder="比如 13800138000" onChange={(e) => setPhone(e.target.value)} />
        {bad && <div className="field-bad">手机号格式不对</div>}
      </label>
      <label className="staff-field">当前密码
        <PasswordInput id="my-phone-pw" value={pw} onChange={setPw} autoComplete="current-password" placeholder="确认是你本人" />
      </label>
      {err && <div className="login-err">{err}</div>}
      <div className="staff-phone-acts">
        <button className="btn" onClick={() => { setOpen(false); setErr(''); }}>取消</button>
        <button className="btn pri-o" disabled={!ok} onClick={go}>{busy ? '保存中…' : '保存'}</button>
      </div>
    </div>
  );
}

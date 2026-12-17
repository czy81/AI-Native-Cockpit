// 总览页上半部分：创始人 → CEO Agent → 6 个部门 → 子项。连线上有流动光点；悬停任何卡片右侧浮出详情。
import { useLayoutEffect, useRef, useState } from 'react';
import { trackEdge } from './edge';
import { Dept, DeptId, Item, TODAY, runRound, useStore, waitingCount } from './store';
import { itemSeries } from './engine/util';
import { CEO_REPORT_TIMES } from './engine/schedule';
import { Icon, Roll, S, WeekBars } from './ui';
import { useTc } from './theme';

type Hover = { kind: 'ceo' } | { kind: 'dept'; id: DeptId } | { kind: 'item'; id: DeptId; item: string };
interface Props { onOpenTodos: () => void; onGo: (tab: string) => void; }

/** 点部门卡进哪个分页：有自己页签的进自己的，知识库进 AI 工作，其他进待办 */
export const tabFor = (d?: Dept) => d?.tabName || (d?.special === 'knowledge' ? 'AI 工作' : '待办');
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' });

/** 框边流光：一段光沿边框匀速跑圈，头最亮、往后连续变淡。不靠鼠标悬停，电脑和手机都一直在跑。
 *  光是一整段渐变，不是几段线叠的，所以看不出层次；走位在 edge.ts。r = 卡片圆角。 */
function Edge({ r }: { r: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => (ref.current ? trackEdge(ref.current) : undefined), []);
  return (
    <span ref={ref} className="edge" aria-hidden="true" style={{ ['--er' as string]: r + 1 + 'px' }}>
      <i className="e-core" />
    </span>
  );
}
/** 各张卡的动效错开多少秒，不会整齐划一地同时转、同时亮 */
const lag = (sec: number) => ({ ['--ed' as string]: `${-sec}s` });

export default function OrgTree({ onOpenTodos, onGo }: Props) {
  const tc = useTc();
  const s = useStore((x) => x);
  const wait = waitingCount(s);
  const box = useRef<HTMLDivElement>(null);
  const [geo, setGeo] = useState<{ w: number; h: number; f?: DOMRect; c?: DOMRect; d: Record<string, DOMRect> }>({ w: 0, h: 0, d: {} });
  const [hover, setHover] = useState<(Hover & { rect: DOMRect }) | null>(null);
  const [sheet, setSheet] = useState<Hover | null>(null);
  const isMobile = typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches;

  // 量出每张卡的位置，用来画连线
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    const measure = () => {
      const base = el.getBoundingClientRect();
      const rel = (n: Element | null) => { if (!n) return undefined; const r = n.getBoundingClientRect(); return new DOMRect(r.left - base.left, r.top - base.top, r.width, r.height); };
      const d: Record<string, DOMRect> = {};
      el.querySelectorAll('[data-dept]').forEach((n) => { d[(n as HTMLElement).dataset.dept!] = rel(n)!; });
      el.querySelectorAll('[data-etag]').forEach((n) => { d['tag-' + (n as HTMLElement).dataset.etag!] = rel(n)!; });
      setGeo({ w: base.width, h: base.height, f: rel(el.querySelector('.founder')), c: rel(el.querySelector('.ceo')), d });
    };
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const enter = (h: Hover) => (e: React.MouseEvent) => { if (isMobile) return; setHover({ ...h, rect: (e.currentTarget as HTMLElement).getBoundingClientRect() }); };
  const leave = () => setHover(null);
  // 电脑上：悬停看详情，点一下进对应分页；手机上：点一下弹出详情
  const tap = (h: Hover) => () => {
    if (isMobile) return setSheet(h);
    setHover(null);
    onGo(h.kind === 'ceo' ? 'AI 工作' : tabFor(s.depts.find((d) => d.id === h.id)));
  };
  const now = Date.now();
  const hot = (key: string) => (s.pulse[key] ?? 0) > now - 1600;
  const hoverDept = hover && hover.kind !== 'ceo' ? hover.id : null;

  return (
    <div className="tree" ref={box}>
      {geo.c && geo.f && <Wires geo={geo} depts={s.depts} hoverDept={hoverDept} hot={hot} ceoHot={hover?.kind === 'ceo'} />}

      <div className="row">
        <div className="founder" style={lag(1.2)}>
          <Edge r={16} />
          <div className="avatar">{s.company.initials}</div>
          <div>
            <div className="name">{s.company.founder}</div>
            <div className="role">创始人 · 拍板定方向</div>
          </div>
          <button className="wait-btn" onClick={onOpenTodos}>等你 {wait} 件</button>
        </div>
      </div>

      <div className="link-tags">
        <div className="ltag"><b className="o">↓ 拍板 · 定方向</b><br /><span className="muted">等你 {wait} 件 · {s.todos.filter((t) => t.status === 'wait').map((t) => t.due).sort()[0] ?? '—'} 到期</span></div>
        <div className="ltag"><b className="c">↑ 汇报 {CEO_REPORT_TIMES[0]}</b><br /><span className="muted">每天 {CEO_REPORT_TIMES.length} 次 · {CEO_REPORT_TIMES.join(' / ')}</span></div>
      </div>

      <div className="row">
        <div className={'ceo' + (hot('ceo') ? ' hot' : '')} onMouseEnter={enter({ kind: 'ceo' })} onMouseLeave={leave} onClick={tap({ kind: 'ceo' })}>
          <Edge r={16} />
          <div className="radar" />
          <div>
            <div className="t">CEO Agent</div>
            <div className="s">每小时巡视 · 今天 <span className="mono">{s.ceo.rounds}</span> 轮 · 出手 <span className="mono">{s.ceo.acts}</span> 次</div>
            <div className="st">{s.status.busy ? `${s.status.busy}…` : hot('ceo') ? '正在巡视…' : '等数据刷新'}</div>
          </div>
          <button className="run-btn" disabled={!!s.status.busy} onClick={(e) => { e.stopPropagation(); runRound(); }}
            title="各部门马上上岗一次，然后 CEO 巡视">{s.status.busy ? '干活中…' : '让 AI 跑一轮'}</button>
        </div>
      </div>

      <div className="m-only mflow" />
      <div className="depts" style={{ ['--n' as string]: s.depts.length }}>
        {s.depts.map((d, i) => (
          <div className="col mcol" key={d.id} style={{ ['--c' as string]: d.color }}>
            <div className="etag" data-etag={d.id}>
              <span style={{ color: tc(d.color, `color-mix(in srgb, ${d.color} 72%, black)`) }}>↓ {d.down}</span><br /><span className="muted">↑ {d.up}</span>
            </div>
            <div className={'dcard' + (hot(d.id) || hoverDept === d.id ? ' hot' : '')} data-dept={d.id} style={lag(i * 0.7)}
              onMouseEnter={enter({ kind: 'dept', id: d.id })} onMouseLeave={leave} onClick={tap({ kind: 'dept', id: d.id })}>
              <Edge r={13} />
              <div className="h"><Icon name={d.icon} color={d.color} />{d.name}<i className="dot ok" /></div>
              <div className="v"><S on={!!d.sensitive}><Roll>{d.big}</Roll></S><small>{d.bigLabel}</small></div>
              <div className="f">上次 {d.last} → 下次 {d.next}</div>
            </div>
            <div className="items">
              {d.items.map((it, j) => (
                <div className={'icard' + (hover?.kind === 'item' && hover.item === it.id ? ' hot' : '')} key={it.id} style={lag(i * 0.9 + j * 2.3 + 0.4)}
                  onMouseEnter={enter({ kind: 'item', id: d.id, item: it.id })} onMouseLeave={leave} onClick={tap({ kind: 'item', id: d.id, item: it.id })}>
                  <Edge r={10} />
                  <i className="b" />
                  <div className="mini"><div className="n">{it.name}</div><div className="s">{it.sub}</div></div>
                  <div className="r"><div className="val"><S on={!!it.sensitive}>{it.value}</S></div><div className={'dl ' + (it.deltaTone ?? '')}>{it.delta}</div></div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {hover && box.current && <Popover h={hover} base={box.current.getBoundingClientRect()} onGo={onGo} />}
      {sheet && (
        <>
          <div className="mask" onClick={() => setSheet(null)} />
          <div className="sheet"><div className="grab" /><div className="pop"><Detail h={sheet} onGo={(t) => { setSheet(null); onGo(t); }} /></div></div>
        </>
      )}
    </div>
  );
}

/* ---------- 连线 + 流动光点 ---------- */
function Wires({ geo, depts, hoverDept, hot, ceoHot }: { geo: any; depts: Dept[]; hoverDept: DeptId | null; hot: (k: string) => boolean; ceoHot: boolean }) {
  const tc = useTc();
  const f: DOMRect = geo.f, c: DOMRect = geo.c;
  const fx = f.x + f.width / 2, fy = f.y + f.height, cx = c.x + c.width / 2, cy = c.y;
  const midY = (fy + cy) / 2;
  // 创始人与 CEO 之间：两条相对的弧线（左橙右青），中间是空的，像一个"透镜"
  const lensL = `M ${fx - 12} ${fy} C ${fx - 52} ${midY - 18}, ${cx - 52} ${midY + 18}, ${cx - 12} ${cy}`;
  const lensR = `M ${fx + 12} ${fy} C ${fx + 52} ${midY - 18}, ${cx + 52} ${midY + 18}, ${cx + 12} ${cy}`;
  const cb = c.y + c.height;
  return (
    <svg className="wires d-only" viewBox={`0 0 ${geo.w} ${geo.h}`}>
      <defs>
        <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.4" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        {depts.map((d) => (
          <linearGradient key={d.id} id={'gw' + d.id} gradientUnits="userSpaceOnUse" x1={cx} y1={cb} x2={geo.d[d.id]?.x ?? cx} y2={geo.d[d.id]?.y ?? cb}>
            <stop offset="0" stopColor="#36c6ff" /><stop offset="1" stopColor={d.color} />
          </linearGradient>
        ))}
      </defs>
      <path id="lensL" d={lensL} stroke="#ff6a2c" strokeWidth="1.6" fill="none" filter="url(#glow)" opacity=".9" />
      <path id="lensR" d={lensR} stroke="#36c6ff" strokeWidth="1.6" fill="none" filter="url(#glow)" opacity=".9" />
      {/* 左橙＝拍板，从创始人往下流到 CEO；右青＝汇报，从 CEO 往上流到创始人 */}
      <Dot path="lensL" color="#ffb070" dur={2.6} />
      <Dot path="lensR" color={tc('#bdf0ff', '#5bc0f0')} dur={2.6} reverse />
      {/* CEO 底部的"根"：一束细线汇成的光斑 */}
      <ellipse cx={cx} cy={cb + 4} rx="70" ry="5" fill="#36c6ff" opacity=".12" filter="url(#glow)" />
      {depts.map((d, i) => {
        const r: DOMRect | undefined = geo.d[d.id]; const tag: DOMRect | undefined = geo.d['tag-' + d.id];
        if (!r || !tag) return null;
        // 窄屏时部门卡会折成两排，第二排不画长线，免得线穿过第一排卡片
        const firstRowY = Math.min(...depts.map((x) => geo.d['tag-' + x.id]?.y ?? Infinity));
        if (tag.y > firstRowY + 8) return null;
        const tx = r.x + r.width / 2, ty = tag.y;
        const sx = cx + (i - (depts.length - 1) / 2) * 10;
        const p = `M ${sx} ${cb} C ${sx} ${cb + 40}, ${tx} ${cb + 10}, ${tx} ${ty}`;
        const on = hoverDept === d.id || hot(d.id);
        const dim = hoverDept && hoverDept !== d.id;
        return (
          <g key={d.id} opacity={dim ? 0.25 : 1}>
            <path id={'w' + d.id} d={p} stroke={`url(#gw${d.id})`} strokeWidth={on ? 2.6 : 1.5} fill="none" filter="url(#glow)" opacity={on ? 1 : 0.75} />
            {/* 往下派活的点 + 往上汇报的点 */}
            <Dot path={'w' + d.id} color={d.color} dur={3.2 + i * 0.25} begin={i * 0.4} />
            <Dot path={'w' + d.id} color={tc('#bdf0ff', '#5bc0f0')} dur={3.6 + i * 0.2} begin={1.2 + i * 0.3} reverse />
            {on && <Dot path={'w' + d.id} color={tc('#fff', '#1f8fd6')} dur={0.9} r={3.2} />}
          </g>
        );
      })}
    </svg>
  );
}

function Dot({ path, color, dur, begin = 0, reverse, r = 2.2 }: { path: string; color: string; dur: number; begin?: number; reverse?: boolean; r?: number }) {
  return (
    <circle r={r} fill={color} filter="url(#glow)" visibility="hidden">
      {/* 还没到出发时间的光点先藏起来，不然会停在连线图的左上角 */}
      <set attributeName="visibility" to="visible" begin={`${begin}s`} />
      <animateMotion dur={`${dur}s`} begin={`${begin}s`} repeatCount="indefinite" keyPoints={reverse ? '1;0' : '0;1'} keyTimes="0;1" calcMode="linear">
        <mpath href={'#' + path} />
      </animateMotion>
    </circle>
  );
}

/* ---------- 详情卡 ---------- */
function Popover({ h, base, onGo }: { h: Hover & { rect: DOMRect }; base: DOMRect; onGo: (t: string) => void }) {
  const W = 330, gap = 12;
  let left = h.rect.right - base.left + gap;
  if (h.rect.right + W + gap > window.innerWidth - 8) left = h.rect.left - base.left - W - gap;
  let top = h.rect.top - base.top - 6;
  const maxTop = window.innerHeight - base.top - 420;
  if (top > maxTop && maxTop > 0) top = Math.max(0, maxTop);
  return <div className="pop" style={{ left, top }}><Detail h={h} onGo={onGo} /></div>;
}

function Detail({ h, onGo }: { h: Hover; onGo: (t: string) => void }) {
  const s = useStore((x) => x);
  if (h.kind === 'ceo') {
    return (
      <Card color="#36c6ff" title="CEO Agent" status={s.ceo.status}
        series={[[3, 5, 6, 4, 5, 2, 2, 6, 9, 8, 7, 9, 9, 9].map((v, i) => (i === TODAY ? s.ceo.rounds : i > TODAY ? 0 : v)), [1, 1, 2, 0, 1, 0, 0, 2, 3, 1, 2, 2, 2, 2].map((v, i) => (i === TODAY ? s.ceo.acts : i > TODAY ? 0 : v))]}
        colors={['#36c6ff', '#ff6a2c']}
        metrics={[['今天巡视', `${s.ceo.rounds} 轮`, '叫 CEO 看过 3 轮'], ['今天出手', `${s.ceo.acts} 次`, '派活、改正文、催数据'], ['上次巡视', s.ceo.last, '等数据刷新'], ['在跟', `${s.ceo.following} 件`, '跨部门问题都由 CEO 跟']]}
        note={s.ceo.lastReport ? `最近一次汇报：${s.ceo.lastReport}` : `每小时看一遍各岗位：数据有没有按时到、有没有卡住、有没有新问题。能定的自己出手派活，定不了的上报 ${s.company.founder} 拍板。`}
        onMore={() => onGo('AI 工作')} />
    );
  }
  const d = s.depts.find((x) => x.id === h.id);
  if (!d) return null;
  if (h.kind === 'dept') {
    const r = d.report;
    return <Card color={d.color} title={d.name} status={r ? `${r.by === 'sim' ? '模拟日报' : 'AI 日报'} ${timeOf(r.at)}` : '在岗'} series={d.series} metrics={d.metrics}
      note={r ? r.summary : d.note} issues={r ? [...r.highlights, ...r.issues.map((x) => `${x.pri} ${x.title}`)] : d.issues} sensitive={d.sensitive} onMore={() => onGo(tabFor(d))} />;
  }
  const it: Item | undefined = d.items.find((x) => x.id === h.item);
  if (!it) return null;
  if (it.parts?.length) {
    // 分板块的子项（별모래만 = 景区 + 餐厅）：每个板块各取两项指标
    const pick = (n: number, k: number) => { const p = it.parts![n]; const m = p?.metrics[k]; return m ? [p.name + ' · ' + m[0], m[1], m[2]] as [string, string, string?] : null; };
    const ms = [pick(0, 1), pick(0, 0), pick(1, 1), pick(1, 3)].filter(Boolean) as [string, string, string?][];
    return <Card color={d.color} title={`${it.name} · ${it.parts.map((p) => p.name).join(' + ')}`} status={d.name.replace(' Agent', '')} series={itemSeries(it)} metrics={ms} note={it.note} onMore={() => onGo(tabFor(d))} />;
  }
  return <Card color={d.color} title={`${it.name} · ${it.sub.split(' ')[0]}`} status={d.name.replace(' Agent', '')} series={itemSeries(it)} metrics={it.metrics} note={it.note} sensitive={it.sensitive} onMore={() => onGo(tabFor(d))} />;
}

function Card({ color, title, status, series, colors, metrics, note, issues, sensitive, onMore }:
  { color: string; title: string; status: string; series: number[] | number[][]; colors?: string[]; metrics: [string, string, string?][]; note: string; issues?: string[]; sensitive?: boolean; onMore: () => void }) {
  const tc = useTc();
  return (
    <div>
      <div className="ph"><i className="dot" style={{ background: color, boxShadow: `0 0 8px ${color}` }} />{title}<span className="stt">{status}</span></div>
      <div style={{ marginTop: 8 }}><WeekBars series={series} colors={colors ?? color} height={92} mini /></div>
      <div className="m4">
        {metrics.map(([l, v, sub]) => (
          <div key={l}><div className="l">{l}</div><div className="v"><S on={!!sensitive}>{v}</S></div>{sub && <div className="s">{sub}</div>}</div>
        ))}
      </div>
      <div className="note">{note}</div>
      {issues && <ul>{issues.map((x) => <li key={x}>{x}</li>)}</ul>}
      <div className="more" style={{ color: tc(color, `color-mix(in srgb, ${color} 72%, black)`), pointerEvents: 'auto', cursor: 'pointer' }} onClick={onMore}>点一下看细节 →</div>
    </div>
  );
}

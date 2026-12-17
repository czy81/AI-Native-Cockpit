// 图标、图表和通用小组件（全部手写 SVG）
import { ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { IconName, useStore, weekAxis } from './store';
import { useTc } from './theme';
import { bigHeight, useBig } from './Expand';

/** 量出容器的真实宽度，图表按真实像素画，宽面板上字不会被放大 */
function useWidth(fallback = 420) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const measure = () => { if (el.clientWidth) setW(Math.max(200, Math.round(el.clientWidth))); };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    // 切换页签时布局可能晚一帧才定下来，再量一次
    const raf = requestAnimationFrame(measure);
    return () => { ro.disconnect(); cancelAnimationFrame(raf); };
  }, []);
  return [ref, w] as const;
}

export function Icon({ name, color, size = 14 }: { name: IconName; color: string; size?: number }) {
  const p = { fill: 'none', stroke: color, strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24">
      {name === 'bag' && <><path {...p} d="M5 8h14l-1 12H6L5 8z" /><path {...p} d="M9 8V6a3 3 0 0 1 6 0v2" /></>}
      {name === 'screen' && <><rect {...p} x="3" y="4" width="18" height="13" rx="2" /><path {...p} d="M10 9l4 2-4 2z" /></>}
      {name === 'branch' && <><circle {...p} cx="6" cy="5" r="2" /><circle {...p} cx="6" cy="19" r="2" /><circle {...p} cx="18" cy="8" r="2" /><path {...p} d="M6 7v10M18 10c0 4-6 3-11 7" /></>}
      {name === 'trend' && <><path {...p} d="M3 17l6-6 4 4 8-8" /><path {...p} d="M15 7h6v6" /></>}
      {name === 'db' && <><ellipse {...p} cx="12" cy="6" rx="7" ry="3" /><path {...p} d="M5 6v12c0 1.7 3 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3 3 7 3s7-1.3 7-3" /></>}
      {name === 'spark' && <path {...p} d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z" />}
      {name === 'mountain' && <><path {...p} d="M2 20l7-12 4 6 3-4 6 10z" /><circle {...p} cx="17" cy="5" r="2" /></>}
      {name === 'gem' && <><path {...p} d="M6 3h12l4 6-10 12L2 9z" /><path {...p} d="M2 9h20M9 3l3 18M15 3l-3 18" /></>}
      {name === 'trophy' &&<><path {...p} d="M8 4h8v5a4 4 0 0 1-8 0V4z" /><path {...p} d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8" /></>}
    </svg>
  );
}

export function BrandMark() {
  const tc = useTc();
  // JUWON OS 标志：两片交叠的"羽翼"，橙色代表人（拍板），青色代表 AI（执行）
  return (
    <svg className="brand-mark" viewBox="0 0 32 32">
      <defs>
        <linearGradient id="bmA" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffb070" /><stop offset="1" stopColor="#ff6a2c" /></linearGradient>
        <linearGradient id="bmB" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7fe3ff" /><stop offset="1" stopColor="#1f8fd6" /></linearGradient>
      </defs>
      <path d="M16 3 C8 6 5 13 7 22 C10 16 13 13 16 11 Z" fill="url(#bmA)" />
      <path d="M16 3 C24 6 27 13 25 22 C22 16 19 13 16 11 Z" fill="url(#bmB)" opacity=".92" />
      <path d="M16 11 L16 26 C14 27 12 26.5 11 25" stroke={tc('#fff', '#3A3F55')} strokeWidth="2.2" fill="none" strokeLinecap="round" />
      <circle cx="16" cy="29" r="1.4" fill="#ff6a2c" />
    </svg>
  );
}

/** 密码输入框：右边自带「显示 / 隐藏」的眼睛，和大厂网站一样 */
export function PasswordInput({ id, value, onChange, placeholder, autoComplete = 'current-password', bad, autoFocus }: {
  id: string; value: string; onChange: (v: string) => void; placeholder?: string;
  autoComplete?: 'current-password' | 'new-password'; bad?: boolean; autoFocus?: boolean;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className={'pw-wrap' + (bad ? ' bad' : '')}>
      <input id={id} type={show ? 'text' : 'password'} value={value} placeholder={placeholder} autoFocus={autoFocus}
        autoComplete={autoComplete} autoCapitalize="off" autoCorrect="off" spellCheck={false}
        onChange={(e) => onChange(e.target.value)} />
      <button type="button" className="pw-eye" onClick={() => setShow(!show)} aria-pressed={show}
        aria-label={show ? '隐藏密码' : '显示密码'} title={show ? '隐藏密码' : '显示密码'} tabIndex={-1}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
          {!show && <path d="M4 4l16 16" />}
        </svg>
      </button>
    </div>
  );
}

/** 敏感数字：打开"隐藏"后打码 */
export function S({ children, on = true }: { children: ReactNode; on?: boolean }) {
  const privacy = useStore((s) => s.privacy);
  // 隐藏时直接换成圆点，不用模糊滤镜：一看就知道是"故意藏起来"，手机上也不会多出一层要单独绘制的图层
  if (privacy && on) return <span className="masked" title="已隐藏，点顶栏的眼睛显示">••••</span>;
  return <span>{children}</span>;
}

const fmt = (v: number) => (v >= 10000 ? (v / 1000).toFixed(1) + 'k' : v >= 1000 ? (v / 1000).toFixed(1) + 'k' : String(Math.round(v)));
/** 柱顶的数：写准确值（千分位、最多两位小数），不缩成 k */
const exact = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 2 });

/** 柱子长出来 + 柱顶数字从 0 滚到真值，用同一个进度（0→1），和首页数字滚动一样的时长和缓出。
 *  等图真的出现在屏幕上才开始（往下翻到的图也能看到动效）；只动一次，之后数据刷新直接换。
 *  想让它再动一次（比如切到某一家），给图换个 key 重新挂上就行 */
function useGrow(ref: { current: Element | null }) {
  const [e, setE] = useState(() => (reduceMotion() ? 1 : 0));
  useLayoutEffect(() => {
    const el = ref.current;
    if (e >= 1 || !el) return;
    let raf = 0;
    const io = new IntersectionObserver((ents) => {
      if (!ents.some((x) => x.isIntersecting)) return;
      io.disconnect();
      const t0 = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - t0) / ROLL_MS);
        setE(1 - (1 - t) ** 3); // 三次方缓出：先快后慢，不回弹（和 Roll 一样）
        if (t < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    });
    io.observe(el);
    return () => { io.disconnect(); cancelAnimationFrame(raf); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return e;
}

/** 上周 | 本周 14 天柱状图（今天那一列标红，之后为空占位） */
export function WeekBars({ series, colors, height = 120, labels = true, values = true, mini = false }:
  { series: number[] | number[][]; colors: string | string[]; height?: number; labels?: boolean; values?: boolean; mini?: boolean }) {
  const tc = useTc();
  const { days, today } = weekAxis();
  const stacks: number[][] = Array.isArray(series[0]) ? (series as number[][]) : [series as number[]];
  const cols = Array.isArray(colors) ? colors : [colors];
  const totals = days.map((_, i) => stacks.reduce((a, s) => a + (s[i] || 0), 0));
  const max = Math.max(1, ...totals) * 1.15;
  const [ref, W] = useWidth(mini ? 300 : 420);
  const big = useBig();
  const top = mini ? 14 : 22, bottom = labels ? (mini ? 16 : 30) : 4, left = mini ? 4 : 30, H = big ? bigHeight(height, big) : height;
  const ih = H - top - bottom, cw = (W - left - 4) / 14, bw = Math.min(cw * 0.52, big ? 34 : 22);
  const ticks = mini ? [] : [0, 0.25, 0.5, 0.75, 1].map((f) => f * max / 1.15);
  const grow = useGrow(ref);
  return (
    <div ref={ref}>
    <svg className="chart wb" viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ display: 'block' }}>
      <text x={left + cw * 6.4} y={10} fontSize="10" fill={tc('#5d6a80', '#8A8F9C')} textAnchor="end">上周</text>
      <text x={left + cw * 7.6} y={10} fontSize="10" fill={tc('#aab6c8', '#6E6E73')}>本周</text>
      <line x1={left + cw * 7} x2={left + cw * 7} y1={top - 6} y2={top + ih} stroke={tc('#3a4558', '#C2C9D8')} strokeDasharray="2 3" />
      {ticks.map((t, i) => {
        const y = top + ih - (t / max) * ih;
        return <g key={i}><line x1={left} x2={W} y1={y} y2={y} stroke={tc('#1a2333', '#E6EAF2')} /><text x={left - 5} y={y + 3} fontSize="10" fill={tc('#7c89a0', '#8A8F9C')} textAnchor="end">{fmt(t)}</text></g>;
      })}
      <rect x={left + cw * today} y={top - 4} width={cw} height={ih + 4} fill="rgba(255,84,104,.07)" rx="3" />
      {days.map((d, i) => {
        const x = left + cw * i + (cw - bw) / 2;
        if (i > today || totals[i] === 0) {
          return <rect key={i} x={x} y={top + ih - 9} width={bw} height={9} rx="2.5" fill="none" stroke={tc('#263042', '#D3D9E6')} />;
        }
        let acc = 0;
        return (
          <g key={i} opacity={i < 7 ? 0.55 : 1}>
            {stacks.map((s, k) => {
              const v = s[i] || 0; if (!v) return null;
              const h = Math.max(grow < 1 ? 0 : 2, (v / max) * ih * grow); const y = top + ih - acc - h; acc += h;
              return <rect key={k} x={x} y={y} width={bw} height={h} rx={k === stacks.length - 1 ? 2.5 : 0} fill={cols[k % cols.length]} />;
            })}
            {values && !mini && (() => {
              // 数字长了柱子又窄，就把字缩小一点，保证不挤到隔壁那一列
              // 字号按最终的数定，滚动时不会忽大忽小；数字跟着柱顶一起往上走
              const txt = exact(totals[i]); const fs = Math.max(7, Math.min(big ? 12 : 10, (cw - 2) / (txt.length * 0.58)));
              const now = Number.isInteger(totals[i]) ? Math.round(totals[i] * grow) : Math.round(totals[i] * grow * 100) / 100;
              return <text x={x + bw / 2} y={top + ih - acc - 4} fontSize={fs.toFixed(1)} fill={tc('#aab6c8', '#6E6E73')} textAnchor="middle">{grow >= 1 ? txt : exact(now)}</text>;
            })()}
          </g>
        );
      })}
      {labels && days.map((d, i) => (
        <g key={i}>
          <text x={left + cw * i + cw / 2} y={H - (mini ? 4 : 16)} fontSize={mini ? 9 : 10.5} fill={i === today ? '#ff5468' : tc('#5d6a80', '#8A8F9C')} textAnchor="middle">{d.day}</text>
          {!mini && <text x={left + cw * i + cw / 2} y={H - 4} fontSize="9.5" fill={i === today ? '#ff5468' : tc('#66728a', '#A0A5B2')} textAnchor="middle">{i === today ? '今天' : d.wk}</text>}
        </g>
      ))}
    </svg>
    </div>
  );
}

export function LineChart({ series, color, height = 120 }: { series: number[]; color: string; height?: number }) {
  const tc = useTc();
  const { days, today } = weekAxis();
  const [ref, W] = useWidth();
  const big = useBig();
  const H = big ? bigHeight(height, big) : height, top = 16, bottom = 22, left = 10;
  const pts = series.slice(0, today + 1);
  const max = Math.max(1, ...pts) * 1.2, ih = H - top - bottom, cw = (W - left * 2) / 13;
  const xy = pts.map((v, i) => [left + cw * i, top + ih - (v / max) * ih]);
  const d = xy.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const id = 'lg' + color.replace('#', '');
  return (
    <div ref={ref}>
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ display: 'block' }}>
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".35" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      {[0, 1, 2, 3].map((i) => <line key={i} x1={left} x2={W - left} y1={top + (ih / 3) * i} y2={top + (ih / 3) * i} stroke={tc('#1a2333', '#E6EAF2')} />)}
      <path d={`${d} L ${xy[xy.length - 1][0]} ${top + ih} L ${left} ${top + ih} Z`} fill={`url(#${id})`} />
      <path d={d} fill="none" stroke={color} strokeWidth="2" />
      {xy.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={i === today ? 3.5 : 2} fill={i === today ? '#ff5468' : color} />)}
      {days.map((dd, i) => <text key={i} x={left + cw * i} y={H - 6} fontSize="10" fill={i === today ? '#ff5468' : tc('#7c89a0', '#8A8F9C')} textAnchor="middle">{dd.day}</text>)}
    </svg>
    </div>
  );
}

export function HBars({ rows, unit = '', full, labelW }: { rows: { label: string; value: number; color: string; right?: ReactNode; sub?: string }[]; unit?: string; full?: number; labelW?: number }) {
  const tc = useTc();
  const big = useBig();
  const max = full ?? Math.max(1, ...rows.map((r) => r.value));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
      {rows.map((r) => (
        <div key={r.label} style={{ display: 'grid', gridTemplateColumns: labelW ? `${big ? labelW + 40 : labelW}px 1fr auto` : big ? '110px 1fr auto' : '78px 1fr auto', alignItems: 'center', gap: 10 }}>
          <div className={big ? 'hb-l lc' : 'hb-l'} style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', ['--lc' as string]: r.color }} title={r.label}>{r.label}{r.sub && <div className="dim" style={{ fontSize: 10 }}>{r.sub}</div>}</div>
          <div style={{ height: 7, borderRadius: 4, background: tc('#141c29', '#E8ECF4'), overflow: 'hidden' }}>
            <div className="hbar" style={{ width: `${Math.max(1.5, (r.value / max) * 100)}%`, height: '100%', borderRadius: 4, background: r.color, boxShadow: tc(`0 0 8px ${r.color}`, `0 0 6px color-mix(in srgb, ${r.color} 45%, transparent)`) }} />
          </div>
          <div className="mono hb-v" style={{ fontSize: 12, minWidth: 64, textAlign: 'right' }}>{r.right ?? r.value.toLocaleString() + unit}</div>
        </div>
      ))}
    </div>
  );
}

export function Waterfall({ steps, height = 170, cur = '$' }: { steps: { label: string; sub?: string; value: number; kind: 'total' | 'minus' | 'result' }[]; height?: number; cur?: string }) {
  const tc = useTc();
  const [ref, W] = useWidth();
  const big = useBig();
  const H = big ? bigHeight(height, big) : height, top = 22, bottom = 34;
  const max = Math.max(...steps.map((s) => Math.abs(s.value))) * 1.1;
  const ih = H - top - bottom, cw = W / steps.length, bw = Math.min(cw * 0.5, 70);
  let level = 0;
  const color = { total: '#ff9b3d', minus: '#e04f52', result: '#2fd48a' };
  return (
    <div ref={ref}>
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ display: 'block' }}>
      {steps.map((s, i) => {
        let y0: number, y1: number;
        if (s.kind === 'total') { y0 = 0; y1 = s.value; level = s.value; }
        else if (s.kind === 'minus') { y0 = level - s.value; y1 = level; level -= s.value; }
        else { y0 = 0; y1 = s.value; }
        const ya = top + ih - (y1 / max) * ih, yb = top + ih - (y0 / max) * ih;
        const x = cw * i + (cw - bw) / 2;
        return (
          <g key={i}>
            <rect x={x} y={ya} width={bw} height={Math.max(3, yb - ya)} rx="3" fill={color[s.kind]} />
            {i < steps.length - 1 && <line x1={x + bw} x2={x + cw} y1={s.kind === 'minus' ? yb : ya} y2={s.kind === 'minus' ? yb : ya} stroke={tc('#3a4558', '#C2C9D8')} strokeDasharray="2 3" />}
            <text x={x + bw / 2} y={ya - 6} fontSize="10" fill={big ? tc(color[s.kind], `color-mix(in srgb, ${color[s.kind]} 80%, #1d2433)`) : tc('#c3cedd', '#515154')} fontWeight={big ? 700 : undefined} textAnchor="middle" className="mono">{s.kind === 'minus' ? '−' : ''}{cur}{Math.abs(s.value).toFixed(2)}</text>
            <text x={x + bw / 2} y={H - 18} fontSize="10" fill={tc('#8592a8', '#8A8F9C')} textAnchor="middle">{s.label}</text>
            {s.sub && <text x={x + bw / 2} y={H - 5} fontSize="10" fill={tc('#7c89a0', '#8A8F9C')} textAnchor="middle">{s.sub}</text>}
          </g>
        );
      })}
    </svg>
    </div>
  );
}

/* ---------- 数字滚动（大数字第一次出现在屏幕上时从 0 滚到实际值） ---------- */

const NUM = /\d[\d,]*(?:\.\d+)?/g;
const ROLL_MS = 900;
const reduceMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 把一串文字拆成"不动的部分"和"要滚的数字"；时间、日期、编号这类不滚，返回 null */
function parseRoll(text: string) {
  if (/[:/]|[A-Za-z]-\d/.test(text)) return null;
  const parts: string[] = [];
  const nums: { v: number; dec: number; comma: boolean }[] = [];
  let last = 0;
  for (const m of text.matchAll(NUM)) {
    const t = m[0];
    if (/^0\d/.test(t)) return null; // 0007 这种是编号
    parts.push(text.slice(last, m.index));
    const dot = t.indexOf('.');
    nums.push({ v: parseFloat(t.replace(/,/g, '')), dec: dot < 0 ? 0 : t.length - dot - 1, comma: t.includes(',') });
    last = m.index! + t.length;
  }
  if (!nums.length) return null;
  parts.push(text.slice(last));
  return { parts, nums };
}

/** 按最终值的写法出一帧：小数位数、千分位逗号都跟最终值一样 */
function frame(r: NonNullable<ReturnType<typeof parseRoll>>, e: number) {
  let out = r.parts[0];
  r.nums.forEach((n, i) => {
    let t = (n.v * e).toFixed(n.dec);
    if (n.comma) { const [a, b] = t.split('.'); t = a.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (b !== undefined ? '.' + b : ''); }
    out += t + r.parts[i + 1];
  });
  return out;
}

/** 只滚一次：之后数据刷新就直接换成新值。里面不是纯文字（比如带图标）就原样显示 */
export function Roll({ children }: { children: ReactNode }) {
  const text = typeof children === 'number' ? String(children) : typeof children === 'string' ? children : null;
  const ref = useRef<HTMLSpanElement>(null);
  const phase = useRef<'wait' | 'run' | 'done'>('wait');
  const raf = useRef(0);
  const parsed = text === null ? null : parseRoll(text);

  // 第一次：先把数字写成 0（在画到屏幕之前），等它真的出现在屏幕上再开始滚
  useLayoutEffect(() => {
    const el = ref.current, node = el?.firstChild;
    if (!el || !node || !parsed) { phase.current = 'done'; return; }
    if (phase.current !== 'wait') {
      // 滚动中途数据变了：停掉，React 已经写好新值
      if (phase.current === 'run') { cancelAnimationFrame(raf.current); el.style.minWidth = ''; phase.current = 'done'; }
      return;
    }
    if (reduceMotion()) { phase.current = 'done'; return; }
    el.style.minWidth = '';
    el.style.minWidth = el.getBoundingClientRect().width + 'px'; // 按最终宽度占位，滚动时后面的字不会被挤着走
    node.nodeValue = frame(parsed, 0);
    const io = new IntersectionObserver((ents) => {
      if (!ents.some((x) => x.isIntersecting)) return;
      io.disconnect();
      phase.current = 'run';
      const t0 = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - t0) / ROLL_MS);
        const e = 1 - (1 - t) ** 3; // 三次方缓出：先快后慢，不回弹
        const cur = ref.current?.firstChild;
        if (!cur) return;
        if (t < 1) { cur.nodeValue = frame(parsed, e); raf.current = requestAnimationFrame(tick); }
        else { cur.nodeValue = text; ref.current!.style.minWidth = ''; phase.current = 'done'; }
      };
      raf.current = requestAnimationFrame(tick);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [text]);

  useLayoutEffect(() => () => cancelAnimationFrame(raf.current), []);

  if (text === null) return <>{children}</>;
  return <span className="roll" ref={ref}>{text}</span>;
}

export function Kpi({ l, v, s, c, sensitive }: { l: string; v: ReactNode; s?: ReactNode; c?: string; sensitive?: boolean }) {
  return (
    <div className="kpi" style={{ ['--c' as string]: c }}>
      <div className="l">{l}</div>
      <div className="v">{sensitive ? <S><Roll>{v}</Roll></S> : <Roll>{v}</Roll>}</div>
      {s && <div className="s">{s}</div>}
    </div>
  );
}

export function Updated({ t }: { t: string }) {
  return <span className="updated"><i className="dot blink" />{t} 更新</span>;
}

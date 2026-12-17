// 看板卡片点开全屏：不到整行宽的卡片，点一下从卡片中心弹出放大到全屏（带一点回弹），
// ✕ / Esc / 点空白处缩回卡片。
// 展开的内容用 portal 挂到 body 上（看板里有 backdrop-filter，fixed 定位会被它困住），
// 原位留一个同样大小的空卡占位，收回来时卡片不重新挂载，不会重播入场动画。
import { createContext, CSSProperties, KeyboardEvent, MouseEvent, ReactNode, RefObject, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './expand.css';

/** 全屏里整块内容放大多少倍（字、图例、图表一起放大，一眼看得清）：按全屏的宽度算，1 ~ 1.4 */
const zoomFor = () => {
  if (typeof window === 'undefined') return 1;
  const w = window.innerWidth <= 760 ? window.innerWidth : Math.min(window.innerWidth - 48, 1440);
  return Math.round(Math.min(1.4, Math.max(1, w / 1000)) * 100) / 100;
};
/** 卡片里的图表用它判断自己是不是在全屏里：不在是 null；在的话 z＝放大倍数，fit＝装不下时图表要让出的高度 */
export interface BigInfo { z: number; fit: number }
const Big = createContext<BigInfo | null>(null);
export const useBig = () => useContext(Big);
/** 全屏时图表画多高：尽量占满屏幕（扣掉放大倍数），但不超过原来的 3 倍；整块装不下就让出 fit，最矮不低于原来 */
export const bigHeight = (h: number, b: BigInfo) => {
  const room = typeof window === 'undefined' ? h * 2 : (window.innerHeight - 260) / b.z;
  const full = Math.max(h * 1.3, Math.min(h * 3, room));
  return Math.round(Math.max(h, full - b.fit));
};

const calm = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const NOPE = 'a, button, input, select, textarea, label, summary, [data-noexpand]';

export function Card({ className, style, children }: { className?: string; style?: CSSProperties; children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [can, setCan] = useState(false);
  const [open, setOpen] = useState(false);
  const [h, setH] = useState(0);

  // 只有比看板窄的卡片才能展开（两列、三列里的那种）；手机上一列排开的不用
  useLayoutEffect(() => {
    const el = ref.current;
    const page = el?.closest('.page') as HTMLElement | null;
    if (!el || !page) return;
    const check = () => {
      const cs = getComputedStyle(page);
      const inner = page.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      setCan(el.offsetWidth > 0 && el.offsetWidth < inner * 0.9);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el); ro.observe(page);
    return () => ro.disconnect();
  }, []);

  const expand = () => { const el = ref.current; if (!el || open) return; setH(el.offsetHeight); setOpen(true); };
  const onClick = (e: MouseEvent) => {
    if (!can || open) return;
    const el = ref.current, t = e.target as Element;
    if (!el || t.closest(NOPE)) return;
    // 卡片里本来就能点的东西（待办一行、可点的标签）照旧，不抢
    for (let x: Element | null = t; x && x !== el; x = x.parentElement) if (getComputedStyle(x).cursor === 'pointer') return;
    if (String(window.getSelection?.() ?? '')) return; // 在选字
    expand();
  };
  const onKey = (e: KeyboardEvent) => { if (can && !open && e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); expand(); } };

  const cls = 'panel' + (className ? ' ' + className : '') + (can ? ' xp-can' : '');
  return (
    <div ref={ref} className={cls} style={open ? { ...style, height: h, visibility: 'hidden' } : style}
      onClick={onClick} onKeyDown={onKey} tabIndex={can && !open ? 0 : undefined} aria-label={can && !open ? '点开全屏看' : undefined}>
      {can && !open && <button type="button" className="xp-btn" aria-label="全屏看" onClick={expand}><Arrows /></button>}
      {!open && children}
      {open && <Expanded from={ref} className={className} onClosed={() => { setOpen(false); ref.current?.focus({ preventScroll: true }); }}>{children}</Expanded>}
    </div>
  );
}

function Arrows() {
  return <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M7.5 1.5h3v3M10.5 1.5 7 5M4.5 10.5h-3v-3M1.5 10.5 5 7" /></svg>;
}

function Expanded({ from, className, onClosed, children }: { from: RefObject<HTMLDivElement>; className?: string; onClosed: () => void; children?: ReactNode }) {
  const sheet = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null), mask = useRef<HTMLDivElement>(null), x = useRef<HTMLButtonElement>(null);
  const closing = useRef(false);
  const [zoom] = useState(zoomFor);
  const [fit, setFit] = useState(0);

  // 锁住后面看板的滚动（补上滚动条的宽度，卡片位置不跳）
  useLayoutEffect(() => {
    const html = document.documentElement, gap = window.innerWidth - html.clientWidth;
    const old = { o: html.style.overflow, p: html.style.paddingRight };
    html.style.overflow = 'hidden';
    if (gap > 0) html.style.paddingRight = gap + 'px';
    return () => { html.style.overflow = old.o; html.style.paddingRight = old.p; };
  }, []);

  /** 从卡片中心放大到全屏；out = 反过来缩回卡片 */
  const play = (out: boolean): Promise<void> => {
    const s = sheet.current, b = body.current, k = mask.current, card = from.current;
    if (!s || !b || !k || !card) return Promise.resolve();
    s.getAnimations().forEach((a) => a.cancel()); b.getAnimations().forEach((a) => a.cancel());
    const R = card.getBoundingClientRect(), F = s.getBoundingClientRect();
    const fast = calm();
    const list: Animation[] = [];
    const go = (el: Element, kf: Keyframe[], open: [number, string], close: [number, string], delay = 0) => {
      const [d, e] = out ? close : open;
      list.push(el.animate(out ? [...kf].reverse() : kf, { duration: fast ? 1 : d, easing: e, delay: fast || out ? 0 : delay, fill: 'both' }));
    };
    const sc = Math.max(.25, Math.min(1, R.width / F.width));
    s.style.transformOrigin = `${R.left + R.width / 2 - F.left}px ${R.top + R.height / 2 - F.top}px`;
    go(k, [{ opacity: 0 }, { opacity: 1 }], [320, 'ease-out'], [280, 'ease-in']);
    go(s, out ? [{ transform: `scale(${sc})`, opacity: 0 }, { transform: 'scale(1)', opacity: 1 }]
      : [{ transform: `scale(${sc})`, opacity: 0 }, { opacity: 1, offset: .3 }, { transform: 'scale(1)', opacity: 1 }],
    [560, 'cubic-bezier(.3,1.35,.5,1)'], [300, 'cubic-bezier(.5,0,.75,0)']);
    go(b, [{ opacity: 0 }, { opacity: 1 }], [360, 'ease-out'], [160, 'ease-in'], 140);
    return Promise.all(list.map((a) => a.finished)).then(() => {
      if (!out) { list.forEach((a) => a.cancel()); s.style.transformOrigin = ''; } // 停在终点＝元素本来的样子
    }, () => undefined);
  };

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    play(true).then(onClosed);
  };

  useLayoutEffect(() => {
    // 内容比全屏高（上面的字多），图表让出多出来的那截，尽量一屏看完
    const b = body.current;
    if (b && b.scrollHeight - b.clientHeight > 1) setFit(Math.ceil((b.scrollHeight - b.clientHeight) / zoom) + 4);
    play(false);
    x.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return createPortal(
    <div className="xp-root" role="dialog" aria-modal="true">
      <div ref={mask} className="xp-mask" onClick={close} />
      <div ref={sheet} className={'panel xp-sheet' + (className ? ' ' + className : '')}>
        <div className="xp-bar"><button ref={x} type="button" className="xp-x" aria-label="收起" onClick={close}><span><svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 4l10 10M14 4 4 14" /></svg></span></button></div>
        <div ref={body} className="xp-body"><div className="xp-zoom" style={{ zoom }}><Big.Provider value={{ z: zoom, fit }}>{children}</Big.Provider></div></div>
      </div>
    </div>,
    document.body,
  );
}

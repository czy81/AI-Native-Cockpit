// 浅色版动效：鼠标悬停时，卡片随鼠标方向做 3D 倾斜，卡面那块高光（styles.css 里的 ::after）跟着鼠标走。
// 只在有鼠标的电脑上开；手机、触屏和系统设了"减少动态效果"的都不动。
// 只改元素自己的 style.transform 和 --mx / --my，React 不管这两项，不会和页面刷新打架。
const SEL = '.dcard, .kpi, .ceo, .founder';

export function startEffects() {
  if (typeof window === 'undefined' || !window.matchMedia) return;
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let cur: HTMLElement | null = null;
  let last: PointerEvent | null = null;
  let raf = 0;

  const reset = () => { if (cur) cur.style.transform = ''; cur = null; };

  const frame = () => {
    raf = 0;
    const e = last; if (!e) return;
    const card = (e.target as Element | null)?.closest?.(SEL) as HTMLElement | null;
    if (card !== cur) reset();
    if (!card) return;
    cur = card;
    const r = card.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
    const k = r.width > 420 ? 3 : 7; // 宽卡片倾斜得小一点，不晃眼
    card.classList.add('tilt-on');
    card.style.transform = `perspective(900px) rotateX(${((0.5 - py) * k).toFixed(2)}deg) rotateY(${((px - 0.5) * k).toFixed(2)}deg)`;
    card.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
    card.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
  };

  document.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || !fine.matches || calm.matches) return;
    last = e;
    if (!raf) raf = requestAnimationFrame(frame);
  }, { passive: true });
  document.documentElement.addEventListener('mouseleave', reset);
  window.addEventListener('blur', reset);
  document.addEventListener('scroll', reset, { passive: true, capture: true });
}

// 卡片框边流光的走位：一段光沿边框按周长匀速跑圈，头最亮、往后连续变淡。
// 光本身是一圈 conic-gradient（从尾到头一整段渐变，没有分段），只露出边框那一条线（见 styles 里的 .edge）。
// 这里每帧算出"头"和"尾"在边框上的位置对应的角度，写进 --t（尾的角度）和 --s（尾到头张开多少度）。
// 所有卡共用一个 requestAnimationFrame；卡片尺寸用 ResizeObserver 记下来，循环里不读布局。

const TAIL = 0.3; // 拖尾长度占周长的比例
const edges = new Map<HTMLElement, { w: number; h: number; dur: number; ed: number }>();
let raf = 0;
const calm = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const ro = typeof ResizeObserver !== 'undefined'
  ? new ResizeObserver((list) => {
    for (const e of list) { const v = edges.get(e.target as HTMLElement); if (v) { v.w = e.contentRect.width; v.h = e.contentRect.height; } }
    if (calm()) paint(performance.now());
  })
  : null;

/** 边框上离左上角（顺时针）s 远的那一点，相对卡片中心的角度：12 点钟方向为 0，顺时针为正（和 conic-gradient 一致） */
function angleAt(w: number, h: number, s: number) {
  const P = 2 * (w + h);
  s = ((s % P) + P) % P;
  let x: number, y: number;
  if (s < w) { x = s; y = 0; }
  else if (s < w + h) { x = w; y = s - w; }
  else if (s < 2 * w + h) { x = w - (s - w - h); y = h; }
  else { x = 0; y = h - (s - 2 * w - h); }
  const a = (Math.atan2(x - w / 2, -(y - h / 2)) * 180) / Math.PI;
  return (a + 360) % 360;
}

function paint(now: number) {
  const still = calm();
  for (const [el, v] of edges) {
    if (!v.w || !v.h) continue; // 手机上藏起来的卡不算
    const P = 2 * (v.w + v.h);
    const k = still ? 0.15 : (((now / 1000 - v.ed) / v.dur) % 1 + 1) % 1;
    const head = k * P;
    const t = angleAt(v.w, v.h, head - TAIL * P);
    const s = (angleAt(v.w, v.h, head) - t + 360) % 360;
    el.style.setProperty('--t', t.toFixed(2) + 'deg');
    el.style.setProperty('--s', s.toFixed(2) + 'deg');
  }
}

function loop(now: number) {
  paint(now);
  raf = edges.size && !calm() ? requestAnimationFrame(loop) : 0;
}

const sec = (v: string) => { const n = parseFloat(v); return Number.isFinite(n) ? (v.trim().endsWith('ms') ? n / 1000 : n) : 0; };

/** 卡片挂上时登记；返回的函数在卡片卸下时调用 */
export function trackEdge(el: HTMLElement) {
  const cs = getComputedStyle(el);
  edges.set(el, { w: el.offsetWidth, h: el.offsetHeight, dur: sec(cs.getPropertyValue('--dur')) || 8, ed: sec(cs.getPropertyValue('--ed')) });
  ro?.observe(el);
  if (!raf) raf = requestAnimationFrame(loop);
  return () => { edges.delete(el); ro?.unobserve(el); };
}

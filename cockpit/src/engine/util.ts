// 时间、日期、数字格式化的小工具（浏览器和 Node 通用）

export const pad = (n: number) => String(n).padStart(2, '0');
export const hm = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const dateKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const md = (offsetDays = 0) => {
  const d = new Date(); d.setDate(d.getDate() + offsetDays);
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
};
export const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

/** 14 天坐标：上周一 ~ 本周日 */
export function weekAxis(now = new Date()) {
  const dow = (now.getDay() + 6) % 7; // 周一=0
  const mon = new Date(now); mon.setHours(12, 0, 0, 0); mon.setDate(now.getDate() - dow - 7);
  const names = ['一', '二', '三', '四', '五', '六', '日'];
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(mon); d.setDate(mon.getDate() + i);
    return { day: d.getDate(), wk: names[i % 7], md: `${d.getMonth() + 1}/${d.getDate()}`, key: dateKey(d) };
  });
  return { days, today: 7 + dow };
}

/** 数字显示：大于 1 万用"万" */
export function fmtNum(n: number, unit = '') {
  const sign = n < 0 ? '−' : '';
  const a = Math.abs(n);
  let s: string;
  if (unit === '$' || unit === '¥') s = a.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  else if (a >= 10000) s = (a / 10000).toFixed(2) + '万';
  else s = Number.isInteger(a) ? a.toLocaleString('en-US') : a.toFixed(2);
  if (unit === '$' || unit === '¥') return `${sign}${unit}${s}`;
  if (unit === '★') return `${sign}★ ${s}`;
  if (unit === '%') return `${sign}${s}%`;
  return `${sign}${s}`;
}

/** 一个子项的 14 天序列：真实数据从 points 算，没有就用演示数据 */
export function itemSeries(it: { series: number[]; points?: Record<string, number>; kind?: 'flow' | 'level'; connector?: { type: string } }) {
  const pts = it.points;
  if (!pts || !Object.keys(pts).length) return it.series;
  // 还在用演示数据的子项：没有上报 / 没采集到的日子继续用演示值，
  // 不然现场一上报，之前 13 天就全变成 0，图表一下子空了。
  const demo = (it.connector?.type ?? 'mock') === 'mock' ? it.series : null;
  const { days, today } = weekAxis();
  return days.map((d, i) => {
    if (i > today) return 0;
    const v = pts[d.key];
    if (v == null) return demo ? (demo[i] ?? 0) : 0;
    if (it.kind === 'level') {
      const prevKey = Object.keys(pts).filter((k) => k < d.key).sort().pop();
      return prevKey ? Math.max(0, v - pts[prevKey]) : (demo ? demo[i] ?? 0 : 0);
    }
    return v;
  });
}

export const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) + '…' : s);

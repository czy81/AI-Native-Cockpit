// 数据接入：每个子项从哪里拿数。
// mock＝演示数据；manual＝你手动填；github＝GitHub 仓库星数；json＝任意网址返回的 JSON 里取一个字段。
// 해외몰 / 핸드메이드몰 / 자사몰 / 숏폼 등 플랫폼需要你的店铺授权，接入前先用"手动填写"。
import type { Item } from './types.ts';
import { dateKey, fmtNum, weekAxis } from './util.ts';

export interface CollectEnv { canFetch: boolean; }
export interface Collected { num?: number; error?: string; }

export const connectorLabels: Record<string, string> = {
  mock: '演示数据', manual: '手动填写', github: 'GitHub 仓库', json: '网址（JSON）',
};

function pick(obj: unknown, path: string): unknown {
  return path.split('.').filter(Boolean).reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), obj);
}

export async function collectItem(it: Item, env: CollectEnv): Promise<Collected> {
  const c = it.connector;
  try {
    if (c.type === 'manual') return it.manual == null ? { error: '还没填今天的数' } : { num: it.manual };
    if (c.type === 'github') {
      if (!c.repo) return { error: '没填仓库地址' };
      if (!env.canFetch) return { error: '在线版不能直连 GitHub，本机版可以' };
      const r = await fetch(`https://api.github.com/repos/${c.repo.trim()}`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'juwon-os-cockpit' } });
      if (!r.ok) return { error: `GitHub 返回 ${r.status}` };
      const j = (await r.json()) as { stargazers_count?: number };
      return typeof j.stargazers_count === 'number' ? { num: j.stargazers_count } : { error: 'GitHub 没返回星数' };
    }
    if (c.type === 'json') {
      if (!c.url) return { error: '没填网址' };
      if (!env.canFetch) return { error: '在线版不能访问外部网址，本机版可以' };
      const r = await fetch(c.url);
      if (!r.ok) return { error: `网址返回 ${r.status}` };
      const v = Number(pick(await r.json(), c.path ?? ''));
      return Number.isFinite(v) ? { num: v } : { error: `字段 ${c.path || '(空)'} 不是数字` };
    }
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  return {}; // mock：不采集
}

/** 把采集到的数写进子项：记一个当天的点，并重算卡片上显示的数 */
export function applyCollected(it: Item, num: number): Item {
  const today = dateKey();
  const points = { ...(it.points ?? {}), [today]: num };
  // 只留最近 21 天
  const keys = Object.keys(points).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - 21))) delete points[k];
  const monday = weekAxis().days[7].key;
  const unit = it.unit ?? '';
  if ((it.kind ?? 'flow') === 'level') {
    const base = Object.keys(points).filter((k) => k < monday).sort().pop();
    const firstThisWeek = Object.keys(points).filter((k) => k >= monday).sort()[0];
    const baseline = base ? points[base] : points[firstThisWeek];
    const diff = num - baseline;
    return { ...it, points, value: fmtNum(num, unit), delta: `${diff >= 0 ? '+' : '−'}${fmtNum(Math.abs(diff))} 本周`, deltaTone: diff > 0 ? 'up' : diff < 0 ? 'down' : 'muted' };
  }
  const week = Object.entries(points).filter(([k]) => k >= monday).reduce((a, [, v]) => a + v, 0);
  return { ...it, points, value: fmtNum(week, unit), delta: `今天 ${fmtNum(num, unit)}`, deltaTone: 'muted' };
}

/** 演示数据：让今天的柱子随机往上长一点，画面是活的 */
export function mockTick(it: Item): Item {
  const { today } = weekAxis();
  if (!it.series[today] && !it.series[today - 1]) return it;
  const bump = Math.max(1, Math.round((it.series[today - 1] || it.series[today] || 4) * (0.02 + Math.random() * 0.05)));
  return { ...it, series: it.series.map((v, i) => (i === today ? v + bump : v)) };
}

/** 一个子项本周的合计（真实数据才有意义） */
export function weekTotal(it: Item): number | null {
  if (!it.points || !Object.keys(it.points).length) return null;
  const monday = weekAxis().days[7].key;
  if ((it.kind ?? 'flow') === 'level') {
    const keys = Object.keys(it.points).sort();
    const base = keys.filter((k) => k < monday).pop() ?? keys.find((k) => k >= monday);
    const last = keys[keys.length - 1];
    return base && last ? it.points[last] - it.points[base] : null;
  }
  return Object.entries(it.points).filter(([k]) => k >= monday).reduce((a, [, v]) => a + v, 0);
}

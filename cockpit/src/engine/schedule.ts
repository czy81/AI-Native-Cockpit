// 排班：从公司配置算出所有定时任务，判断哪些到点该跑
import type { Job, World } from './types.ts';
import { pad, toMin } from './util.ts';

export const PATROL_TIMES = Array.from({ length: 24 }, (_, h) => `${pad(h)}:28`);
export const CEO_REPORT_TIMES = ['19:00']; // CEO 每天晚上 7 点向你汇报一次
export const SNAPSHOT_TIMES = ['23:30'];

export function jobsOf(w: World): Job[] {
  const ops = w.depts.find((d) => d.special === 'knowledge');
  const jobs: Job[] = [
    { key: 'ceo.patrol', kind: 'patrol', role: 'CEO', task: '巡视', times: PATROL_TIMES, every: '每小时 :28' },
    { key: 'ceo.report', kind: 'ceoReport', role: 'CEO', task: '向你汇报', times: CEO_REPORT_TIMES },
  ];
  for (const d of w.depts) {
    jobs.push({ key: `dept.${d.id}`, kind: d.special === 'knowledge' ? 'knowledge' : 'dept', role: d.role, dept: d.id,
      task: d.special === 'knowledge' ? '知识沉淀' : '上岗干活', times: [...d.times].sort() });
  }
  jobs.push({ key: 'ops.snapshot', kind: 'snapshot', role: ops?.role ?? '运营', dept: ops?.id, task: '状态快照', times: SNAPSHOT_TIMES });
  return jobs;
}

/** 最近一次应该运行的时刻（今天或昨天） */
export function lastSlot(times: string[], now = new Date()): Date | null {
  if (!times.length) return null;
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const sorted = [...times].sort((a, b) => toMin(a) - toMin(b));
  const past = sorted.filter((t) => toMin(t) <= nowMin).pop();
  const d = new Date(now); d.setSeconds(0, 0);
  if (past) { d.setHours(Math.floor(toMin(past) / 60), toMin(past) % 60); return d; }
  const t = sorted[sorted.length - 1];
  d.setDate(d.getDate() - 1); d.setHours(Math.floor(toMin(t) / 60), toMin(t) % 60);
  return d;
}

export function nextSlot(times: string[], now = new Date()): { t: string; tomorrow: boolean } | null {
  if (!times.length) return null;
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const sorted = [...times].sort((a, b) => toMin(a) - toMin(b));
  const n = sorted.find((t) => toMin(t) > nowMin);
  return n ? { t: n, tomorrow: false } : { t: sorted[0], tomorrow: true };
}

/**
 * 到点该跑的任务。电脑刚开机时只补跑最近 2 小时内错过的那一次，
 * 不会把一整晚错过的任务一口气全跑（省钱，也不刷屏）。
 */
export function dueJobs(w: World, now = new Date(), windowMs = 2 * 3600_000): Job[] {
  return jobsOf(w).filter((j) => {
    const slot = lastSlot(j.times, now);
    if (!slot) return false;
    if (now.getTime() - slot.getTime() > windowMs) return false;
    const last = w.runs[j.key] ? new Date(w.runs[j.key]).getTime() : 0;
    return last < slot.getTime();
  });
}

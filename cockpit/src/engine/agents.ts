// 各岗位 Agent 的工作逻辑：部门上岗、CEO 巡视、执行拍板、向创始人汇报、知识沉淀、状态快照。
// 这些函数直接修改传进来的 World；谁调用谁负责保存（本机后台存文件，在线版存 db）。
import type { CustomField, Dept, FieldType, Item, Job, Line, LLM, LlmCall, Note, Pri, Report, Submission, SubmitInput, Todo, World } from './types.ts';
import type { CollectEnv } from './connectors.ts';
import { applyCollected, collectItem, mockTick, weekTotal } from './connectors.ts';
import { nextSlot } from './schedule.ts';
import { clip, dateKey, fmtNum, hm, md } from './util.ts';
import { applySales, stockNow } from './stock.ts';
import type { Field } from './staff.ts';
import { addCards, addProposal, decideProposal, isToday, refreshKb, snapDiff, takeSnap } from './kb.ts';
import { applySubmitted, dayChoices, formFields, freshField, MAX_EXTRA, MAX_LINES, mergeMetrics, recalcBigFromSubs, showNum, spotName, subText, todaySubs, UNITS, withCalc } from './staff.ts';

export interface RunEnv { llm: LLM; collect: CollectEnv; }

const PRI: Pri[] = ['P0', 'P1', 'P2'];
const str = { type: 'string' };
const priSchema = { type: 'string', enum: PRI };
const obj = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const arr = (items: unknown) => ({ type: 'array', items });
const asArr = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const asPri = (v: unknown): Pri => (PRI.includes(v as Pri) ? (v as Pri) : 'P2');
const iso = () => new Date().toISOString();
const nowText = () => new Date().toLocaleString('zh-CN', { hour12: false, weekday: 'short', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function log(w: World, role: string, text: string) {
  w.seq++;
  w.logs.push({ id: w.seq, t: hm(), role, text: clip(text, 160) });
  if (w.logs.length > 200) w.logs.splice(0, w.logs.length - 200);
}

function newDay(w: World) {
  const day = new Date().toDateString();
  if (w.aiDay !== day) { w.aiDay = day; w.aiCount = 0; }
  if (w.ceo.day !== day) { w.ceo.day = day; w.ceo.rounds = 0; w.ceo.acts = 0; }
}

export function nextCode(w: World) {
  const max = Math.max(0, ...w.todos.map((t) => parseInt(t.code.replace(/\D/g, ''), 10) || 0));
  return `PT-${String(max + 1).padStart(4, '0')}`;
}

const deptByRole = (w: World, role: string) => w.depts.find((d) => d.role === role || d.name === role || d.id === role);
const roleOf = (w: World, id: string) => w.depts.find((d) => d.id === id)?.role ?? id;

function brief(w: World) {
  return `公司：${w.company.name}（创始人 ${w.company.founder}，一人公司，日常运营交给 AI Agent）。\n各部门和岗位说明：\n`
    + w.depts.map((d) => `- ${d.name}（日志名「${d.role}」）：${d.duty}`).join('\n');
}

function knowledgeText(w: World, n = 4) {
  const ks = w.knowledge.slice(-n);
  return ks.length ? ks.map((k) => `- ${k.title}：${k.body}`).join('\n') : '（暂无）';
}

async function ask<T>(w: World, env: RunEnv, call: LlmCall, role: string): Promise<T | null> {
  try {
    const out = (await env.llm.call(call)) as T;
    newDay(w); w.aiCount++;
    return out;
  } catch (e) {
    log(w, role, `这次没跑成：${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

function setNext(d: Dept) {
  d.last = hm();
  const n = nextSlot(d.times);
  d.next = n ? `${n.tomorrow ? '明天 ' : ''}${n.t}` : '—';
}

/** 有真实数据的子项时，部门卡上的大数字＝这些子项本周合计 */
function recalcBig(d: Dept) {
  const reals = d.items.filter((i) => i.connector.type !== 'mock' && i.points && Object.keys(i.points).length);
  if (!reals.length) return;
  const tot = reals.map(weekTotal).filter((x): x is number => x != null).reduce((a, b) => a + b, 0);
  d.big = `${reals[0].kind === 'level' && tot > 0 ? '+' : ''}${fmtNum(tot, reals[0].unit ?? '')}`;
}

/** 今天这个部门各点位现场报上来的内容，给 AI 看 */
function siteText(w: World, d: Dept): string {
  const list = todaySubs(w, d.id);
  if (!list.length) return '（今天还没有人上报）';
  return list.map((s) => `- ${s.spot}（${s.by} ${hm(new Date(s.at))}）：${subText(s, d)}${s.text ? `；${s.text}` : ''}${s.ask ? `；请创始人拍板：${s.ask.title}` : ''}`).join('\n');
}

/* ---------------- 部门上岗 ---------------- */
export async function runDept(w: World, deptId: string, env: RunEnv) {
  const d = w.depts.find((x) => x.id === deptId);
  if (!d) return;
  const errors: string[] = [];
  d.items = await Promise.all(d.items.map(async (it) => {
    if (it.connector.type === 'mock') return mockTick(it);
    const r = await collectItem(it, env.collect);
    if (r.num != null) return applyCollected(it, r.num);
    if (r.error) errors.push(`${it.name}：${r.error}`);
    return it;
  }));
  recalcBig(d);

  const open = w.issues.filter((i) => i.dept === d.id && i.status === 'open').map((i) => i.title);
  const prompt = `${brief(w)}

你是「${d.name}」。现在是 ${nowText()}，你按排班上岗。

今天现场负责人上报的（人填的，和采集的数不一样时以这个为准）：
${siteText(w, d)}

本次采集到的数据：
${d.items.map((i) => `- ${i.name}（${i.sub}）：${i.value}，${i.delta}`).join('\n')}${errors.length ? `\n采集失败：${errors.join('；')}` : ''}

你之前报给 CEO、还没处理的问题：${open.join('；') || '无'}

知识库里的记录：
${knowledgeText(w)}

请写这次上岗的日报：
- summary：一句话总结（不超过 60 字）
- highlights：最多 3 条值得注意的变化，没有就空数组
- issues：需要 CEO 处理的新问题，最多 2 条，已经报过的不要重复，没有就空数组。pri：P0＝影响收入或要创始人尽快决定；P1＝本周内要处理；P2＝可以排队
只根据上面的数据写，不要编造数字。`;
  const out = await ask<{ summary?: string; highlights?: unknown; issues?: unknown }>(w, env, {
    task: 'dept', prompt, effort: 'low',
    schema: obj({ summary: str, highlights: arr(str), issues: arr(obj({ title: str, pri: priSchema })) }),
    ctx: { role: d.role, items: d.items.map(({ name, value, delta }) => ({ name, value, delta })), errors, openIssues: open, site: todaySubs(w, d.id).map((s) => ({ spot: s.spot, by: s.by, nums: s.nums, text: s.text })) },
  }, d.role);
  setNext(d);
  if (!out) return;
  const report: Report = {
    at: iso(),
    summary: clip(String(out.summary ?? '').trim() || '数据已采集', 120),
    highlights: asArr(out.highlights).slice(0, 3).map((x) => clip(String(x), 80)),
    issues: asArr(out.issues).slice(0, 2).map((x) => ({ title: clip(String(x?.title ?? ''), 60), pri: asPri(x?.pri) })).filter((x) => x.title),
    by: env.llm.name,
  };
  d.report = report;
  d.up = `日报 ${hm()}`;
  log(w, d.role, `日报：${report.summary}`);
  for (const iss of report.issues) {
    if (w.issues.some((x) => x.dept === d.id && x.title === iss.title && x.status !== 'closed')) continue;
    w.seq++;
    w.issues.push({ id: `i${w.seq}`, dept: d.id, title: iss.title, pri: iss.pri, at: iso(), status: 'open' });
    log(w, d.role, `报给 CEO：${iss.title}`);
  }
  if (w.issues.length > 80) w.issues = w.issues.filter((i) => i.status === 'open').concat(w.issues.filter((i) => i.status !== 'open').slice(-40));
}

/* ---------------- CEO 巡视 ---------------- */
export async function runPatrol(w: World, env: RunEnv) {
  newDay(w);
  w.ceo.rounds++;
  w.ceo.last = hm();
  w.ceo.status = '巡视中';
  const open = w.issues.filter((i) => i.status === 'open');
  const stale = w.depts.filter((d) => d.special !== 'knowledge' && d.times.length && d.report && Date.now() - Date.parse(d.report.at) > 26 * 3600_000).map((d) => d.role);
  const diff = snapDiff(w);
  if (!open.length) {
    log(w, 'CEO', `巡视：${stale.length ? `${stale.join('、')} 超过一天没交日报，已经催了` : '没有要处理的问题'}。${diff ?? '还没有状态快照可比'}`);
  } else {
    if (diff) log(w, 'CEO', `巡视基线：${diff}`);
    const waiting = w.todos.filter((t) => t.status === 'wait').map((t) => t.title);
    const prompt = `${brief(w)}

你是 CEO Agent，每小时巡视一次。现在是 ${nowText()}。
各部门报上来、还没处理的问题：
${open.map((i) => `- [${i.id}] ${roleOf(w, i.dept)}｜${i.pri}｜${i.title}`).join('\n')}

已经在等创始人拍板的事：${waiting.join('；') || '无'}
${diff ? `
和昨晚的状态快照比：${diff}
` : ''}
知识库里的记录：
${knowledgeText(w)}

对每个问题做一个决定：
- dispatch：你能定，派给某个部门去做（text 写清楚派给谁、做什么，不超过 40 字）
- escalate：涉及花钱、改方向、对外承诺、法律，或者你拿不准的，上报创始人拍板（text 写成一句待办标题，不超过 40 字）
- close：不需要处理（text 写理由）
每个问题都要有一个 action；issueId 用方括号里的编号；dept 填部门的日志名。note 写一句这轮巡视的结论（不超过 30 字）。`;
    const out = await ask<{ note?: string; actions?: unknown }>(w, env, {
      task: 'patrol', prompt, effort: 'medium',
      schema: obj({ note: str, actions: arr(obj({ issueId: str, kind: { type: 'string', enum: ['dispatch', 'escalate', 'close'] }, dept: str, text: str, pri: priSchema })) }),
      ctx: { issues: open.map((i) => ({ id: i.id, role: roleOf(w, i.dept), pri: i.pri, title: i.title })) },
    }, 'CEO');
    if (out) {
      for (const a of asArr(out.actions)) {
        const iss = w.issues.find((i) => i.id === String(a?.issueId));
        if (!iss || iss.status !== 'open') continue;
        const dept = deptByRole(w, String(a?.dept ?? '')) ?? w.depts.find((d) => d.id === iss.dept)!;
        const text = clip(String(a?.text ?? iss.title), 60);
        if (a?.kind === 'escalate') {
          iss.status = 'escalated';
          const code = nextCode(w);
          w.seq++;
          w.todos.unshift({ id: `t${w.seq}`, code, pri: asPri(a?.pri ?? iss.pri), title: text, dept: dept.id, status: 'wait', owner: '等你拍板', due: md(2), dueKind: '到期', notes: [] });
          log(w, 'CEO', `定不了：${code} ${text}，上报创始人拍板`);
        } else if (a?.kind === 'dispatch') {
          iss.status = 'dispatched';
          w.ceo.acts++;
          const code = nextCode(w);
          w.seq++;
          w.todos.unshift({ id: `t${w.seq}`, code, pri: asPri(a?.pri ?? iss.pri), title: iss.title, dept: dept.id, status: 'ceo', owner: `CEO 在做 · 派给${dept.role}`, due: md(1), dueKind: '复查', notes: [], plan: text });
          log(w, 'CEO', `出手：${text}`);
          log(w, dept.role, `收到派活 ${code}：${clip(iss.title, 30)}`);
        } else {
          iss.status = 'closed';
          log(w, 'CEO', `不处理：${clip(iss.title, 24)}（${text}）`);
        }
      }
    }
  }
  await runFollowUps(w, env);
  w.ceo.following = w.todos.filter((t) => t.status === 'ceo' || t.status === 'approved').length;
  w.ceo.status = '等数据刷新';
}

/* ---------------- 执行创始人的拍板和备注 ---------------- */
export async function runFollowUps(w: World, env: RunEnv) {
  const items = w.todos.filter((t) => (t.status === 'approved' && !t.executed) || t.notes.some((n) => n.to === 'AI' && !n.handled));
  if (!items.length) return;
  const prompt = `${brief(w)}

你是 CEO Agent。创始人刚对下面这些事拍了板，或者留了给 AI 的备注：
${items.map((t) => `- [${t.id}] ${t.code} ${t.title}｜${t.status === 'approved' ? '创始人已同意' : '还在等拍板'}｜备注：${t.notes.filter((n) => n.to === 'AI' && !n.handled).map((n) => n.text).join('；') || '无'}`).join('\n')}

为每件事给出执行安排：交给哪个部门（dept 填日志名），具体怎么做（plan，不超过 50 字）。有备注的必须照备注来。todoId 用方括号里的编号。`;
  const out = await ask<{ items?: unknown }>(w, env, {
    task: 'followup', prompt, effort: 'medium',
    schema: obj({ items: arr(obj({ todoId: str, dept: str, plan: str })) }),
    ctx: { items: items.map((t) => ({ id: t.id, role: roleOf(w, t.dept), note: t.notes.filter((n) => n.to === 'AI' && !n.handled).map((n) => n.text).join('；') || undefined })) },
  }, 'CEO');
  if (!out) return;
  for (const x of asArr(out.items)) {
    const t = w.todos.find((y) => y.id === String(x?.todoId));
    if (!t) continue;
    const dept = deptByRole(w, String(x?.dept ?? '')) ?? w.depts.find((d) => d.id === t.dept);
    const plan = clip(String(x?.plan ?? ''), 80);
    const hadNote = t.notes.some((n) => n.to === 'AI' && !n.handled);
    t.notes = t.notes.map((n) => (n.to === 'AI' ? { ...n, handled: true } : n));
    t.plan = plan;
    if (t.status === 'approved') { t.executed = true; t.owner = `执行中 · ${dept?.role ?? 'CEO'}`; }
    w.ceo.acts++;
    log(w, 'CEO', `${hadNote ? '读到备注' : '收到拍板'} ${t.code}：${plan}`);
    if (dept) log(w, dept.role, `开始执行 ${t.code}`);
  }
}

/* ---------------- 向创始人汇报 ---------------- */
export async function runCeoReport(w: World, env: RunEnv) {
  const wait = w.todos.filter((t) => t.status === 'wait');
  const doing = w.todos.filter((t) => t.status === 'ceo' || t.status === 'approved');
  const reports = w.depts.filter((d) => d.report).map((d) => `- ${d.role}（${new Date(d.report!.at).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })}）：${d.report!.summary}`);
  const prompt = `${brief(w)}

你是 CEO Agent，现在 ${nowText()}，向创始人做例行汇报。
各部门最新日报：
${reports.join('\n') || '（今天还没有日报）'}
等创始人拍板：${wait.map((t) => `${t.code} ${t.title}`).join('；') || '无'}
CEO 正在跟的事：${doing.map((t) => t.title).join('；') || '无'}

用一段话（不超过 120 字）汇报：最重要的一件事放在最前面，需要创始人做什么说清楚。`;
  const out = await ask<{ text?: string }>(w, env, {
    task: 'report', prompt, effort: 'medium', schema: obj({ text: str }),
    ctx: { wait: wait.length, doing: doing.length, highlights: w.depts.map((d) => d.report?.highlights[0]).filter(Boolean) },
  }, 'CEO');
  if (!out) return;
  const text = clip(String(out.text ?? '').trim(), 200);
  w.ceo.lastReport = text;
  log(w, 'CEO', `向创始人汇报：${text}`);
}

/* ---------------- 知识沉淀 ---------------- */
export async function runKnowledge(w: World, deptId: string | undefined, env: RunEnv) {
  const ops = w.depts.find((d) => d.id === deptId) ?? w.depts.find((d) => d.special === 'knowledge');
  const role = ops?.role ?? '知识管家';
  const today = new Date().toDateString();
  const reports = w.depts.filter((d) => d.report && new Date(d.report.at).toDateString() === today).map((d) => ({ role: d.role, summary: d.report!.summary, highlights: d.report!.highlights }));
  // 只取今天拍过板或加过备注的（知识提案自己的拍板不算，通过的已经直接进库了）
  const decisions = w.todos.filter((t) => t.kind !== 'proposal' && isToday(t.actAt)).slice(0, 10)
    .map((t) => `${t.code} ${t.title}：${t.status === 'approved' || t.status === 'done' ? '同意' : t.status === 'rejected' ? '驳回' : '有备注'}${t.plan ? `，安排：${t.plan}` : ''}${t.notes.length ? `，备注：${clip(t.notes.map((n) => n.text).join('；'), 60)}` : ''}`);
  if (ops) setNext(ops);
  if (!reports.length && !decisions.length) {
    log(w, '知识管家', `知识沉淀 ${md(0)}：今天没有需要入库的新东西`);
    return;
  }
  const prompt = `${brief(w)}

你是知识管家，每晚把当天的新东西沉淀进知识库，让以后任何 Agent 接手都知道公司全貌。
今天各部门日报：
${reports.map((r) => `- ${r.role}：${r.summary}${r.highlights.length ? `（${r.highlights.join('；')}）` : ''}`).join('\n') || '无'}
今天创始人的决定：
${decisions.join('\n') || '无'}
知识库里已有的：
${knowledgeText(w, 8)}

等你拍板的知识提案：${w.todos.filter((t) => t.kind === 'proposal' && t.status === 'wait').map((t) => t.prop?.title).join('；') || '无'}

1. entries：写最多 3 张新的知识卡：title（不超过 16 字），body（不超过 80 字，只写事实、规则和结论）。已有的不要重复；没有值得记的就返回空数组。
2. proposals：如果今天的情况说明某条做事的规则该定下来或该改（比如算法口径、流程、谁负责什么），写最多 1 份知识提案：title（不超过 16 字），body（规则本身，不超过 80 字），why（为什么要改，不超过 40 字）。创始人同意后它会写进知识库，所有 Agent 照着做。已经在等拍板的不要重复；没有就返回空数组。`;
  const out = await ask<{ entries?: unknown; proposals?: unknown }>(w, env, {
    task: 'knowledge', prompt, effort: 'low',
    schema: obj({ entries: arr(obj({ title: str, body: str })), proposals: arr(obj({ title: str, body: str, why: str })) }),
    ctx: { reports, decisions },
  }, '知识管家');
  if (!out) return;
  const entries = asArr(out.entries).slice(0, 3).map((e) => ({ title: clip(String(e?.title ?? ''), 24), body: clip(String(e?.body ?? ''), 160) })).filter((e) => e.title);
  addCards(w, entries);
  log(w, '知识管家', `知识沉淀 ${md(0)}：新增 ${entries.length} 条${entries.length ? `：${entries.map((e) => e.title).join('、')}` : ''}`);
  for (const p of asArr(out.proposals).slice(0, 1)) {
    const t = addProposal(w, { title: String(p?.title ?? ''), body: String(p?.body ?? ''), why: String(p?.why ?? '') }, nextCode(w));
    if (t) log(w, '知识管家', `提了一份知识提案 ${t.code}：${t.prop?.title}，等你拍板`);
  }
}

/* ---------------- 状态快照（不用大模型） ---------------- */
export function runSnapshot(w: World, deptId?: string) {
  const ops = w.depts.find((d) => d.id === deptId) ?? w.depts.find((d) => d.special === 'knowledge');
  const s = takeSnap(w);
  log(w, ops?.role ?? '运营', `状态快照 ${md(0)}：交了日报 ${s.total - s.stale.length}/${s.total} 个岗位，等你拍板 ${s.wait} 件，CEO 在做 ${s.doing} 件，没处理的问题 ${s.open} 个${s.stale.length ? `；没交日报：${s.stale.join('、')}` : ''}`);
}

/* ---------------- 调度入口 ---------------- */
export async function runJob(w: World, job: Job, env: RunEnv) {
  w.runs[job.key] = iso();
  if (job.kind === 'patrol') await runPatrol(w, env);
  if (job.kind === 'ceoReport') await runCeoReport(w, env);
  if (job.kind === 'dept' && job.dept) await runDept(w, job.dept, env);
  if (job.kind === 'knowledge') await runKnowledge(w, job.dept, env);
  if (job.kind === 'snapshot') runSnapshot(w, job.dept);
  refreshKb(w);
}

/** 让 AI 员工马上跑一轮：各部门上岗 → CEO 巡视 → 执行拍板 */
export async function runRound(w: World, env: RunEnv, onStep?: () => void, parallel = false) {
  const depts = w.depts.filter((d) => d.special !== 'knowledge');
  const one = async (id: string) => { await runDept(w, id, env); w.runs[`dept.${id}`] = iso(); onStep?.(); };
  if (parallel) await Promise.all(depts.map((d) => one(d.id)));
  else for (const d of depts) await one(d.id);
  await runPatrol(w, env);
  w.runs['ceo.patrol'] = iso();
  onStep?.();
}

/* ---------------- 创始人的操作（立即生效，不用大模型） ---------------- */
/** original＝原始创始人。删上报项、补报这两种待办只有他能批，批了马上照办 */
export function approve(w: World, id: string, original = true) {
  const t = w.todos.find((x) => x.id === id);
  if (!t || t.status !== 'wait') return;
  t.actAt = iso();
  if (t.kind === 'proposal') { decideProposal(w, t, true); log(w, '你', `同意知识提案 ${t.code}：${t.prop?.title ?? t.title}，已写进知识库`); refreshKb(w); return; }
  if (t.kind) {
    if (!original) throw new Error('这件事只有原始创始人能批');
    t.status = 'done';
    if (t.kind === 'fieldDrop') { dropNow(w, t, true); t.owner = '已同意 · 这一项已删'; }
    if (t.kind === 'late') { t.owner = lateNow(w, t, true) ? '已同意 · 已记进看板' : '已同意（这条上报找不到了）'; }
    if (t.kind === 'stock') { t.owner = stockNow(w, t, true) ? '已同意 · 库存已改' : '已同意（这张单找不到了）'; }
    log(w, '你', `批准 ${t.code}：${t.title}`);
    return;
  }
  t.status = 'approved'; t.owner = '已同意 · 等 CEO 安排';
  log(w, '你', `拍板同意 ${t.code}`);
}
export function reject(w: World, id: string, original = true) {
  const t = w.todos.find((x) => x.id === id);
  if (!t || t.status !== 'wait') return;
  t.actAt = iso();
  if (t.kind === 'proposal') { decideProposal(w, t, false); log(w, '你', `驳回知识提案 ${t.code}：${t.prop?.title ?? t.title}`); refreshKb(w); return; }
  if (t.kind) {
    if (!original) throw new Error('这件事只有原始创始人能批');
    t.status = 'rejected';
    if (t.kind === 'fieldDrop') { dropNow(w, t, false); t.owner = '已驳回 · 这一项照常填'; }
    if (t.kind === 'late') { lateNow(w, t, false); t.owner = '已驳回 · 不记进看板'; }
    if (t.kind === 'stock') { stockNow(w, t, false); t.owner = '已驳回 · 库存照旧'; }
    log(w, '你', `驳回 ${t.code}：${t.title}`);
    return;
  }
  t.status = 'rejected'; t.owner = '已驳回';
  log(w, '你', `驳回 ${t.code}`);
  log(w, 'CEO', `${t.code} 已驳回，通知${roleOf(w, t.dept)}停下并归档`);
}
export function addNote(w: World, id: string, to: Note['to'], text: string, by: string) {
  const t = w.todos.find((x) => x.id === id);
  if (!t || !text.trim()) return;
  t.notes = [...t.notes, { by, to, text: clip(text.trim(), 500), t: hm(), handled: to !== 'AI' }];
  t.actAt = iso();
  log(w, '你', `给 ${t.code} 加备注（${to === 'AI' ? '给 AI 执行' : '给相关人员看'}）：${clip(text.trim(), 40)}`);
}
export function setTodo(w: World, todo: Todo) {
  const i = w.todos.findIndex((x) => x.id === todo.id);
  // 删项、补报这类待办批了就照办了，不能靠「撤销」改回去
  if (i >= 0 && !w.todos[i].kind) w.todos[i] = { ...todo, kind: undefined, ref: undefined };
}
/** 现场上报：员工页发上来的数据和情况。今天的立刻生效，不用大模型；
 *  补报前 7 天的先存着，变成一条等原始创始人批的待办。direct＝原始创始人自己报：任何以前的日子都直接生效 */
export function submit(w: World, input: SubmitInput, direct = false, at?: string) {
  const d = w.depts.find((x) => x.id === input.dept);
  const it = d?.items.find((x) => x.id === input.item);
  if (!d || !it) return;
  if (!w.subs) w.subs = [];
  const fields = formFields(d, it);
  const nums: Record<string, number> = {};
  const texts: Record<string, string> = {};
  const lines: Record<string, Line[]> = {};
  for (const f of fields) {
    if (f.calc) continue;
    if (f.type === 'text') { const v = String(input.texts?.[f.key] ?? '').trim(); if (v) texts[f.key] = clip(v, 200); continue; }
    if (f.type === 'lines') { const ls = cleanLines(input.lines?.[f.key]); if (ls.length) lines[f.key] = ls; continue; }
    const raw = input.nums?.[f.key];
    const v = Number(raw);
    if (raw !== undefined && raw !== null && String(raw) !== '' && Number.isFinite(v)) nums[f.key] = v;
  }
  const all = withCalc(fields, nums, lines);
  const by = clip((input.by || '现场').trim(), 20);
  const text = clip((input.text ?? '').trim(), 400);
  const spot = spotName(it);
  // at：在线版现场的人发的时间（创始人可能隔天才打开看板收进来），按那时候算是不是补报
  const sent = at && !Number.isNaN(Date.parse(at)) ? new Date(at) : new Date();
  const today = dateKey(sent);
  // 原始创始人（direct）能改任何以前的日子；其他人只能补前 7 天。谁都不能报以后的日子
  if (input.day) {
    const ok = direct ? /^\d{4}-\d{2}-\d{2}$/.test(input.day) && !Number.isNaN(Date.parse(input.day)) && input.day <= today : dayChoices(sent).includes(input.day);
    if (!ok) throw new Error(direct ? '日期不对：只能选今天或以前的日子' : '只能报今天，或者补报前 7 天');
  }
  const day = input.day || today;
  const late = day !== today;

  w.seq++;
  const sub: Submission = { id: `s${w.seq}`, at: sent.toISOString(), day, dept: d.id, item: it.id, spot, by, nums: all, text,
    ...(Object.keys(texts).length ? { texts } : {}), ...(Object.keys(lines).length ? { lines } : {}), ...(late ? { late: true } : {}) };

  if (late && !direct) {
    // 同一天同一个点位又补报了一次：旧的那条作废，只留新的等批
    for (const old of w.subs.filter((x) => x.item === it.id && x.day === day && x.state === 'wait')) {
      const ot = w.todos.find((t) => t.kind === 'late' && t.ref?.sub === old.id && t.status === 'wait');
      if (ot) { ot.status = 'done'; ot.owner = '作废 · 又补报了一次'; }
    }
    w.subs = w.subs.filter((x) => !(x.item === it.id && x.day === day && x.state === 'wait'));
    const had = w.subs.some((x) => x.item === it.id && x.day === day && !x.state);
    const code = nextCode(w);
    w.seq++;
    sub.state = 'wait';
    sub.todoCode = code;
    w.todos.unshift({
      id: `t${w.seq}`, code, pri: 'P1', title: clip(`${spot} ${had ? '改' : '补报'} ${day.slice(5).replace('-', '/')} 的数`, 70), dept: d.id, status: 'wait',
      owner: '等原始创始人批', due: md(1), dueKind: '到期', kind: 'late', ref: { dept: d.id, item: it.id, sub: sub.id },
      notes: [{ by, to: '相关人员', text: `${had ? '那天已经报过，这次要改成' : '补报'}：${subText(sub, d) || '（没填数）'}${text ? `\n情况：${text}` : ''}`, t: hm(), handled: true }],
    });
    w.subs.push(sub);
    trimSubs(w);
    log(w, d.role, `${spot}（${by}）${had ? '要改' : '补报'} ${day.slice(5)} 的数，等你批（${code}）`);
  } else {
    applySub(w, d, it, sub, fields);
    log(w, d.role, `现场上报 ${spot}（${by}）${late ? `补 ${day.slice(5)}` : ''}：${subText(sub, d)}${text ? `；${clip(text, 40)}` : ''}`);
  }

  // 要创始人拍板的事 → 直接变成一条等你拍板的待办
  const ask = input.ask?.title?.trim();
  if (ask) {
    const code = nextCode(w);
    w.seq++;
    sub.ask = { title: clip(ask, 120), pri: asPri(input.ask?.pri) };
    if (!sub.todoCode) sub.todoCode = code;
    w.todos.unshift({
      id: `t${w.seq}`, code, pri: sub.ask.pri, title: clip(`${it.name}：${ask}`, 70), dept: d.id, status: 'wait', owner: '等你拍板',
      due: md(1), dueKind: '到期',
      notes: [{ by, to: '相关人员', text: `${spot} 现场上报：${clip(ask, 200)}${text ? `\n当天情况：${text}` : ''}`, t: hm(), handled: true }],
    });
    log(w, d.role, `${spot} 请你拍板：${clip(ask, 36)}（${code}）`);
  }
}

const trimSubs = (w: World) => { if (w.subs.length > 400) w.subs.splice(0, w.subs.length - 400); };
function cleanLines(v: unknown): Line[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, MAX_LINES).map((x) => {
    const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    const n = (y: unknown) => { const k = Number(y); return Number.isFinite(k) && k >= 0 ? Math.round(k * 100) / 100 : 0; };
    return { name: clip(String(o.name ?? '').trim(), 30), qty: n(o.qty), amt: n(o.amt) };
  }).filter((l) => l.name && (l.qty || l.amt));
}

/** 一条上报生效：主数字进图表；是今天的，卡片上的小数、板块（별모래만的餐厅）也跟着变 */
function applySub(w: World, d: Dept, it: Item, sub: Submission, fields: Field[]) {
  const main = fields.find((f) => f.main);
  const today = sub.day === dateKey();
  const secFields = (name: string | null) => fields.filter((f) => (f.section ?? null) === name);
  d.items = d.items.map((x) => {
    if (x.id !== it.id) return x;
    const mv = main ? sub.nums[main.key] : undefined;
    const next = mv != null ? applySubmitted(x, mv, sub.day) : x;
    if (!today) return next;
    const first = next.parts?.[0]?.name ?? null;
    const parts = next.parts?.map((p, i) => {
      const pf = secFields(p.name);
      const pm = pf.find((f) => f.lock);
      const series = i > 0 && pm && sub.nums[pm.key] != null ? p.series.map((v, k) => (k === todayIdx() ? sub.nums[pm.key] : v)) : p.series;
      return { ...p, series, metrics: mergeMetrics({ metrics: p.metrics, value: i === 0 ? next.value : p.metrics[0]?.[1] ?? '' }, sub.nums, pf) };
    });
    const sub2 = main && mv != null ? `今天 ${showNum(main, mv)}` : next.sub;
    return { ...next, sub: sub2, metrics: mergeMetrics(next, sub.nums, secFields(first)), note: sub.text ? clip(sub.text, 120) : next.note, ...(parts ? { parts } : {}) };
  });
  recalcBigFromSubs(d);
  d.up = `现场上报 ${hm()}`;
  // 卖了几件：减库存（同一天再报＝按和上次差多少调整）
  applySales(w, d, it, sub, w.subs.find((s) => s.day === sub.day && s.item === it.id && !s.state));
  w.subs = w.subs.filter((s) => !(s.day === sub.day && s.item === it.id && !s.state)); // 同一天同一个点位再发＝覆盖
  w.subs.push(sub);
  trimSubs(w);
}
const todayIdx = () => (new Date().getDay() + 6) % 7 + 7;

/** 批准 / 驳回补报 */
function lateNow(w: World, t: Todo, ok: boolean): boolean {
  const sub = w.subs.find((x) => x.id === t.ref?.sub && x.state === 'wait');
  const d = w.depts.find((x) => x.id === t.ref?.dept);
  const it = d?.items.find((x) => x.id === t.ref?.item);
  if (!sub) return false;
  if (!ok || !d || !it) { sub.state = 'no'; return !!(d && it); }
  delete sub.state;
  applySub(w, d, it, sub, formFields(d, it, true));
  return true;
}

/* ---------------- 店长加项、删项 ---------------- */
export interface FieldAddInput { dept: string; item: string; label: string; unit: string; type: FieldType; section?: string; hint?: string }
/** 加一项：马上生效，只在这个点位 */
export function addField(w: World, p: FieldAddInput, by: string): CustomField {
  const d = w.depts.find((x) => x.id === p.dept);
  const it = d?.items.find((x) => x.id === p.item);
  if (!d || !it) throw new Error('找不到这个点位');
  const label = String(p.label ?? '').trim().slice(0, 16);
  if (!label) throw new Error('名称要填');
  const type: FieldType = p.type === 'text' || p.type === 'lines' ? p.type : 'num';
  const unit = UNITS.includes(p.unit) ? p.unit : '';
  if ((it.extra ?? []).filter((c) => it.drops?.[c.key]?.state !== 'off').length >= MAX_EXTRA) throw new Error(`一个店最多加 ${MAX_EXTRA} 项`);
  const section = it.parts?.some((x) => x.name === p.section) ? p.section : it.parts?.[0]?.name;
  if (formFields(d, it).some((f) => f.label === label && (f.section ?? '') === (section ?? ''))) throw new Error(`已经有「${label}」这一项了`);
  w.seq++;
  const c: CustomField = { key: `c${w.seq}`, label, unit, type, by: clip(by, 20), at: iso(), ...(section ? { section } : {}), ...(p.hint?.trim() ? { hint: clip(p.hint.trim(), 40) } : {}) };
  d.items = d.items.map((x) => (x.id === it.id ? { ...x, extra: [...(x.extra ?? []), c] } : x));
  log(w, d.role, `${spotName(it)} ${c.by} 加了上报项「${label}」${unit ? `（${unit}）` : ''}`);
  return c;
}

/** 删一项。direct＝原始创始人自己删；刚加 10 分钟内、没人填过的也直接删；其余变成一条等原始创始人批的待办。
 *  返回 'done'＝已删，'wait'＝等批 */
export function dropField(w: World, p: { dept: string; item: string; key: string; why?: string }, by: string, direct = false): 'done' | 'wait' {
  const d = w.depts.find((x) => x.id === p.dept);
  const it = d?.items.find((x) => x.id === p.item);
  if (!d || !it) throw new Error('找不到这个点位');
  const f = formFields(d, it).find((x) => x.key === p.key);
  if (!f) throw new Error('没有这一项（可能已经删了）');
  if (f.lock) throw new Error(`「${f.label}」是看板的主数字，不能删`);
  if (f.drop?.state === 'wait') throw new Error('这一项已经在等批准了');
  const who = clip(by, 20);
  const why = clip(String(p.why ?? '').trim(), 100);
  if (f.custom && freshField(w, it, f.key)) {
    d.items = d.items.map((x) => (x.id === it.id ? { ...x, extra: (x.extra ?? []).filter((c) => c.key !== f.key) } : x));
    log(w, d.role, `${spotName(it)} ${who} 删了刚加的上报项「${f.label}」`);
    return 'done';
  }
  if (direct) {
    d.items = d.items.map((x) => (x.id === it.id ? { ...x, drops: { ...(x.drops ?? {}), [f.key]: { state: 'off', by: who, at: iso(), ...(why ? { why } : {}) } } } : x));
    log(w, d.role, `${who} 删了 ${spotName(it)} 的上报项「${f.label}」（以前填的数留着）`);
    return 'done';
  }
  const code = nextCode(w);
  w.seq++;
  const tid = `t${w.seq}`;
  w.todos.unshift({
    id: tid, code, pri: 'P2', title: clip(`${spotName(it)} 申请删上报项「${f.label}」`, 70), dept: d.id, status: 'wait', owner: '等原始创始人批',
    due: md(2), dueKind: '到期', kind: 'fieldDrop', ref: { dept: d.id, item: it.id, key: f.key },
    notes: [{ by: who, to: '相关人员', text: `删「${f.label}」${f.section ? `（${f.section}）` : ''}。${why ? `原因：${why}` : '没写原因'}。同意后表单和看板不再显示这一项，以前填的数留着。`, t: hm(), handled: true }],
  });
  d.items = d.items.map((x) => (x.id === it.id ? { ...x, drops: { ...(x.drops ?? {}), [f.key]: { state: 'wait', by: who, at: iso(), todo: tid, ...(why ? { why } : {}) } } } : x));
  log(w, d.role, `${spotName(it)} ${who} 申请删上报项「${f.label}」，等你批（${code}）`);
  return 'wait';
}
function dropNow(w: World, t: Todo, ok: boolean) {
  const d = w.depts.find((x) => x.id === t.ref?.dept);
  const key = t.ref?.key;
  if (!d || !key) return;
  d.items = d.items.map((x) => {
    if (x.id !== t.ref?.item || !x.drops?.[key]) return x;
    const drops = { ...x.drops };
    if (ok) drops[key] = { ...drops[key], state: 'off', at: iso() };
    else delete drops[key];
    return { ...x, drops };
  });
}

export function setManual(w: World, deptId: string, itemId: string, num: number) {
  const d = w.depts.find((x) => x.id === deptId);
  if (!d) return;
  d.items = d.items.map((it) => (it.id === itemId ? applyCollected({ ...it, manual: num }, num) : it));
  recalcBig(d);
  log(w, '你', `录入 ${d.role} · ${d.items.find((x) => x.id === itemId)?.name ?? ''}：${num}`);
}
/** 保存设置：只写"配置"字段。运行中的数（日报、数值、采集到的点）以当前为准，不让打开设置页时的旧副本把它们覆盖掉 */
/** 最多接待人数：设置里填的写进点位和各板块；卡片上「承载 6,000」这类小字跟着改，别和设置对不上 */
const capNum = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : undefined);
const capText = (m: Item['metrics'], cap: number | undefined): Item['metrics'] =>
  cap == null ? m : m.map(([l, v, s]) => (/^承载/.test(String(s ?? '')) ? [l, v, `承载 ${cap.toLocaleString('en-US')}`] : [l, v, s]) as Item['metrics'][number]);
function withCap(it: Item, from: Item): Item {
  const cap = capNum(from.cap);
  const parts = it.parts?.map((p) => {
    const pc = capNum(from.parts?.find((x) => x.name === p.name)?.cap);
    return { ...p, cap: pc, metrics: capText(p.metrics, pc) };
  });
  // 分板块的点位：卡片上的数跟第一个板块走，承载小字也跟它
  const cardCap = parts?.length ? parts[0].cap : cap;
  return { ...it, cap, metrics: capText(it.metrics, cardCap), ...(parts ? { parts } : {}) };
}

export function saveConfig(w: World, patch: { company?: World['company']; depts?: Dept[] }) {
  if (patch.company) w.company = { ...w.company, ...patch.company };
  if (patch.depts) {
    const cur = new Map(w.depts.map((d) => [d.id, d]));
    w.depts = patch.depts.map((p) => {
      const old = cur.get(p.id);
      const items = p.items.map((pi) => {
        const oi = old?.items.find((x) => x.id === pi.id);
        // 子项：配置用新的，数值和采集点用当前的
        const base = oi ? { ...oi, name: pi.name, sub: pi.sub, unit: pi.unit, kind: pi.kind, connector: pi.connector, metrics: pi.metrics, note: pi.note, sensitive: pi.sensitive } : pi;
        return withCap(base, pi);
      });
      const merged = { ...(old ?? p), name: p.name, role: p.role, tabName: p.tabName, template: p.template, color: p.color, icon: p.icon,
        bigLabel: p.bigLabel, times: p.times, sensitive: p.sensitive, duty: p.duty, note: p.note, issues: p.issues, items };
      return { ...merged, times: merged.times.filter((t) => /^\d{2}:\d{2}$/.test(t)) };
    });
    // 已删掉的部门，关掉它们没处理完的问题
    const ids = new Set(w.depts.map((d) => d.id));
    w.issues = w.issues.map((i) => (ids.has(i.dept) ? i : { ...i, status: 'closed' as const }));
  }
  log(w, '你', '更新了公司设置');
}

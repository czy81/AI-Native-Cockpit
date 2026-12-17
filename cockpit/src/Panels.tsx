// 可复用的大块：排班时间轴、定时任务表、company.log、待办列表（拍板：同意 / 驳回 / 加备注）
import { useEffect, useRef, useState } from 'react';
import { addNote, approve, canBatch, colorOf, Dept, hm, jobsOf, Note, reject, runJob, staffUrl, Submission, toast, Todo, TodoStatus, useStore } from './store';
import { lastSlot, nextSlot } from './engine/schedule';
import { toMin } from './engine/util';
import { fieldOf, missingSpots, showNum, shownOf, spotName, todaySubs, topLines } from './engine/staff';
import { Icon, S } from './ui';
import { useTc } from './theme';
import { Card } from './Expand';

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const shortTime = (iso?: string) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return sameDay(d, new Date()) ? hm(d) : `${d.getMonth() + 1}/${d.getDate()} ${hm(d)}`;
};

/* ---------- 今天的排班 ---------- */
export function Schedule() {
  const tc = useTc();
  const s = useStore((x) => x);
  const jobs = jobsOf(s);
  const d = new Date(s.now);
  const nowMin = d.getHours() * 60 + d.getMinutes();
  const W = 1000, rowH = 22, top = 26, left = 130;
  const H = top + jobs.length * rowH + 8;
  const x = (m: number) => left + (m / 1440) * (W - left - 10);
  return (
    <Card>
      <div className="panel-h">今天的排班<span className="sub">实心＝今天已经跑过 · 空心＝还没跑 · 红线＝现在</span></div>
      <div className="legend">
        <span style={{ ['--lc' as string]: '#36c6ff' }}><i className="dot" style={{ background: '#36c6ff', boxShadow: 'none' }} />巡视 · CEO</span>
        <span style={{ ['--lc' as string]: '#ff5468' }}><i style={{ width: 14, height: 2, background: '#ff5468', display: 'inline-block' }} />现在</span>
        <span style={{ ['--lc' as string]: '#38d27a' }}><i className="dot" style={{ background: '#38d27a', boxShadow: 'none' }} />已完成</span>
        <span><i className="dot" style={{ background: 'transparent', border: `1px solid ${tc('#8592a8', '#8A8F9C')}`, boxShadow: 'none' }} />还没跑</span>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <svg viewBox={`0 0 ${W} ${H}`} style={{ minWidth: 680, width: '100%', display: 'block' }}>
          {Array.from({ length: 9 }, (_, i) => i * 3).map((h) => (
            <g key={h}>
              <line x1={x(h * 60)} x2={x(h * 60)} y1={top - 6} y2={H} stroke={tc('#1a2333', '#E6EAF2')} />
              <text x={x(h * 60)} y={12} fontSize="10" fill={tc('#7c89a0', '#8A8F9C')} textAnchor="middle" className="mono">{String(h).padStart(2, '0')}:00</text>
            </g>
          ))}
          {jobs.map((j, r) => {
            const y = top + r * rowH + rowH / 2;
            const c = colorOf(j.role, s.depts);
            const ran = s.runs[j.key] ? new Date(s.runs[j.key]) : null;
            const ranMin = ran && sameDay(ran, d) ? ran.getHours() * 60 + ran.getMinutes() : -1;
            return (
              <g key={j.key}>
                <line x1={left} x2={W - 10} y1={y} y2={y} stroke={tc('#111925', '#EEF1F6')} />
                <text x={6} y={y + 4} fontSize="11" fill={tc('#aab6c8', '#6E6E73')}>{j.role} · {j.task}</text>
                {j.times.map((t) => {
                  const m = toMin(t);
                  // 演示数据里没有运行记录时，按"过了点就算跑过"显示
                  const done = ranMin >= 0 ? m <= ranMin + 1 : !Object.keys(s.runs).length && m <= nowMin;
                  return j.every
                    ? <rect key={t} x={x(m) - 1} y={y - 5} width={2} height={10} fill={done ? c : tc('#2a3445', '#D3D9E6')} />
                    : <circle key={t} cx={x(m)} cy={y} r={4.2} fill={done ? c : tc('#0a0f18', '#FFFFFF')} stroke={done ? c : tc('#5d6a80', '#8A8F9C')} strokeWidth="1.3" />;
                })}
                {ranMin >= 0 && !j.times.includes(hm(ran!)) && <circle cx={x(ranMin)} cy={y} r={3} fill="#fff" opacity=".8"><title>手动运行 {hm(ran!)}</title></circle>}
              </g>
            );
          })}
          <line x1={x(nowMin)} x2={x(nowMin)} y1={top - 8} y2={H} stroke="#ff5468" strokeWidth="1.6" />
          <rect x={x(nowMin) - 24} y={top - 22} width={48} height={15} rx="4" fill={tc('#3a1218', '#FFECEE')} stroke="#ff5468" />
          <text x={x(nowMin)} y={top - 11} fontSize="10" fill={tc('#ff8b97', '#E03A50')} textAnchor="middle" className="mono">{hm(d)}</text>
        </svg>
      </div>
    </Card>
  );
}

export function JobTable() {
  const tc = useTc();
  const s = useStore((x) => x);
  const jobs = jobsOf(s);
  const now = new Date(s.now);
  return (
    <Card>
      <div className="panel-h">定时任务<span className="sub">每个岗位就是一个按排班跑的 Agent；点"立即运行"可以马上让它干一次</span></div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, minWidth: 620 }}>
          <thead><tr className="muted" style={{ textAlign: 'left' }}>{['岗位', '任务', '时间', '上次', '下次', '状态', ''].map((h, i) => <th key={i} style={{ fontWeight: 400, padding: '6px 8px', borderBottom: '1px solid var(--line)' }}>{h}</th>)}</tr></thead>
          <tbody>
            {jobs.map((j) => {
              const slot = lastSlot(j.times, now);
              const ran = s.runs[j.key];
              const late = slot && ran && Date.parse(ran) < slot.getTime() && now.getTime() - slot.getTime() > 3 * 3600_000;
              const n = nextSlot(j.times, now);
              const running = s.status.busy?.startsWith(`${j.role}·${j.task}`);
              return (
                <tr key={j.key}>
                  <td style={{ padding: '7px 8px', whiteSpace: 'nowrap' }}><i className="dot" style={{ background: colorOf(j.role, s.depts), boxShadow: 'none', marginRight: 6 }} />{j.role}</td>
                  <td style={{ padding: '7px 8px' }}>{j.task}</td>
                  <td className="mono muted" style={{ padding: '7px 8px' }}>{j.every ?? j.times.join(' / ')}</td>
                  <td className="mono" style={{ padding: '7px 8px' }}>{shortTime(ran)}</td>
                  <td className="mono" style={{ padding: '7px 8px' }}>{n ? `${n.tomorrow ? '明天 ' : ''}${n.t}` : '—'}</td>
                  <td style={{ padding: '7px 8px' }}>
                    {running ? <span className="chip" style={{ color: tc('#7fe3ff', '#0E8BCB'), background: tc('rgba(54,198,255,.12)', 'rgba(54,198,255,.14)') }}>干活中</span>
                      : late ? <span className="chip" style={{ color: tc('#ffd27a', '#A86E00'), background: tc('rgba(255,197,61,.1)', 'rgba(255,197,61,.16)') }}>错过了</span>
                        : <span className="chip" style={{ color: tc('#7ff0ae', '#1C9E57'), background: tc('rgba(56,210,122,.1)', 'rgba(56,210,122,.14)') }}>正常</span>}
                  </td>
                  <td style={{ padding: '4px 8px', textAlign: 'right' }}><button className="btn sm" disabled={!!s.status.busy} onClick={() => runJob(j.key)}>立即运行</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/* ---------- company.log ---------- */
export function CompanyLog({ height = 360 }: { height?: number }) {
  const s = useStore((x) => x);
  const logs = s.logs;
  const ref = useRef<HTMLDivElement>(null);
  const first = useRef(logs[logs.length - 1]?.id ?? 0);
  const lastId = logs[logs.length - 1]?.id;
  useEffect(() => { const el = ref.current; if (el) el.scrollTop = el.scrollHeight; }, [lastId]);
  return (
    <div className="term" style={{ height }}>
      <div className="term-h"><i style={{ background: '#ff5f57' }} /><i style={{ background: '#febc2e' }} /><i style={{ background: '#28c840' }} />
        <span style={{ marginLeft: 8 }}>company.log — 各岗位在干什么</span><span style={{ marginLeft: 'auto', color: '#38d27a' }}>● tail -f</span></div>
      <div className="term-b" ref={ref}>
        {logs.map((l) => {
          const c = colorOf(l.role, s.depts);
          return (
            <div className={'lg' + (l.id > first.current ? ' new' : '')} key={l.id}>
              <span className="dim">{l.t}</span>
              <span className="rtag" style={{ color: c, background: c + '22' }}>{l.role}</span>
              <span className="txt">{l.text}</span>
            </div>
          );
        })}
        <div className="lg"><span className="dim">{hm()}</span><span />{s.status.busy ? <span className="muted">{s.status.busy}…</span> : <span><i className="cursor" /></span>}</div>
      </div>
    </div>
  );
}

/* ---------- 今天的现场上报 ---------- */
/** 发给各点位负责人的上报网址 */
export { staffUrl };
export function copyStaffLink() {
  const url = staffUrl();
  if (!url) { toast('在线版发不出上报链接，部门上报在本机后台那边'); return; }
  const ok = () => toast(`上报链接已复制，发给负责人就行：${url}`);
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(ok, () => toast(`上报链接：${url}`));
  else toast(`上报链接：${url}`);
}

export function SiteReports({ dept }: { dept?: Dept }) {
  const s = useStore((x) => x);
  const list = todaySubs(s, dept?.id).slice().reverse();
  const miss = missingSpots(s, dept?.id);
  const total = list.length + miss.length;
  return (
    <Card className="site">
      <div className="panel-h"><Icon name="mountain" color="#38d27a" />今天的现场上报
        <span className="sub">各点位负责人用手机填的当天数据和情况</span>
        {staffUrl() && <button className="btn sm right-btn" onClick={copyStaffLink}>复制上报链接</button>}
      </div>
      <div className="site-bar">
        <span><b>{list.length}</b> / {total} 个点位今天报了</span>
        {miss.length > 0 && <span className="site-miss">还没报：{miss.map((m) => spotName(m.item)).join('、')}</span>}
      </div>
      {list.map((x) => <SiteRow key={x.id} sub={x} depts={s.depts} />)}
      {!list.length && (staffUrl()
        ? <div className="note">把上报链接 <code>{staffUrl()}</code> 发给各点位负责人：他们用邮箱注册登录，在手机上填完点「发布」，这里、图表和待办立刻就有数。</div>
        : <div className="note">部门上报在本机后台那边：电脑上跑起来之后，把那边的 <code>…/staff</code> 发给各点位负责人，他们用邮箱 + 密码注册登录，不用 claude 账号。</div>)}
    </Card>
  );
}

function SiteRow({ sub, depts }: { sub: Submission; depts: Dept[] }) {
  const d = depts.find((x) => x.id === sub.dept);
  const sh = shownOf(sub, d);
  const nums = sh.nums;
  const lab = (k: string) => (fieldOf(d, sub.item, k)?.label ?? k).replace(/^今日|^今天的/, '');
  return (
    <div className="site-row">
      <span className="mono dim">{hm(new Date(sub.at))}</span>
      <div>
        <div className="site-h"><i className="dot" style={{ background: d?.color ?? '#38d27a', boxShadow: 'none' }} />{sub.spot}<span className="muted">{sub.by}{sub.late ? ' · 补报' : ''}</span></div>
        {nums.length > 0 && (
          <div className="site-nums">
            {nums.map(([k, v]) => {
              const f = fieldOf(d, sub.item, k);
              const money = f?.unit === '元';
              return <span key={k}><em>{lab(k)}</em>{money && d?.sensitive ? <S>{showNum(f, v)}</S> : showNum(f, v)}</span>;
            })}
          </div>
        )}
        {sh.texts.map(([k, v]) => <div key={k} className="site-text"><em className="dim">{lab(k)}：</em>{v}</div>)}
        {sh.lines.filter(([, ls]) => ls.length).map(([k, ls]) => (
          <div key={k} className="site-text"><em className="dim">{lab(k)}：</em>
            {topLines(ls, 5).map((l) => `${l.name} ${l.qty || ''}${l.qty ? (fieldOf(d, sub.item, k)?.unit ?? '') : ''} ${d?.sensitive ? '' : `¥${Math.round(l.amt).toLocaleString('en-US')}`}`.trim()).join('、')}{ls.length > 5 ? ` 等 ${ls.length} 样` : ''}
          </div>
        ))}
        {sub.text && <div className="site-text">{sub.text}</div>}
        {sub.ask && <div className="site-ask"><span className={'pri ' + sub.ask.pri}>{sub.ask.pri}</span>请你拍板：{sub.ask.title}</div>}
      </div>
    </div>
  );
}

/** 点位卡片里：今天现场报的、店长自己加的项（卡片上固定的几个数之外的） */
export function SpotExtra({ d, itemId, section }: { d: Dept; itemId: string; section?: string }) {
  const subs = useStore((x) => x.subs);
  const it = d.items.find((x) => x.id === itemId);
  const sub = todaySubs({ subs } as never, d.id).find((x) => x.item === itemId);
  const fs = (it?.extra ?? []).filter((c) => it?.drops?.[c.key]?.state !== 'off' && (!section || (c.section ?? it?.parts?.[0]?.name) === section));
  if (!fs.length) return null;
  return (
    <div className="spot-extra">
      <div className="dim" style={{ fontSize: 10 }}>店里加的项 · 今天{sub ? '' : '还没报'}</div>
      <div className="site-nums">
        {fs.map((c) => {
          const f = fieldOf(d, it, c.key);
          const v = c.type === 'text' ? sub?.texts?.[c.key] : c.type === 'lines' ? (sub?.lines?.[c.key]?.length ? `${sub.lines[c.key].length} 样` : undefined) : sub?.nums[c.key] != null ? showNum(f, sub.nums[c.key]) : undefined;
          return <span key={c.key}><em>{c.label}</em>{v == null || v === '' ? '—' : f?.unit === '元' && d.sensitive ? <S>{v}</S> : v}</span>;
        })}
      </div>
    </div>
  );
}

/* ---------- 待办 ---------- */
const statusLabel: Record<TodoStatus, string> = { wait: '等你拍板', ceo: 'CEO 在做', external: '等外部', approved: '已同意 · 执行中', rejected: '已驳回', done: '已完成' };
const ownerClass: Record<TodoStatus, string> = { wait: 'o-wait', ceo: 'o-ceo', external: '', approved: 'o-ok', rejected: 'o-no', done: 'o-ok' };

export function TodoList({ filter = 'all', limit }: { filter?: string; limit?: number }) {
  const todos = useStore((s) => s.todos);
  const order: Record<TodoStatus, number> = { wait: 0, ceo: 1, approved: 2, external: 3, rejected: 4, done: 5 };
  let list = [...todos].sort((a, b) => order[a.status] - order[b.status] || a.pri.localeCompare(b.pri));
  if (filter !== 'all') list = list.filter((t) => (filter === 'closed' ? ['rejected', 'done', 'approved'].includes(t.status) : t.status === filter));
  if (limit) list = list.slice(0, limit);
  if (!list.length) return <div className="muted" style={{ padding: 20, textAlign: 'center', fontSize: 13 }}>这里没有事项</div>;
  return <div>{list.map((t) => <TodoRow key={t.id} t={t} />)}</div>;
}

function TodoRow({ t }: { t: Todo }) {
  const [noting, setNoting] = useState(false);
  const [to, setTo] = useState<Note['to']>('AI');
  const [text, setText] = useState('');
  const batch = useStore(canBatch);
  // 删项、补报、库存只有原始创始人能批；知识提案哪位创始人都能批
  const onlyOrig = !!t.kind && t.kind !== 'proposal';
  const canDecide = t.status === 'wait' && (!onlyOrig || batch);
  const send = () => { if (!text.trim()) return; addNote(t.id, to, text.trim()); setText(''); setNoting(false); };
  return (
    <div className="todo">
      <span className={'pri ' + t.pri}>{t.pri}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="tt">{t.kind && <span className="chip" style={{ marginRight: 6 }}>{t.kind === 'late' ? '补报' : t.kind === 'stock' ? '库存' : t.kind === 'proposal' ? '知识提案' : '删上报项'}</span>}{t.title}</div>
        <div className="meta"><span className="mono">{t.code}</span>·<span className={'owner ' + ownerClass[t.status]}>{t.status === 'approved' || t.status === 'ceo' ? t.owner || statusLabel[t.status] : statusLabel[t.status]}</span><span className="m-only">· {t.dueKind} {t.due}</span></div>
        {t.plan && <div className="plan">CEO 安排：{t.plan}</div>}
        {t.notes.length > 0 && (
          <div className="notes">
            {t.notes.map((n, i) => (
              <div className="notebox" key={i}><div className="who">{n.by} · {n.t} · 给{n.to === 'AI' ? ' AI 执行' : '相关人员看'}{n.to === 'AI' && (n.handled ? ' · CEO 已读' : ' · 等 CEO 读')}</div>{n.text}</div>
            ))}
          </div>
        )}
        <div className="acts">
          {canDecide && <button className="btn ok" onClick={() => approve(t.id)}>同意</button>}
          {canDecide && <button className="btn no" onClick={() => reject(t.id)}>驳回</button>}
          {t.status === 'wait' && onlyOrig && !batch && <span className="muted" style={{ fontSize: 12 }}>只有原始创始人能批</span>}
          <button className="btn" onClick={() => setNoting((v) => !v)}>{noting ? '收起' : '加备注'}</button>
        </div>
        {noting && (
          <div className="noteform">
            <div className="seg">
              <button className={to === 'AI' ? 'on' : ''} onClick={() => setTo('AI')}>给 AI 执行</button>
              <button className={to === '相关人员' ? 'on' : ''} onClick={() => setTo('相关人员')}>给相关人员看</button>
            </div>
            <textarea id={`note-${t.id}`} autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={to === 'AI' ? '比如：先上架 FH12 一个，看三天数据再上另外两个' : '比如：这件事周五前跟设计确认一下'}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(); }} />
            <div><button className="btn pri-o" onClick={send}>发送备注</button></div>
          </div>
        )}
      </div>
      <div className="due">{t.dueKind} {t.due}</div>
    </div>
  );
}

export const todoFilters: [string, string][] = [['all', '全部'], ['wait', '等你拍板'], ['ceo', 'CEO 在做'], ['external', '等外部'], ['closed', '已处理']];

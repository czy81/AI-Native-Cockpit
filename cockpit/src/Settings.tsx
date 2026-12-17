// 第 3 期：公司设置。部门、岗位说明、排班、子项、数据来源都在这里改；手动填数也在这里。
import { useEffect, useState } from 'react';
import { accountsApi, act, canBatch, changeEmail, changePassword, changePhone, Dept, getState, Item, toast, useStore } from './store';
import type { Me } from './store';
import type { ConnectorType, IconName, Template, World } from './engine/types';
import { connectorLabels } from './engine/connectors';
import { staffUrl } from './Panels';
import { StaffLink } from './StaffLink';
import { PasswordInput } from './ui';
import { Icon } from './ui';
import Devices from './Devices';

const icons: IconName[] = ['bag', 'screen', 'mountain', 'gem', 'branch', 'trend', 'db', 'trophy', 'spark'];
const templates: [Template, string][] = [['generic', '通用页面'], ['ecom', '专用 · 电商'], ['content', '专用 · 内容'], ['scenic', '专用 · 景区'], ['shop', '专用 · 购物店']];
const models: [string, string][] = [
  ['claude-opus-5-5', 'Claude Opus 5.5（默认，最聪明，约 ¥5–10/天）'],
  ['claude-sonnet-5-5', 'Claude Sonnet 5.5（快，约为 Opus 的一半）'],
  ['claude-haiku-5-5', 'Claude Haiku 5.5（最便宜，适合简单岗位）'],
];
const zeros = () => Array(14).fill(0);
const uid = (p: string) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

function newItem(): Item {
  return { id: uid('i'), name: '新子项', sub: '手动填写', value: '—', delta: '', series: zeros(), metrics: [], note: '', connector: { type: 'manual' }, unit: '', kind: 'flow' };
}
function newDept(): Dept {
  return {
    id: uid('d'), name: '新部门 Agent', role: '新部门', tabName: '新部门', template: 'generic', color: '#4fd1c5', icon: 'spark',
    big: '0', bigLabel: '本周合计', last: '—', next: '—', down: '派活', up: '日报', items: [newItem()], series: zeros(), metrics: [],
    note: '', duty: '写清楚这个岗位每次上岗要看哪些数、做什么事、哪些事要报给 CEO。', times: ['09:00'],
  };
}

export default function Settings() {
  const s = useStore((x) => x);
  const [draft, writeDraft] = useState<{ company: World['company']; depts: Dept[] }>(() => structuredClone({ company: getState().company, depts: getState().depts }));
  // 用户有没有真的动过这一页。页面刚打开时草稿是用种子数据初始化的，
  // 后台的真数据随后才推过来——没有这个标记就会把这种差别当成「你改过东西」
  const [touched, setTouched] = useState(false);
  const setDraft: typeof writeDraft = (u) => { setTouched(true); writeDraft(u); };
  const takeWorld = () => { writeDraft(structuredClone({ company: s.company, depts: s.depts })); setTouched(false); };
  const [open, setOpen] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [delItem, setDelItem] = useState<string | null>(null);
  const saved = JSON.stringify({ company: s.company, depts: s.depts.map(strip) });
  const dirty = touched && JSON.stringify({ company: draft.company, depts: draft.depts.map(strip) }) !== saved;
  // 别处（后台、其他设备）改了配置且这里没有未保存的改动时，跟着更新
  useEffect(() => { if (!touched) takeWorld(); }, [saved]); // eslint-disable-line react-hooks/exhaustive-deps

  const upDept = (id: string, p: Partial<Dept>) => setDraft((d) => ({ ...d, depts: d.depts.map((x) => (x.id === id ? { ...x, ...p } : x)) }));
  const upItem = (did: string, iid: string, p: Partial<Item>) => setDraft((d) => ({ ...d, depts: d.depts.map((x) => (x.id === did ? { ...x, items: x.items.map((i) => (i.id === iid ? { ...i, ...p } : i)) } : x)) }));

  function save() {
    const roles = draft.depts.map((d) => d.role.trim());
    if (roles.some((r) => !r)) return toast('每个部门都要有日志名');
    if (new Set(roles).size !== roles.length) return toast('部门的日志名不能重复');
    if (roles.some((r) => ['CEO', '你', '知识管家'].includes(r))) return toast('日志名不能用 CEO、你、知识管家');
    act({ type: 'saveConfig', company: draft.company, depts: draft.depts });
    setTouched(false);
    toast('设置已保存，下次上岗按新设置干活');
  }

  // 设置里的内容只有原始创始人（在线版＝页面的所有者和编辑者）能改；别的创始人只能改自己的邮箱和密码
  if (!canBatch(s)) {
    return (
      <>
        <div className="page-head"><div><div className="crumb">公司设置</div><div className="page-title">设置</div></div></div>
        {s.mode === 'local' && <MyAccount />}
      </>
    );
  }

  const manualItems = s.depts.flatMap((d) => d.items.filter((i) => i.connector.type === 'manual').map((i) => ({ d, i })));

  return (
    <>
      <div className="page-head">
        <div><div className="crumb">公司设置</div><div className="page-title">设置</div></div>
        {dirty && <div className="save-bar"><span className="muted">有没保存的改动</span><button className="btn" onClick={takeWorld}>放弃</button><button className="btn pri-o" onClick={save}>保存</button></div>}
      </div>

      <RunStatus model={draft.company.model} onModel={(m) => setDraft((d) => ({ ...d, company: { ...d.company, model: m } }))} />

      {manualItems.length > 0 && (
        <div className="panel" style={{ marginTop: 14 }}>
          <div className="panel-h">今天的数</div>
          <div className="manual-grid">{manualItems.map(({ d, i }) => <ManualRow key={i.id} d={d} i={i} />)}</div>
        </div>
      )}

      <StaffLink />

      {(s.mode === 'local' || (s.mode === 'online' && s.crew?.admin)) && <Accounts depts={s.depts} />}
      {s.mode === 'local' && <MyAccount />}

      <div className="section-title">公司</div>
      <div className="panel form-grid">
        <label>公司 / 品牌名<input id="co-name" value={draft.company.name} onChange={(e) => setDraft((d) => ({ ...d, company: { ...d.company, name: e.target.value } }))} /></label>
        <label>创始人<input id="co-founder" value={draft.company.founder} onChange={(e) => setDraft((d) => ({ ...d, company: { ...d.company, founder: e.target.value } }))} /></label>
        <label>头像字母<input id="co-initials" maxLength={3} value={draft.company.initials} onChange={(e) => setDraft((d) => ({ ...d, company: { ...d.company, initials: e.target.value.toUpperCase() } }))} /></label>
      </div>

      <div className="section-title">部门<span className="sub">{draft.depts.length} 个</span>
        {draft.depts.length < 8 && <button className="btn sm right-btn" onClick={() => { const nd = newDept(); setDraft((d) => ({ ...d, depts: [...d.depts, nd] })); setOpen(nd.id); }}>添加部门</button>}
      </div>
      <div className="dept-list">
        {draft.depts.map((d) => (
          <div className="panel dept-edit" key={d.id} style={{ ['--c' as string]: d.color }}>
            <button className="dept-head" onClick={() => setOpen(open === d.id ? null : d.id)} aria-expanded={open === d.id}>
              <Icon name={d.icon} color={d.color} size={16} /><b>{d.name}</b>
              <span className="muted">{d.tabName ? `页签「${d.tabName}」` : '不单独占页签'} · 每天 {d.times.join(' / ') || '不排班'} · {d.items.length} 个子项</span>
              <span className="chev">{open === d.id ? '收起' : '展开'}</span>
            </button>
            {open === d.id && (
              <div className="dept-body">
                <div className="form-grid">
                  <label>部门名<input id={`n-${d.id}`} value={d.name} onChange={(e) => upDept(d.id, { name: e.target.value })} /></label>
                  <label>日志名（短）<input id={`r-${d.id}`} value={d.role} onChange={(e) => upDept(d.id, { role: e.target.value })} /></label>
                  <label>顶部页签名<input id={`t-${d.id}`} value={d.tabName ?? ''} placeholder="留空＝不单独占页签" onChange={(e) => upDept(d.id, { tabName: e.target.value || undefined })} /></label>
                  <label>页面样式<select id={`tp-${d.id}`} value={d.template} onChange={(e) => upDept(d.id, { template: e.target.value as Template })}>{templates.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
                  <label>颜色<input id={`c-${d.id}`} type="color" value={d.color} onChange={(e) => upDept(d.id, { color: e.target.value })} /></label>
                  <label>图标<select id={`ic-${d.id}`} value={d.icon} onChange={(e) => upDept(d.id, { icon: e.target.value as IconName })}>{icons.map((i) => <option key={i} value={i}>{i}</option>)}</select></label>
                  <label>大数字的说明<input id={`bl-${d.id}`} value={d.bigLabel} onChange={(e) => upDept(d.id, { bigLabel: e.target.value })} /></label>
                  <label>每天几点上岗<input id={`tm-${d.id}`} value={d.times.join(', ')} placeholder="例如 08:00, 14:00, 20:00"
                    onChange={(e) => upDept(d.id, { times: e.target.value.split(/[,，\s]+/).map((x) => x.trim()).filter(Boolean).map((x) => (/^\d:\d\d$/.test(x) ? '0' + x : x)) })} /></label>
                  <label className="check"><input id={`sv-${d.id}`} type="checkbox" checked={!!d.sensitive} onChange={(e) => upDept(d.id, { sensitive: e.target.checked })} />数字敏感（打开"隐藏数据"时打码）</label>
                </div>
                <label className="duty">岗位说明
                  <textarea id={`du-${d.id}`} value={d.duty} onChange={(e) => upDept(d.id, { duty: e.target.value })} rows={3} />
                </label>

                <div className="items-edit">
                  <div className="ie-row ie-head muted"><span>子项</span><span>副标题</span><span>单位</span><span>数的类型</span><span>数据来源</span><span>来源参数</span><span /></div>
                  {d.items.map((it) => (
                    <div className="ie-row" key={it.id}>
                      <input id={`in-${it.id}`} aria-label="子项名" value={it.name} onChange={(e) => upItem(d.id, it.id, { name: e.target.value })} />
                      <input id={`is-${it.id}`} aria-label="副标题" value={it.sub} onChange={(e) => upItem(d.id, it.id, { sub: e.target.value })} />
                      <input id={`iu-${it.id}`} aria-label="单位" value={it.unit ?? ''} placeholder="$ ¥ ★ %" onChange={(e) => upItem(d.id, it.id, { unit: e.target.value })} />
                      <select id={`ik-${it.id}`} aria-label="数的类型" value={it.kind ?? 'flow'} onChange={(e) => upItem(d.id, it.id, { kind: e.target.value as Item['kind'] })}>
                        <option value="flow">每天发生的量</option><option value="level">累计值（看增量）</option>
                      </select>
                      <select id={`ic-${it.id}`} aria-label="数据来源" value={it.connector.type} onChange={(e) => upItem(d.id, it.id, { connector: { type: e.target.value as ConnectorType }, ...(e.target.value === 'github' ? { kind: 'level', unit: '★' } : {}) })}>
                        {Object.entries(connectorLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                      <span className="ie-param">
                        {it.connector.type === 'github' && <input id={`ir-${it.id}`} aria-label="仓库" placeholder="owner/仓库名" value={it.connector.repo ?? ''} onChange={(e) => upItem(d.id, it.id, { connector: { ...it.connector, repo: e.target.value } })} />}
                        {it.connector.type === 'json' && <>
                          <input id={`iurl-${it.id}`} aria-label="网址" placeholder="https://…" value={it.connector.url ?? ''} onChange={(e) => upItem(d.id, it.id, { connector: { ...it.connector, url: e.target.value } })} />
                          <input id={`ip-${it.id}`} aria-label="字段" placeholder="字段，如 data.total" value={it.connector.path ?? ''} onChange={(e) => upItem(d.id, it.id, { connector: { ...it.connector, path: e.target.value } })} />
                        </>}
                        {it.connector.type === 'manual' && <span className="muted">在上面"今天的数"里填</span>}
                        {it.connector.type === 'mock' && <span className="muted">演示用的假数据</span>}
                      </span>
                      {delItem === it.id
                        ? <span className="ie-del"><button className="btn sm" onClick={() => setDelItem(null)}>不删</button><button className="btn sm no" onClick={() => { upDept(d.id, { items: d.items.filter((x) => x.id !== it.id) }); setDelItem(null); }}>确认删</button></span>
                        : <button className="btn sm no" onClick={() => setDelItem(it.id)} disabled={d.items.length <= 1} aria-label="删除子项">删</button>}
                    </div>
                  ))}
                  <button className="btn sm" onClick={() => upDept(d.id, { items: [...d.items, newItem()] })}>添加子项</button>
                </div>

                {d.template === 'scenic' && <CapEdit d={d} onItem={(iid, p) => upItem(d.id, iid, p)} />}

                <div className="dept-foot">
                  {confirm === d.id
                    ? <><button className="btn" onClick={() => setConfirm(null)}>不删了</button><button className="btn no" onClick={() => { setDraft((x) => ({ ...x, depts: x.depts.filter((y) => y.id !== d.id) })); setConfirm(null); }}>确认删除这个部门</button></>
                    : <button className="btn no" disabled={draft.depts.length <= 1} onClick={() => setConfirm(d.id)}>删除部门</button>}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
      {dirty && <div className="save-bar bottom"><span className="muted">改完记得保存</span><button className="btn pri-o" onClick={save}>保存设置</button></div>}

    </>
  );
}

/** 比较"有没有改动"时不看运行中会变的字段 */
/** 景区部门：每个景区、每个板块（별모래만的景区、餐厅）最多接待多少人。「今天的承载率」用今天的人数 ÷ 它 */
/** 卡片小字里原来写的承载（「承载 6,000」→「6,000」），设置里没填时提示现在按多少算 */
const capWas = (m: Item['metrics']) => String(m.find(([, , s]) => /^承载/.test(String(s ?? '')))?.[2] ?? '').replace('承载', '').trim();
function CapEdit({ d, onItem }: { d: Dept; onItem: (iid: string, p: Partial<Item>) => void }) {
  const num = (v: string) => { const n = Math.round(Number(v.replace(/[,，\s]/g, ''))); return v.trim() && Number.isFinite(n) && n > 0 ? n : undefined; };
  const rows = d.items.flatMap((it) => it.parts?.length
    ? it.parts.map((p, k) => ({ key: `${it.id}-${k}`, label: `${it.name} · ${p.name}`, cap: p.cap, was: capWas(p.metrics),
      set: (cap: number | undefined) => onItem(it.id, { parts: it.parts!.map((x, j) => (j === k ? { ...x, cap } : x)) }) }))
    : [{ key: it.id, label: it.name, cap: it.cap, was: capWas(it.metrics), set: (cap: number | undefined) => onItem(it.id, { cap }) }]);
  return (
    <div className="cap-edit">
      <div className="cap-h">最多接待人数<span className="muted">「今天的承载率」＝今天的人数 ÷ 这个数，到 85% 报 CEO。分板块的（景区、餐厅）各填各的</span></div>
      <div className="cap-grid">
        {rows.map((r) => (
          <label key={r.key}>{r.label}
            <span className="cap-in"><input id={`cap-${r.key}`} inputMode="numeric" placeholder={r.was ? `没填，现在按 ${r.was}` : "没填"} value={r.cap ?? ''}
              onChange={(e) => r.set(num(e.target.value))} /><span className="muted">人</span></span>
          </label>
        ))}
      </div>
    </div>
  );
}

function strip(d: Dept) {
  return { ...d, items: d.items.map(({ series, points, value, delta, deltaTone, manual, ...i }) => i), series: undefined, report: undefined, last: undefined, next: undefined, big: undefined, up: undefined };
}

function ManualRow({ d, i }: { d: Dept; i: Item }) {
  const [v, setV] = useState('');
  const send = () => {
    const n = Number(v.replace(/[,，\s$¥]/g, ''));
    if (!v.trim() || !Number.isFinite(n)) return toast('请填一个数字');
    act({ type: 'setManual', dept: d.id, item: i.id, num: n });
    setV('');
    toast(`已记下 ${d.role} · ${i.name}：${n}`);
  };
  return (
    <div className="manual-row" style={{ ['--c' as string]: d.color }}>
      <span className="b" /><span className="nm">{d.role} · {i.name}<span className="dim"> · 现在 {i.value}</span></span>
      <input id={`mv-${i.id}`} inputMode="decimal" placeholder={(i.kind ?? 'flow') === 'level' ? '现在的累计值' : '今天的数'} value={v}
        onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') send(); }} />
      <button className="btn sm" onClick={send}>记下</button>
    </div>
  );
}

function RunStatus({ model, onModel }: { model: string; onModel: (m: string) => void }) {
  const { mode, status } = useStore((x) => x);
  const title = mode === 'local'
    ? (status.ai === 'claude' ? '本机后台在跑 · 已连上 Claude' : '本机后台在跑 · 模拟模式')
    : mode === 'online' ? (status.ai === 'claude.ai' ? '在线版 · 用你的 Claude 账号' : '在线版 · 现在不能用 Claude') : '演示模式';
  return (
    <div className="panel status-card">
      <div className="panel-h"><i className={'dot' + (status.ai === 'sim' ? ' warn' : '')} />{title}</div>
      {mode === 'local' && (
        <label className="model">Claude 模型
          <select id="model" value={model} onChange={(e) => onModel(e.target.value)}>{models.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
      )}
    </div>
  );
}

/* ---------------- 授权列表：创始人管全部（等授权 / 按点位分组 / 店长名额） ---------------- */
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
type Spot = { key: string; dept: string; item: string; label: string };

function Accounts({ depts }: { depts: Dept[] }) {
  const me = useStore((x) => x.me);
  const online = useStore((x) => x.mode === 'online');
  const crew = useStore((x) => x.crew); // 在线版：别的设备改了授权、有人新注册，跟着刷新
  const [list, setList] = useState<Me[] | null>(null);
  const [shown, setShown] = useState<{ name: string; login: string; pw: string } | null>(null);
  const [del, setDel] = useState<string | null>(null);
  const [err, setErr] = useState('');

  const reload = () => accountsApi<{ accounts: Me[] }>().then((r) => setList(r.accounts)).catch((e) => setErr(e instanceof Error ? e.message : String(e)));
  useEffect(() => { void reload(); }, [crew]); // eslint-disable-line react-hooks/exhaustive-deps

  const spots: Spot[] = depts.flatMap((d) => d.items.map((i) => ({ key: `${d.id}|${i.id}`, dept: d.id, item: i.id, label: `${d.name} · ${i.name}` })));
  const founders = (list ?? []).filter((a) => a.role === 'founder');
  const all = (list ?? []).filter((a) => a.role !== 'founder');
  const iAmOriginal = me?.login === 'founder';
  const waiting = all.filter((a) => !a.item);
  const placed = all.filter((a) => a.item);
  const groups = spots
    .map((s) => ({ ...s, people: placed.filter((p) => p.dept === s.dept && p.item === s.item) }))
    .filter((g) => g.people.length > 0);
  const matesOf = (id: string) => placed.filter((p) => p.by === id && !p.off).length;

  async function run(b: Record<string, unknown>, after?: (r: { password?: string }) => void) {
    setErr('');
    try {
      const r = await accountsApi<{ password?: string }>(b);
      after?.(r);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  if (!online && me?.role !== 'founder') return null;
  const seen = (a: Me) => (online ? (a.last ? `注册于 ${when(a.last)}` : '') : a.last ? `上次登录 ${when(a.last)}` : '还没登录过');
  return (
    <>
      <div className="section-title">授权列表
        <span className="sub">{placed.length} 个在岗{waiting.length > 0 ? ` · ${waiting.length} 个等你授权` : ''}</span>
      </div>
      <div className="panel">
        {err && <div className="login-err">{err}</div>}

        {shown && (
          <div className="pw-shown">
            <div><b>{shown.name}</b> 的登录信息 —— 只显示这一次，关掉就看不到了</div>
            <div className="mono pw-line">账号 {shown.login}　新密码 {shown.pw}</div>
            <div className="row">
              <button className="btn sm pri-o" onClick={() => { void navigator.clipboard?.writeText(`地址：${staffUrl()}\n账号：${shown.login}\n新密码：${shown.pw}`); toast('已复制，直接粘给本人'); }}>复制地址和密码</button>
              <button className="btn sm" onClick={() => setShown(null)}>知道了</button>
            </div>
          </div>
        )}

        {!online && founders.length > 0 && (
          <div className="acc-group">
            <div className="acc-group-h">创始人（{founders.length}）</div>
            {founders.map((a) => {
              const mine = a.id === me?.id;
              const original = a.login === 'founder';
              const manage = iAmOriginal && !mine && !original;
              return (
                <div className={'acc-row' + (a.off ? ' off' : '')} key={a.id}>
                  <div>
                    <div className="acc-name">{a.name}<span className="mono">{a.email ?? '还没绑邮箱'}</span>
                      <span className="acc-tag lead">{original ? '原始创始人' : '创始人'}</span>
                      {mine && <span className="acc-tag">我</span>}
                      {a.off && <span className="acc-tag">已停用</span>}
                    </div>
                    <div className="muted">{seen(a)}</div>
                  </div>
                  {manage && (
                    <div className="row">
                      <button className="btn sm" onClick={() => run({ do: 'reset', id: a.id }, (r) => { if (r.password) setShown({ name: a.name, login: a.email ?? a.login, pw: r.password }); })}>重置密码</button>
                      <button className="btn sm" onClick={() => run({ do: 'off', id: a.id, off: !a.off })}>{a.off ? '恢复' : '停用'}</button>
                      {del === a.id
                        ? <button className="btn sm danger" onClick={() => { setDel(null); void run({ do: 'remove', id: a.id }); }}>真的删掉</button>
                        : <button className="btn sm" onClick={() => setDel(a.id)}>删除</button>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {waiting.length > 0 && (
          <div className="acc-wait">
            <div className="acc-group-h wait">等你授权（{waiting.length}）</div>
            {waiting.map((a) => (
              <GrantRow key={a.id} a={a} spots={spots}
                onGrant={(b) => run({ do: 'grant', id: a.id, ...b })}
                onDel={() => run({ do: 'remove', id: a.id })} />
            ))}
          </div>
        )}

        {groups.length === 0 && waiting.length === 0 && (
          <div className="muted">还没有人。</div>
        )}

        {groups.map((g) => (
          <div className="acc-group" key={g.key}>
            <div className="acc-group-h">{g.label}</div>
            {[...g.people.filter((p) => p.role === 'lead'), ...g.people.filter((p) => p.role !== 'lead')].map((a) => (
              <div className={'acc-row' + (a.off ? ' off' : '') + (a.by ? ' sub' : '')} key={a.id}>
                <div>
                  <div className="acc-name">{a.name}<span className="mono">{a.email ?? a.login}</span>
                    <span className={'acc-tag' + (a.role === 'lead' ? ' lead' : '')}>{a.role === 'lead' ? '店长' : '店员'}</span>
                    {a.off && <span className="acc-tag">已停用</span>}
                    {a.wx && <span className="acc-tag wx">微信已绑</span>}
                  </div>
                  <div className="muted">
                    {a.role === 'lead'
                      ? <>名额 {matesOf(a.id)}/{a.seats ?? 3}
                        <button className="seat-btn" title="少开一个名额" onClick={() => run({ do: 'seats', id: a.id, n: (a.seats ?? 3) - 1 })}>−</button>
                        <button className="seat-btn" title="再开一个名额" onClick={() => run({ do: 'seats', id: a.id, n: (a.seats ?? 3) + 1 })}>＋</button>
                      </>
                      : a.byName ? `${a.byName} 拉的` : '你加的'}
                    {seen(a) ? ` · ${seen(a)}` : ''}
                  </div>
                </div>
                <div className="row">
                  {!online && <button className="btn sm" onClick={() => run({ do: 'reset', id: a.id }, (r) => { if (r.password) setShown({ name: a.name, login: a.email ?? a.login, pw: r.password }); })}>重置密码</button>}
                  {a.wx && <button className="btn sm" onClick={() => run({ do: 'unbindWx', id: a.id })}>解绑微信</button>}
                  <button className="btn sm" onClick={() => run({ do: 'off', id: a.id, off: !a.off })}>{a.off ? '恢复' : '停用'}</button>
                  {del === a.id
                    ? <button className="btn sm danger" onClick={() => { setDel(null); void run({ do: 'remove', id: a.id }); }}>
                      {a.role === 'lead' && matesOf(a.id) > 0 ? `连他拉的 ${matesOf(a.id)} 人一起删` : '真的删掉'}
                    </button>
                    : <button className="btn sm" onClick={() => setDel(a.id)}>删除</button>}
                </div>
              </div>
            ))}
          </div>
        ))}

      </div>
    </>
  );
}

/** 等授权的人：选点位 + 选身份 + 授权 */
function GrantRow({ a, spots, onGrant, onDel }: {
  a: Me; spots: Spot[];
  onGrant: (b: { role: 'founder' | 'lead' | 'staff'; dept?: string; item?: string }) => void;
  onDel: () => void;
}) {
  const [spot, setSpot] = useState(spots[0]?.key ?? '');
  const [role, setRole] = useState<'founder' | 'lead' | 'staff'>('lead');
  const [sure, setSure] = useState(false);
  const online = getState().mode === 'online';
  return (
    <div className="acc-row wait">
      <div>
        <div className="acc-name">{a.name}<span className="mono">{a.email ?? a.login}</span></div>
        <div className="muted">{a.email ? `${a.email} · ` : ''}{getState().mode === 'online' ? (a.last ? `注册于 ${when(a.last)}` : '') : a.last ? `上次登录 ${when(a.last)}` : '还没登录过'}</div>
      </div>
      <div className="row">
        {role !== 'founder' && (
          <select value={spot} onChange={(e) => setSpot(e.target.value)}>
            {spots.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
          </select>
        )}
        <div className="seg sm">
          {!online && <button className={role === 'founder' ? 'on' : ''} onClick={() => { setRole('founder'); setSure(false); }}>创始人</button>}
          <button className={role === 'lead' ? 'on' : ''} onClick={() => setRole('lead')}>店长</button>
          <button className={role === 'staff' ? 'on' : ''} onClick={() => setRole('staff')}>店员</button>
        </div>
        {role === 'founder'
          ? sure
            ? <button className="btn sm danger" onClick={() => onGrant({ role: 'founder' })}>确定：他能看全部、拍板</button>
            : <button className="btn sm pri-o" onClick={() => setSure(true)}>授权成创始人</button>
          : <button className="btn sm pri-o" disabled={!spot} onClick={() => { const [dept, item] = spot.split('|'); onGrant({ role, dept, item }); }}>授权</button>}
        <button className="btn sm" onClick={onDel}>删除</button>
      </div>
    </div>
  );
}


/** 我的账号：登录邮箱 + 密码，两行四列对齐（输入框 · 输入框 · 输入框 · 按钮） */
function MyAccount() {
  return (
    <>
      <div className="section-title">我的账号</div>
      <div className="panel acct">
        <MyEmail />
        <MyPhone />
        <MyPassword />
        <div className="acct-sec">
          <div className="acct-h">登录的设备<span className="sub">勾了「保持登录」的设备 90 天不用才会自动退出；改密码后别的设备会全部退出</span></div>
          <Devices />
        </div>
      </div>
    </>
  );
}

function MyEmail() {
  const me = useStore((x) => x.me);
  const [email, setEmail] = useState(me?.email ?? '');
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const good = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const ok = good && pw.length > 0 && email.trim().toLowerCase() !== (me?.email ?? '');
  async function go() {
    setMsg(''); setBusy(true);
    try { await changeEmail(email.trim(), pw); setPw(''); toast('登录邮箱改好了，下次用它登录'); }
    catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  return (
    <div className="acct-sec">
      <div className="acct-h">登录邮箱<span className="sub">{me?.email ? `现在是 ${me.email}` : '还没绑'}</span></div>
      <div className="acct-grid">
        <label>邮箱<input id="my-email" type="email" value={email} autoCapitalize="off" spellCheck={false} autoComplete="email" onChange={(e) => setEmail(e.target.value)} />
          {email.trim() && !good && <div className="field-bad">邮箱格式不对</div>}
        </label>
        <label>当前密码<PasswordInput id="my-email-pw" value={pw} onChange={setPw} autoComplete="current-password" /></label>
        <span className="acct-gap" />
        <div className="acct-act"><button className="btn pri-o" disabled={!ok || busy} onClick={go}>{busy ? '保存中…' : '保存邮箱'}</button></div>
      </div>
      {msg && <div className="login-err">{msg}</div>}
    </div>
  );
}

/** 绑手机号：忘了密码时能用手机号找回（验证码还是发到登录邮箱）。清空再保存＝解绑 */
function MyPhone() {
  const me = useStore((x) => x.me);
  const [phone, setPhone] = useState(me?.phone ?? '');
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const p = phone.replace(/[\s\-()]/g, '');
  const bad = p.length > 0 && !/^\+?\d{7,15}$/.test(p);
  const ok = !bad && pw.length > 0 && p !== (me?.phone ?? '') && !busy;
  async function go() {
    setMsg(''); setBusy(true);
    try { await changePhone(p, pw); setPw(''); toast(p ? '手机号绑好了，忘了密码可以用它找回' : '手机号解绑了'); }
    catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  return (
    <div className="acct-sec">
      <div className="acct-h">手机号<span className="sub">{me?.phone ? `现在是 ${me.phone}` : '还没绑'}</span></div>
      <div className="acct-grid">
        <label>手机号<input id="my-phone" type="tel" inputMode="tel" autoComplete="tel" value={phone} placeholder="比如 13800138000" onChange={(e) => setPhone(e.target.value)} />
          {bad && <div className="field-bad">手机号格式不对</div>}
        </label>
        <label>当前密码<PasswordInput id="my-phone-pw" value={pw} onChange={setPw} autoComplete="current-password" /></label>
        <span className="acct-gap" />
        <div className="acct-act"><button className="btn pri-o" disabled={!ok} onClick={go}>{busy ? '保存中…' : p ? '保存手机号' : '解绑'}</button></div>
      </div>
      {msg && <div className="login-err">{msg}</div>}
    </div>
  );
}

function MyPassword() {
  const [old, setOld] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const same = pw.length > 0 && pw === pw2;
  const ok = old.length > 0 && pw.length >= 8 && same;
  async function go() {
    setMsg(''); setBusy(true);
    try {
      await changePassword(old, pw);
      setOld(''); setPw(''); setPw2('');
      toast('密码改好了，别的设备上的登录都已退出');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  }
  return (
    <div className="acct-sec">
      <div className="acct-h">密码</div>
      <div className="acct-grid">
        <label>原密码<PasswordInput id="pw-old" value={old} onChange={setOld} autoComplete="current-password" /></label>
        <label><span>新密码<span className="sub">至少 8 位</span></span>
          <PasswordInput id="pw-new" value={pw} onChange={setPw} autoComplete="new-password" bad={pw.length > 0 && pw.length < 8} />
          {pw.length > 0 && pw.length < 8 && <div className="field-bad">还差 {8 - pw.length} 位</div>}
        </label>
        <label>再打一遍
          <PasswordInput id="pw-new2" value={pw2} onChange={setPw2} autoComplete="new-password" bad={pw2.length > 0 && !same} />
          {pw2.length > 0 && !same && <div className="field-bad">两次打的不一样</div>}
          {same && pw.length >= 8 && <div className="field-ok">两次一样 ✓</div>}
        </label>
        <div className="acct-act"><button className="btn pri-o" disabled={!ok || busy} onClick={go}>{busy ? '改密码中…' : '改密码'}</button></div>
      </div>
      {msg && <div className="login-err">{msg}</div>}
    </div>
  );
}

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { closeToast, signOut, togglePrivacy, useStore, waitingCount } from './store';
import type { Dept, State } from './store';
import { AIWork, Content, Ecom, GenericDept, Overview, Scenic, Shop, TodoPage } from './Pages';
import { TodoList } from './Panels';
import Settings from './Settings';
import Login from './Login';
import { BrandMark } from './ui';
import { toggleTheme, useTheme } from './theme';

/** 现场负责人的账号打开了看板：看板是创始人用的，把他送回自己的上报页 */
function OnlyStaff({ name, company, pending }: { name: string; company: string; pending: boolean }) {
  return (
    <div className="login">
      <div className="login-card">
        <div className="login-top"><BrandMark /><div><div className="brand-name">{company}</div><div className="brand-sub">驾驶舱</div></div></div>
        {pending ? <>
          <div className="login-only">{name}，注册好了，等授权</div>
          <div className="login-tip" style={{ marginTop: 0 }}>创始人在设置里给你授权：设成创始人，这里自己变成看板；设成店长或店员，去上报页填你那个点位。不用刷新。</div>
        </> : <>
          <div className="login-only">{name}，你的账号只能上报</div>
          <div className="login-tip" style={{ marginTop: 0 }}>看板和拍板是创始人用的。你的部门上报页在下面。</div>
        </>}
        <a className="staff-send" href="/staff">去我的上报页</a>
        <button className="login-out" onClick={signOut}>换个账号登录</button>
      </div>
    </div>
  );
}

function deptPage(d: Dept) {
  if (d.template === 'ecom') return <Ecom d={d} />;
  if (d.template === 'content') return <Content d={d} />;
  if (d.template === 'scenic') return <Scenic d={d} />;
  if (d.template === 'shop') return <Shop d={d} />;
  return <GenericDept d={d} />;
}

/** 右上角的运行状态：现在是谁在干活 */
function modeChip(s: State): [string, string] {
  if (s.mode === 'local') return s.status.ai === 'claude' ? ['本机 · Claude', 'ok'] : ['本机 · 模拟', 'warn'];
  if (s.mode === 'online') return s.status.ai === 'claude.ai' ? ['在线 · Claude', 'ok'] : ['在线 · 只读', 'warn'];
  return ['演示模式', 'warn'];
}

export default function App() {
  const [tab, setTab] = useState<string>(() => { try { return localStorage.getItem('tab') || '总览'; } catch { return '总览'; } });
  const [drawer, setDrawer] = useState(false);
  const s = useStore((x) => x);
  const theme = useTheme();
  const wait = waitingCount(s);
  const deptTabs = s.depts.filter((d) => d.tabName);
  const tabs = ['总览', ...deptTabs.map((d) => d.tabName!), 'AI 工作', '待办'];
  const current = tabs.includes(tab) || tab === '设置' ? tab : '总览';

  useEffect(() => { try { localStorage.setItem('tab', current); } catch { /* 无痕模式 */ } window.scrollTo({ top: 0 }); }, [current]);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && setDrawer(false); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);

  // 页签下的白色滑块：量出选中页签的位置，弹性滑过去
  const navRef = useRef<HTMLElement>(null);
  const [ind, setInd] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const nav = navRef.current; if (!nav) return;
    const place = () => {
      const on = nav.querySelector<HTMLElement>('.tab.on');
      const next = on ? { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight } : null;
      setInd((p) => (p && next && p.x === next.x && p.y === next.y && p.w === next.w && p.h === next.h ? p : next));
    };
    place();
    const ro = new ResizeObserver(place); ro.observe(nav);
    return () => ro.disconnect();
  }, [current, wait, tabs.length, !!s.me, s.mode, theme]);

  // 本机后台这一套要登录；在线版和演示模式没有后台，维持原样不登录
  if (s.mode === 'local' && !s.me) return <Login what="board" />;
  if (s.me && s.me.role !== 'founder') return <OnlyStaff name={s.me.name} company={s.company.name} pending={!s.me.item} />;

  const clock = new Date(s.now).toLocaleTimeString('zh-CN', { hour12: false });
  const [chip, tone] = modeChip(s);
  const n = s.depts.length + 1;
  const dept = deptTabs.find((d) => d.tabName === current);

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <BrandMark />
          <div><div className="brand-name">{s.company.name}</div><div className="brand-sub">{s.company.founder} 的 AI Native 公司</div></div>
        </div>
        <nav className="tabs" ref={navRef}>
          <span className={'tab-ind' + (ind ? ' ready' : '')} aria-hidden="true"
            style={ind ? { width: ind.w, height: ind.h, transform: `translate(${ind.x}px, ${ind.y}px)` } : undefined} />
          {tabs.map((t) => (
            <button key={t} className={'tab' + (current === t ? ' on' : '')} onClick={() => setTab(t)}>
              {t}{t === '待办' && wait > 0 && <span className="badge">{wait}</span>}
            </button>
          ))}
        </nav>
        <div className="top-right">
          <span className="onduty"><i className="dot blink" />{n}/{n} 个 Agent 在岗</span>
          <button className={'mode-chip ' + tone} onClick={() => setTab('设置')} title={s.status.reason || '运行状态'}>{s.status.busy ? `${s.status.busy}…` : chip}</button>
          <span className="clock mono">{clock}</span>
          <button className={'privacy' + (s.privacy ? ' on' : '')} onClick={togglePrivacy} aria-pressed={s.privacy}
            title={s.privacy ? '敏感数字已隐藏，点一下显示' : '点一下隐藏金额、收益等敏感数字'}>
            {/* 眼睛 = 数字正在显示；划掉的眼睛 = 已隐藏。手机上只留图标，一眼能看懂 */}
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
              {s.privacy && <path d="M4 4l16 16" />}
            </svg>
            <span className="lbl">{s.privacy ? '已隐藏' : '隐藏数据'}</span>
          </button>
          {s.me && <button className="signout" onClick={signOut} title={`${s.me.name} · 退出登录`}>退出</button>}
          {/* 深色 / 浅色切换：浅色时显示月亮（点了变深色），深色时显示太阳 */}
          <button className="gear theme-btn" onClick={toggleTheme} aria-label={theme === 'light' ? '切到深色' : '切到浅色'} title={theme === 'light' ? '切到深色' : '切到浅色'}>
            {theme === 'light'
              ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" /></svg>
              : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>}
          </button>
          <button className={'gear' + (current === '设置' ? ' on' : '')} onClick={() => setTab('设置')} aria-label="设置" title="设置">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>
          </button>
        </div>
      </header>

      <main className="page">
        {current === '总览' && <Overview onOpenTodos={() => setDrawer(true)} onGo={setTab} />}
        {dept && deptPage(dept)}
        {current === 'AI 工作' && <AIWork />}
        {current === '待办' && <TodoPage />}
        {current === '设置' && <Settings />}
      </main>

      {drawer && (
        <>
          <div className="mask" onClick={() => setDrawer(false)} />
          <aside className="drawer">
            <div className="drawer-h">
              <div><div className="page-title">等你拍板</div><div className="crumb" style={{ marginTop: 3 }}>CEO Agent 定不了的事，同意 / 驳回 / 加备注</div></div>
              <button className="x" onClick={() => setDrawer(false)}>×</button>
            </div>
            <TodoList filter="wait" />
            <div className="section-title" style={{ fontSize: 13 }}>刚处理过的</div>
            <TodoList filter="closed" limit={5} />
          </aside>
        </>
      )}

      {s.toast && (
        <div className="toast" key={s.toast.id}>
          {s.toast.text}
          {s.toast.undo && <button onClick={() => { s.toast!.undo!(); closeToast(); }}>撤销</button>}
        </div>
      )}
    </>
  );
}

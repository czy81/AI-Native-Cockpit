// 登录的设备：自己在哪些设备上登着，能单独退出某一台，或者除了这台以外全部退出。
// 设置 → 我的账号（看板）和现场上报页底部（/staff）共用。只有本机后台这一套有。
import { useEffect, useState } from 'react';
import { devicesApi, signOut, toast, useStore } from './store';
import type { Device } from './store';

/** 从浏览器标识认出大概是什么设备：「iPhone · 微信」「Windows 电脑 · Chrome」 */
export function deviceName(ua: string) {
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /HarmonyOS/.test(ua) ? '鸿蒙手机' : /Android/.test(ua) ? '安卓手机'
    : /Windows/.test(ua) ? 'Windows 电脑' : /Macintosh|Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux 电脑' : '';
  const br = /MicroMessenger/.test(ua) ? '微信' : /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return [os, br].filter(Boolean).join(' · ') || '其他设备';
}
function ago(iso: string) {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (m < 60) return m < 2 ? '刚刚' : `${m} 分钟前`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} 小时前`;
  return `${Math.round(h / 24)} 天前`;
}

export default function Devices({ fold }: { fold?: boolean }) {
  const local = useStore((x) => x.mode === 'local'); // 只有本机后台有登录票据
  const [open, setOpen] = useState(!fold);
  const [list, setList] = useState<Device[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => { if (open && local) devicesApi().then(setList, (e) => setErr(e instanceof Error ? e.message : String(e))); }, [open, local]);

  async function run(b: Parameters<typeof devicesApi>[0], key: string, done: string) {
    setBusy(key); setErr('');
    try { const l = await devicesApi(b); setList(l); toast(done); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(''); }
  }

  if (!local) return null;
  if (!open) return <button className="staff-bind phone" onClick={() => setOpen(true)}>登录的设备 · 看看在哪儿登着</button>;
  const others = (list ?? []).filter((d) => !d.me);
  return (
    <div className="dev">
      <div className="dev-list">
        {list === null && !err && <div className="muted dev-empty">读取中…</div>}
        {list?.map((d) => (
          <div className={'dev-row' + (d.me ? ' me' : '')} key={d.sid}>
            <DevIcon ua={d.ua} />
            <div className="dev-t">
              <b>{deviceName(d.ua)}{d.me && <span className="dev-tag">这台设备</span>}</b>
              <span>{d.me ? '正在用' : `最后使用 ${ago(d.seen)}`} · {d.keep ? '保持登录' : '关掉浏览器就退出'}</span>
            </div>
            <button className="btn dev-out" disabled={!!busy} onClick={() => (d.me ? signOut() : run({ do: 'out', sid: d.sid }, d.sid, '那台设备已经退出了'))}>
              {busy === d.sid ? '退出中…' : '退出'}
            </button>
          </div>
        ))}
      </div>
      {err && <div className="login-err">{err}</div>}
      <div className="dev-acts">
        {fold && <button className="btn" onClick={() => setOpen(false)}>收起</button>}
        {others.length > 0 && (
          <button className="btn pri-o" disabled={!!busy} onClick={() => run({ do: 'others' }, 'others', '别的设备都退出了')}>
            {busy === 'others' ? '退出中…' : `退出其他 ${others.length} 台设备`}
          </button>
        )}
      </div>
    </div>
  );
}

function DevIcon({ ua }: { ua: string }) {
  const phone = /iPhone|Android|HarmonyOS|Mobile/.test(ua);
  return (
    <svg className="dev-ic" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {phone ? <><rect x="6.5" y="2.5" width="11" height="19" rx="2.5" /><path d="M11 18.5h2" /></>
        : <><rect x="2.5" y="4" width="19" height="12.5" rx="1.8" /><path d="M8 20.5h8M12 16.5v4" /></>}
    </svg>
  );
}

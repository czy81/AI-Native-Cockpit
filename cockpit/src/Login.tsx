// 登录页。看板和员工上报页共用。账号就是邮箱：邮箱 + 密码登录，名字 + 邮箱 + 密码注册。
// 微信登录暂时不用：只有在 .env 里配好了微信才会出现按钮。
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { forgetKnown, forgotReset, forgotSend, knownAccounts, register, signIn, useStore } from './store';
import type { Known } from './store';
import { BrandMark, PasswordInput } from './ui';

export default function Login({ what }: { what: 'staff' | 'board' }) {
  const [page, setPage] = useState<'in' | 'up' | 'forgot'>('in');
  // 这台设备上记住的账号（只有邮箱和名字）。记了一个：直接填好邮箱，光标停在密码框；记了几个：先点头像选人
  const [known, setKnown] = useState<Known[]>(knownAccounts);
  const [choosing, setChoosing] = useState(known.length > 1);
  const [who, setWho] = useState(() => (known.length === 1 ? known[0].who : '')); // 登录框里填的邮箱，点「忘记密码」时带过去
  const [picked, setPicked] = useState(known.length === 1); // 邮箱是点选 / 预填的：显示成一张账号卡片
  const wxOn = useStore((x) => x.wxOn);
  const company = useStore((x) => x.company.name);
  if (page === 'up') return <SignUp company={company} onBack={() => setPage('in')} />;
  if (page === 'forgot') return <Forgot company={company} who0={who} onBack={() => setPage('in')} />;
  if (choosing && known.length > 0) {
    return <Chooser what={what} company={company} known={known}
      onPick={(k) => { setWho(k.who); setPicked(true); setChoosing(false); }}
      onOther={() => { setWho(''); setPicked(false); setChoosing(false); }}
      onForget={(w) => { forgetKnown(w); const k = knownAccounts(); setKnown(k); if (!k.length) { setChoosing(false); setWho(''); setPicked(false); } }}
      onSignUp={() => setPage('up')} />;
  }
  const chosen = picked ? known.find((k) => k.who === who) : undefined;
  return <SignIn what={what} company={company} wxOn={wxOn} who={who} setWho={setWho} chosen={chosen}
    onSwitch={() => { setPicked(false); if (known.length > 1) setChoosing(true); else setWho(''); }}
    onSignUp={() => setPage('up')} onForgot={() => setPage('forgot')} />;
}

/** 名字的第一个字当头像 */
const Avatar = ({ name }: { name: string }) => <span className="login-av" aria-hidden="true">{[...name.trim()][0] ?? '?'}</span>;

/** 这台设备上记住了几个账号：点头像选人（和 Google 的「选择账号」一样），× 把他从这台设备上去掉 */
function Chooser({ what, company, known, onPick, onOther, onForget, onSignUp }: {
  what: 'staff' | 'board'; company: string; known: Known[]; onPick: (k: Known) => void; onOther: () => void; onForget: (who: string) => void; onSignUp: () => void;
}) {
  return (
    <div className="login">
      <div className="login-card">
        <div className="login-top"><BrandMark /><div><div className="brand-name">{company}</div><div className="brand-sub">{what === 'staff' ? '部门上报' : '驾驶舱'}</div></div></div>
        <div className="login-pick-h">选择账号</div>
        <div className="login-accts">
          {known.map((k) => (
            <div className="login-acct pick" key={k.who}>
              <button type="button" className="login-acct-go" onClick={() => onPick(k)}>
                <Avatar name={k.name} /><span className="login-acct-t"><b>{k.name}</b><span>{k.who}</span></span>
              </button>
              <button type="button" className="login-x" title="从这台设备上去掉" aria-label={`从这台设备上去掉 ${k.name}`} onClick={() => onForget(k.who)}>×</button>
            </div>
          ))}
        </div>
        <button type="button" className="login-link" onClick={onOther}>用其他账号登录</button>
        <button type="button" className="login-link" onClick={onSignUp}>第一次来？用邮箱注册</button>
      </div>
    </div>
  );
}

function SignIn({ what, company, wxOn, who, setWho, chosen, onSwitch, onSignUp, onForgot }: {
  what: 'staff' | 'board'; company: string; wxOn: boolean; who: string; setWho: (v: string) => void; chosen?: Known;
  onSwitch: () => void; onSignUp: () => void; onForgot: () => void;
}) {
  const [pw, setPw] = useState('');
  const [keep, setKeep] = useState(true); // 默认保持登录（大厂通行做法）；公用电脑自己去掉
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = who.trim().length > 0 && pw.length > 0 && !busy;

  async function go(e: FormEvent) {
    e.preventDefault();
    if (!ok) return;
    setBusy(true);
    setErr('');
    try {
      await signIn(who.trim(), pw, keep);
    } catch (x) {
      setErr(x instanceof Error ? x.message : '登录没成功');
      setPw('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <form className="login-card" onSubmit={go}>
        <div className="login-top"><BrandMark /><div><div className="brand-name">{company}</div><div className="brand-sub">{what === 'staff' ? '部门上报' : '驾驶舱'}</div></div></div>

        {chosen ? (
          <div className="login-acct">
            <Avatar name={chosen.name} /><span className="login-acct-t"><b>{chosen.name}</b><span>{chosen.who}</span></span>
            <button type="button" className="login-switch" onClick={onSwitch}>换个账号</button>
            {/* 给密码管理器认账号用，看不见 */}
            <input className="login-hidden" tabIndex={-1} aria-hidden="true" readOnly value={who} autoComplete="username" />
          </div>
        ) : (
          <label className="staff-field">邮箱
            <input id="login-who" inputMode="email" value={who} autoComplete="username" autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder="注册时填的邮箱" onChange={(e) => setWho(e.target.value)} />
          </label>
        )}
        <label className="staff-field">密码
          <PasswordInput id="login-pw" value={pw} onChange={setPw} autoComplete="current-password" autoFocus={!!chosen}
            placeholder={what === 'staff' ? '你自己设的密码' : '你的密码'} />
        </label>
        <label className="login-keep">
          <input id="login-keep" type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
          <span>在这台设备上保持登录<span className="staff-hint">公用电脑请取消勾选，关掉浏览器就会退出</span></span>
        </label>

        {err && <div className="login-err">{err}</div>}
        <button className="staff-send" type="submit" disabled={!ok}>{busy ? '登录中…' : '登录'}</button>

        {wxOn && <><div className="login-or"><span>或</span></div><a className="login-wx" href="/api/login/wx"><WxIcon />微信登录</a></>}

        <button type="button" className="login-link" onClick={onSignUp}>第一次来？用邮箱注册</button>
        <button type="button" className="login-link" onClick={onForgot}>忘记密码？</button>
      </form>
    </div>
  );
}

/** 部门的人自己注册。创始人不替人填资料，注册完他在后台点一下授权就行 */
function SignUp({ company, onBack }: { company: string; onBack: () => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [phone, setPhone] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const badPhone = phone.trim().length > 0 && !PHONE.test(phone.replace(/[\s\-()]/g, ''));
  const short = pw.length > 0 && pw.length < 6;        // 位数不够，边打边提示
  const diff = pw2.length > 0 && pw !== pw2;           // 两次不一样，边打边提示
  const same = pw.length >= 6 && pw === pw2;
  const goodEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const badEmail = email.trim().length > 3 && email.includes('@') && !goodEmail;
  const ok = name.trim().length > 0 && goodEmail && same && !badPhone && !busy;

  async function go(e: FormEvent) {
    e.preventDefault();
    if (!ok) return;
    setBusy(true);
    setErr('');
    try {
      await register({ name: name.trim(), email: email.trim(), pw, phone: phone.trim() });
    } catch (x) {
      setErr(x instanceof Error ? x.message : '注册没成功');
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <form className="login-card" onSubmit={go}>
        <div className="login-top"><BrandMark /><div><div className="brand-name">{company}</div><div className="brand-sub">注册</div></div></div>

        <label className="staff-field">你的名字
          <input id="reg-name" value={name} placeholder="比如 王磊" onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="staff-field">邮箱
          <input id="reg-email" type="email" value={email} autoComplete="username" autoCapitalize="off" autoCorrect="off" spellCheck={false}
            className={badEmail ? 'bad' : ''} placeholder="比如 wanglei@qq.com" onChange={(e) => setEmail(e.target.value)} />
          {badEmail && <div className="field-bad">邮箱格式不对</div>}
        </label>
        <label className="staff-field">设一个密码<span className="staff-hint">至少 6 位</span>
          <PasswordInput id="reg-pw" value={pw} onChange={setPw} autoComplete="new-password" placeholder="至少 6 位" bad={short} />
          {short && <div className="field-bad">还差 {6 - pw.length} 位</div>}
        </label>
        <label className="staff-field">再输一次
          <PasswordInput id="reg-pw2" value={pw2} onChange={setPw2} autoComplete="new-password" placeholder="和上面一样" bad={diff} />
          {diff && <div className="field-bad">两次输的不一样</div>}
          {same && <div className="field-ok">两次一样 ✓</div>}
        </label>
        <label className="staff-field">手机号<span className="staff-hint">选填，忘了密码时也能用它找回</span>
          <input id="reg-phone" type="tel" inputMode="tel" autoComplete="tel" value={phone} className={badPhone ? 'bad' : ''} placeholder="比如 13800138000" onChange={(e) => setPhone(e.target.value)} />
          {badPhone && <div className="field-bad">手机号格式不对</div>}
        </label>

        {err && <div className="login-err">{err}</div>}
        <button className="staff-send" type="submit" disabled={!ok}>{busy ? '注册中…' : '注册'}</button>
        <button type="button" className="login-link" onClick={onBack}>已经注册过了，去登录</button>
      </form>
    </div>
  );
}

function WxIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M9.2 3.2C4.9 3.2 1.5 6.1 1.5 9.7c0 2 1.1 3.8 2.9 5L3.7 17l2.7-1.4c.9.3 1.8.4 2.8.4h.6a5.9 5.9 0 0 1-.2-1.5c0-3.4 3.3-6.2 7.4-6.2h.6c-.6-2.9-3.7-5.1-7.4-5.1zM6.7 8.2a.9.9 0 1 1 0-1.9.9.9 0 0 1 0 1.9zm5 0a.9.9 0 1 1 0-1.9.9.9 0 0 1 0 1.9z" />
      <path d="M22.5 14.5c0-2.9-2.9-5.2-6.4-5.2s-6.4 2.3-6.4 5.2 2.9 5.2 6.4 5.2c.8 0 1.5-.1 2.2-.3l2.2 1.2-.6-1.9c1.6-1 2.6-2.5 2.6-4.2zm-8.4-.8a.8.8 0 1 1 0-1.5.8.8 0 0 1 0 1.5zm4.1 0a.8.8 0 1 1 0-1.5.8.8 0 0 1 0 1.5z" />
    </svg>
  );
}

const PHONE = /^\+?\d{7,15}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 忘记密码：填邮箱或绑定的手机号 → 验证码发到账号的邮箱 → 填验证码和新密码 → 直接登进去。一页里走完 */
function Forgot({ company, who0, onBack }: { company: string; who0: string; onBack: () => void }) {
  const mailOn = useStore((x) => x.mailOn);
  const [who, setWho] = useState(who0);
  const [to, setTo] = useState('');        // 发到了哪个邮箱（打了码的）
  const [wait, setWait] = useState(0);     // 还要等几秒才能重发
  const [code, setCode] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);

  const w = who.trim();
  const goodWho = EMAIL.test(w) || PHONE.test(w.replace(/[\s\-()]/g, '')) || w.toLowerCase() === 'founder';
  const short = pw.length > 0 && pw.length < 8;
  const diff = pw2.length > 0 && pw !== pw2;
  const same = pw.length >= 8 && pw === pw2;
  const okReset = /^\d{6}$/.test(code.trim()) && same && !busy;

  async function send() {
    if (!goodWho || busy || wait > 0) return;
    setBusy(true); setErr('');
    try { setTo(await forgotSend(w)); setWait(60); setCode(''); }
    catch (x) { setErr(x instanceof Error ? x.message : '验证码没发出去'); }
    finally { setBusy(false); }
  }
  async function reset(e: FormEvent) {
    e.preventDefault();
    if (!okReset) return;
    setBusy(true); setErr('');
    try { await forgotReset(w, code.trim(), pw); }
    catch (x) { setErr(x instanceof Error ? x.message : '没重设成'); setBusy(false); }
  }

  return (
    <div className="login">
      <form className="login-card" onSubmit={to ? reset : (e) => { e.preventDefault(); void send(); }}>
        <div className="login-top"><BrandMark /><div><div className="brand-name">{company}</div><div className="brand-sub">找回密码</div></div></div>

        {!mailOn ? (
          <div className="login-tip" style={{ marginTop: 0 }}>找回密码还没开通，找创始人帮你重置密码。</div>
        ) : (
          <>
            <label className="staff-field">邮箱或手机号<span className="staff-hint">注册时填的邮箱，或者绑定过的手机号</span>
              <input id="fg-who" value={who} autoComplete="username" autoCapitalize="off" autoCorrect="off" spellCheck={false} readOnly={!!to}
                placeholder="比如 wanglei@qq.com" onChange={(e) => setWho(e.target.value)} />
            </label>

            {!to ? (
              <button className="staff-send" type="submit" disabled={!goodWho || busy}>{busy ? '发送中…' : '发验证码'}</button>
            ) : (
              <>
                <div className="field-ok fg-sent">验证码已发到 {to}，10 分钟内有效</div>
                <label className="staff-field">验证码
                  <div className="fg-code">
                    <input id="fg-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} placeholder="6 位数字"
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
                    <button type="button" className="fg-again" disabled={wait > 0 || busy} onClick={() => void send()}>{wait > 0 ? `${wait} 秒后重发` : '重新发送'}</button>
                  </div>
                </label>
                <label className="staff-field">新密码<span className="staff-hint">至少 8 位</span>
                  <PasswordInput id="fg-pw" value={pw} onChange={setPw} autoComplete="new-password" placeholder="至少 8 位" bad={short} />
                  {short && <div className="field-bad">还差 {8 - pw.length} 位</div>}
                </label>
                <label className="staff-field">再输一次
                  <PasswordInput id="fg-pw2" value={pw2} onChange={setPw2} autoComplete="new-password" placeholder="和上面一样" bad={diff} />
                  {diff && <div className="field-bad">两次输的不一样</div>}
                  {same && <div className="field-ok">两次一样 ✓</div>}
                </label>
                <button className="staff-send" type="submit" disabled={!okReset}>{busy ? '重设中…' : '重设密码并登录'}</button>
              </>
            )}
            {err && <div className="login-err">{err}</div>}
          </>
        )}
        <button type="button" className="login-link" onClick={onBack}>返回登录</button>
      </form>
    </div>
  );
}

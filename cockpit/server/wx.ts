// 微信登录。真实流程写完整了，但要跑起来需要两样东西，都得你自己准备：
//   1) 微信那边的 AppID / AppSecret（公众号网页授权，或开放平台网站扫码）
//   2) 一个已备案的公网域名做回调（微信不接受 IP 和 localhost）
// 配置写在 cockpit/.env，见 .env.example。没配置时登录页的微信按钮是灰的。
// 本机想先把流程走通：.env 里写 WX_MOCK=1，会用一个本地模拟页代替微信，不发任何网络请求。
import { randomBytes } from 'node:crypto';

export interface WxConf { kind: 'mp' | 'open'; appid: string; secret: string; redirect: string; }

/** 读 .env 里的微信配置；没配齐就返回 null */
export function wxConf(): WxConf | null {
  const appid = process.env.WX_APPID?.trim();
  const secret = process.env.WX_SECRET?.trim();
  const redirect = process.env.WX_REDIRECT?.trim();
  if (!appid || !secret || !redirect) return null;
  return { kind: process.env.WX_KIND === 'open' ? 'open' : 'mp', appid, secret, redirect };
}
export const wxMock = () => process.env.WX_MOCK === '1';
/** 登录页要不要点亮微信按钮 */
export const wxOn = () => !!wxConf() || wxMock();

/* ---------------- state：防止别人伪造回调 ---------------- */
type Purpose = { use: 'login' } | { use: 'bind'; id: string };
const states = new Map<string, { p: Purpose; at: number }>();
export function newState(p: Purpose): string {
  const s = randomBytes(16).toString('hex');
  states.set(s, { p, at: Date.now() });
  for (const [k, v] of states) if (Date.now() - v.at > 600_000) states.delete(k); // 10 分钟过期
  return s;
}
export function takeState(s?: string | null): Purpose | null {
  if (!s) return null;
  const v = states.get(s);
  if (!v) return null;
  states.delete(s); // 一次性
  if (Date.now() - v.at > 600_000) return null;
  return v.p;
}

/* ---------------- 真实微信 ---------------- */
export function authUrl(c: WxConf, state: string): string {
  const r = encodeURIComponent(c.redirect);
  return c.kind === 'open'
    ? `https://open.weixin.qq.com/connect/qrconnect?appid=${c.appid}&redirect_uri=${r}&response_type=code&scope=snsapi_login&state=${state}#wechat_redirect`
    : `https://open.weixin.qq.com/connect/oauth2/authorize?appid=${c.appid}&redirect_uri=${r}&response_type=code&scope=snsapi_base&state=${state}#wechat_redirect`;
}

/** 拿微信回调带来的 code 换这个人的 openid */
export async function openidOf(c: WxConf, code: string): Promise<string> {
  const u = new URL('https://api.weixin.qq.com/sns/oauth2/access_token');
  u.searchParams.set('appid', c.appid);
  u.searchParams.set('secret', c.secret);
  u.searchParams.set('code', code);
  u.searchParams.set('grant_type', 'authorization_code');
  const r = await fetch(u, { signal: AbortSignal.timeout(10_000) });
  const j = (await r.json()) as { openid?: string; errcode?: number; errmsg?: string };
  if (!j.openid) throw new Error(`微信没给 openid：${j.errcode ?? ''} ${j.errmsg ?? ''}`.trim());
  return j.openid;
}

/* ---------------- 本机模拟（WX_MOCK=1） ---------------- */
/** 假的"微信授权页"：列出可以选的人，点一下就当这个人授权了 */
export function mockPage(back: string, who: { openid: string; name: string }[]): string {
  const rows = who.length
    ? who.map((x) => `<a class="p" href="${esc(back)}&code=${encodeURIComponent('mock:' + x.openid)}">${esc(x.name)}<span>${esc(x.openid)}</span></a>`).join('')
    : '<div class="empty">还没有人绑定微信。先用工号密码登录，再在上报页点「绑定微信」。</div>';
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>模拟微信授权</title><style>
body{margin:0;background:#07090d;color:#e8edf5;font:15px/1.6 system-ui,-apple-system,"Microsoft YaHei",sans-serif;padding:28px 18px}
h1{font-size:19px;margin:0 0 4px}.t{color:#8592a8;font-size:13px;margin-bottom:20px}
.w{background:#10b35a;color:#fff;display:inline-block;padding:3px 9px;border-radius:6px;font-size:12px;margin-bottom:14px}
.p{display:flex;justify-content:space-between;align-items:center;gap:12px;background:#0e1318;border:1px solid #1d2733;border-radius:12px;padding:14px 16px;margin-bottom:10px;color:#e8edf5;text-decoration:none}
.p:active{background:#141b23}.p span{color:#6f7d90;font-size:12px;font-family:ui-monospace,monospace}
.empty{color:#8592a8;border:1px dashed #1d2733;border-radius:12px;padding:18px;text-align:center}
</style><div class="w">模拟 · 不是真的微信</div><h1>选一个人完成授权</h1>
<div class="t">这是本机测试用的假授权页（.env 里 WX_MOCK=1）。配好 WX_APPID / WX_SECRET / WX_REDIRECT 后这页就不会出现了。</div>${rows}`;
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
/** 模拟模式下为"第一次绑定"造一个 openid */
export const mockOpenid = (login: string) => 'mock-' + login;

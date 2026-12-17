// 发邮件：现在只用来发「忘记密码」的验证码。用你自己邮箱的 SMTP（QQ 邮箱 / 163 邮箱 / Gmail 都行），配置写在 .env：
//   SMTP_HOST=smtp.qq.com  SMTP_PORT=465  SMTP_USER=你的邮箱  SMTP_PASS=邮箱的 SMTP 授权码（不是登录密码）
// 没配就关掉；MAIL_MOCK=1 时不真发，把邮件内容打在后台窗口里（本机先把流程走通用）
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

const conf = () => {
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  if (!host || !user || !pass) return null;
  const port = Number(process.env.SMTP_PORT) || 465;
  return { host, port, user, pass, from: process.env.MAIL_FROM?.trim() || user };
};
export const mailMock = () => process.env.MAIL_MOCK === '1';
/** 能不能发邮件（配好了，或者开了模拟） */
export const mailOn = () => !!conf() || mailMock();

let tx: Transporter | null = null;
let txKey = '';
export async function sendMail(to: string, subject: string, text: string, brand: string) {
  const c = conf();
  if (!c) {
    if (mailMock()) { console.log(`[模拟发邮件] 给 ${to}｜${subject}\n${text}`); return; }
    throw new Error('找回密码还没开通，找创始人帮你重置密码');
  }
  const key = `${c.host}|${c.port}|${c.user}`;
  if (!tx || txKey !== key) {
    tx = nodemailer.createTransport({ host: c.host, port: c.port, secure: c.port === 465, auth: { user: c.user, pass: c.pass }, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 20_000 });
    txKey = key;
  }
  await tx.sendMail({ from: { name: brand, address: c.from }, to, subject, text });
}


// 给本机后台开一个 https 公网地址，发给不在同一个 WiFi 的人（npm run share）。
// 用的是 Cloudflare 的免费临时隧道：不用注册、不用域名、不用开路由器端口。
// 注意：
//  - 这台电脑和后台（npm start）要一直开着，关了外面就打不开；
//  - 临时隧道每次重开地址都会变，变了要把新链接重新发一遍。想要固定地址，用自己的域名建 Cloudflare 命名隧道，
//    或者把后台部署到云服务器，然后在 .env 里写 PUBLIC_URL=https://你的域名；
//  - 地址在跑的时候写进 data/public-url，设置页「复制链接」会自动用它；停掉就删掉。
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const data = join(here, '..', 'data');
const file = join(data, 'public-url');
const port = Number(process.env.PORT) || 8787;

const cf = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://localhost:${port}`], { stdio: ['ignore', 'pipe', 'pipe'] });
cf.on('error', () => {
  console.log('');
  console.log('  没找到 cloudflared，先装一下（只装一次）：');
  console.log('    Mac：     brew install cloudflared');
  console.log('    Windows： winget install --id Cloudflare.cloudflared');
  console.log('    其他：    https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/');
  console.log('  装好后再跑 npm run share。');
  console.log('');
  process.exit(1);
});

let shown = false;
const watch = (buf) => {
  const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(String(buf));
  if (!m || shown) return;
  shown = true;
  mkdirSync(data, { recursive: true });
  writeFileSync(file, m[0]);
  console.log('');
  console.log('  ┌─ 公网地址开好了 ───────────────────────────────');
  console.log(`  │  看板（你自己用）：${m[0]}`);
  console.log(`  │  现场上报（发给负责人）：${m[0]}/staff`);
  console.log('  │  后台要先跑着（npm start）。这个窗口关了，地址就失效。');
  console.log('  └───────────────────────────────────────────────');
  console.log('');
};
cf.stdout.on('data', watch);
cf.stderr.on('data', watch);

const done = () => { try { if (existsSync(file)) unlinkSync(file); } catch { /* 删不掉就算了 */ } };
cf.on('exit', (code) => { done(); process.exit(code ?? 0); });
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { cf.kill(); done(); process.exit(0); });

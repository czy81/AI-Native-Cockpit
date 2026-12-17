// 忘了创始人密码时跑这个：给创始人账号重设一个新密码，打印出来。
// 用法（在 cockpit 目录下）：node scripts/reset-founder.mjs
// 只改 data/accounts.json 里创始人那一条，其他人的账号和 world.json 都不动。
// 跑完要重启后台（后台启动时把账号读进内存了）。
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as AC from '../server/accounts.ts';

const here = dirname(fileURLToPath(import.meta.url));
const data = join(here, '..', 'data');

AC.openAccounts(data, '示例创始人');
const f = AC.allAccounts().find((a) => AC.isOriginal(a)) ?? AC.allAccounts().find((a) => a.role === 'founder');
if (!f) {
  console.log('没有找到创始人账号。直接启动后台，它会新建一个。');
  process.exit(1);
}
const pw = AC.resetPassword(f.id);
console.log('');
console.log('  创始人账号：' + (f.email ? `${f.email}（也可以用 ${f.login}）` : f.login));
console.log('  新密码：  ' + pw);
console.log('');
console.log('  重启后台后用它登录，然后在 设置 → 我的账号 里改成自己好记的。');
console.log('');

// 把 vite 构建结果合成一个 HTML 文件，用来发布成在线链接（Artifact）。
// 用法：npm run build:single  → 输出 dist-single/juwon-os.html
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const html = readFileSync(join(dist, 'index.html'), 'utf8');

const cssHref = html.match(/<link[^>]+href="\/?(assets\/[^"]+\.css)"[^>]*>/)?.[1];
const jsSrc = html.match(/<script[^>]+src="\/?(assets\/[^"]+\.js)"[^>]*><\/script>/)?.[1];
if (!jsSrc) throw new Error('dist/index.html 里没找到 js，先运行 npm run build');

// 深色 / 浅色两套样式打在 js 里由页面自己切换，这里一般没有单独的 css 文件
const css = cssHref ? readFileSync(join(dist, cssHref), 'utf8') : '';
// 内联脚本里不能出现 </script，转义掉
const js = readFileSync(join(dist, jsSrc), 'utf8').replace(/<\/script/gi, '<\\/script');

// 页面在 claude.ai 里是嵌在框里跑的，自己拿不到外面的网址；把正式网址写进页面，
// 「复制上报链接」才能给出 https://claude.ai/artifact/…#staff 这种发出去能打开的链接。
// 发布前用 ARTIFACT_URL=https://claude.ai/artifact/… npm run build:single 写进你自己的链接；不填就留空，页面会从来源网址推断
const pageUrl = process.env.ARTIFACT_URL || '';
if (pageUrl && !/^https:\/\/claude\.ai\/artifact\/[\w-]+$/.test(pageUrl)) throw new Error(`ARTIFACT_URL 不对：${pageUrl}`);

// 发布时外层会自动套 <!doctype><html><head><body>，这里只写页面内容
const out = [
  '<title>JUWON OS</title>',
  '<meta name="claude:viewport-fit-sides" content="cover">',
  '<meta name="theme-color" content="#F6F7FB">',
  `<meta name="juwon:url" content="${pageUrl}">`,
  ...(css ? [`<style>${css}</style>`] : []),
  '<div id="root"></div>',
  `<script type="module">${js}</script>`,
  '',
].join('\n');

mkdirSync(join(root, 'dist-single'), { recursive: true });
writeFileSync(join(root, 'dist-single', 'juwon-os.html'), out);
console.log(`dist-single/juwon-os.html  ${(out.length / 1024).toFixed(1)} KB · 网址 ${pageUrl || '（未指定）'}`);

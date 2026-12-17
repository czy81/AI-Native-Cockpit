// 深色 / 浅色两套主题。两套样式各是一整份 CSS，同一时间只往页面里放一份，互不干扰。
// 选过的主题记在本机浏览器里，下次打开还是它；默认浅色。
import { useSyncExternalStore } from 'react';
import darkCss from './styles-dark.css?inline';
import lightCss from './styles-light.css?inline';

export type Theme = 'dark' | 'light';
const KEY = 'juwon-theme';
const BAR = { dark: '#070b12', light: '#F6F7FB' }; // 手机浏览器顶栏颜色

function saved(): Theme {
  try { return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'; } catch { return 'light'; }
}

let theme: Theme = saved();
const subs = new Set<() => void>();

function apply() {
  let el = document.getElementById('juwon-theme') as HTMLStyleElement | null;
  if (!el) { el = document.createElement('style'); el.id = 'juwon-theme'; document.head.appendChild(el); }
  el.textContent = theme === 'dark' ? darkCss : lightCss;
  document.documentElement.dataset.theme = theme;
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) { meta = document.createElement('meta'); meta.setAttribute('name', 'theme-color'); document.head.appendChild(meta); }
  meta.setAttribute('content', BAR[theme]);
}

export function startTheme() { apply(); }

export function getTheme() { return theme; }

export function setTheme(t: Theme) {
  if (t === theme) return;
  theme = t;
  try { localStorage.setItem(KEY, t); } catch { /* 无痕模式存不了，就只管这一次 */ }
  apply();
  subs.forEach((f) => f());
}

export function toggleTheme() { setTheme(theme === 'dark' ? 'light' : 'dark'); }

function subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; }

export function useTheme(): Theme { return useSyncExternalStore(subscribe, getTheme); }

/** 图表里写死的颜色：tc(深色版用的, 浅色版用的) */
export function useTc() {
  const t = useTheme();
  return (dark: string, light: string) => (t === 'light' ? light : dark);
}

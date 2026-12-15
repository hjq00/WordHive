/**
 * 全局日间 / 夜间模式控制器（零依赖，全站即时同步）。
 *
 * 任意页面只要渲染 `themeButtonHTML()`，即由 document 级委托自动响应点击，
 * 并在切换时实时刷新 DOM 中所有已缓存视图里的日/夜按钮图标与文案。
 */
import { icon } from './icons.js';
import { toast } from './ui.js';
import * as store from './store.js';

let bound = false;

export function isDark() {
  return !!store.getState().settings.dark;
}

export function applyTheme() {
  const dark = isDark();
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const palette = store.getState().settings.palette;
  document.documentElement.dataset.palette = ['green', 'blue', 'gray'].includes(palette) ? palette : 'green';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0B1210' : '#F3F7F4');
  syncThemeButtons(dark);
}

export function syncThemeButtons(dark = isDark()) {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    const size = Number(btn.dataset.iconSize) || 17;
    btn.innerHTML = dark ? icon('sun', size) : icon('moon', size);
    btn.setAttribute('aria-label', dark ? '切换日间模式' : '切换夜间模式');
    btn.setAttribute('title', dark ? '切换日间模式' : '切换夜间模式');
    btn.setAttribute('aria-pressed', String(dark));
  });
  document.querySelectorAll('[data-theme-mode]').forEach((btn) => {
    const on = (btn.dataset.themeMode === 'dark') === dark;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-checked', String(on));
  });
}

export function toggleTheme(silent = false) {
  const next = !isDark();
  store.setSetting('dark', next);
  applyTheme();
  if (!silent) toast(next ? '已切换夜间模式' : '已切换日间模式');
  return next;
}

export function setDarkMode(dark, silent = false) {
  const next = !!dark;
  if (next === isDark()) return next;
  store.setSetting('dark', next);
  applyTheme();
  if (!silent) toast(next ? '已切换夜间模式' : '已切换日间模式');
  return next;
}

export function themeButtonHTML(extraClass = '', size = 17) {
  const dark = isDark();
  const cls = ['icon-btn', 'theme-toggle-btn', extraClass].filter(Boolean).join(' ');
  const label = dark ? '切换日间模式' : '切换夜间模式';
  return `<button class="${cls}" data-theme-toggle data-icon-size="${size}" aria-pressed="${dark}" aria-label="${label}" title="${label}">${dark ? icon('sun', size) : icon('moon', size)}</button>`;
}

export function initThemeControl() {
  applyTheme();
  if (bound || typeof document === 'undefined') return;
  bound = true;
  document.addEventListener('click', (e) => {
    const btn = e.target.closest ? e.target.closest('[data-theme-toggle]') : null;
    if (!btn) return;
    e.stopPropagation();
    toggleTheme();
  });
}

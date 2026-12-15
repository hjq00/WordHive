#!/usr/bin/env node
/**
 * WordHive v1.7 · 毛玻璃层数静态审计
 *
 * 零依赖（只用 node:fs / node:path）。解析 3 个 CSS 文件里的 backdrop-filter 声明，
 * 按 DESIGN_V1.7.md §6 的 SCREEN_MAP 推算「每屏同时可见的玻璃层数」，
 * 标出 0 引用死代码，并对 >5 层的页面判 FAIL。
 *
 * 规则（DESIGN §6.2）：
 *   正文态同屏 backdrop-filter 元素 ≤ 5（目标 ≤ 3）
 *   浮层态：浮层自身 ≤ 2，正文玻璃由 body.has-overlay 关闭 → 同屏 ≤ 3
 *
 * 用法：
 *   node scripts/check-glass.mjs             # 审计，退出码 0 = 通过
 *   node scripts/check-glass.mjs --verbose   # 列出每条声明与每屏明细
 *
 * 说明：这是**静态上界审计**，不替代真机 DevTools 计数器（见 DESIGN §6.4）。
 * SCREEN_MAP 是人工维护的「选择器 → 出现页面」登记表；新增玻璃元素时必须同步登记，
 * 否则本脚本会把它标为「未登记」并判 FAIL。
 */

import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const VERBOSE = process.argv.includes('--verbose');
const ROOT = process.cwd();
const CSS_FILES = ['assets/style.css', 'assets/app.css', 'assets/challenge.css'];
const SRC_DIR = 'src';
const MAX_PER_SCREEN = 5;
const MAX_OVERLAY = 3;

/**
 * 选择器 → 同时可见的页面（人工登记，见 docs/GLASS_AUDIT.md）。
 * 一个元素在多个页面出现就列多个；`浮层` / `二级页` 视为覆盖态。
 */
const SCREEN_MAP = {
  '.tabbar': ['复习', '词书', '我的', 'AI', '学习', '闯关地图', '错题本'],
  '.page-head': ['我的', 'AI', '词书'],
  '.deck-head': ['学习'],
  '.backdrop': ['浮层'],
  '.sheet': ['浮层'],
  '.subpage-head': ['二级页'],
  '.reminder': ['全局'],
  '.toolbar': ['词书'],
  '.ui-card': ['词书'],
  '.rv-top': ['复习'],
  '.rv-hero': ['复习'],
  '.rv-card': ['复习'],
  '.float-dock': ['词书'],
  '.cwrong-actions': ['错题本'],
  '.vid-fs': ['视频全屏']
};

const failures = [];
const warn = (m) => console.log(`  ⚠️  ${m}`);
const fail = (m) => failures.push(m);
const ok = (m) => console.log(`  ✅ ${m}`);

/* ---------------------------------------------------------------- 工具 */
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ');

/** 递归收集 src 下所有 .js */
function walk(dirAbs, out = []) {
  if (!existsSync(dirAbs)) return out;
  for (const e of readdirSync(dirAbs, { withFileTypes: true })) {
    const abs = join(dirAbs, e.name);
    if (e.isDirectory()) walk(abs, out);
    else if (e.isFile() && e.name.endsWith('.js')) out.push(relative(ROOT, abs).split(sep).join('/'));
  }
  return out;
}

/** 取选择器里最后一个类（处理 `[data-theme="dark"] .rv-card` 这类前缀） */
const lastClass = (sel) => {
  const m = sel.match(/\.([A-Za-z][\w-]*)\s*$/);
  return m ? `.${m[1]}` : null;
};

/* ---------------------------------------------------------------- 解析 CSS */
const decls = [];
for (const file of CSS_FILES) {
  const abs = join(ROOT, file);
  if (!existsSync(abs)) { fail(`缺少 CSS 文件：${file}`); continue; }
  const css = stripComments(readFileSync(abs, 'utf8'));
  const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = ruleRe.exec(css)) !== null) {
    const body = m[2];
    const bf = body.match(/(?:^|;)\s*(?:-webkit-)?backdrop-filter\s*:\s*([^;]+);?/);
    if (!bf) continue;
    const value = bf[1].trim();
    for (const selRaw of m[1].split(',')) {
      const sel = selRaw.trim().replace(/\s+/g, ' ');
      if (!sel) continue;
      decls.push({ file, line: css.slice(0, m.index).split('\n').length, sel, value, off: /none/i.test(value) });
    }
  }
}

console.log('WordHive · 毛玻璃层数静态审计\n');
console.log(`解析 ${CSS_FILES.length} 个 CSS 文件，发现 ${decls.length} 条选择器/声明组合\n`);

const active = decls.filter((d) => !d.off);
console.log('── 生效的 backdrop-filter 声明 ──');
for (const d of active) {
  const cls = lastClass(d.sel);
  const screens = cls ? SCREEN_MAP[cls] : null;
  console.log(`  ${d.file}:${d.line}  ${d.sel.padEnd(34)} ${d.value.slice(0, 44)}`);
  if (!screens) fail(`${d.sel} 未在 SCREEN_MAP 登记（${d.file}:${d.line}）—— 先登记再提交`);
  if (VERBOSE && screens) console.log(`         → 页面：${screens.join(' / ')}`);
}
if (active.length === 0) ok('没有任何生效的 backdrop-filter 声明');

/* ---------------------------------------------------------------- 死代码 */
console.log('\n── 死代码检查（0 引用的 class）──');
const jsFiles = walk(join(ROOT, SRC_DIR));
const allJs = jsFiles.map((f) => readFileSync(join(ROOT, f), 'utf8')).join('\n');
const classes = [...new Set(active.map((d) => lastClass(d.sel)).filter(Boolean))];
let deadCount = 0;
for (const cls of classes) {
  const name = cls.slice(1);
  // 引号字符用 String.fromCharCode 拼，避免模板字符串里转义反引号
  const q = String.fromCharCode(39, 34, 96); // ' " `
  const re = new RegExp(
    '(?:class=[' + q + '][^' + q + '>]*\\b' + name + '\\b|[' + q + ']' + name + '[' + q + '])',
    'g'
  );
  const hits = allJs.match(re) || [];
  if (hits.length === 0) {
    console.log(`  ❌ ${cls} —— src/ 下 0 引用（${active.find((d) => d.sel.includes(cls))?.file}）`);
    fail(`死代码：${cls} 挂了 backdrop-filter 但 src/ 下 0 引用`);
    deadCount += 1;
  } else if (VERBOSE) {
    console.log(`  ✅ ${cls} —— ${hits.length} 处引用`);
  }
}
if (deadCount === 0) console.log('  ✅ 未发现死代码');

/* ---------------------------------------------------------------- 每屏计数 */
console.log('\n── 每屏同时可见的玻璃层 ──');
const perScreen = new Map();
for (const d of active) {
  const cls = lastClass(d.sel);
  for (const screen of SCREEN_MAP[cls] || []) {
    if (!perScreen.has(screen)) perScreen.set(screen, []);
    perScreen.get(screen).push(cls);
  }
}
for (const [screen, list] of [...perScreen.entries()].sort((a, b) => b[1].length - a[1].length)) {
  const n = list.length;
  const limit = screen === '浮层' || screen === '二级页' ? MAX_OVERLAY : MAX_PER_SCREEN;
  const mark = n <= limit ? '✅' : '❌';
  console.log(`  ${mark} ${screen.padEnd(8)} ${String(n).padStart(2)} 层  ← ${[...new Set(list)].join(' ')}`);
  if (n > limit) fail(`${screen} 同屏玻璃层 ${n} > ${limit}：${[...new Set(list)].join(' ')}`);
}

/* ---------------------------------------------------------------- 浮层态规则 */
console.log('\n── 浮层态正文玻璃关闭规则 ──');
const hasOverlayRule = decls.some((d) => d.off && /has-overlay/i.test(d.sel));
if (active.some((d) => (SCREEN_MAP[lastClass(d.sel)] || []).some((s) => s !== '浮层' && s !== '二级页'))) {
  if (hasOverlayRule) {
    ok('已声明 body.has-overlay 关闭正文玻璃');
  } else {
    warn('未发现 body.has-overlay .xxx { backdrop-filter: none } 规则 —— 浮层打开时正文玻璃仍在，实际层数会超过上表');
  }
}

/* ---------------------------------------------------------------- 结论 */
console.log('\n════════════════════════════════════');
if (failures.length) {
  console.log(`❌ ${failures.length} 项未通过：\n`);
  failures.forEach((f, i) => console.log(`   ${i + 1}. ${f}`));
  console.log('\n修复方向见 DESIGN_V1.7.md §6.3：删死代码 + .rv-card/.ui-card 降级为半透明实底。');
  process.exit(1);
}
console.log('✅ 全部通过（静态上界 ≤ 5；真机仍须跑 DevTools 计数器复核）');
process.exit(0);

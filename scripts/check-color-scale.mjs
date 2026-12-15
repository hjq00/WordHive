#!/usr/bin/env node
/**
 * WordHive v1.7 · 色阶 / 语义色校验器
 *
 * 零依赖（只用 node:fs / node:path）。直接解析 assets/style.css 里的 CSS 变量声明，
 * 按 [data-theme] × [data-palette] 六种组合还原最终 sRGB，然后验算 WCAG 相对亮度对比度。
 *
 * 关键：**不硬编码色值**。CSS 被改坏时本脚本会失败，而不是继续报绿。
 *
 * 用法：
 *   node scripts/check-color-scale.mjs            # 校验，退出码 0 = 全通过
 *   node scripts/check-color-scale.mjs --verbose  # 额外打印每个 token 的解析结果
 *
 * 门槛（来自 DESIGN_V1.7.md §2）：
 *   热力图 / 持久度  相邻两档对比度 ≥ 1.40，且明度序列严格单调
 *   持久度 d0        与卡片底（--surface）对比度 ≥ 1.25（图例色块 9×9px 必须看得见）
 *   趋势 2 色        对比度 ≥ 2.00
 *   语义色           三个 [data-palette] 下取值必须完全一致（不跟色系）
 *                    --sem-*-ink 对 --sem-*-soft（叠卡片底）≥ 4.50
 */

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const VERBOSE = process.argv.includes('--verbose');
const CSS_PATH = join(process.cwd(), 'assets', 'style.css');

/* ---------------------------------------------------------------- 阈值 */
const MIN_ADJACENT = 1.4;
const MIN_D0_VS_CARD = 1.25;
const MIN_TREND = 2.0;
const MIN_SEM_TEXT = 4.5;

const THEMES = [
  { name: 'light-green', theme: 'light', palette: 'green' },
  { name: 'light-blue', theme: 'light', palette: 'blue' },
  { name: 'light-gray', theme: 'light', palette: 'gray' },
  { name: 'dark-green', theme: 'dark', palette: 'green' },
  { name: 'dark-blue', theme: 'dark', palette: 'blue' },
  { name: 'dark-gray', theme: 'dark', palette: 'gray' }
];

/* ---------------------------------------------------------------- 颜色工具 */
const hexToRgb = (h) => {
  const s = h.replace('#', '').trim();
  const full = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
  if (full.length !== 6) throw new Error(`无法解析十六进制颜色：${h}`);
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
};
const srgbToLinear = (c) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};
/** WCAG 相对亮度 */
const relLuminance = ([r, g, b]) =>
  0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
/** WCAG 对比度 (L1+0.05)/(L2+0.05) */
const contrast = (x, y) => {
  const a = relLuminance(x);
  const b = relLuminance(y);
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
};
const toHex = (rgb) => '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

/** color-mix(in srgb, A p%, B) —— sRGB 编码空间线性插值 */
const mixRgb = (A, B, p) => A.map((v, i) => v * (p / 100) + B[i] * (1 - p / 100));
/** rgba(fg, a) 叠在 bg 上 */
const overRgb = (fg, bg, a) => fg.map((v, i) => v * a + bg[i] * (1 - a));

/* ---------------------------------------------------------------- CSS 解析 */
/**
 * 把 CSS 拆成「选择器 → 变量声明表」。
 * 只保留含 `--*` 声明的块；@media 内的规则也会被当作独立块收进来（这是刻意的：
 * 若有人在媒体查询里覆写色阶 token，本脚本应当发现）。
 */
function parseCssVars(css) {
  // 先剥掉注释：注释里可能含 `{` `}` 或 `--xxx`，会污染选择器与声明解析
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, ' ');
  const blocks = [];
  const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  let order = 0;
  while ((m = ruleRe.exec(clean)) !== null) {
    const selector = m[1].trim().replace(/\s+/g, ' ');
    const decls = new Map();
    for (const d of m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      decls.set(d[1], d[2].trim());
    }
    if (decls.size) blocks.push({ selector, order: order++, decls });
  }
  return blocks;
}

/** 简化特异性：属性选择器与 :root 各算 (0,1,0) */
const specificity = (sel) =>
  (sel.match(/\[[^\]]+\]/g) || []).length + (sel.includes(':root') ? 1 : 0);

/** 某个主题组合下，某个选择器是否命中 <html> */
function selectorMatches(sel, { theme, palette }) {
  const s = sel.replace(/\s+/g, '');
  if (s === ':root') return true;
  if (s === `[data-palette="${palette}"]`) return true;
  if (s === '[data-theme="dark"]') return theme === 'dark';
  if (s === `[data-theme="dark"][data-palette="${palette}"]`) return theme === 'dark';
  return false;
}

/** 按 (特异性, 源码顺序) 叠出该主题下的变量表 */
function buildVars(blocks, themeSpec) {
  const hit = blocks
    .filter((b) => selectorMatches(b.selector, themeSpec))
    .sort((a, b) => specificity(a.selector) - specificity(b.selector) || a.order - b.order);
  const vars = new Map();
  for (const b of hit) for (const [k, v] of b.decls) vars.set(k, v);
  return vars;
}

/** 递归展开 var(--x) */
function resolveVar(name, vars, seen = []) {
  if (seen.includes(name)) throw new Error(`变量循环引用：${[...seen, name].join(' → ')}`);
  const raw = vars.get(name);
  if (raw === undefined) throw new Error(`未定义 CSS 变量 ${name}`);
  return raw.replace(/var\(\s*(--[\w-]+)\s*\)/g, (_, n) => resolveVar(n, vars, [...seen, name]));
}

/**
 * 解析一个已展开 var() 的颜色表达式 → { rgb, a }
 * 支持：#rgb / #rrggbb / rgb() / rgba() / color-mix(in srgb, A p%, B) / transparent
 */
function parseColor(expr, depth = 0) {
  if (depth > 6) throw new Error(`颜色表达式嵌套过深：${expr}`);
  const s = expr.trim();

  if (/^transparent$/i.test(s)) return { rgb: [0, 0, 0], a: 0 };

  const mix = s.match(/^color-mix\(\s*in\s+srgb\s*,\s*(.+?)\s+([\d.]+)%\s*,\s*(.+?)\s*\)$/i);
  if (mix) {
    const A = parseColor(mix[1], depth + 1);
    const B = parseColor(mix[3], depth + 1);
    const p = Number(mix[2]);
    const rgb = mixRgb(A.rgb, B.rgb, p);
    const a = A.a * (p / 100) + B.a * (1 - p / 100);
    return { rgb, a };
  }

  const rgba = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/i);
  if (rgba) {
    return {
      rgb: [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])],
      a: rgba[4] === undefined ? 1 : Number(rgba[4])
    };
  }

  if (/^#[0-9a-f]{3,8}$/i.test(s)) return { rgb: hexToRgb(s), a: 1 };

  throw new Error(`无法解析颜色表达式：${expr}`);
}

/* ---------------------------------------------------------------- 主流程 */
const failures = [];
const fail = (msg) => failures.push(msg);
const ok = (msg) => console.log(`  ✅ ${msg}`);

function checkTheme(t, blocks) {
  const vars = buildVars(blocks, t);
  const colorOf = (name) => parseColor(resolveVar(name, vars));

  const surface = colorOf('--surface');
  const line = colorOf('--line');
  const track = { rgb: overRgb(line.rgb, surface.rgb, line.a), a: 1 };

  const heat = [
    track,
    ...['--heat-1', '--heat-2', '--heat-3', '--heat-4'].map((n) => colorOf(n))
  ];
  const dura = ['--dura-0', '--dura-1', '--dura-2', '--dura-3', '--dura-4'].map((n) => colorOf(n));
  const trendNew = colorOf('--trend-new');
  const trendReview = colorOf('--trend-review');

  const row = (label, ramp) => {
    const crs = [];
    for (let i = 0; i < ramp.length - 1; i += 1) crs.push(contrast(ramp[i].rgb, ramp[i + 1].rgb));
    const min = Math.min(...crs);
    const Ls = ramp.map((c) => relLuminance(c.rgb));
    // 浅色下「更多 = 更深」（L 递减），深色下「更多 = 更亮」（L 递增）
    const mono = Ls.every((v, i) => i === 0 || (t.theme === 'dark' ? v > Ls[i - 1] : v < Ls[i - 1]));
    return { label, ramp, crs, min, mono };
  };

  const heatRow = row('热力图', heat);
  const duraRow = row('持久度', dura);

  console.log(`\n── ${t.name} ──`);
  console.log(
    `  热力图  ${heatRow.ramp.map((c) => toHex(c.rgb)).join(' ')}\n` +
      `          对比度 ${heatRow.crs.map((v) => v.toFixed(2)).join(' / ')}   最小 ${heatRow.min.toFixed(2)}`
  );
  console.log(
    `  持久度  ${duraRow.ramp.map((c) => toHex(c.rgb)).join(' ')}\n` +
      `          对比度 ${duraRow.crs.map((v) => v.toFixed(2)).join(' / ')}   最小 ${duraRow.min.toFixed(2)}`
  );
  const trendCr = contrast(trendNew.rgb, trendReview.rgb);
  console.log(
    `  趋势    新学 ${toHex(trendNew.rgb)}  复习 ${toHex(trendReview.rgb)}   对比度 ${trendCr.toFixed(2)}`
  );

  if (heatRow.min < MIN_ADJACENT) {
    fail(`${t.name} 热力图相邻对比度 ${heatRow.min.toFixed(2)} < ${MIN_ADJACENT}`);
  }
  if (!heatRow.mono) fail(`${t.name} 热力图明度序列不单调（违反 R1-D）`);
  if (duraRow.min < MIN_ADJACENT) {
    fail(`${t.name} 持久度相邻对比度 ${duraRow.min.toFixed(2)} < ${MIN_ADJACENT}`);
  }
  if (!duraRow.mono) fail(`${t.name} 持久度明度序列不单调（违反 R1-D）`);
  if (trendCr < MIN_TREND) {
    fail(`${t.name} 趋势对比度 ${trendCr.toFixed(2)} < ${MIN_TREND}`);
  }

  const d0VsCard = contrast(dura[0].rgb, surface.rgb);
  console.log(`  d0 vs 卡片底 ${toHex(surface.rgb)}   对比度 ${d0VsCard.toFixed(2)}`);
  if (d0VsCard < MIN_D0_VS_CARD) {
    fail(`${t.name} 持久度 d0 与卡片底对比度 ${d0VsCard.toFixed(2)} < ${MIN_D0_VS_CARD}（图例色块不可见）`);
  }

  if (VERBOSE) {
    console.log('  [verbose] 解析结果');
    for (const [k, v] of vars) {
      if (/^--(heat|dura|trend|sem)-/.test(k)) console.log(`    ${k} = ${v}`);
    }
  }

  return { vars, surface, colorOf, trendNew, trendReview };
}

/** 语义色：三个色系下取值必须一致；ink 对 soft（叠卡片底）≥ 4.5:1 */
function checkSemantic(blocks) {
  console.log('\n── 语义色（不跟色系）──');
  const NAMES = ['--sem-up', '--sem-up-soft', '--sem-up-ink', '--sem-down', '--sem-down-soft',
    '--sem-down-ink', '--sem-flat', '--sem-flat-soft', '--sem-flat-ink'];
  const missing = NAMES.filter((n) => !blocks.some((b) => b.decls.has(n)));
  if (missing.length) {
    fail(`缺少语义色 token：${missing.join(' ')}`);
    console.log(`  ❌ 缺少 ${missing.length} 个 token：${missing.join(' ')}`);
    return;
  }

  const perPalette = {};
  for (const palette of ['green', 'blue', 'gray']) {
    perPalette[palette] = buildVars(blocks, { theme: 'light', palette });
  }
  for (const n of NAMES) {
    const vals = new Set(Object.values(perPalette).map((v) => v.get(n)));
    if (vals.size !== 1) {
      fail(`语义色 ${n} 在三个色系下取值不一致：${[...vals].join(' | ')}（语义色不应跟色系）`);
    }
  }
  ok('三个 [data-palette] 下 --sem-* 取值完全一致');

  for (const t of THEMES) {
    const vars = buildVars(blocks, t);
    const surface = parseColor(resolveVar('--surface', vars));
    for (const key of ['up', 'down', 'flat']) {
      const ink = parseColor(resolveVar(`--sem-${key}-ink`, vars));
      const soft = parseColor(resolveVar(`--sem-${key}-soft`, vars));
      const bg = { rgb: overRgb(soft.rgb, surface.rgb, soft.a), a: 1 };
      const cr = contrast(ink.rgb, bg.rgb);
      console.log(
        `  ${t.name.padEnd(12)} ${key.padEnd(5)} ink ${toHex(ink.rgb)} on ${toHex(bg.rgb)} → ${cr.toFixed(2)}`
      );
      if (cr < MIN_SEM_TEXT) {
        fail(`${t.name} --sem-${key}-ink 对 soft 底对比度 ${cr.toFixed(2)} < ${MIN_SEM_TEXT}`);
      }
    }
  }
}

/** 每个色阶 token 必须真的被消费（防止「定义了但没接线」） */
function checkConsumed(css) {
  console.log('\n── 消费点接线 ──');
  const tokens = [
    '--heat-1', '--heat-2', '--heat-3', '--heat-4',
    '--dura-0', '--dura-1', '--dura-2', '--dura-3', '--dura-4',
    '--trend-new', '--trend-review'
  ];
  for (const tk of tokens) {
    const uses = css.split(`var(${tk})`).length - 1;
    if (uses === 0) fail(`token ${tk} 已定义但没有任何消费点（未接线）`);
  }
  const unconsumed = tokens.filter((tk) => css.split(`var(${tk})`).length - 1 === 0);
  if (!unconsumed.length) ok(`11 个色阶 token 全部有消费点`);
}

/* ---------------------------------------------------------------- 入口 */
if (!existsSync(CSS_PATH)) {
  console.error(`找不到 ${CSS_PATH}，请在仓库根目录运行。`);
  process.exit(2);
}
const css = readFileSync(CSS_PATH, 'utf8');
const blocks = parseCssVars(css);

console.log('WordHive v1.7 · 色阶 / 语义色校验');
console.log(`源文件：assets/style.css（解析到 ${blocks.length} 个含变量的规则块）`);

try {
  for (const t of THEMES) checkTheme(t, blocks);
  checkSemantic(blocks);
  checkConsumed(css);
} catch (err) {
  fail(`解析失败：${err.message}`);
}

console.log('\n════════════════════════════════════');
if (failures.length) {
  console.log(`❌ ${failures.length} 项未通过：\n`);
  failures.forEach((f, i) => console.log(`  ${i + 1}. ${f}`));
  process.exit(1);
}
console.log('✅ 全部通过');
process.exit(0);

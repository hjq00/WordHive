#!/usr/bin/env node
/**
 * WordHive v1.7 · 手写 SVG 美术契约静态 lint
 *
 * 零依赖（只用 node:fs / node:path）。扫描：
 *   src/data/art/spirits.js   12 只精灵（P0，必须有）
 *   src/data/art/tree.js      记忆树 5 阶段 + 商店 + 稀有度徽章（允许尚未落盘 → 报「待生成」）
 *
 * 10 条断言（见 DESIGN_V1.7.md §7.7）：
 *   1  根 <svg> viewBox 正确，且必要属性齐备
 *   2  五个顶层 <g> 齐备且顺序 art-outline → art-fill → art-shade → art-ink → art-hi
 *   3  art-outline 组内不写 stroke-width（由 CSS 的 8 提供）
 *   4  art-ink 内 class 仅 o / o-thick / s / d，且 o 与 o-thick 都必须出现（粗细变化）
 *   5  无硬编码颜色（允许 var(--x, #fff) 的 fallback 位）
 *   6  pattern id 必须以精灵 id 前缀；禁 <filter> / <linearGradient> / <radialGradient>
 *   7  禁 <image> / <foreignObject> / 外部 href
 *   8  元素总数 ≤ 40
 *   9  存在 rotate(3–8°)；若找到 ≥2 个带 cy 的椭圆/圆，cy 差 ≥ 1
 *   10 12 只精灵剪影指纹两两差异 ≥ 8%
 *
 * 用法：
 *   node scripts/check-art.mjs             # 校验，退出码 0 = 全通过
 *   node scripts/check-art.mjs --verbose   # 打印每只精灵的指纹与逐项结果
 *
 * 注意：脚本会先剥掉 JS 文件顶部的注释块 —— 契约注释里含有 `#1A1A22`、`<filter>`
 * 等示例文本，不应被当作违规。
 */

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const VERBOSE = process.argv.includes('--verbose');
const ROOT = process.cwd();
const FILES = [
  /* 精灵已改为位图（v1.7 生图方案），这里不再校验 SVG 结构：
     位图的白描边是烘焙进图片本身的，CSS 层看不到。
     若将来改回手写 SVG，把 required 打开、expect 设成 12 即可恢复校验。 */
  { path: 'src/data/art/spirits.js', label: '精灵', viewBox: '0 0 48 48', required: false, expect: null },
  { path: 'src/data/art/tree.js', label: '记忆树/商店/徽章', viewBox: null, required: false, expect: null }
];

const LAYERS = ['art-outline', 'art-fill', 'art-shade', 'art-ink', 'art-hi'];
const ALLOWED_INK = new Set(['o', 'o-thick', 's', 'd']);
const BANNED_TAGS = ['filter', 'image', 'foreignObject', 'linearGradient', 'radialGradient'];

const failures = [];
const warnings = [];
const fail = (m) => failures.push(m);
const warn = (m) => warnings.push(m);
const ok = (m, prefix = '  ✅ ') => console.log(prefix + m);

/** 去掉 JS 注释（保留字符串内容 —— 这里只需要不被注释里的示例文本干扰） */
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ');

/** 从 JS 源里抽出所有 <svg …</svg> 片段，并尽量推断它的 key */
function extractSvgs(js) {
  const out = [];
  const re = /<svg\b[\s\S]*?<\/svg>/g;
  let m;
  while ((m = re.exec(js)) !== null) {
    const before = js.slice(Math.max(0, m.index - 200), m.index);
    const keys = [...before.matchAll(/(?:^|[,{\s])([A-Za-z_$][\w$]*)\s*:\s*['"`]?\s*$/g)];
    const key = keys.length ? keys[keys.length - 1][1] : `svg#${out.length + 1}`;
    out.push({ key, svg: m[0] });
  }
  return out;
}

const attrOf = (tag, name) => {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`));
  return m ? m[1] : null;
};
const groupBodies = (svg) => {
  const re = /<g\b([^>]*)>([\s\S]*?)<\/g>/g;
  const out = [];
  let m;
  while ((m = re.exec(svg)) !== null) {
    out.push({ attrs: m[1], body: m[2], full: m[0] });
  }
  return out;
};

/** 剪影指纹：把 art-outline 的坐标栅格化到 6×6 网格 + 包围盒宽高比 */
function silhouetteFingerprint(svg) {
  const groups = groupBodies(svg);
  const outline = groups.find((g) => (attrOf(`<g ${g.attrs}>`, 'class') || '').includes('art-outline'));
  if (!outline) return null;
  const nums = [...outline.body.matchAll(/d="([^"]+)"/g)]
    .flatMap((m) => m[1].match(/-?\d+(?:\.\d+)?/g) || [])
    .map(Number);
  if (nums.length < 8) return null;
  const xs = nums.filter((_, i) => i % 2 === 0);
  const ys = nums.filter((_, i) => i % 2 === 1);
  const w = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...ys) - Math.min(...ys);
  if (w <= 0 || h <= 0) return null;

  // 6×6 占用栅格（6 列 × 6 行），比「宽高比 + 面积」对形状的区分力强得多
  const grid = new Array(36).fill(0);
  for (let i = 0; i < Math.min(xs.length, ys.length); i += 1) {
    const cx = Math.max(0, Math.min(5, Math.floor((xs[i] / 48) * 6)));
    const cy = Math.max(0, Math.min(5, Math.floor((ys[i] / 48) * 6)));
    grid[cy * 6 + cx] = 1;
  }
  return { grid, aspect: w / h, complexity: Math.min(nums.length, 80) / 80 };
};
const fingerprintDistance = (a, b) => {
  let diff = 0;
  for (let i = 0; i < 36; i += 1) if (a.grid[i] !== b.grid[i]) diff += 1;
  // 栅格 60% + 轮廓复杂度 30%（区分「光滑水滴」与「锯齿火焰」）+ 宽高比 10%
  return (diff / 36) * 0.6 + Math.abs(a.complexity - b.complexity) * 0.3
    + (Math.abs(a.aspect - b.aspect) / 2) * 0.1;
};

/* ---------------------------------------------------------------- 逐条断言 */
function checkOne(item, entry) {
  const { key, svg } = entry;
  const tag = `【${item.label} ${key}】`;
  const groups = groupBodies(svg);
  const rootTag = svg.slice(0, svg.indexOf('>') + 1);

  // 1 根属性
  if (!/^<svg\b/.test(svg) || !svg.trimEnd().endsWith('</svg>')) fail(`${tag} 不是完整的 <svg> 片段`);
  const vb = attrOf(rootTag, 'viewBox');
  if (item.viewBox && vb !== item.viewBox) {
    fail(`${tag} viewBox="${vb}"，期望 "${item.viewBox}"`);
  } else if (!vb) {
    fail(`${tag} 缺少 viewBox`);
  }
  for (const a of ['fill', 'stroke-linecap', 'stroke-linejoin']) {
    if (!attrOf(rootTag, a)) fail(`${tag} 根 <svg> 缺少 ${a} 属性`);
  }
  if (!attrOf(rootTag, 'aria-label')) fail(`${tag} 根 <svg> 缺少 aria-label（无障碍）`);
  if (VERBOSE) ok(`1 根属性 ${vb || '(无 viewBox)'}`, `    `);

  // 2 五层结构顺序
  const classes = groups.map((g) => attrOf(`<g ${g.attrs}>`, 'class') || '');
  const idx = LAYERS.map((L) => classes.findIndex((c) => c.split(/\s+/).includes(L)));
  if (idx.some((i) => i < 0)) {
    fail(`${tag} 缺少图层：${LAYERS.filter((_, i) => idx[i] < 0).join(' / ')}`);
  } else if (!idx.every((v, i) => i === 0 || v > idx[i - 1])) {
    fail(`${tag} 图层顺序错误（实际索引 ${idx.join(',')}，应为递增）`);
  }
  if (VERBOSE) ok(`2 图层顺序 ${idx.join('→')}`, '    ');

  // 3 art-outline 不写 stroke-width
  const outline = groups.find((g) => (attrOf(`<g ${g.attrs}>`, 'class') || '').includes('art-outline'));
  if (outline && /\bstroke-width\s*=/.test(outline.full)) {
    fail(`${tag} art-outline 组写了 stroke-width（应由 CSS 提供 8）`);
  }

  // 4 art-ink 的 class 白名单 + o / o-thick 都要有
  const ink = groups.find((g) => (attrOf(`<g ${g.attrs}>`, 'class') || '').includes('art-ink'));
  if (ink) {
    const used = new Set();
    for (const m of ink.body.matchAll(/class="([^"]+)"/g)) {
      for (const c of m[1].split(/\s+/)) {
        used.add(c);
        if (!ALLOWED_INK.has(c)) fail(`${tag} art-ink 出现非法 class "${c}"（仅允许 o/o-thick/s/d）`);
      }
    }
    if (!used.has('o') || !used.has('o-thick')) {
      fail(`${tag} 外轮廓缺少粗细变化：必须同时出现 class="o" 与 class="o-thick"（实际 ${[...used].join('/')}）`);
    }
    if (VERBOSE) ok(`4 线宽 class ${[...used].join('/')}`, '    ');
  } else {
    fail(`${tag} 缺少 art-ink 组`);
  }

  // 5 无硬编码颜色：先剥掉 var(--x, fallback) 整体，再扫 hex / rgb / hsl / 具名色
  let colorScan = svg.replace(/var\(\s*--[\w-]+\s*,\s*[^)]*\)/g, 'VAR_FALLBACK');
  colorScan = colorScan.replace(/url\(#[^)]*\)/g, 'URL_REF');
  const hard = colorScan.match(/#[0-9a-fA-F]{3,8}\b|\brgba?\([^)]*\)|\bhsla?\([^)]*\)|\b(?:fill|stroke)="(?:white|black|red|green|blue|gray|grey|transparent)"/gi);
  if (hard) fail(`${tag} 存在硬编码颜色：${[...new Set(hard)].join(' ')}（只能用 var(--…)，fallback 除外）`);

  // 6 pattern id 前缀 + 禁渐变/filter
  for (const m of svg.matchAll(/\bid="([^"]+)"/g)) {
    if (!m[1].startsWith(`${key}-`) && !m[1].startsWith(`${key}_`)) {
      fail(`${tag} id="${m[1]}" 未以精灵 id "${key}" 为前缀（图鉴页 12 只同时渲染会冲突）`);
    }
  }
  for (const t of ['filter', 'linearGradient', 'radialGradient']) {
    if (new RegExp(`<${t}\\b`, 'i').test(svg)) {
      fail(`${tag} 禁用的标签 <${t}>（塑料质感来源 + 性能成本）`);
    }
  }
  // 6b 暗部必须有网点或排线（DESIGN §7.4.4：不许只用「主色加深」大色块）
  // 排线常写在 art-ink 组里（墨色线压在阴影块上），所以扫整个 SVG，不限定所在组。
  if (outline) {
    const hasPattern = /fill="url\(#/.test(svg);
    // 一个 class="d" 的 path 里含 ≥2 个 M 命令 = 一组 3–5 道斜线
    const hatchGroups = [...svg.matchAll(/<path\b[^>]*class="d"[^>]*d="([^"]*)"/g)]
      .filter((m) => (m[1].match(/M/g) || []).length >= 2).length;
    if (!hasPattern && hatchGroups === 0) {
      fail(`${tag} 暗部既无 <pattern> 网点也无成组排线——禁止「主色加深」大色块`);
    } else if (VERBOSE) {
      ok(`6 暗部 ${hasPattern ? '网点' : hatchGroups + ' 组排线'}`, '    ');
    }
  }

  // 7 禁 image / foreignObject / 外部 href
  for (const t of ['image', 'foreignObject']) {
    if (new RegExp(`<${t}\\b`, 'i').test(svg)) fail(`${tag} 禁用标签 <${t}>`);
  }
  if (/\b(?:xlink:)?href\s*=/.test(svg)) fail(`${tag} 禁用外部 href`);

  // 8 元素总数 ≤ 40
  const elements = (svg.match(/<(path|circle|ellipse|rect|polygon|polyline|line)\b/g) || []).length;
  if (elements > 40) fail(`${tag} 元素总数 ${elements} > 40（过度细节，44px 下会糊）`);
  if (VERBOSE) ok(`8 元素数 ${elements}`, '    ');

  // 9 不对称（只对「角色」有意义；树/道具/徽章没有眼睛，不能拿装饰圆的 cy 硬套）
  const rot = svg.match(/rotate\(\s*(-?[\d.]+)/);
  if (item.label === '精灵') {
    if (!rot) {
      fail(`${tag} 缺少 rotate() 歪头（要求 3–8°）`);
    } else {
      const deg = Math.abs(Number(rot[1]));
      if (deg < 3 || deg > 8) fail(`${tag} rotate 角度 ${deg}° 不在 3–8° 区间`);
    }
    // 眼睛判据：墨色填充 + 尺寸在 1–6 单位之间的椭圆/圆，避免把高光、腮红、装饰圆算进来
    const eyes = [...svg.matchAll(/<(?:ellipse|circle)\b([^>]*)>/g)]
      .map((m) => m[1])
      .filter((a) => {
        const fill = attrOf(`<x ${a}>`, 'fill') || '';
        const rx = Number(attrOf(`<x ${a}>`, 'rx') ?? attrOf(`<x ${a}>`, 'r') ?? 0);
        const ry = Number(attrOf(`<x ${a}>`, 'ry') ?? attrOf(`<x ${a}>`, 'r') ?? 0);
        return fill.includes('--art-ink') && rx >= 1 && rx <= 6 && ry >= 1 && ry <= 6;
      })
      .map((a) => Number(attrOf(`<x ${a}>`, 'cy') ?? attrOf(`<x ${a}>`, 'r') ?? 0))
      .filter(Number.isFinite);
    if (eyes.length >= 2) {
      const d = Math.max(...eyes) - Math.min(...eyes);
      if (d < 1) fail(`${tag} 两眼 cy 差 ${d} < 1（过度对称）`);
      else if (VERBOSE) ok(`9 rotate ${rot ? rot[1] + '°' : '?'} / 眼高差 ${d}`, '    ');
    } else {
      warn(`${tag} 只识别到 ${eyes.length} 个墨色眼元素，无法自动判定「两眼不等高」——请人工确认`);
    }
  }

  return silhouetteFingerprint(svg);
}

/* ---------------------------------------------------------------- 入口 */
console.log('WordHive v1.7 · 手写 SVG 美术契约 lint\n');
const fingerprints = [];
let totalSvgs = 0;

for (const item of FILES) {
  const abs = join(ROOT, item.path);
  if (!existsSync(abs)) {
    if (item.required) fail(`${item.path} 不存在（必需文件）`);
    else console.log(`  ⏭  ${item.path} 待生成 —— 跳过（不判 FAIL）`);
    continue;
  }
  const js = stripComments(readFileSync(abs, 'utf8'));
  const entries = extractSvgs(js);
  console.log(`  ${item.label} ${item.path}：发现 ${entries.length} 个 <svg>`);
  if (item.expect && entries.length !== item.expect) {
    fail(`${item.path} 应有 ${item.expect} 个 SVG，实际 ${entries.length} 个`);
  }
  for (const e of entries) {
    const fp = checkOne(item, e);
    if (fp) fingerprints.push({ key: e.key, fp, label: item.label });
    totalSvgs += 1;
  }
}

/* 10 剪影两两不同（只对精灵检查） */
console.log('\n── 断言 10：12 只精灵剪影两两差异 ──');
const spiritFps = fingerprints.filter((f) => f.label === '精灵');
if (spiritFps.length >= 2) {
  let minD = Infinity, worst = null;
  for (let i = 0; i < spiritFps.length; i += 1) {
    for (let j = i + 1; j < spiritFps.length; j += 1) {
      const d = fingerprintDistance(spiritFps[i].fp, spiritFps[j].fp);
      if (d < minD) { minD = d; worst = [spiritFps[i].key, spiritFps[j].key]; }
    }
  }
  console.log(`  最小指纹差异 ${(minD * 100).toFixed(1)}%（${worst[0]} ↔ ${worst[1]}）`);
  if (minD < 0.08) {
    fail(`剪影差异 ${(minD * 100).toFixed(1)}% < 8%（${worst[0]} ↔ ${worst[1]}）—— 12 只必须按 PRD §4.4 的形状分配画`);
  } else {
    ok('剪影两两差异 ≥ 8%');
  }
  if (VERBOSE) spiritFps.forEach((f) =>
    console.log(`    ${f.key.padEnd(12)} aspect=${f.fp.aspect.toFixed(2)} occupied=${f.fp.grid.filter(Boolean).length}/36 complexity=${f.fp.complexity.toFixed(2)}`));
} else {
  warn('精灵 SVG 不足 2 个，无法做剪影差异检查');
}

/* ---------------------------------------------------------------- 结论 */
console.log('\n════════════════════════════════════');
if (warnings.length) {
  console.log(`⚠️  ${warnings.length} 条提醒（不计 FAIL）：`);
  warnings.forEach((w, i) => console.log(`   ${i + 1}. ${w}`));
}
if (failures.length) {
  console.log(`❌ ${failures.length} 项未通过（共扫描 ${totalSvgs} 个 SVG）：\n`);
  failures.forEach((f, i) => console.log(`   ${i + 1}. ${f}`));
  process.exit(1);
}
console.log(`✅ 全部通过（${totalSvgs} 个 SVG，10 条断言）`);
process.exit(0);

#!/usr/bin/env node
/**
 * WordHive · src → www 逐字节同步器
 *
 * 背景：`www/` 是 Capacitor 的 webDir（capacitor.config.json），APK 里跑的是 `www/`。
 * 项目无打包器，两份必须手工保持逐字节一致。一旦漏同步，APK 跑的是旧代码，
 * 而本地 `src/` 看起来是好的 —— 这是最难发现的一类 bug。
 *
 * 设计要点：
 *   - **文件级白名单 + 目录递归**，不用 `cp -r assets/*`（会漏新目录、会把不该进包的东西带进去）
 *   - **必须跳过** `.gitignore` 已排除的本地大文件：
 *       src/data/words/*.js      （词库，版权待定，不入公开仓库）
 *       src/data/enrichment.js   （3MB 增强数据，同上）
 *     跳过时打印告警 + 体积；需要强制同步用 `--include-data`
 *   - `--check` 只读：逐文件比对 SHA-256，列出差异，退出码 1
 *   - 默认 `sync`：复制后**复验**一遍，不一致则退出码 1
 *   - 发现 `www/` 里的孤儿文件（src 已删）只报告，删除需显式 `--prune`
 *
 * 用法：
 *   node scripts/sync-www.mjs --check          # 只读校验，CI / 打包前必跑
 *   node scripts/sync-www.mjs                  # 同步 + 复验
 *   node scripts/sync-www.mjs --include-data   # 连词库大文件一起同步
 *   node scripts/sync-www.mjs --prune          # 同时删除 www 里的孤儿文件
 *   node scripts/sync-www.mjs --quiet          # 只输出结论
 */

import {
  readdirSync, readFileSync, writeFileSync, mkdirSync, statSync, existsSync, unlinkSync
} from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative, dirname, sep } from 'node:path';

const ROOT = process.cwd();
const ARGS = new Set(process.argv.slice(2));
const CHECK_ONLY = ARGS.has('--check');
const INCLUDE_DATA = ARGS.has('--include-data');
const PRUNE = ARGS.has('--prune');
const QUIET = ARGS.has('--quiet');

/** 复制映射：源（相对仓库根）→ 目标（相对仓库根） */
const COPY_MAP = [
  { from: 'src', to: 'www/src', dir: true },
  { from: 'assets', to: 'www/assets', dir: true },
  { from: 'index.html', to: 'www/index.html', dir: false }
];

/** 必须跳过的本地大文件（.gitignore 已排除） */
const SKIP_PATTERNS = [
  { re: /^src[\\/]data[\\/]words[\\/].*\.js$/, why: '词库（.gitignore 排除）' },
  { re: /^src[\\/]data[\\/]enrichment\.js$/, why: '增强数据 3MB（.gitignore 排除）' }
];

/** 递归时永远不进的目录名 */
const NEVER_DIRS = new Set(['node_modules', '.git', '.gradle', 'build', '.workbuddy']);

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const rel = (p) => relative(ROOT, p).split(sep).join('/');
const humanSize = (n) => {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
};
const log = (...a) => { if (!QUIET) console.log(...a); };

/** 递归收集一个目录下的全部文件（相对仓库根的 posix 路径） */
function walk(dirAbs, out = []) {
  if (!existsSync(dirAbs)) return out;
  for (const entry of readdirSync(dirAbs, { withFileTypes: true })) {
    if (NEVER_DIRS.has(entry.name)) continue;
    const abs = join(dirAbs, entry.name);
    if (entry.isDirectory()) walk(abs, out);
    else if (entry.isFile()) out.push(rel(abs));
  }
  return out;
}

function isSkipped(relPath) {
  if (INCLUDE_DATA) return null;
  return SKIP_PATTERNS.find((p) => p.re.test(relPath)) || null;
}

/** 把 src 侧的相对路径映射到 www 侧 */
function toTarget(relPath) {
  for (const { from, to, dir } of COPY_MAP) {
    if (!dir) {
      if (relPath === from) return to;
    } else if (relPath === from || relPath.startsWith(`${from}/`)) {
      return to + relPath.slice(from.length);
    }
  }
  return null;
}

/* ---------------------------------------------------------------- 收集 */
const sourceFiles = [];
for (const { from, dir } of COPY_MAP) {
  const abs = join(ROOT, from);
  if (!existsSync(abs)) {
    console.error(`❌ 源不存在：${from}（请在仓库根目录运行）`);
    process.exit(2);
  }
  if (dir) sourceFiles.push(...walk(abs));
  else sourceFiles.push(from);
}

const plan = [];
const skipped = [];
for (const s of sourceFiles) {
  const skip = isSkipped(s);
  if (skip) { skipped.push({ src: s, why: skip.why }); continue; }
  plan.push({ src: s, dst: toTarget(s) });
}

/* ---------------------------------------------------------------- 比对 */
const missing = [];   // www 侧缺文件
const differing = []; // 内容不一致
const identical = [];

for (const { src, dst } of plan) {
  const srcAbs = join(ROOT, src);
  const dstAbs = join(ROOT, dst);
  const srcBuf = readFileSync(srcAbs);
  if (!existsSync(dstAbs)) {
    missing.push({ src, dst, size: srcBuf.length });
    continue;
  }
  const dstBuf = readFileSync(dstAbs);
  if (sha256(srcBuf) === sha256(dstBuf)) identical.push({ src, dst });
  else differing.push({ src, dst, srcSize: srcBuf.length, dstSize: dstBuf.length });
}

/** www 侧孤儿：目标目录里有、但源侧没有对应文件 */
const orphans = [];
for (const { to, dir } of COPY_MAP) {
  if (!dir) continue;
  for (const d of walk(join(ROOT, to))) {
    const srcSide = COPY_MAP.find((m) => m.to === to);
    const counterpart = srcSide.from + d.slice(to.length);
    if (!sourceFiles.includes(counterpart)) orphans.push(d);
  }
}

/* ---------------------------------------------------------------- 报告 */
log('WordHive · src → www 同步');
log(`模式：${CHECK_ONLY ? '只读校验 (--check)' : '同步'}${INCLUDE_DATA ? ' + 含词库大文件' : ''}${PRUNE ? ' + 清理孤儿' : ''}`);
log(`源文件 ${sourceFiles.length} 个；纳入同步 ${plan.length} 个；跳过 ${skipped.length} 个\n`);

if (skipped.length) {
  log('⚠️  已跳过（.gitignore 排除的本地大文件）：');
  let total = 0;
  for (const s of skipped) {
    const n = statSync(join(ROOT, s.src)).size;
    total += n;
    log(`   ${s.src}  ${humanSize(n)}  — ${s.why}`);
  }
  log(`   合计 ${humanSize(total)}。如需强制同步：node scripts/sync-www.mjs --include-data\n`);
}

if (missing.length) {
  log(`❌ www 侧缺失 ${missing.length} 个文件：`);
  missing.forEach((m) => log(`   + ${m.dst}  ${humanSize(m.size)}`));
  log('');
}
if (differing.length) {
  log(`❌ 内容不一致 ${differing.length} 个文件：`);
  differing.forEach((d) =>
    log(`   ~ ${d.dst}  src ${humanSize(d.srcSize)} / www ${humanSize(d.dstSize)}`));
  log('');
}
if (orphans.length) {
  log(`⚠️  www 侧孤儿 ${orphans.length} 个（src 已删除）：`);
  orphans.forEach((o) => log(`   - ${o}`));
  log(PRUNE ? '   将在同步时删除。\n' : '   加 --prune 才会删除。\n');
}

const dirty = missing.length + differing.length;

/* ---------------------------------------------------------------- 执行 */
if (CHECK_ONLY) {
  if (dirty) {
    console.log(`\n❌ src/www 不同步：缺失 ${missing.length}、不一致 ${differing.length}`);
    console.log('   修复：node scripts/sync-www.mjs');
    process.exit(1);
  }
  console.log(`\n✅ src/www 逐字节一致（${identical.length} 个文件）`);
  process.exit(0);
}

if (!dirty && !orphans.length) {
  console.log(`\n✅ 无需同步（${identical.length} 个文件已一致）`);
  process.exit(0);
}

log('── 开始同步 ──');
let copied = 0;
for (const { src, dst } of [...missing.map((m) => ({ src: m.src, dst: m.dst })),
  ...differing.map((d) => ({ src: d.src, dst: d.dst }))]) {
  const dstAbs = join(ROOT, dst);
  mkdirSync(dirname(dstAbs), { recursive: true });
  writeFileSync(dstAbs, readFileSync(join(ROOT, src)));
  copied += 1;
  log(`   写入 ${dst}`);
}

if (PRUNE) {
  for (const o of orphans) {
    unlinkSync(join(ROOT, o));
    log(`   删除 ${o}`);
  }
}

/* ---------------------------------------------------------------- 复验 */
log('\n── 复验 ──');
let bad = 0;
for (const { src, dst } of plan) {
  const a = sha256(readFileSync(join(ROOT, src)));
  const b = existsSync(join(ROOT, dst)) ? sha256(readFileSync(join(ROOT, dst))) : null;
  if (a !== b) {
    bad += 1;
    console.error(`   ❌ 复验失败：${dst}`);
  }
}
if (bad) {
  console.error(`\n❌ 同步后复验失败 ${bad} 个文件`);
  process.exit(1);
}
console.log(`\n✅ 同步完成：写入 ${copied} 个${PRUNE ? `，删除 ${orphans.length} 个孤儿` : ''}；复验 ${plan.length} 个文件全部一致`);
process.exit(0);

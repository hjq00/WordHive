/**
 * 精灵图批处理：把 `_incoming/` 里的图片处理成 App 可用的精灵资源。
 *
 * 用法：
 *   1) 把图片（png / jpg / jpeg / webp）丢进项目根目录的 `_incoming/`；
 *   2) `node scripts/prep-sprites.mjs`
 *   3) 脚本会输出到 `assets/art/spirits/<文件名>.webp`，并打印清单。
 *
 * 每张图会做四件事：
 *   - 去白底：只清除「从图片四边连通过来的」白色/浅灰，角色内部的白（眼白、肚子、
 *     白吻）不会被抠掉；图片本身已带透明通道时自动跳过这一步。
 *   - 裁切：按 alpha 包围盒裁掉多余留白，四周补 6% 内边距。
 *   - 白描边：alpha 膨胀后填白，让深色主题下轮廓不糊。已经带透明边缘的图也照样加，
 *     保证和默认 12 只视觉一致。
 *   - 输出 192×192 WebP（显示尺寸 44px，3 倍屏也够清晰）。
 *
 * 为什么用浏览器而不是 PIL/ImageMagick：
 *   本机装不上 Pillow，也没有 magick，而 headless Chrome 的 Canvas 是现成的、
 *   且已经验证过处理这 12 只没问题。脚本自带一个极小的静态服务，不需要额外依赖。
 */

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IN = path.join(ROOT, '_incoming');
const OUT = path.join(ROOT, 'assets', 'art', 'spirits');
const PORT = 8842;
const CDP = 9333;
const EXT = /\.(png|jpe?g|webp)$/i;

if (!fs.existsSync(IN)) {
  console.error(`缺少输入目录：${IN}\n请先创建该目录并把图片放进去。`);
  process.exit(1);
}
const files = fs.readdirSync(IN).filter((f) => EXT.test(f)).sort();
if (!files.length) {
  console.error(`_incoming/ 里没有图片（支持 ${EXT}）。`);
  process.exit(1);
}
fs.mkdirSync(OUT, { recursive: true });

/* ---- 极简静态服务：只服务 _incoming 与处理页 ---- */
const PAGE = `<!doctype html><meta charset="utf-8"><pre id="log">starting</pre>
<script>
const FILES = __FILES__;
const S = 384, R = 8, OUT = 192;
window.__res = {}; window.__err = []; window.__done = false;
const log = (m) => { document.getElementById('log').textContent += '\\n' + m; };

function dilate(a, w, h, r) {
  const t = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) { const b = y * w; for (let x = 0; x < w; x++) {
    let m = 0; const x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r);
    for (let i = x0; i <= x1; i++) { const v = a[b + i]; if (v > m) m = v; }
    t[b + x] = m;
  } }
  const o = new Uint8ClampedArray(w * h);
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) {
    let m = 0; const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
    for (let i = y0; i <= y1; i++) { const v = t[i * w + x]; if (v > m) m = v; }
    o[y * w + x] = m;
  } }
  return o;
}

async function one(name, src) {
  const img = new Image();
  await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('load fail')); img.src = src; });
  const c = document.createElement('canvas'); c.width = S; c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, S, S);
  // contain：保持比例，避免非方图被拉伸
  const k = Math.min(S / img.naturalWidth, S / img.naturalHeight);
  const dw = img.naturalWidth * k, dh = img.naturalHeight * k;
  g.drawImage(img, (S - dw) / 2, (S - dh) / 2, dw, dh);
  const im = g.getImageData(0, 0, S, S); const d = im.data; const w = S, h = S;

  // 四角都没有不透明像素 → 已经是透明图，跳过去白底
  const corners = [0, (w - 1) * 4, (h - 1) * w * 4, ((h - 1) * w + w - 1) * 4];
  const solidWhite = corners.every((p) => d[p + 3] > 200 && d[p] > 240 && d[p + 1] > 240 && d[p + 2] > 240);
  let removed = 0;
  if (solidWhite) {
    const vis = new Uint8Array(w * h); const st = [];
    for (let x = 0; x < w; x++) { st.push(x, 0, x, h - 1); }
    for (let y = 0; y < h; y++) { st.push(0, y, w - 1, y); }
    while (st.length) {
      const y = st.pop(), x = st.pop();
      const i = y * w + x; if (vis[i]) continue; vis[i] = 1;
      const p = i * 4; const r = d[p], gg = d[p + 1], b = d[p + 2];
      const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
      const lum = r * 0.299 + gg * 0.587 + b * 0.114;
      const isBg = (lum > 236 && (mx - mn) < 20) || (lum > 205 && lum <= 236 && (mx - mn) < 14);
      if (isBg) {
        d[p + 3] = 0; removed++;
        if (x > 0) st.push(x - 1, y); if (x < w - 1) st.push(x + 1, y);
        if (y > 0) st.push(x, y - 1); if (y < h - 1) st.push(x, y + 1);
      }
    }
  }
  const a = new Uint8ClampedArray(w * h);
  for (let i = 0; i < w * h; i++) a[i] = d[i * 4 + 3];
  const dil = dilate(a, w, h, R);

  const out = document.createElement('canvas'); out.width = w; out.height = h;
  const og = out.getContext('2d', { willReadFrequently: true });
  const od = og.createImageData(w, h); const dd = od.data;
  for (let i = 0; i < w * h; i++) { const p = i * 4; if (dil[i] > 0) { dd[p] = 255; dd[p + 1] = 255; dd[p + 2] = 255; dd[p + 3] = dil[i]; } }
  og.putImageData(od, 0, 0);
  const tmp = document.createElement('canvas'); tmp.width = w; tmp.height = h;
  tmp.getContext('2d').putImageData(im, 0, 0);
  og.drawImage(tmp, 0, 0);

  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (dd[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 <= x0 || y1 <= y0) throw new Error('no visible pixel after processing');
  const side = Math.max(x1 - x0 + 1, y1 - y0 + 1);
  const pad = Math.round(side * 0.06);
  const cx = Math.round((x0 + x1) / 2), cy = Math.round((y0 + y1) / 2);
  const half = Math.round(side / 2) + pad;
  const fin = document.createElement('canvas'); fin.width = OUT; fin.height = OUT;
  const fg = fin.getContext('2d'); fg.imageSmoothingQuality = 'high';
  fg.drawImage(out, cx - half, cy - half, half * 2, half * 2, 0, 0, OUT, OUT);
  return { url: fin.toDataURL('image/webp', 0.92), removed, transparent: !solidWhite };
}

(async () => {
  for (const f of FILES) {
    try { window.__res[f] = await one(f, 'in/' + encodeURIComponent(f)); log('ok ' + f); }
    catch (e) { window.__err.push(f + ': ' + e.message); log('FAIL ' + f + ' ' + e.message); }
  }
  window.__done = true; log('DONE');
})();
</script>`.replace('__FILES__', JSON.stringify(files));

const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/process.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(PAGE);
    return;
  }
  if (url.startsWith('/in/')) {
    const f = path.join(IN, path.basename(url));
    if (!fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
    const ext = path.extname(f).toLowerCase();
    const type = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    res.writeHead(200, { 'Content-Type': type });
    fs.createReadStream(f).pipe(res);
    return;
  }
  res.writeHead(404); res.end();
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
].find((p) => fs.existsSync(p));
if (!CHROME) { server.close(); console.error('找不到 Chrome / Edge'); process.exit(1); }

const tmpProfile = path.join(ROOT, '.workbuddy', 'chrome-prep-profile');
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu',
  `--remote-debugging-port=${CDP}`,
  `--user-data-dir=${tmpProfile}`,
  'about:blank'
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let wsUrl = null;
for (let i = 0; i < 40; i++) {
  await sleep(300);
  try {
    const list = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
    const p = list.find((t) => t.type === 'page');
    if (p) { wsUrl = p.webSocketDebuggerUrl; break; }
  } catch (_) { /* 还没起来 */ }
}
if (!wsUrl) { chrome.kill(); server.close(); console.error('CDP 连接失败'); process.exit(1); }

const ws = new WebSocket(wsUrl);
let id = 0; const pend = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text);
  return r.result?.result?.value;
};

await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/process.html` });
for (let i = 0; i < 240; i++) { await sleep(500); if (await ev('window.__done===true')) break; }

const errs = JSON.parse(await ev('JSON.stringify(window.__err)'));
const oks = JSON.parse(await ev('JSON.stringify(Object.keys(window.__res))'));
for (const f of oks) {
  const r = await ev(`window.__res[${JSON.stringify(f)}]`);
  const name = f.replace(EXT, '').toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  const buf = Buffer.from(r.url.split(',')[1], 'base64');
  fs.writeFileSync(path.join(OUT, `${name}.webp`), buf);
  const info = JSON.parse(await ev(`JSON.stringify(window.__res[${JSON.stringify(f)}])`));
  console.log(`✅ ${f} → assets/art/spirits/${name}.webp  ${Math.round(buf.length / 1024)}KB  去白${info.removed ? '已执行' : '跳过（本就透明）'}`);
}
for (const e of errs) console.log('❌ ' + e);
console.log(`\n完成：成功 ${oks.length}，失败 ${errs.length}。输出目录 ${OUT}`);

ws.close(); chrome.kill(); server.close();

/**
 * 一次性批处理：把外部图鉴图片转成 App 可用的精灵资源。
 *
 * 用法：
 *   node scripts/prep-external-art.mjs <源目录> <输出目录> [输出边长]
 * 例：
 *   node scripts/prep-external-art.mjs "E:/workbuddy工作区/2026-12-05-19-28-52/pokemon-images-dataset-by-type/all" assets/art/pokemon 144
 *
 * 每张图处理：
 *   1) 去白底（只清除从四边连通过来的白，角色内部的白不会被抠掉；本就透明的图跳过）
 *   2) 按 alpha 包围盒裁掉留白，四周补 6% 内边距
 *   3) alpha 膨胀后填白，做白色描边（深色主题下轮廓不糊）
 *   4) 等比缩放输出 WebP
 *
 * 输出文件名 = 源文件名小写、非字母数字转连字符，扩展名 .webp。
 * 已存在的输出会被覆盖（幂等，可重复跑）。
 */

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.resolve(process.argv[2] || '');
const OUT = path.resolve(process.argv[3] || path.join(ROOT, 'assets', 'art', 'pokemon'));
const OUT_ARG = String(process.argv[4] || '144');
const OUT_W = Math.max(32, Math.min(2048, Number(OUT_ARG.split('x')[0]) || 144));
const OUT_H = Math.max(32, Math.min(2048, Number(OUT_ARG.split('x')[1]) || OUT_W));
const OUT_SIDE = OUT_W;
const PORT = 8843;
const CDP = 9334;
const EXT = /\.(png|jpe?g|webp)$/i;

if (!SRC || !fs.existsSync(SRC)) {
  console.error('源目录不存在：' + SRC);
  process.exit(1);
}
const files = fs.readdirSync(SRC).filter((f) => EXT.test(f)).sort();
if (!files.length) {
  console.error('源目录里没有图片');
  process.exit(1);
}
fs.mkdirSync(OUT, { recursive: true });
console.log(`源 ${files.length} 张 → ${OUT}（输出 ${OUT_W}x${OUT_H} WebP）`);

const S = 512;
const R = 5;

const PAGE = `<!doctype html><meta charset="utf-8"><pre id="log"></pre>
<script>
const FILES = __FILES__;
const S = ${S}, R = ${R}, OW = ${OUT_W}, OH = ${OUT_H};
window.__res = {}; window.__err = []; window.__done = false; window.__n = 0;
const log = (m) => { const el = document.getElementById('log'); el.textContent = m + '\\n' + el.textContent.slice(0, 4000); };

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

async function one(src) {
  const img = new Image();
  await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('load fail')); img.src = src; });
  const c = document.createElement('canvas'); c.width = S; c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, S, S);
  const k = Math.min(S / img.naturalWidth, S / img.naturalHeight);
  const dw = img.naturalWidth * k, dh = img.naturalHeight * k;
  g.drawImage(img, (S - dw) / 2, (S - dh) / 2, dw, dh);
  const im = g.getImageData(0, 0, S, S); const d = im.data; const w = S, h = S;

  const corners = [0, (w - 1) * 4, (h - 1) * w * 4, ((h - 1) * w + w - 1) * 4];
  const solidWhite = corners.every((p) => d[p + 3] > 200 && d[p] > 235 && d[p + 1] > 235 && d[p + 2] > 235);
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
      if ((lum > 233 && mx - mn < 22) || (lum > 200 && lum <= 233 && mx - mn < 12)) {
        d[p + 3] = 0;
        if (x > 0) st.push(x - 1, y); if (x < w - 1) st.push(x + 1, y);
        if (y > 0) st.push(x, y - 1); if (y < h - 1) st.push(x, y + 1);
      }
    }
  }

  const a = new Uint8ClampedArray(w * h);
  for (let i = 0; i < w * h; i++) a[i] = d[i * 4 + 3];
  const dil = dilate(a, w, h, R);
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let i = 0; i < w * h; i++) if (dil[i] > 8) {
    const x = i % w, y = (i / w) | 0;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 <= x0 || y1 <= y0) throw new Error('empty');

  const out = document.createElement('canvas'); out.width = w; out.height = h;
  const og = out.getContext('2d', { willReadFrequently: true });
  const od = og.createImageData(w, h); const dd = od.data;
  for (let i = 0; i < w * h; i++) { const p = i * 4; if (dil[i] > 0) { dd[p] = 255; dd[p + 1] = 255; dd[p + 2] = 255; dd[p + 3] = dil[i]; } }
  og.putImageData(od, 0, 0);
  const tmp = document.createElement('canvas'); tmp.width = w; tmp.height = h;
  tmp.getContext('2d').putImageData(im, 0, 0);
  og.drawImage(tmp, 0, 0);

  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  const pad = Math.round(Math.max(bw, bh) * 0.04);
  const fin = document.createElement('canvas'); fin.width = OW; fin.height = OH;
  const fg = fin.getContext('2d'); fg.imageSmoothingQuality = 'high';
  // contain：等比装进目标框，不拉伸
  const k = Math.min(OW / bw, OH / bh);
  const dw = bw * k, dh = bh * k;
  fg.drawImage(out, x0, y0, bw, bh, (OW - dw) / 2, (OH - dh) / 2, dw, dh);
  return fin.toDataURL('image/webp', 0.9);
}

(async () => {
  for (const f of FILES) {
    try { window.__res[f] = await one('in/' + encodeURIComponent(f)); }
    catch (e) { window.__err.push(f + ': ' + e.message); }
    window.__n++;
    if (window.__n % 25 === 0) log(window.__n + '/' + FILES.length);
    // 每 60 张让出一次线程，避免长任务卡死
    if (window.__n % 60 === 0) await new Promise(r => setTimeout(r, 0));
  }
  window.__done = true; log('DONE');
})();
</script>`.replace('__FILES__', JSON.stringify(files));

const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/process.html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(PAGE); return; }
  if (url.startsWith('/in/')) {
    const f = path.join(SRC, path.basename(url));
    if (!fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
    const ext = path.extname(f).toLowerCase();
    res.writeHead(200, { 'Content-Type': ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg' });
    fs.createReadStream(f).pipe(res);
    return;
  }
  res.writeHead(404); res.end();
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
if (!CHROME) { server.close(); console.error('找不到 Chrome / Edge'); process.exit(1); }

const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', `--remote-debugging-port=${CDP}`, `--user-data-dir=${path.join(ROOT, '.workbuddy', 'chrome-prep2')}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let wsUrl = null;
for (let i = 0; i < 60; i++) {
  await sleep(300);
  try { const l = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json(); const p = l.find((t) => t.type === 'page'); if (p) { wsUrl = p.webSocketDebuggerUrl; break; } } catch (_) {}
}
if (!wsUrl) { chrome.kill(); server.close(); console.error('CDP 连接失败'); process.exit(1); }

const ws = new WebSocket(wsUrl);
let id = 0; const pend = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text); return r.result?.result?.value; };

await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/process.html` });
const t0 = Date.now();
let lastN = 0;
for (let i = 0; i < 3600; i++) {
  await sleep(500);
  const n = await ev('window.__n');
  if (typeof n === 'number' && n !== lastN) { lastN = n; if (n % 100 === 0) console.log(`  ${n}/${files.length} (${Math.round((Date.now() - t0) / 1000)}s)`); }
  if (await ev('window.__done===true')) break;
}

const names = JSON.parse(await ev('JSON.stringify(Object.keys(window.__res))'));
const errs = JSON.parse(await ev('JSON.stringify(window.__err)'));
let total = 0;
const manifest = [];
for (const f of names) {
  const url = await ev(`window.__res[${JSON.stringify(f)}]`);
  const base = f.replace(EXT, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const buf = Buffer.from(url.split(',')[1], 'base64');
  fs.writeFileSync(path.join(OUT, `${base}.webp`), buf);
  total += buf.length;
  manifest.push(base);
}
fs.writeFileSync(path.join(OUT, '_manifest.json'), JSON.stringify(manifest, null, 0));
console.log(`\n完成：成功 ${names.length}，失败 ${errs.length}，总体积 ${(total / 1024 / 1024).toFixed(2)}MB，平均 ${Math.round(total / Math.max(1, names.length) / 1024)}KB`);
if (errs.length) console.log('失败样例：', errs.slice(0, 10).join('\n'));

ws.close(); chrome.kill(); server.close();

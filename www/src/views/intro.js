/**
 * WordHive 开场创意动画（60fps 纯 Canvas + 零依赖）：
 *   Act I   (0.00–0.95s)  一只精致几何金蜂振翅划出弧线，拖曳花粉微光
 *   Act II  (0.95–1.55s)  俯冲跃入琥珀蜂蜜液面，激起粘稠蜜滴与多层金色涟漪
 *   Act III (1.55–2.65s)  涟漪中心化作六边形蜂窝网络向外逐环点亮，能量脉流穿梭并浮现词徽
 *   Act IV  (2.65–3.25s)  蜂窝网络自然呼吸消融，无缝衔接到 WordHive 首页
 *
 * 完整自适应日间 / 夜间双模式，尊重 prefers-reduced-motion 与 ?noanim=1，随时可点「跳过」。
 */

const SPECIMEN_WORDS = ['word', 'hive', 'lucid', 'memory', 'spark', 'vivid', 'bloom', 'craft', 'echo', 'amber', 'nexus', 'fluent'];

function shouldSkipAnim() {
  try {
    if (document.documentElement.classList.contains('no-anim')) return true;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (_) {
    return false;
  }
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeOutCubic = (t) => 1 - Math.pow(1 - clamp01(t), 3);
const easeInOutCubic = (t) => {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

/** 二次 / 三次贝塞尔采样（用于金蜂优雅盘旋俯冲轨） */
function cubicBezier(p0, p1, p2, p3, t) {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  return {
    x: uu * u * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + tt * t * p3.x,
    y: uu * u * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + tt * t * p3.y
  };
}

function cubicTangent(p0, p1, p2, p3, t) {
  const u = 1 - t;
  return {
    x: 3 * u * u * (p1.x - p0.x) + 6 * u * t * (p2.x - p1.x) + 3 * t * t * (p3.x - p2.x),
    y: 3 * u * u * (p1.y - p0.y) + 6 * u * t * (p2.y - p1.y) + 3 * t * t * (p3.y - p2.y)
  };
}

/** 绘制精致几何金蜂（含高频振翅半透明翅翼、条纹腹节与微光核心） */
function drawBee(ctx, x, y, angle, scale, wingPhase, dark) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);

  const flap = Math.sin(wingPhase);
  const wingSpread = 0.55 + Math.abs(flap) * 0.62;

  /* 柔光晕 */
  const halo = ctx.createRadialGradient(0, 0, 2, 0, 0, 26);
  halo.addColorStop(0, dark ? 'rgba(246, 198, 84, 0.36)' : 'rgba(222, 152, 28, 0.26)');
  halo.addColorStop(1, 'rgba(246, 198, 84, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, 26, 0, Math.PI * 2);
  ctx.fill();

  /* 后翅（轻盈半透明） */
  ctx.save();
  ctx.translate(-3, -4);
  ctx.rotate(-0.55 - wingSpread * 0.55);
  ctx.fillStyle = dark ? 'rgba(235, 248, 242, 0.36)' : 'rgba(255, 255, 255, 0.78)';
  ctx.strokeStyle = dark ? 'rgba(255, 232, 168, 0.55)' : 'rgba(180, 126, 26, 0.42)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(0, -10, 5.2, 11.5, 0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  /* 前翅（主振翅） */
  ctx.save();
  ctx.translate(2, -4);
  ctx.rotate(-0.2 - wingSpread * 0.72);
  ctx.fillStyle = dark ? 'rgba(245, 252, 248, 0.46)' : 'rgba(255, 255, 255, 0.88)';
  ctx.strokeStyle = dark ? 'rgba(255, 224, 142, 0.7)' : 'rgba(166, 110, 18, 0.5)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.ellipse(0, -12, 6.2, 13.8, -0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  /* 尾针 */
  ctx.fillStyle = dark ? '#E8E3D5' : '#1A241E';
  ctx.beginPath();
  ctx.moveTo(-14, 0);
  ctx.lineTo(-19, -1.6);
  ctx.lineTo(-19, 1.6);
  ctx.closePath();
  ctx.fill();

  /* 蜂身（流线琥珀金椭圆） */
  const bodyGrad = ctx.createLinearGradient(-14, -7, 13, 8);
  bodyGrad.addColorStop(0, '#D98E1A');
  bodyGrad.addColorStop(0.55, '#F5C44E');
  bodyGrad.addColorStop(1, '#FCE08B');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.ellipse(-1, 0, 13.5, 7.2, 0, 0, Math.PI * 2);
  ctx.fill();

  /* 精密建筑感黑色环纹（裁切在蜂身内） */
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(-1, 0, 13.5, 7.2, 0, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#18231D';
  ctx.fillRect(-10.5, -9, 3.2, 18);
  ctx.fillRect(-4.2, -9, 3.4, 18);
  ctx.fillRect(2.2, -9, 2.8, 18);
  /* 背部高光沿 */
  ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
  ctx.beginPath();
  ctx.ellipse(0, -4.4, 10, 2.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  /* 头部与灵动触角 */
  ctx.fillStyle = '#18231D';
  ctx.beginPath();
  ctx.arc(10.5, 0, 4.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFF5D4';
  ctx.beginPath();
  ctx.arc(12.2, -1.4, 1.15, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = dark ? '#F5C44E' : '#18231D';
  ctx.lineWidth = 1.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(13.5, -2.5);
  ctx.quadraticCurveTo(18, -7, 20.5, -5.5);
  ctx.moveTo(14, 1.5);
  ctx.quadraticCurveTo(18.5, 5.5, 21, 4);
  ctx.stroke();

  ctx.restore();
}

/** 生成覆盖全画布的尖顶六边形蜂窝网络与边表 */
function buildHexNetwork(width, height, cx, cy, radius) {
  const dx = Math.sqrt(3) * radius;
  const dy = 1.5 * radius;
  const cols = Math.ceil(width / dx) + 3;
  const rows = Math.ceil(height / dy) + 3;
  const startCol = -Math.floor(cols / 2);
  const startRow = -Math.floor(rows / 2);

  const cells = [];
  const edges = [];
  const edgeKeys = new Set();
  const maxDist = Math.hypot(width, height) * 0.68;

  for (let r = startRow; r <= startRow + rows; r += 1) {
    for (let c = startCol; c <= startCol + cols; c += 1) {
      const x = cx + c * dx + (r % 2 !== 0 ? dx * 0.5 : 0);
      const y = cy + r * dy;
      if (x < -radius * 1.5 || x > width + radius * 1.5 || y < -radius * 1.5 || y > height + radius * 1.5) continue;
      const dist = Math.hypot(x - cx, y - cy);
      const normDist = dist / maxDist;

      const verts = [];
      for (let k = 0; k < 6; k += 1) {
        const a = (Math.PI / 3) * k - Math.PI / 6;
        verts.push({ x: x + radius * Math.cos(a), y: y + radius * Math.sin(a) });
      }
      const wordIdx = Math.abs(r * 7 + c * 13) % SPECIMEN_WORDS.length;
      const hasWord = dist > radius * 1.4 && dist < radius * 4.9 && ((Math.abs(r * 3 + c * 5) % 4) === 0);
      cells.push({
        x, y, dist, normDist, verts,
        word: hasWord ? SPECIMEN_WORDS[wordIdx] : '',
        isCenter: dist < radius * 0.6
      });

      /* 抽取去重蜂窝网络连线（用于金色能量脉冲沿六边形边网扩散） */
      for (let k = 0; k < 6; k += 1) {
        const a = verts[k];
        const b = verts[(k + 1) % 6];
        const mx = (a.x + b.x) * 0.5;
        const my = (a.y + b.y) * 0.5;
        const key = `${Math.round(mx * 2)},${Math.round(my * 2)}`;
        if (edgeKeys.has(key)) continue;
        edgeKeys.add(key);
        const da = Math.hypot(a.x - cx, a.y - cy);
        const db = Math.hypot(b.x - cx, b.y - cy);
        const from = da <= db ? a : b;
        const to = da <= db ? b : a;
        edges.push({
          from, to,
          dist: Math.min(da, db),
          normDist: Math.min(da, db) / maxDist,
          seed: ((Math.round(mx) * 31 + Math.round(my) * 17) & 255) / 255
        });
      }
    }
  }
  return { cells, edges };
}

function traceHex(ctx, verts) {
  ctx.beginPath();
  ctx.moveTo(verts[0].x, verts[0].y);
  for (let i = 1; i < 6; i += 1) ctx.lineTo(verts[i].x, verts[i].y);
  ctx.closePath();
}

/** 绘制屏幕正中心的一滩有机琥珀蜂蜜（含粘稠波纹形变、焦糖边缘、卫星小蜜滴与湿润液面高光） */
function drawHoneyPuddle(ctx, cx, cy, baseR, time, wobble, alpha, dark) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;

  const traceBlob = (ox, oy, rad, phaseOffset) => {
    const steps = 64;
    ctx.beginPath();
    for (let i = 0; i <= steps; i += 1) {
      const a = (i / steps) * Math.PI * 2;
      const organic =
        1 +
        0.085 * Math.sin(3 * a + 0.55 + phaseOffset) +
        0.055 * Math.cos(2 * a - 0.85) +
        0.03 * Math.sin(5 * a + time * 1.4) +
        wobble * 0.11 * Math.cos(4 * a - time * 14);
      const rr = rad * organic;
      const x = ox + Math.cos(a) * rr * 1.12;
      const y = oy + Math.sin(a) * rr * 0.92;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  };

  /* 1. 底座柔影 / 夜间暖蜜微光 */
  const shadow = ctx.createRadialGradient(cx, cy + 5, baseR * 0.3, cx, cy + 5, baseR * 1.55);
  shadow.addColorStop(0, dark ? 'rgba(245, 184, 52, 0.24)' : 'rgba(176, 108, 12, 0.18)');
  shadow.addColorStop(1, 'rgba(245, 184, 52, 0)');
  ctx.fillStyle = shadow;
  ctx.beginPath();
  ctx.arc(cx, cy + 5, baseR * 1.55, 0, Math.PI * 2);
  ctx.fill();

  /* 2. 主体一滩粘稠蜂蜜 */
  traceBlob(cx, cy, baseR, 0);
  const grad = ctx.createRadialGradient(
    cx - baseR * 0.28, cy - baseR * 0.24, baseR * 0.12,
    cx, cy, baseR * 1.15
  );
  if (dark) {
    grad.addColorStop(0, 'rgba(255, 224, 126, 0.90)');
    grad.addColorStop(0.52, 'rgba(234, 162, 34, 0.84)');
    grad.addColorStop(1, 'rgba(174, 96, 12, 0.88)');
  } else {
    grad.addColorStop(0, 'rgba(255, 232, 146, 0.94)');
    grad.addColorStop(0.55, 'rgba(240, 172, 36, 0.88)');
    grad.addColorStop(1, 'rgba(198, 118, 16, 0.86)');
  }
  ctx.fillStyle = grad;
  ctx.fill();

  /* 焦糖液面外沿细描边 */
  ctx.strokeStyle = dark ? 'rgba(255, 224, 134, 0.65)' : 'rgba(182, 108, 14, 0.45)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  /* 内部深琥珀折射暗晕 */
  ctx.save();
  ctx.clip();
  const innerShade = ctx.createRadialGradient(
    cx + baseR * 0.34, cy + baseR * 0.32, baseR * 0.08,
    cx + baseR * 0.2, cy + baseR * 0.2, baseR * 0.95
  );
  innerShade.addColorStop(0, 'rgba(146, 72, 6, 0.32)');
  innerShade.addColorStop(1, 'rgba(146, 72, 6, 0)');
  ctx.fillStyle = innerShade;
  ctx.fillRect(cx - baseR * 1.4, cy - baseR * 1.4, baseR * 2.8, baseR * 2.8);

  /* 左上弯曲液面高光月牙（质感关键） */
  ctx.strokeStyle = 'rgba(255, 252, 236, 0.72)';
  ctx.lineWidth = Math.max(2.6, baseR * 0.085);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx - baseR * 0.06, cy - baseR * 0.02, baseR * 0.64, Math.PI * 1.12, Math.PI * 1.48);
  ctx.stroke();

  /* 右下次级微高光点 */
  ctx.fillStyle = 'rgba(255, 248, 220, 0.48)';
  ctx.beginPath();
  ctx.ellipse(cx + baseR * 0.46, cy + baseR * 0.34, baseR * 0.12, baseR * 0.065, -0.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  /* 3. 旁侧两颗自然散落的小蜜滴（强化「一滩蜂蜜」有机感） */
  const satDrops = [
    { ox: cx + baseR * 1.18, oy: cy - baseR * 0.42, r: baseR * 0.14 },
    { ox: cx - baseR * 1.06, oy: cy + baseR * 0.64, r: baseR * 0.10 }
  ];
  satDrops.forEach((d, idx) => {
    traceBlob(d.ox, d.oy, d.r, idx * 1.7 + 0.9);
    ctx.fillStyle = dark ? 'rgba(242, 176, 44, 0.78)' : 'rgba(232, 160, 28, 0.82)';
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 250, 228, 0.65)';
    ctx.beginPath();
    ctx.arc(d.ox - d.r * 0.3, d.oy - d.r * 0.28, d.r * 0.28, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.restore();
}

let activeOverlay = null;

/**
 * 播放 WordHive「金蜂入蜜 · 蜂窝网络」开场创意动画。
 *
 * @param {object} [opts]
 * @param {boolean} [opts.force=false] 手动重播时设为 true（仅尊重 reduced-motion）
 * @param {Function} [opts.onDone] 动画结束或跳过时回调
 */
export function playWordHiveIntro({ force = false, onDone } = {}) {
  if (shouldSkipAnim()) {
    onDone?.();
    return;
  }
  const host = document.getElementById('app') || document.body;
  if (!host) {
    onDone?.();
    return;
  }

  /* 避免重复叠加 */
  if (activeOverlay) {
    activeOverlay.remove();
    activeOverlay = null;
  }

  const dark = document.documentElement.dataset.theme === 'dark';
  const overlay = document.createElement('div');
  overlay.className = 'wh-intro';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', 'WordHive 开场动画');
  overlay.innerHTML = `
    <canvas class="wh-intro-canvas"></canvas>
    <div class="wh-intro-brand" aria-hidden="true">
      <div class="wh-ib-mark">
        <svg viewBox="0 0 44 44" fill="none">
          <polygon points="22,3 38,12 38,32 22,41 6,32 6,12" stroke="currentColor" stroke-width="1.8" fill="currentColor" fill-opacity="0.1"/>
          <polygon points="22,10 32,16 32,28 22,34 12,28 12,16" stroke="currentColor" stroke-width="1.4"/>
          <circle cx="22" cy="22" r="3" fill="currentColor"/>
        </svg>
      </div>
      <div class="wh-ib-name">WordHive</div>
      <div class="wh-ib-tag">BREWING WORDS INTO MEMORY · 把单词酿成记忆</div>
    </div>
    <button class="wh-intro-skip" type="button">跳过</button>
  `;
  host.appendChild(overlay);
  activeOverlay = overlay;

  const canvas = overlay.querySelector('.wh-intro-canvas');
  const brandEl = overlay.querySelector('.wh-intro-brand');
  const skipBtn = overlay.querySelector('.wh-intro-skip');
  const ctx = canvas.getContext('2d');

  const rect = overlay.getBoundingClientRect();
  const W = Math.max(320, Math.round(rect.width || window.innerWidth));
  const H = Math.max(480, Math.round(rect.height || window.innerHeight));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  /* 关键坐标：屏幕正中心的一滩蜂蜜，落蜜中心与蜂窝网络原点完全重合 */
  const impactX = W * 0.5;
  const impactY = Math.round(H * 0.50);
  const puddleBaseR = Math.max(46, Math.min(64, Math.round(W * 0.145)));
  const hexRadius = Math.max(24, Math.min(34, Math.round(W / 12.2)));
  const { cells, edges } = buildHexNetwork(W, H, impactX, impactY, hexRadius);

  /* 金蜂优美盘旋俯冲曲线（从左上掠过上方再优雅俯冲扎入屏幕正中的这滩蜂蜜） */
  const p0 = { x: -28, y: H * 0.18 };
  const p1 = { x: W * 0.34, y: H * 0.04 };
  const p2 = { x: W * 0.82, y: H * 0.28 };
  const p3 = { x: impactX, y: impactY };

  /* 落蜜四周 360° 放射飞溅的粘稠金蜜滴 */
  const droplets = Array.from({ length: 14 }, (_, i) => {
    const ang = (i / 14) * Math.PI * 2 + 0.22;
    const speed = 78 + (i % 3) * 34;
    return {
      vx: Math.cos(ang) * speed,
      vy: Math.sin(ang) * speed,
      r: 2.3 + (i % 3) * 1.25
    };
  });

  /* 金蜂尾迹花粉粒子 */
  const trailPts = [];

  /* 色彩系统（严格匹配日间温润象牙蜜纸 & 夜间深翠黑曜石） */
  const PAL = dark
    ? {
        bgTop: '#08100D',
        bgBot: '#0F1B16',
        honeyTop: 'rgba(226, 158, 38, 0.28)',
        honeyBot: 'rgba(182, 108, 16, 0.56)',
        honeyRim: 'rgba(252, 212, 108, 0.78)',
        ripple: 'rgba(248, 198, 78, ',
        hexStroke: 'rgba(245, 196, 84, ',
        hexFill: 'rgba(232, 168, 42, ',
        pulse: 'rgba(95, 224, 164, ',
        goldPulse: 'rgba(255, 222, 128, ',
        word: 'rgba(233, 241, 236, '
      }
    : {
        bgTop: '#FAF8F2',
        bgBot: '#F2EFE4',
        honeyTop: 'rgba(236, 174, 44, 0.28)',
        honeyBot: 'rgba(210, 134, 22, 0.44)',
        honeyRim: 'rgba(218, 146, 22, 0.82)',
        ripple: 'rgba(206, 136, 20, ',
        hexStroke: 'rgba(182, 122, 24, ',
        hexFill: 'rgba(236, 178, 52, ',
        pulse: 'rgba(30, 138, 95, ',
        goldPulse: 'rgba(218, 144, 24, ',
        word: 'rgba(36, 48, 40, '
      };

  const DURATION = 3250;
  let rafId = 0;
  let finished = false;
  const t0 = performance.now();

  function cleanup() {
    if (finished) return;
    finished = true;
    if (rafId) cancelAnimationFrame(rafId);
    overlay.classList.add('is-leaving');
    setTimeout(() => {
      overlay.remove();
      if (activeOverlay === overlay) activeOverlay = null;
      onDone?.();
    }, 380);
  }

  skipBtn?.addEventListener('click', cleanup);

  function frame(now) {
    if (finished) return;
    const elapsed = now - t0;
    const s = elapsed / 1000; // 秒

    /* ---- 0. 背景基底 ---- */
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, PAL.bgTop);
    bgGrad.addColorStop(1, PAL.bgBot);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    /* ---- 1. 屏幕正中心的一滩琥珀蜂蜜（0.0s – 1.85s，撞击时粘稠震荡并舒展融化为蜂窝网络） ---- */
    const puddleFade = s < 1.28 ? 1 : 1 - easeInOutCubic((s - 1.28) / 0.58);
    if (puddleFade > 0.01) {
      const dtHit = Math.max(0, s - 0.92);
      const wobble = s >= 0.92 ? Math.exp(-dtHit * 3.8) * Math.sin(dtHit * 20) : 0;
      const swellScale = s >= 0.92 ? 1 + easeOutCubic(clamp01(dtHit / 0.65)) * 0.34 : 1 + Math.sin(s * 2.2) * 0.018;
      drawHoneyPuddle(ctx, impactX, impactY, puddleBaseR * swellScale, s, wobble, puddleFade, dark);
    }

    /* ---- 2. Act I: 金蜂俯冲轨 + 尾迹花粉（0.00s – 0.96s） ---- */
    if (s < 1.25) {
      const beeT = easeInOutCubic(s / 0.95);
      if (s <= 0.96) {
        const pos = cubicBezier(p0, p1, p2, p3, beeT);
        const tan = cubicTangent(p0, p1, p2, p3, beeT);
        const angle = Math.atan2(tan.y, tan.x);
        trailPts.push({ x: pos.x, y: pos.y, t: s });

        /* 绘制纤细流光飞行轨迹 */
        if (trailPts.length > 2) {
          for (let i = 1; i < trailPts.length; i += 1) {
            const age = s - trailPts[i].t;
            const alpha = clamp01(1 - age / 0.55) * (s > 0.9 ? clamp01(1 - (s - 0.9) / 0.25) : 1);
            if (alpha <= 0.01) continue;
            ctx.strokeStyle = `${PAL.ripple}${(alpha * 0.55).toFixed(3)})`;
            ctx.lineWidth = 1 + (i / trailPts.length) * 1.8;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(trailPts[i - 1].x, trailPts[i - 1].y);
            ctx.lineTo(trailPts[i].x, trailPts[i].y);
            ctx.stroke();

            if (i % 4 === 0) {
              ctx.fillStyle = `${PAL.goldPulse}${(alpha * 0.7).toFixed(3)})`;
              ctx.beginPath();
              ctx.arc(trailPts[i].x + Math.sin(i * 3) * 4, trailPts[i].y + Math.cos(i * 2) * 4, 1.3, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }

        /* 临近入蜜时微微收缩潜入液面 */
        const diveScale = s > 0.85 ? 1 - ((s - 0.85) / 0.11) * 0.45 : 0.96;
        if (diveScale > 0.1) {
          drawBee(ctx, pos.x, pos.y, angle, diveScale, s * 62, dark);
        }
      }
    }

    /* ---- 3. Act II: 中心落蜜四周飞溅蜜滴 + 同心金色涟漪（0.93s – 2.05s） ---- */
    if (s >= 0.93 && s < 2.05) {
      const dt = s - 0.93;

      /* 粘稠琥珀蜜滴从中心一滩蜂蜜向四周柔和飞溅（带阻力减速） */
      if (dt < 0.72) {
        const moveT = easeOutCubic(dt / 0.72);
        const dropAlpha = 1 - moveT;
        droplets.forEach((d) => {
          const x = impactX + d.vx * moveT * 0.85;
          const y = impactY + d.vy * moveT * 0.85;
          ctx.fillStyle = `${PAL.goldPulse}${(dropAlpha * 0.88).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(x, y, d.r * (0.55 + dropAlpha * 0.45), 0, Math.PI * 2);
          ctx.fill();
        });
      }

      /* 3 道错峰扩散的金色蜂蜜同心涟漪（直接在屏幕中心展开，无缝转为蜂窝网络） */
      for (let k = 0; k < 3; k += 1) {
        const rT = clamp01((dt - k * 0.11) / 0.85);
        if (rT <= 0 || rT >= 1) continue;
        const rad = puddleBaseR * 0.42 + easeOutCubic(rT) * Math.max(W, H) * 0.45;
        const alpha = (1 - rT) * (k === 0 ? 0.78 : 0.48);
        ctx.strokeStyle = `${PAL.ripple}${alpha.toFixed(3)})`;
        ctx.lineWidth = (2.4 - k * 0.5) * (1 - rT * 0.5);
        ctx.beginPath();
        ctx.arc(impactX, impactY, rad, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    /* ---- 4. Act III: 六边形蜂窝网络逐环涌现 + 记忆脉流（1.32s – 3.25s） ---- */
    if (s >= 1.32) {
      const netT = clamp01((s - 1.32) / 1.38);
      const waveRadius = easeOutCubic(netT) * 1.18;
      const settleDim = s > 2.45 ? 1 - easeInOutCubic((s - 2.45) / 0.8) * 0.35 : 1;

      /* 绘制蜂窝格填充与 1px 建筑细边 */
      for (let i = 0; i < cells.length; i += 1) {
        const cell = cells[i];
        const local = clamp01((waveRadius - cell.normDist) / 0.22);
        if (local <= 0) continue;

        const pulsePeak = Math.sin(local * Math.PI);
        const strokeAlpha = (0.14 + pulsePeak * 0.42) * settleDim;
        const fillAlpha = (cell.isCenter ? 0.18 : 0.035 + pulsePeak * 0.14) * settleDim;

        traceHex(ctx, cell.verts);
        if (fillAlpha > 0.005) {
          ctx.fillStyle = `${PAL.hexFill}${fillAlpha.toFixed(3)})`;
          ctx.fill();
        }
        ctx.strokeStyle = `${PAL.hexStroke}${strokeAlpha.toFixed(3)})`;
        ctx.lineWidth = cell.isCenter ? 1.5 : 0.95;
        ctx.stroke();

        /* 选定蜂格中短暂浮现微词标本 */
        if (cell.word && local > 0.35 && s < 2.85) {
          const wAlpha = Math.sin(clamp01((s - 1.55 - cell.normDist * 0.6) / 0.95) * Math.PI) * 0.46;
          if (wAlpha > 0.02) {
            ctx.fillStyle = `${PAL.word}${wAlpha.toFixed(3)})`;
            ctx.font = '500 9px ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(cell.word, cell.x, cell.y);
          }
        }
      }

      /* 蜂窝边网上的翡翠 & 蜜金能量脉冲（模拟神经词汇网络流转） */
      for (let i = 0; i < edges.length; i += 1) {
        const e = edges[i];
        const front = waveRadius - e.normDist;
        if (front < 0 || front > 0.26) continue;
        const p = clamp01(front / 0.26);
        const glow = Math.sin(p * Math.PI);
        const px = e.from.x + (e.to.x - e.from.x) * p;
        const py = e.from.y + (e.to.y - e.from.y) * p;

        const useEmerald = e.seed > 0.58;
        ctx.strokeStyle = `${useEmerald ? PAL.pulse : PAL.goldPulse}${(glow * 0.72 * settleDim).toFixed(3)})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(e.from.x, e.from.y);
        ctx.lineTo(px, py);
        ctx.stroke();

        if (e.seed > 0.72) {
          ctx.fillStyle = `${useEmerald ? PAL.pulse : PAL.goldPulse}${(glow * 0.92 * settleDim).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(px, py, 2.1, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      /* 中心品牌文字优雅显现 */
      if (s >= 1.65 && brandEl && !brandEl.classList.contains('is-in')) {
        brandEl.classList.add('is-in');
      }
    }

    if (elapsed >= DURATION) {
      cleanup();
      return;
    }
    rafId = requestAnimationFrame(frame);
  }

  rafId = requestAnimationFrame(frame);
}

/**
 * 闯关模式页面 · WordHive Gemini Edition
 *
 * 五态状态机（互斥，杜绝竞态）：
 *   levelmap  三生态岛屿天梯地图（极简顶栏 + 分段模式切换 + 生态岛屿横幅 + 分区地标 + 关卡简报抽屉）
 *   playing   沉浸答题态（20 格战况进度条 + 3 题型舞台 + 声波动画 + 键盘快捷键 + 快捷收藏）
 *   answered  节奏反馈态（双行揭示另一侧词条 + 倒计时进度条 + 停住细看暂停钮 + 立即下一题）
 *   result    荣誉结算态（动态正确率环 + 联动商店特效的三星逐颗点亮 + 出战精灵祝贺 + 错题速览）
 *   wrongbook 错题本（复习队列筛选视图 + 一键发音/详解/只练错题）
 *
 * 衍生二级页：
 *   openGacha 精灵扭蛋（单抽 + 9 折十连抽 + 仪式感揭晓弹层）+ 821 只图鉴（搜索 + 稀有度/状态/18属性筛选 + 分页）
 *   openTree  记忆树（5 阶段时间轴 + 浇水/晒太阳飘字反馈 + 每日摘果）
 *   openShop  商店（道具 / 藤蔓 / 音效 / 星星特效）+ 三牌选一 3D 幸运翻牌
 */
import { icon, iconFilled } from '../core/icons.js';
import { esc, h, toast, confirmSheet, openSheet, pushPage, emptyState, emptyNote, relTime } from '../core/ui.js';
import { themeButtonHTML } from '../core/theme.js';
import * as store from '../core/store.js';
import { speak, stopSpeaking } from '../core/speech.js';
import { openWordDetail, sylToggleAttrs, bindSyllableToggle } from './detail.js';
import { searchButtonHTML, bindSearchButton } from './search.js';
import * as sfx from '../core/sfx.js';
import {
  SPIRITS,
  spiritById,
  POKEDEX_TYPES,
  VINES,
  SFX_PACKS,
  STAR_FX,
  TOOLS,
  RARITY,
  DRAW_COST,
  PITY_MAX,
  DUST_COST,
  TREE,
  FLIP
} from '../data/rewards.js';
import {
  MODES,
  modeOf,
  maxLevelsOf,
  milestoneLevelsOf,
  regionsOf,
  regionOf,
  starsBefore,
  unlockedRegionCount,
  buildQuestion,
  buildRound,
  levelPreviewOf,
  levelAnchorWordOf,
  canPlay,
  currentLevelOf,
  isPassed,
  levelStars,
  lockReasonOf,
  progressText,
  revealTextOf,
  starsOf
} from '../core/challenge.js';
import { treeArtOf, shopArtOf, spiritArt, rarityBadge } from '../data/art.js';
import { COMPASS_ROSE_SVG, BIOME_PROPS } from '../data/art/map-props.js';

/** 反馈阅读时长（ms）：答对即刻起算；答错在 REVEAL_MS 之后起算 */
const FEEDBACK_MS = {
  correct: { en2zh: 1800, audio: 1800, zh2en: 1500 },
  wrong: { en2zh: 2400, audio: 2400, zh2en: 2000 }
};

/** 答错「先红后绿」间隔 */
const REVEAL_MS = 160;

function feedbackMsFor(direction, correct) {
  const key = direction === 'zh2en' ? 'zh2en' : 'en2zh';
  return (correct ? FEEDBACK_MS.correct : FEEDBACK_MS.wrong)[key];
}

const COMBO_MIN = 3;
const MILESTONE_KEYS = ['first', 'quarter', 'half', 'threeQuarter', 'final'];
const ROW_H = 112;
const PAD_TOP = 42;
const KEYS = ['A', 'B', 'C', 'D', 'E', 'F'];
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI'];

const TYPE_META = {
  en2zh: { label: '看词选义', tag: '英 → 中' },
  zh2en: { label: '看义选词', tag: '中 → 英' },
  audio: { label: '听音辨义', tag: '听音' }
};

const MILESTONE_COPY = {
  first: { title: '启程首胜', sub: '第 1 关顺利拿下，节奏已经起来了' },
  quarter: { title: '四分之一程', sub: '已跨过首个里程碑，词汇正在沉淀' },
  half: { title: '赛程过半', sub: '已经走完一半，后面都是熟路' },
  threeQuarter: { title: '冲刺终章', sub: '终点就在眼前，稳住节奏' },
  final: { title: '全线贯通', sub: '这个模式的全部关卡已经走完' },
  firstPerfect: { title: '初次满星', sub: '第一次拿到三颗星，这组词牢牢记住了' }
};

const CONFETTI_COLORS = ['var(--accent)', 'var(--amber)', 'var(--success)', 'var(--sky)', 'var(--rose)'];
const CONFETTI_COUNT = 22;

const DEX_PAGE_SIZE = 60;
const DEX_STATUS_FILTERS = new Set(['all', 'owned', 'missing']);
const DEX_EMPTY = {
  all: '图鉴里还没有精灵',
  owned: '还没有收集到精灵，去抽一次吧',
  missing: '已经全部收集完了'
};

let dexTypeIndex = null;
function dexIndexByType() {
  if (dexTypeIndex) return dexTypeIndex;
  const map = new Map();
  for (const s of SPIRITS) {
    const t = s.type;
    if (!t) continue;
    const bucket = map.get(t);
    if (bucket) bucket.push(s);
    else map.set(t, [s]);
  }
  dexTypeIndex = map;
  return map;
}

const reduceMotion = () => {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (_) {
    return false;
  }
};

function haptic(pattern) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch (_) {
    /* 静默降级 */
  }
}

function comboTier(combo) {
  const n = Math.max(0, Math.round(Number(combo) || 0));
  if (n >= 10) return 4;
  if (n >= 7) return 3;
  if (n >= 5) return 2;
  if (n >= 3) return 1;
  return 0;
}

function milestonesOf({ level, passed, stars, prevStars, hadThree, modeId }) {
  const out = [];
  const firstClear = passed && !(Number(prevStars) >= 2);
  if (firstClear) {
    const levels = milestoneLevelsOf(modeId);
    const idx = levels.indexOf(Number(level));
    if (idx >= 0) {
      const copy = MILESTONE_COPY[MILESTONE_KEYS[idx]];
      if (copy) out.push({ id: `level-${level}`, title: copy.title, sub: copy.sub });
    }
  }
  if (Number(stars) === 3 && !hadThree) {
    const copy = MILESTONE_COPY.firstPerfect;
    out.push({ id: 'first-perfect', title: copy.title, sub: copy.sub });
  }
  return out;
}

function confettiHTML() {
  if (reduceMotion()) return '';
  let out = '';
  for (let i = 0; i < CONFETTI_COUNT; i += 1) {
    const dx = Math.round((Math.random() - 0.5) * 210);
    const dy = Math.round(68 + Math.random() * 64);
    const rot = Math.round((Math.random() - 0.5) * 540);
    const delay = Math.round(Math.random() * 90);
    const left = Math.round(28 + Math.random() * 44);
    const color = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
    const tall = i % 3 === 0;
    out += `<i class="cmile-p" style="left:${left}%;width:${tall ? 5 : 7}px;height:${tall ? 12 : 7}px;background:${color};animation-delay:${delay}ms;--dx:${dx}px;--dy:${dy}px;--rot:${rot}deg"></i>`;
  }
  return out;
}

function starRow(stars, size = 12) {
  const n = Math.max(0, Math.min(3, Math.round(Number(stars) || 0)));
  let out = '';
  for (let i = 0; i < 3; i += 1) {
    out += i < n ? iconFilled('star', size, 'star-on') : icon('star', size, 'star-off');
  }
  return `<span class="star-row" aria-hidden="true">${out}</span>`;
}

/** 弧形三星冠：左右两星微微倾斜低落，中间主星略大抬升 */
function arcStarsHTML(stars) {
  const n = Math.max(0, Math.min(3, Math.round(Number(stars) || 0)));
  return `<span class="an-arc-stars" aria-hidden="true">
    <i class="as-s as-l${n >= 1 ? ' is-on' : ''}">${n >= 1 ? iconFilled('star', 11) : icon('star', 11)}</i>
    <i class="as-s as-c${n >= 2 ? ' is-on' : ''}">${n >= 2 ? iconFilled('star', 13) : icon('star', 13)}</i>
    <i class="as-s as-r${n >= 3 ? ' is-on' : ''}">${n >= 3 ? iconFilled('star', 11) : icon('star', 11)}</i>
  </span>`;
}

/**
 * 盘山正弦路径坐标（自然蜿蜒，非生硬左右折返）：
 *   x 在 25% ~ 75% 之间平滑摆动；每遇到区域起点留出章节卷轴地标高度。
 */
function buildLayout(visibleTo, regions) {
  const regionStarts = new Map();
  regions.forEach((r) => {
    if (r.from <= visibleTo) regionStarts.set(r.from, r);
  });

  const positions = new Map();
  const markers = [];
  let y = PAD_TOP;
  for (let lv = 1; lv <= visibleTo; lv += 1) {
    const reg = regionStarts.get(lv);
    if (reg) {
      if (lv > 1) y += 30;
      markers.push({ region: reg, y });
      y += 108;
    }
    const wave = Math.sin((lv - 1) * 0.92 - 0.55);
    const x = Math.round((50 + wave * 24) * 10) / 10;
    positions.set(lv, { x, y });
    y += ROW_H;
  }
  const bannerTop = y + 28;
  const pathHeight = bannerTop + 148;
  return { positions, markers, bannerTop, pathHeight };
}

/** 穿过 [fromLv..toLv] 节点的平滑三次贝塞尔 SVG 路径 */
function mapPathSegment(fromLv, toLv, positions) {
  const points = [];
  for (let lv = fromLv; lv <= toLv; lv += 1) {
    const p = positions.get(lv);
    if (p) points.push(p);
  }
  if (points.length < 2) return '';
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const cur = points[i];
    const dy = (cur.y - prev.y) * 0.48;
    d += ` C ${prev.x} ${prev.y + dy}, ${cur.x} ${cur.y - dy}, ${cur.x} ${cur.y}`;
  }
  return d;
}

/**
 * 瑞士制图级多层等高线高程台地（计曲线 + 首曲线 + 闭合山峰环 + 谷地等高波纹）。
 * 全部克制统一在生态同色系内，只增强地形深度与地图感，绝不与主闯关山径抢焦点。
 */
function terrainSVG(pathHeight) {
  const out = [];
  const step = 225;
  let idx = 0;

  /* 1. 左右交替 5 层嵌套山脊等高线（外计曲线加粗 + 中间多道首曲线 + 内部台地渐变） */
  for (let y = 78; y < pathHeight - 40; y += step) {
    const left = idx % 2 === 0;
    if (left) {
      out.push(
        `<path class="topo-fill f1" d="M -6 ${y - 96} C 36 ${y - 68}, 54 ${y + 28}, 30 ${y + 124} C 16 ${y + 168}, 4 ${y + 190}, -6 ${y + 206} Z"/>`,
        `<path class="topo-fill f2" d="M -6 ${y - 46} C 24 ${y - 26}, 36 ${y + 36}, 18 ${y + 104} C 8 ${y + 136}, 0 ${y + 152}, -6 ${y + 164} Z"/>`,
        `<path class="topo-contour is-index" d="M -6 ${y - 96} C 36 ${y - 68}, 54 ${y + 28}, 30 ${y + 124} C 16 ${y + 168}, 4 ${y + 190}, -6 ${y + 206}" vector-effect="non-scaling-stroke"/>`,
        `<path class="topo-contour" d="M -6 ${y - 72} C 30 ${y - 48}, 45 ${y + 32}, 24 ${y + 114} C 12 ${y + 152}, 2 ${y + 170}, -6 ${y + 184}" vector-effect="non-scaling-stroke"/>`,
        `<path class="topo-contour" d="M -6 ${y - 46} C 24 ${y - 26}, 36 ${y + 36}, 18 ${y + 104} C 8 ${y + 136}, 0 ${y + 152}, -6 ${y + 164}" vector-effect="non-scaling-stroke"/>`,
        `<path class="topo-contour is-inner" d="M -6 ${y - 18} C 16 ${y - 4}, 25 ${y + 42}, 11 ${y + 92} C 4 ${y + 116}, -1 ${y + 128}, -6 ${y + 136}" vector-effect="non-scaling-stroke"/>`,
        `<path class="topo-contour is-fine" d="M -6 ${y + 12} C 9 ${y + 22}, 14 ${y + 52}, 5 ${y + 82}" vector-effect="non-scaling-stroke"/>`
      );
    } else {
      out.push(
        `<path class="topo-fill f1" d="M 106 ${y - 96} C 64 ${y - 68}, 46 ${y + 28}, 70 ${y + 124} C 84 ${y + 168}, 96 ${y + 190}, 106 ${y + 206} Z"/>`,
        `<path class="topo-fill f2" d="M 106 ${y - 46} C 76 ${y - 26}, 64 ${y + 36}, 82 ${y + 104} C 92 ${y + 136}, 100 ${y + 152}, 106 ${y + 164} Z"/>`,
        `<path class="topo-contour is-index" d="M 106 ${y - 96} C 64 ${y - 68}, 46 ${y + 28}, 70 ${y + 124} C 84 ${y + 168}, 96 ${y + 190}, 106 ${y + 206}" vector-effect="non-scaling-stroke"/>`,
        `<path class="topo-contour" d="M 106 ${y - 72} C 70 ${y - 48}, 55 ${y + 32}, 76 ${y + 114} C 88 ${y + 152}, 98 ${y + 170}, 106 ${y + 184}" vector-effect="non-scaling-stroke"/>`,
        `<path class="topo-contour" d="M 106 ${y - 46} C 76 ${y - 26}, 64 ${y + 36}, 82 ${y + 104} C 92 ${y + 136}, 100 ${y + 152}, 106 ${y + 164}" vector-effect="non-scaling-stroke"/>`,
        `<path class="topo-contour is-inner" d="M 106 ${y - 18} C 84 ${y - 4}, 75 ${y + 42}, 89 ${y + 92} C 96 ${y + 116}, 101 ${y + 128}, 106 ${y + 136}" vector-effect="non-scaling-stroke"/>`,
        `<path class="topo-contour is-fine" d="M 106 ${y + 12} C 91 ${y + 22}, 86 ${y + 52}, 95 ${y + 82}" vector-effect="non-scaling-stroke"/>`
      );
    }

    /* 2. 闭合孤峰等高环（3 圈同心封闭山头曲线，强化专业等高线地形图识别度） */
    const px = left ? 82 : 18;
    const py = y + 36;
    out.push(
      `<path class="topo-contour is-peak" d="M ${px - 15} ${py} C ${px - 14} ${py - 28}, ${px + 13} ${py - 32}, ${px + 16} ${py - 4} C ${px + 18} ${py + 22}, ${px - 12} ${py + 28}, ${px - 15} ${py} Z" vector-effect="non-scaling-stroke"/>`,
      `<path class="topo-contour is-peak is-fine" d="M ${px - 9} ${py - 1} C ${px - 8} ${py - 17}, ${px + 8} ${py - 19}, ${px + 10} ${py - 2} C ${px + 11} ${py + 13}, ${px - 7} ${py + 17}, ${px - 9} ${py - 1} Z" vector-effect="non-scaling-stroke"/>`,
      `<path class="topo-contour is-peak is-fine" d="M ${px - 4} ${py - 1} C ${px - 3.5} ${py - 8}, ${px + 4} ${py - 9}, ${px + 4.5} ${py - 1} C ${px + 5} ${py + 6}, ${px - 3} ${py + 7.5}, ${px - 4} ${py - 1} Z" vector-effect="non-scaling-stroke"/>`
    );

    /* 3. 横贯谷地的双层柔和等高波纹（连接左右山势，让整幅画卷无空洞断层） */
    out.push(
      `<path class="topo-wave" d="M -6 ${y + 54} C 26 ${y + 14}, 74 ${y + 92}, 106 ${y + 42}" vector-effect="non-scaling-stroke"/>`,
      `<path class="topo-wave is-sub" d="M -6 ${y + 80} C 30 ${y + 42}, 70 ${y + 116}, 106 ${y + 68}" vector-effect="non-scaling-stroke"/>`
    );
    idx += 1;
  }
  return out.join('');
}

/** 地图测绘细节：罗盘玫瑰 + 比例尺 + 经纬刻度 + 海拔三角峰标 + 测绘十字准星 */
function cartoMarksHTML(pathHeight) {
  const out = [];
  /* 顶部右侧：比例尺标牌 + 罗盘玫瑰水印 */
  out.push(
    `<div class="atlas-scale" style="top:156px;right:12px" aria-hidden="true">
      <span class="asc-lbl">1:25,000</span>
      <span class="asc-bar"><i></i><i></i><i></i></span>
      <span class="asc-unit">500m</span>
    </div>`,
    `<div class="atlas-compass" style="top:198px;right:10px" aria-hidden="true">${COMPASS_ROSE_SVG}</div>`
  );
  if (pathHeight > 1100) {
    out.push(`<div class="atlas-compass is-sm" style="top:890px;left:10px" aria-hidden="true">${COMPASS_ROSE_SVG}</div>`);
  }

  /* 左侧经纬标尺 + 右侧海拔/山峰三角标（专业地形测绘图质感） */
  let alt = 180;
  let latMin = 12;
  for (let y = 240; y < pathHeight - 120; y += 260) {
    const isPeak = (alt / 180) % 2 === 0;
    out.push(
      `<span class="atlas-lat" style="top:${y}px" aria-hidden="true">31°${String(latMin).padStart(2, '0')}′N</span>`,
      `<span class="atlas-elev is-r${isPeak ? ' is-peak' : ''}" style="top:${y + 48}px" aria-hidden="true">${isPeak ? `▲ ${alt}m` : `${alt}m`}</span>`
    );
    alt += 180;
    latMin += 4;
  }

  /* 测绘网格十字配准点（+） */
  for (let y = 310; y < pathHeight - 160; y += 320) {
    const x = ((y / 320) | 0) % 2 === 0 ? 14 : 86;
    out.push(`<i class="atlas-cross" style="left:${x}%;top:${y}px" aria-hidden="true"></i>`);
  }
  return out.join('');
}

/**
 * 沿途对侧手绘生态地景插画：
 *   节点偏左 → 地景稳落右侧空白区；节点偏右 → 地景稳落左侧空白区；
 *   自动避开当前关行（留给守护精灵），确保画面饱满且绝不碰撞。
 */
function scenicPropsHTML(visibleTo, currentLevel, positions, theme) {
  const props = BIOME_PROPS[theme] || BIOME_PROPS.grass;
  const out = [];
  let propIdx = 0;
  for (let lv = 1; lv <= visibleTo; lv += 2) {
    if (lv === currentLevel) continue;
    const p = positions.get(lv);
    if (!p) continue;
    const onRight = p.x <= 50;
    const x = onRight ? 81 : 19;
    const y = p.y + (lv % 4 === 1 ? 14 : -10);
    const svg = props[propIdx % props.length];
    const scale = propIdx % 3 === 0 ? 1.06 : propIdx % 3 === 1 ? 0.94 : 1;
    out.push(`<div class="atlas-prop${onRight ? ' is-r' : ' is-l'}" style="left:${x}%;top:${y}px;--sc:${scale}" aria-hidden="true">${svg}</div>`);
    propIdx += 1;
  }
  return out.join('');
}

/** 氛围漂浮微光粒子（翠谷萤火 / 雪岭细雪 / 熔岩余烬） */
function ambientMotesHTML(pathHeight) {
  const count = Math.min(18, Math.max(8, Math.floor(pathHeight / 210)));
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const rnd = (s) => {
      const v = Math.sin((i + 1) * 19.19 + s * 73.13) * 43758.5453;
      return v - Math.floor(v);
    };
    const left = Math.round(10 + rnd(1) * 80);
    const top = Math.round(120 + (i / count) * (pathHeight - 240));
    const size = (2.5 + rnd(2) * 3).toFixed(1);
    const dur = (4.2 + rnd(3) * 3.8).toFixed(1);
    const delay = (rnd(4) * 3).toFixed(1);
    out.push(`<i class="atlas-mote" style="left:${left}%;top:${top}px;width:${size}px;height:${size}px;--dur:${dur}s;--del:${delay}s" aria-hidden="true"></i>`);
  }
  return out.join('');
}

/** 在两关之间生成 2 颗精致里程点（已走过路段自动点亮） */
function waypointDotsSVG(visibleTo, litTo, positions) {
  const dots = [];
  for (let lv = 1; lv < visibleTo; lv += 1) {
    const a = positions.get(lv);
    const b = positions.get(lv + 1);
    if (!a || !b) continue;
    const dy = (b.y - a.y) * 0.48;
    const p1y = a.y + dy;
    const p2y = b.y - dy;
    const lit = lv < litTo;
    for (const t of [0.34, 0.66]) {
      const mt = 1 - t;
      const x = mt * mt * mt * a.x + 3 * mt * mt * t * a.x + 3 * mt * t * t * b.x + t * t * t * b.x;
      const y = mt * mt * mt * a.y + 3 * mt * mt * t * p1y + 3 * mt * t * t * p2y + t * t * t * b.y;
      dots.push(`<circle class="atlas-dot${lit ? ' is-lit' : ''}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.25" />`);
    }
  }
  return dots.join('');
}

/** 出战精灵祝福语 */
function spiritQuote(stars, maxCombo, practice) {
  if (practice) return '错题复盘是最划算的提分方式，继续保持。';
  if (stars >= 3 && maxCombo >= 8) return `一气呵成 ${maxCombo} 连击！这关词已经刻进记忆里了。`;
  if (stars >= 3) return '三颗星稳稳拿下，今天的状态非常在线。';
  if (stars === 2) return '顺利通关！想冲三星的话，重刷本关可以用道具辅助。';
  if (stars === 1) return '离通关只差临门一脚，先看一眼下方错题再试一次。';
  return '生词已自动送进复习队列，熟悉一遍再来轻松过关。';
}

export function createChallengeView(opts = {}) {
  const el = h('<div class="screen"></div>');
  const root = h('<div class="challenge-page" data-mode="levelmap"></div>');
  el.appendChild(root);

  let mode = 'levelmap';
  let round = null;
  let locked = false;
  let feedbackTimer = null;
  let feedbackPaused = false;
  let speakTimer = null;
  let revealTimer = null;
  let pendingReveal = null;
  let starTimers = [];
  let scrollToCurrent = true;
  let lastResult = null;
  let activeKeyHandler = null;

  /* ------------------------------------------------------------
     生命周期与清理
     ------------------------------------------------------------ */

  function clearTimers() {
    clearTimeout(feedbackTimer);
    clearTimeout(speakTimer);
    clearTimeout(revealTimer);
    feedbackTimer = null;
    speakTimer = null;
    revealTimer = null;
    pendingReveal = null;
    feedbackPaused = false;
    starTimers.forEach((t) => clearTimeout(t));
    starTimers = [];
  }

  function detachKeys() {
    if (activeKeyHandler) {
      window.removeEventListener('keydown', activeKeyHandler);
      activeKeyHandler = null;
    }
  }

  function attachQuizKeys() {
    detachKeys();
    activeKeyHandler = (e) => {
      if (mode !== 'playing' && mode !== 'answered') return;
      /* 有浮层（退出确认/词典）打开时不抢键盘 */
      if (document.body.classList.contains('has-overlay')) return;
      const k = e.key.toLowerCase();
      if (mode === 'playing') {
        const idxMap = { '1': 0, '2': 1, '3': 2, '4': 3, a: 0, b: 1, c: 2, d: 3 };
        if (k in idxMap) {
          e.preventDefault();
          const btn = root.querySelector(`[data-opt="${idxMap[k]}"]`);
          if (btn && !btn.disabled) choose(idxMap[k]);
          return;
        }
      }
      if (k === 'r') {
        e.preventDefault();
        triggerSpeakCurrent();
        return;
      }
      if (mode === 'answered') {
        if (k === ' ' || k === 'enter') {
          e.preventDefault();
          advance();
          return;
        }
        if (k === 'p') {
          e.preventDefault();
          toggleFeedbackPause();
          return;
        }
      }
      if (k === 'escape') {
        e.preventDefault();
        confirmExitQuiz();
      }
    };
    window.addEventListener('keydown', activeKeyHandler);
  }

  function flushPendingReveal() {
    if (typeof pendingReveal !== 'function') return;
    const run = pendingReveal;
    pendingReveal = null;
    clearTimeout(revealTimer);
    revealTimer = null;
    try {
      run();
    } catch (_) {
      /* 视图已销毁时静默 */
    }
  }

  function syncSfx() {
    const settings = store.challengeSettings();
    sfx.setEnabled(settings.sound);
    sfx.setPack(store.getState().challengeState.equipped.sfx);
  }

  function syncChrome(on) {
    document.body.classList.toggle('is-quiz', on === true);
  }

  /* ------------------------------------------------------------
     1. levelmap：等高线地形探险图（Full-Bleed Topographic Atlas）
     ------------------------------------------------------------ */

  function renderLevelMap() {
    const prevScroll = root.querySelector('[data-map-scroll]')?.scrollTop || 0;
    mode = 'levelmap';
    round = null;
    locked = false;
    clearTimers();
    detachKeys();
    syncChrome(false);

    const cs = store.getState().challengeState;
    const modeId = store.challengeMode();
    const mInfo = modeOf(modeId);
    const levels = store.challengeLevels(modeId);
    const vineSkin = VINES.find((v) => v.id === (cs.equipped && cs.equipped.vine)) || VINES[0];
    const vineColor = (vineSkin.colors && vineSkin.colors.bead) || 'var(--accent)';
    const summary = store.challengeSummary(modeId);
    const current = currentLevelOf(levels, modeId);
    const sound = store.challengeSettings().sound;
    const wrongN = store.wrongCount();
    const treeSt = store.treeStatus();

    const regions = regionsOf(modeId);
    const unlockedRegions = unlockedRegionCount(levels, modeId);
    const visibleTo = regions[unlockedRegions - 1].to;
    const nextRegion = regions[unlockedRegions] || null;
    const nextHave = nextRegion ? starsBefore(nextRegion, levels, modeId) : 0;
    const nextLeft = nextRegion ? Math.max(0, nextRegion.need - nextHave) : 0;

    const { positions, markers, bannerTop, pathHeight } = buildLayout(visibleTo, regions);

    /* 已点亮轨迹终点 = 当前关（确保走过的整条山径全部亮起） */
    const litTo = Math.min(visibleTo, Math.max(1, current));
    const fullPathD = mapPathSegment(1, visibleTo, positions);
    const litPathD = litTo >= 2 ? mapPathSegment(1, litTo, positions) : '';

    const walkId = cs.equippedSpirit || 'sprout';
    const walkSpirit = spiritById(walkId);
    const walkArt = (walkSpirit && walkSpirit.art) || spiritArt('sprout');
    const walkName = (walkSpirit && walkSpirit.name) || '词芽';

    const pctStars = summary.maxStars ? Math.round((summary.total / summary.maxStars) * 100) : 0;

    /* 雕刻卷轴风章节地标卡（带环形星数仪表 + 罗马章号 + 生态浮岛） */
    const chapterCrestsHTML = markers
      .map(({ region, y }) => {
        let regStars = 0;
        let regPassed = 0;
        const regCount = region.to - region.from + 1;
        for (let lv = region.from; lv <= region.to; lv += 1) {
          const st = levelStars(levels, lv);
          regStars += st;
          if (isPassed(st)) regPassed += 1;
        }
        const regPct = region.stars ? Math.round((regStars / region.stars) * 100) : 0;
        const roman = ROMAN[(region.id - 1) % ROMAN.length] || String(region.id);
        const showIsland = region.id === 1;
        return `<div class="atlas-crest" style="top:${y}px">
          <i class="ac-corner tl" aria-hidden="true"></i>
          <i class="ac-corner tr" aria-hidden="true"></i>
          <i class="ac-corner bl" aria-hidden="true"></i>
          <i class="ac-corner br" aria-hidden="true"></i>
          ${showIsland
            ? `<div class="ac-island" aria-hidden="true"><img src="${esc(mInfo.island || './assets/art/map/island-grass.webp')}" alt="" width="56" height="56" decoding="async" draggable="false" /></div>`
            : `<div class="ac-num">${roman}</div>`}
          <div class="ac-body">
            <span class="ac-roman">CHAPTER ${roman} · 第 ${region.from}–${region.to} 关</span>
            <b class="ac-name">${esc(region.name)}</b>
            <span class="ac-sub">已通 ${regPassed} / ${regCount} 关 · ${regStars} / ${region.stars} ★</span>
          </div>
          <div class="ac-ring" aria-hidden="true">
            <svg viewBox="0 0 44 44">
              <circle cx="22" cy="22" r="17" fill="none" stroke="var(--line-strong)" stroke-width="3.2"/>
              <circle cx="22" cy="22" r="17" fill="none" stroke="var(--accent)" stroke-width="3.2"
                stroke-linecap="${regPct > 0 ? 'round' : 'butt'}" pathLength="100"
                stroke-dasharray="${regPct} ${100 - regPct}" transform="rotate(-90 22 22)"/>
            </svg>
            <span>${regPct}%</span>
          </div>
        </div>`;
      })
      .join('');

    /* 珠宝工艺微雕石章节点（弧形三星冠 + 旋转罗盘环 + 本关代表词铭牌 + 守护精灵） */
    const nodes = [];
    for (let level = 1; level <= visibleTo; level += 1) {
      const pos = positions.get(level);
      const stars = levelStars(levels, level);
      const playable = canPlay(level, levels, modeId);
      const isCurrent = level === current && playable;
      const passed = isPassed(stars);
      const isMilestone = level % 5 === 0;
      const companionSide = pos.x <= 50 ? 'right' : 'left';
      const anchorWord = playable ? levelAnchorWordOf(modeId, level) : '';
      const label = playable
        ? `第 ${level} 关，${stars ? `历史 ${stars} 星` : '未挑战'}${anchorWord ? `，代表词 ${anchorWord}` : ''}`
        : `第 ${level} 关，未解锁`;

      const classes = [
        'atlas-node',
        playable ? 'is-open' : 'is-locked',
        passed ? 'is-passed' : '',
        isCurrent ? 'is-current' : '',
        stars >= 3 ? 'is-perfect' : '',
        isMilestone ? 'is-milestone' : ''
      ].filter(Boolean).join(' ');

      nodes.push(`<div class="atlas-node-wrap${isCurrent ? ' is-hero' : ''}" style="left:${pos.x}%;top:${pos.y}px">
        ${isCurrent ? `<span class="atlas-go-tip" aria-hidden="true">出发 · 第 ${level} 关</span>` : ''}
        ${isCurrent ? `<button class="atlas-companion is-${companionSide}" data-open-gacha aria-label="切换出战精灵 ${esc(walkName)}">
          <span class="acom-bubble" aria-hidden="true">20 词就绪</span>
          <span class="acom-art">${walkArt}</span>
        </button>` : ''}
        <button class="${classes}" data-level="${level}" aria-label="${esc(label)}">
          ${isCurrent ? '<span class="an-orbit" aria-hidden="true"></span><span class="an-pulse" aria-hidden="true"></span>' : ''}
          ${stars ? arcStarsHTML(stars) : ''}
          <span class="an-disc">
            <i class="an-filigree" aria-hidden="true"></i>
            <i class="an-glint" aria-hidden="true"></i>
            ${isMilestone && playable && !isCurrent ? `<span class="an-crown" aria-hidden="true">${iconFilled('star', 10)}</span>` : ''}
            <span class="an-num">${level}</span>
            ${playable ? '' : `<span class="an-lock">${icon('lock', 10)}</span>`}
          </span>
          ${anchorWord
            ? `<span class="an-word${isCurrent ? ' is-now' : ''}">${esc(anchorWord)}</span>`
            : isMilestone ? '<span class="an-mile-lbl">里程碑</span>' : ''}
        </button>
      </div>`);
    }

    root.dataset.mode = 'levelmap';
    root.dataset.biome = mInfo.theme || 'grass';
    const biomeTheme = mInfo.theme || 'grass';

    root.innerHTML = `
      <div class="challenge-map atlas-shell" data-biome="${esc(biomeTheme)}">
        <header class="atlas-hud">
          <div class="hud-row">
            <div class="hud-modes" role="tablist" aria-label="闯关模式">
              ${MODES.map((m) => {
                const active = m.id === modeId;
                return `<button class="hud-mode${active ? ' on' : ''}" role="tab" aria-selected="${active}" data-mode-id="${m.id}">${esc(m.short || m.name)}</button>`;
              }).join('')}
            </div>
            <div class="hud-actions">
              <button class="ch-coin-pill" data-open-shop aria-label="星币 ${summary.coins}，打开商店">
                <span class="coin-star" aria-hidden="true">✦</span>
                <b>${summary.coins}</b>
              </button>
              ${themeButtonHTML('plain', 16)}
              <button class="icon-btn plain" data-open-sound aria-pressed="${sound}" aria-label="${sound ? '关闭音效' : '开启音效'}">
                ${sound ? icon('volume', 17) : icon('volumeX', 17)}
              </button>
              ${searchButtonHTML()}
            </div>
          </div>
          <div class="hud-meta">
            <span class="hud-biome-pill">${esc(mInfo.biome || mInfo.name)}</span>
            <div class="hud-prog">
              <div class="hud-prog-track"><i style="width:${pctStars}%"></i></div>
              <span><b>${summary.total}</b>/${summary.maxStars} ★</span>
            </div>
            <button class="hud-spirit" data-open-gacha aria-label="当前出战 ${esc(walkName)}">
              <span class="hs-art">${walkArt}</span>
              <span>${esc(walkName)}</span>
            </button>
          </div>
        </header>

        <div class="map-scroll atlas-scroll" data-map-scroll>
          <div class="atlas-canvas" style="height:${pathHeight}px;--vine:${vineColor}">
            <div class="atlas-grid" aria-hidden="true"></div>
            <svg class="atlas-svg" viewBox="0 0 100 ${pathHeight}" preserveAspectRatio="none" aria-hidden="true">
              ${terrainSVG(pathHeight)}
              ${fullPathD ? `<path class="atlas-track-trench" d="${fullPathD}" vector-effect="non-scaling-stroke" />` : ''}
              ${fullPathD ? `<path class="atlas-track-bg" d="${fullPathD}" vector-effect="non-scaling-stroke" />` : ''}
              ${fullPathD ? `<path class="atlas-track-dash" d="${fullPathD}" vector-effect="non-scaling-stroke" />` : ''}
              ${litPathD ? `<path class="atlas-track-glow" d="${litPathD}" vector-effect="non-scaling-stroke" />` : ''}
              ${litPathD ? `<path class="atlas-track-lit" d="${litPathD}" vector-effect="non-scaling-stroke" />` : ''}
              ${litPathD ? `<path class="atlas-track-flow" d="${litPathD}" vector-effect="non-scaling-stroke" />` : ''}
              ${waypointDotsSVG(visibleTo, litTo, positions)}
            </svg>
            ${cartoMarksHTML(pathHeight)}
            ${scenicPropsHTML(visibleTo, current, positions, biomeTheme)}
            ${ambientMotesHTML(pathHeight)}
            ${chapterCrestsHTML}
            ${nodes.join('')}
            ${
              nextRegion
                ? `<div class="region-banner" style="top:${bannerTop}px" role="status" aria-label="${esc(nextRegion.name)}未解锁">
                    <span class="rb-lock">${icon('lock', 14)}</span>
                    <div class="rb-body">
                      <b>第 ${nextRegion.id} 章 · ${esc(nextRegion.name)}</b>
                      <span>${nextLeft > 0 ? `还差 ${nextLeft} ★ 解锁下一章` : '星数已达标'}</span>
                    </div>
                  </div>`
                : `<div class="region-banner is-end" style="top:${bannerTop}px">
                    <span class="rb-lock">${icon('award', 15)}</span>
                    <div class="rb-body">
                      <b>已抵本模式山巅</b>
                      <span>重刷旧关冲满 3 星，或切换下一词库</span>
                    </div>
                  </div>`
            }
          </div>
        </div>

        <button class="map-locate-btn" data-locate aria-label="回到当前关" hidden>
          ${icon('compass', 18)}
        </button>

        <nav class="atlas-dock" aria-label="闯关工具与开战">
          <div class="ad-tools">
            <button class="ad-ico-btn" data-open-wrong aria-label="错题本">
              ${icon('target', 18)}
              <span>错题</span>
              ${wrongN ? `<em class="ad-badge">${wrongN > 99 ? '99+' : wrongN}</em>` : ''}
            </button>
            <button class="ad-ico-btn" data-open-gacha aria-label="精灵图鉴">
              ${icon('sparkles', 18)}
              <span>精灵</span>
            </button>
            <button class="ad-ico-btn" data-open-tree aria-label="记忆树">
              ${icon('tree', 18)}
              <span>记忆树</span>
              ${treeSt.canHarvest ? '<i class="ad-dot" aria-label="可摘果"></i>' : ''}
            </button>
            <button class="ad-ico-btn" data-open-shop aria-label="商店与翻牌">
              ${icon('store', 18)}
              <span>商店</span>
            </button>
          </div>
          <button class="ad-play-btn" data-quick-play>
            ${icon('play', 14)}
            <span>第 ${current} 关</span>
          </button>
        </nav>
      </div>`;

    bindLevelMap(current);
    bindSearchButton(root);

    const scroll = root.querySelector('[data-map-scroll]');
    const curNode = root.querySelector('.atlas-node.is-current');
    if (scroll) {
      if (scrollToCurrent && curNode) {
        requestAnimationFrame(() => {
          const live = root.querySelector('[data-map-scroll]');
          const wrap = root.querySelector('.atlas-node.is-current')?.closest('.atlas-node-wrap');
          if (!live || !wrap || !live.isConnected) return;
          const top = wrap.offsetTop - live.clientHeight * 0.44;
          live.scrollTop = Math.max(0, top);
        });
      } else if (prevScroll > 0) {
        scroll.scrollTop = prevScroll;
      }
    }
    scrollToCurrent = false;
  }

  /** 点击地图节点弹出「关卡简报抽屉」：核心词预览 + 历史成绩 + 开始挑战 */
  function openLevelBrief(level) {
    const modeId = store.challengeMode();
    const mInfo = modeOf(modeId);
    const levels = store.challengeLevels(modeId);
    const rec = levels[String(level)] || null;
    const stars = levelStars(levels, level);
    const passed = isPassed(stars);
    const reg = regionOf(level, modeId);
    const preview = levelPreviewOf(modeId, level, 6);
    const cs = store.getState().challengeState;
    const spirit = spiritById(cs.equippedSpirit);

    const body = h(`<div class="lvl-brief">
      <div class="lb-top">
        <div class="lb-meta">
          <span class="ui-badge accent">${esc(reg.name)}</span>
          <span class="ui-badge outline">${preview.total} 题 · 三题型混排</span>
        </div>
        <div class="lb-stars">${starRow(stars, 18)}</div>
      </div>

      <div class="lb-stats">
        <div><b>${rec ? `${Math.round((rec.bestAccuracy || 0) * 100)}%` : '—'}</b><span>最高正确率</span></div>
        <i></i>
        <div><b>${rec ? `${rec.attempts} 次` : '未挑战'}</b><span>挑战次数</span></div>
        <i></i>
        <div><b>${passed ? '道具可用' : '首通挑战'}</b><span>${passed ? '重刷冲三星' : '2 ★ 解锁下关'}</span></div>
      </div>

      ${preview.words.length ? `
        <div class="lb-sec-head"><span>本关词条预览</span><em>点词听发音</em></div>
        <div class="lb-words">
          ${preview.words.map((w) => {
            const zh = (w.defs && w.defs[0] && w.defs[0][1]) || '';
            return `<button class="lb-word" data-say-word="${esc(w.w)}">
              <b>${esc(w.w)}</b>
              <span>${esc(zh.split(/[；;]/)[0])}</span>
              <i>${icon('volume', 13)}</i>
            </button>`;
          }).join('')}
        </div>` : ''}

      ${spirit ? `
        <div class="lb-spirit">
          <span class="lb-spirit-art">${spirit.art}</span>
          <span>出战 <b>${esc(spirit.name)}</b> · ${esc(spirit.desc)}</span>
        </div>` : ''}

      <button class="btn primary block lb-go" data-go-level>
        ${icon('play', 15)} ${passed ? `重刷第 ${level} 关` : `开始第 ${level} 关`}
      </button>
    </div>`);

    const sheet = openSheet({
      title: `第 ${level} 关 · ${mInfo.short || mInfo.name}`,
      content: body
    });

    body.querySelectorAll('[data-say-word]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sfx.unlock();
        speak(btn.dataset.sayWord, { accent: store.getState().settings.accent, rate: speakRate() });
      });
    });

    body.querySelector('[data-go-level]')?.addEventListener('click', () => {
      sheet.close();
      startLevel(level);
    });
  }

  function bindLevelMap(currentLevel) {
    root.querySelectorAll('[data-level]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const level = Number(btn.dataset.level);
        const modeId = store.challengeMode();
        const levels = store.challengeLevels(modeId);
        if (!canPlay(level, levels, modeId)) {
          toast(lockReasonOf(level, levels, modeId));
          return;
        }
        openLevelBrief(level);
      });
    });

    root.querySelector('[data-quick-play]')?.addEventListener('click', () => {
      const modeId = store.challengeMode();
      const levels = store.challengeLevels(modeId);
      if (!canPlay(currentLevel, levels, modeId)) {
        toast(lockReasonOf(currentLevel, levels, modeId));
        return;
      }
      startLevel(currentLevel);
    });

    root.querySelectorAll('[data-mode-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.modeId;
        if (!next || next === store.challengeMode()) return;
        store.setChallengeMode(next);
        scrollToCurrent = true;
        renderLevelMap();
        toast(`已切换「${modeOf(next).name}」`);
      });
    });

    root.querySelector('[data-open-wrong]')?.addEventListener('click', renderWrongBook);
    root.querySelector('[data-open-sound]')?.addEventListener('click', () => {
      const next = !store.challengeSettings().sound;
      store.setChallengeSetting('sound', next);
      syncSfx();
      if (next) sfx.playCorrect();
      toast(next ? '闯关音效已开启' : '闯关音效已关闭');
      renderLevelMap();
    });
    root.querySelectorAll('[data-open-gacha]').forEach((b) => b.addEventListener('click', openGacha));
    root.querySelectorAll('[data-open-tree]').forEach((b) => b.addEventListener('click', openTree));
    root.querySelectorAll('[data-open-shop]').forEach((b) => b.addEventListener('click', openShop));

    /* 滚离当前关时显示「回到当前关」悬浮定位按钮 */
    const scroller = root.querySelector('[data-map-scroll]');
    const locateBtn = root.querySelector('[data-locate]');
    if (scroller && locateBtn) {
      const checkLocate = () => {
        const cur = root.querySelector('.atlas-node.is-current');
        if (!cur) return;
        const sr = scroller.getBoundingClientRect();
        const nr = cur.getBoundingClientRect();
        const outOfView = nr.bottom < sr.top + 30 || nr.top > sr.bottom - 70;
        locateBtn.hidden = !outOfView;
      };
      scroller.addEventListener('scroll', checkLocate, { passive: true });
      locateBtn.addEventListener('click', () => {
        const wrap = root.querySelector('.atlas-node.is-current')?.closest('.atlas-node-wrap');
        if (!wrap) return;
        scroller.scrollTo({ top: Math.max(0, wrap.offsetTop - scroller.clientHeight * 0.44), behavior: 'smooth' });
      });
    }
  }

  /* ------------------------------------------------------------
     2. playing / answered：沉浸式节奏答题
     ------------------------------------------------------------ */

  function startLevel(level, { wrongOnly = false } = {}) {
    const settings = store.challengeSettings();
    const modeId = store.challengeMode();
    const levels = store.challengeLevels(modeId);
    const bookId = modeOf(modeId).bookId;
    const built = buildRound({ bookId, level, qCount: settings.qCount, wrongOnly });

    if (!built.questions.length) {
      toast(wrongOnly ? '错题本是空的，先去闯几关吧' : '这本词书可出题的词不够');
      return;
    }

    round = {
      level,
      bookId,
      modeId,
      qCount: built.qCount,
      questions: built.questions,
      outcomes: new Array(built.qCount).fill(null), // null | 'good' | 'bad'
      index: 0,
      correct: 0,
      wrongIds: [],
      combo: 0,
      maxCombo: 0,
      toolUses: { fifty: 0, initial: 0, reroll: 0 },
      hintCount: 0,
      toolsEnabled: isPassed(levelStars(levels, level)),
      wrongOnly,
      short: built.short
    };
    mode = 'playing';
    locked = false;
    clearTimers();
    sfx.unlock();
    syncSfx();
    attachQuizKeys();
    renderPlaying();
    if (built.short) toast(`本关共 ${built.qCount} 题`);
  }

  function currentQuestion() {
    return round ? round.questions[round.index] : null;
  }

  function triggerSpeakCurrent() {
    const word = currentQuestion()?.word;
    if (!word) return;
    sfx.unlock();
    const audioBtn = root.querySelector('.cplay-audio');
    if (audioBtn) {
      audioBtn.classList.remove('is-ringing');
      void audioBtn.offsetWidth;
      audioBtn.classList.add('is-ringing');
    }
    speak(word.w, { accent: store.getState().settings.accent, rate: speakRate() });
  }

  function confirmExitQuiz() {
    confirmSheet({
      title: '退出本关？',
      text: '本关进度不保存；已答错的词已经自动进入复习队列。',
      confirmText: '退出',
      danger: true
    }).then((ok) => {
      if (!ok) return;
      clearTimers();
      detachKeys();
      stopSpeaking();
      renderLevelMap();
    });
  }

  function segmentsHTML() {
    if (!round) return '';
    return `<div class="cplay-segs" role="progressbar" aria-valuemin="0" aria-valuemax="${round.qCount}" aria-valuenow="${round.index + 1}">
      ${round.outcomes.map((o, i) => {
        const cls = o === 'good' ? 'is-good' : o === 'bad' ? 'is-bad' : i === round.index ? 'is-now' : '';
        return `<i class="${cls}"></i>`;
      }).join('')}
    </div>`;
  }

  function toolRowHTML() {
    if (!round || !round.toolsEnabled) {
      return `<div class="cq-tools is-off" data-slot="tools"><span>${icon('info', 13)} 首通不可用道具 · 重刷本关解锁</span></div>`;
    }
    return `<div class="cq-tools" data-slot="tools">
      ${TOOLS.map((tool) => {
        const used = round.toolUses[tool.id] || 0;
        const price = store.toolPrice(tool.id);
        const left = Math.max(0, tool.limit - used);
        return `<button class="cq-tool" data-tool="${tool.id}" ${left <= 0 ? 'disabled' : ''}>
          <span>${esc(tool.name)}</span>
          <i>${price} ✦ · 剩 ${left}</i>
        </button>`;
      }).join('')}
    </div>`;
  }

  function comboBadgeHTML(combo = round ? round.combo : 0) {
    const n = Math.max(0, Math.round(Number(combo) || 0));
    if (n < COMBO_MIN) return '';
    const heat = n >= 10 ? ' is-max' : n >= 5 ? ' is-hot' : '';
    return `<span class="ccombo${heat}">${icon(n >= 5 ? 'zap' : 'flame', 13)}连击 ×${n}</span>`;
  }

  function renderCombo() {
    const host = root.querySelector('[data-combo]');
    if (host) host.innerHTML = comboBadgeHTML();
  }

  function stemHTML(q) {
    const dir = q.direction || 'en2zh';
    const meta = TYPE_META[dir] || TYPE_META.en2zh;
    const ph = q.prompt && q.prompt.ph ? `<span class="cplay-ph">${esc(q.prompt.ph)}</span>` : '';

    if (dir === 'audio') {
      return `<div class="cplay-stem is-audio">
        <span class="cplay-type">${esc(meta.label)}</span>
        <div class="cplay-word">
          <button class="cplay-audio" data-speak aria-label="再听一次">
            <span class="audio-wave w1" aria-hidden="true"></span>
            <span class="audio-wave w2" aria-hidden="true"></span>
            ${icon('volume', 32)}
          </button>
          ${ph ? `<div class="cplay-word-meta">${ph}</div>` : ''}
        </div>
      </div>`;
    }

    if (dir === 'zh2en') {
      return `<div class="cplay-stem is-zh">
        <span class="cplay-type">${esc(meta.label)}</span>
        <div class="cplay-word">
          <b class="cplay-zh">${esc(q.prompt ? q.prompt.text : q.answer)}</b>
        </div>
      </div>`;
    }

    const wordText = q.prompt ? q.prompt.text : (q.word && q.word.w) || '';
    return `<div class="cplay-stem">
      <span class="cplay-type">${esc(meta.label)}</span>
      <div class="cplay-word">
        <b class="cplay-word-text"${sylToggleAttrs(wordText)}>${esc(wordText)}</b>
        <div class="cplay-word-meta">
          ${ph}
          <button class="cplay-speak-pill" data-speak aria-label="朗读单词">${icon('volume', 13)} 朗读</button>
        </div>
      </div>
    </div>`;
  }

  function renderPlaying() {
    const q = currentQuestion();
    if (!q) {
      finishRound();
      return;
    }
    mode = 'playing';
    locked = false;
    feedbackPaused = false;
    pendingReveal = null;
    root.dataset.mode = 'playing';
    const total = round.qCount;
    const fav = store.isFav(q.wordId);

    root.innerHTML = `
      <div class="cplay">
        <header class="cplay-head">
          <button class="icon-btn plain" data-exit aria-label="退出本关">${icon('close', 18)}</button>
          <div class="cplay-head-mid">
            ${segmentsHTML()}
            <div class="cplay-subbar">
              <span class="cplay-lvl-tag">${round.wrongOnly ? '错题特训' : `第 ${round.level} 关`}</span>
              <span class="cplay-count">${esc(progressText(round.index, total))}</span>
            </div>
          </div>
          <button class="icon-btn plain cplay-fav${fav ? ' is-on' : ''}" data-quiz-fav aria-label="${fav ? '取消收藏' : '收藏当前词'}">
            ${fav ? iconFilled('star', 18) : icon('star', 18)}
          </button>
        </header>

        <div class="cplay-body">
          ${stemHTML(q)}
          <div class="cplay-combo" data-combo>${comboBadgeHTML()}</div>
          <div class="cplay-hint" data-hint hidden></div>
          <div class="cplay-options${q.direction === 'zh2en' ? ' is-en' : ''}" data-options>
            ${q.options.map((opt, i) => {
              const sub = revealTextOf(opt, q.direction);
              return `<button class="cq-opt" data-opt="${i}">
                <span class="cq-key">${KEYS[i] || i + 1}</span>
                <span class="cq-body">
                  <span class="cq-txt">${esc(opt.text)}</span>
                  <span class="cq-sub"${sub ? '' : ' aria-hidden="true"'}>${esc(sub)}</span>
                </span>
                <span class="cq-mark" aria-hidden="true"></span>
              </button>`;
            }).join('')}
          </div>
          <div class="cplay-feedback" data-feedback aria-live="polite"></div>
        </div>

        <footer class="cplay-foot">
          <div class="cplay-slot">
            ${toolRowHTML()}
            <div class="cplay-next-row" data-next-row hidden>
              <button class="cplay-hold-btn" data-hold aria-label="停住细看" title="停住细看（P）">
                ${icon('pause', 15)}
              </button>
              <button class="btn primary cplay-next-btn" data-next>
                <i class="cplay-next-bar" data-next-bar aria-hidden="true"></i>
                <span data-next-label>下一题</span>
              </button>
            </div>
          </div>
        </footer>
      </div>`;

    bindSyllableToggle(root);

    root.querySelector('[data-exit]')?.addEventListener('click', confirmExitQuiz);
    root.querySelector('[data-speak]')?.addEventListener('click', triggerSpeakCurrent);
    root.querySelector('[data-quiz-fav]')?.addEventListener('click', (e) => {
      const btn = e.currentTarget;
      const on = store.toggleFav(q.wordId);
      btn.classList.toggle('is-on', on);
      btn.innerHTML = on ? iconFilled('star', 18) : icon('star', 18);
      toast(on ? '已收藏该词' : '已取消收藏');
    });
    root.querySelectorAll('[data-opt]').forEach((btn) => {
      btn.addEventListener('click', () => choose(Number(btn.dataset.opt)));
    });
    root.querySelectorAll('[data-tool]').forEach((btn) => {
      btn.addEventListener('click', () => useTool(btn.dataset.tool));
    });
    root.querySelector('[data-next]')?.addEventListener('click', () => advance());
    root.querySelector('[data-hold]')?.addEventListener('click', toggleFeedbackPause);

    syncChrome(true);
    autoSpeak();
  }

  function speakRate() {
    const perk = store.equippedPerk();
    const base = Number(store.getState().settings.ttsRate) || 0.9;
    return perk.type === 'slowSpeak' ? Math.max(0.6, base * 0.85) : base;
  }

  function autoSpeak() {
    clearTimeout(speakTimer);
    if (store.getState().settings.autoSpeak === false) return;
    speakTimer = setTimeout(() => {
      if (mode !== 'playing') return;
      const q = currentQuestion();
      if (!q) return;
      if (q.prompt && q.prompt.direction === 'zh2en') return;
      triggerSpeakCurrent();
    }, 120);
  }

  function toggleFeedbackPause() {
    if (mode !== 'answered') return;
    const holdBtn = root.querySelector('[data-hold]');
    const bar = root.querySelector('[data-next-bar]');
    if (!feedbackPaused) {
      feedbackPaused = true;
      clearTimeout(feedbackTimer);
      feedbackTimer = null;
      if (holdBtn) {
        holdBtn.classList.add('is-on');
        holdBtn.innerHTML = icon('play', 15);
        holdBtn.setAttribute('aria-label', '继续自动跳转');
      }
      if (bar) bar.style.animationPlayState = 'paused';
      toast('已停住，点「下一题」继续');
    } else {
      advance();
    }
  }

  function scheduleReveal(q) {
    clearTimeout(revealTimer);
    const at = round ? round.index : -1;
    const run = () => {
      pendingReveal = null;
      revealTimer = null;
      if (!round || round.index !== at || currentQuestion() !== q) return;
      const node = root.querySelector(`[data-opt="${q.answerIndex}"]`);
      if (node) {
        node.classList.remove('is-faded');
        node.classList.add('is-correct');
        node.querySelector('.cq-mark')?.insertAdjacentHTML('beforeend', icon('check', 16));
      }
      const fb = root.querySelector('[data-feedback]');
      if (fb && mode === 'answered') {
        fb.innerHTML = `<span class="is-bad">${icon('close', 14)} 正确：${esc(q.options[q.answerIndex].text)}</span>
          <button class="fb-detail-link" data-fb-detail>看详解</button>`;
        fb.querySelector('[data-fb-detail]')?.addEventListener('click', () => {
          if (!feedbackPaused) toggleFeedbackPause();
          openWordDetail(q.word);
        });
      }
    };
    pendingReveal = run;
    revealTimer = setTimeout(run, REVEAL_MS);
  }

  function choose(index) {
    if (locked || mode !== 'playing' || !round) return;
    const q = currentQuestion();
    if (!q) return;
    locked = true;
    mode = 'answered';

    const correct = index === q.answerIndex;
    round.outcomes[round.index] = correct ? 'good' : 'bad';

    /* 实时点亮顶部对应战况格 */
    const segs = root.querySelectorAll('.cplay-segs i');
    if (segs[round.index]) {
      segs[round.index].classList.remove('is-now');
      segs[round.index].classList.add(correct ? 'is-good' : 'is-bad');
    }

    const optionNodes = root.querySelectorAll('[data-opt]');
    optionNodes.forEach((node, i) => {
      node.disabled = true;
      node.classList.add('is-locked');
      if (i === index) {
        node.classList.add(correct ? 'is-correct' : 'is-wrong');
        node.querySelector('.cq-mark')?.insertAdjacentHTML('beforeend', icon(correct ? 'check' : 'close', 16));
        if (!reduceMotion()) node.classList.add(correct ? 'is-pop' : 'is-shake');
      } else {
        node.classList.add('is-faded');
      }
    });

    root.querySelector('[data-options]')?.classList.add('is-revealed');

    const feedback = root.querySelector('[data-feedback]');

    if (correct) {
      round.correct += 1;
      round.combo += 1;
      round.maxCombo = Math.max(round.maxCombo, round.combo);
      sfx.playCorrect(comboTier(round.combo));
      haptic(10);
      renderCombo();
      if (feedback) {
        feedback.innerHTML = round.combo >= COMBO_MIN
          ? `<span class="is-good">${icon('check', 14)} 正确 · 连击 ×${round.combo}</span>`
          : `<span class="is-good">${icon('check', 14)} 正确</span>`;
      }
    } else {
      round.combo = 0;
      round.wrongIds.push(q.wordId);
      store.markChallengeWrong(q.wordId);
      sfx.playWrong();
      haptic([12, 40, 12]);
      renderCombo();
      if (feedback) feedback.innerHTML = `<span class="is-bad">${icon('close', 14)} 答错了</span>`;
      scheduleReveal(q);
    }

    const isLast = round.index + 1 >= round.qCount;
    const dwell = feedbackMsFor(q.direction, correct);
    const delay = (correct ? dwell : REVEAL_MS + dwell) + (isLast ? 500 : 0);

    const nextRow = root.querySelector('[data-next-row]');
    const nextLbl = root.querySelector('[data-next-label]');
    const nextBar = root.querySelector('[data-next-bar]');
    if (nextRow) nextRow.hidden = false;
    if (nextLbl) nextLbl.textContent = isLast ? '查看战报' : '下一题';
    if (nextBar && !reduceMotion()) {
      nextBar.style.setProperty('--dur', `${delay}ms`);
      nextBar.classList.add('is-running');
    }
    root.querySelector('.cplay-slot')?.classList.add('is-answered');

    clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => {
      feedbackTimer = null;
      if (mode === 'answered' && !feedbackPaused) advance();
    }, delay);
  }

  function advance() {
    if (!round) return;
    flushPendingReveal();
    clearTimeout(feedbackTimer);
    feedbackTimer = null;
    if (round.index + 1 >= round.qCount) {
      finishRound();
      return;
    }
    round.index += 1;
    renderPlaying();
  }

  /* ------------------------------------------------------------
     道具
     ------------------------------------------------------------ */

  function useTool(id) {
    if (!round || !round.toolsEnabled || mode !== 'playing' || locked) return;
    const tool = TOOLS.find((t) => t.id === id);
    if (!tool) return;
    const used = round.toolUses[id] || 0;
    if (used >= tool.limit) {
      toast(`本关「${tool.name}」已用完`);
      return;
    }
    const price = store.toolPrice(id);
    if (!store.spendCoins(price)) {
      toast(`星币不足（需要 ${price} ✦）`);
      return;
    }
    round.toolUses[id] = used + 1;
    round.hintCount += 1;

    if (id === 'fifty') applyFifty();
    else if (id === 'initial') applyInitial();
    else if (id === 'reroll') applyReroll();
    renderToolRow();
  }

  function renderToolRow() {
    const foot = root.querySelector('.cplay-foot');
    if (!foot) return;
    const first = foot.querySelector('[data-slot="tools"]');
    if (first) {
      const wrap = h(toolRowHTML());
      first.replaceWith(wrap);
      wrap.querySelectorAll('[data-tool]').forEach((btn) => {
        btn.addEventListener('click', () => useTool(btn.dataset.tool));
      });
    }
  }

  function applyFifty() {
    const q = currentQuestion();
    if (!q) return;
    const wrongIdx = q.options.map((o, i) => (o.correct ? -1 : i)).filter((i) => i >= 0);
    const remove = wrongIdx.slice(0, Math.max(0, wrongIdx.length - 1));
    const nodes = root.querySelectorAll('[data-opt]');
    remove.forEach((i) => {
      const node = nodes[i];
      if (!node) return;
      node.disabled = true;
      node.classList.add('is-removed');
    });
    toast('已排除两个错误选项');
  }

  function applyInitial() {
    const q = currentQuestion();
    if (!q) return;
    const first = String(q.word.w || '').trim().slice(0, 1).toUpperCase();
    const hint = root.querySelector('[data-hint]');
    if (!hint) return;
    hint.hidden = false;
    hint.innerHTML = `${icon('bulb', 14)} 首字母 <b>${esc(first)}</b> · 共 ${q.word.w.length} 个字母`;
  }

  function applyReroll() {
    const q = currentQuestion();
    if (!q) return;
    const usedIds = new Set(round.questions.map((x) => x.wordId));
    const bookWords = store.bookWords(round.bookId);
    const candidate = bookWords.find((w) => !usedIds.has(w.id) && w.defs && w.defs[0] && !w.sent);
    if (!candidate) {
      toast('没有可换的题目了');
      return;
    }
    const next = buildQuestion(candidate, bookWords, {
      extraPool: bookWords,
      direction: q.direction || 'en2zh'
    });
    if (!next) {
      toast('换题失败，请重试');
      return;
    }
    round.questions[round.index] = next;
    renderPlaying();
    toast('已换一题');
  }

  /* ------------------------------------------------------------
     3. result：荣誉结算页
     ------------------------------------------------------------ */

  function finishRound() {
    if (!round) {
      renderLevelMap();
      return;
    }
    flushPendingReveal();
    clearTimers();
    detachKeys();
    stopSpeaking();

    if (round.wrongOnly) {
      const accuracy = round.correct / Math.max(1, round.qCount);
      const stars = starsOf(accuracy);
      lastResult = {
        stars,
        passed: isPassed(stars),
        isNewRecord: false,
        accuracy,
        coinsEarned: 0,
        bestStars: stars,
        practice: true,
        milestones: [],
        round: { ...round }
      };
    } else {
      const modeId = round.modeId || store.challengeMode();
      const levels = store.challengeLevels(modeId);
      const prevStars = levelStars(levels, round.level);
      const hadThree = Object.keys(levels || {}).some(
        (k) => Number(levels[k] && levels[k].stars) === 3
      );
      const res = store.finishLevel(modeId, {
        level: round.level,
        bookId: round.bookId,
        qCount: round.qCount,
        correct: round.correct
      });
      lastResult = {
        ...res,
        practice: false,
        milestones: milestonesOf({
          level: round.level,
          passed: res.passed,
          stars: res.stars,
          prevStars,
          hadThree,
          modeId
        }),
        round: { ...round }
      };
    }

    mode = 'result';
    syncChrome(false);
    renderResult();
    if (lastResult.coinsEarned > 0) setTimeout(() => sfx.playCoin(), 560);
  }

  function resultCopy(stars) {
    if (stars >= 3) return { title: '完美通关', tone: 'good' };
    if (stars === 2) return { title: '顺利通关', tone: 'good' };
    if (stars === 1) return { title: '暂未通关', tone: 'warn' };
    return { title: '继续加油', tone: 'bad' };
  }

  function renderResult() {
    const r = lastResult;
    if (!r) {
      renderLevelMap();
      return;
    }
    const { stars, passed, isNewRecord, accuracy, coinsEarned } = r;
    const total = r.round.qCount;
    const correct = r.round.correct;
    const pct = Math.round(accuracy * 100);
    const practice = r.practice === true;
    const maxCombo = Math.max(0, Math.round(Number(r.round && r.round.maxCombo) || 0));
    const milestones = Array.isArray(r.milestones) ? r.milestones : [];
    const celebrate = milestones.length > 0;
    const confetti = celebrate && !r.fxShown ? confettiHTML() : '';
    if (celebrate) r.fxShown = true;

    const shownStars = practice ? 0 : stars;
    const copy = practice ? { title: '特训完成', tone: 'good' } : resultCopy(stars);
    const nextLevel = r.round.level + 1;
    const maxLevels = maxLevelsOf(r.round.modeId || store.challengeMode());
    const wrongList = r.round.wrongIds
      .map((id) => store.allWords().find((w) => w.id === id))
      .filter(Boolean);

    const cs = store.getState().challengeState;
    const fxId = (cs.equipped && cs.equipped.fx) || 'default';
    const walkSpirit = spiritById(cs.equippedSpirit || 'sprout');
    const walkArt = (walkSpirit && walkSpirit.art) || spiritArt('sprout');
    const walkName = (walkSpirit && walkSpirit.name) || '词芽';

    const ringColor = pct >= 80 ? 'var(--success)' : pct >= 60 ? 'var(--accent)' : pct >= 40 ? 'var(--amber)' : 'var(--danger)';

    root.dataset.mode = 'result';
    root.innerHTML = `
      <div class="cresult">
        <section class="cresult-card">
          ${celebrate ? `<div class="cmile-fx" aria-hidden="true">${confetti}</div>` : ''}
          <div class="cresult-top-meta">
            <span class="ui-badge outline">${practice ? '错题特训' : `${esc(modeOf(r.round.modeId).short)} · 第 ${r.round.level} 关`}</span>
            ${
              practice
                ? ''
                : isNewRecord
                  ? `<span class="ui-badge accent">${icon('arrowUp', 11)} 新纪录</span>`
                  : `<span class="ui-badge">历史 ${r.bestStars} ★</span>`
            }
          </div>

          <h2 class="cresult-title ${copy.tone}">${esc(copy.title)}</h2>

          ${
            practice
              ? `<p class="cresult-practice">${icon('info', 13)} 错题特训不计关卡星</p>`
              : `<div class="cresult-stars fx-${esc(fxId)}" data-stars aria-label="本局 ${stars} 星">
                  ${[0, 1, 2].map((i) => `<span class="cresult-star" data-i="${i}">${iconFilled('star', 34)}</span>`).join('')}
                </div>`
          }

          ${
            celebrate
              ? `<div class="cmile">
                  <b class="cmile-title">${esc(milestones[0].title)}</b>
                  <span class="cmile-sub">${esc(milestones[0].sub)}</span>
                  ${milestones.slice(1).map((m) => `<span class="cmile-extra">${icon('star', 11)} ${esc(m.title)}</span>`).join('')}
                </div>`
              : ''
          }

          <div class="cresult-ring-row">
            <div class="cresult-ring">
              <svg viewBox="0 0 100 100" aria-hidden="true">
                <circle cx="50" cy="50" r="42" fill="none" stroke="var(--line)" stroke-width="7"/>
                <circle cx="50" cy="50" r="42" fill="none" stroke="${ringColor}" stroke-width="7"
                  stroke-linecap="${pct > 0 ? 'round' : 'butt'}" pathLength="100"
                  stroke-dasharray="${pct} ${100 - pct}" transform="rotate(-90 50 50)"/>
              </svg>
              <div class="cresult-ring-val"><b>${pct}%</b><span>正确率</span></div>
            </div>
            <div class="cresult-kpis">
              <div class="ckpi"><b>${correct} / ${total}</b><span>答对题数</span></div>
              <div class="ckpi"><b>${maxCombo >= 2 ? `×${maxCombo}` : '—'}</b><span>最高连击</span></div>
              <div class="ckpi ${coinsEarned ? 'is-amber' : ''}"><b>${coinsEarned ? `+${coinsEarned} ✦` : '—'}</b><span>本局星币</span></div>
            </div>
          </div>

          <div class="cresult-spirit">
            <span class="cs-art">${walkArt}</span>
            <div class="cs-bubble">
              <b>${esc(walkName)}</b>
              <p>${esc(spiritQuote(stars, maxCombo, practice))}</p>
            </div>
          </div>
        </section>

        ${
          wrongList.length
            ? `<div class="cresult-sub">本局错题 ${wrongList.length} 个 · 已入复习队列</div>
              <div class="cresult-wrong">
                ${wrongList.map((w) => {
                  const fav = store.isFav(w.id);
                  return `<div class="cresult-wrong-row">
                    <button class="cresult-wrong-item" data-word="${esc(w.id)}">
                      <b>${esc(w.w)}</b>
                      <span>${esc((w.defs && w.defs[0] && w.defs[0][1]) || '')}</span>
                    </button>
                    <button class="icon-btn plain" data-say-w="${esc(w.w)}" aria-label="朗读 ${esc(w.w)}">${icon('volume', 15)}</button>
                    <button class="icon-btn plain cplay-fav${fav ? ' is-on' : ''}" data-fav-w="${esc(w.id)}" aria-label="收藏">${fav ? iconFilled('star', 15) : icon('star', 15)}</button>
                  </div>`;
                }).join('')}
              </div>`
            : `<div class="cresult-sub is-good">${icon('check', 14)} 本局全对，零错题</div>`
        }

        <div class="cresult-actions">
          ${!practice && passed && nextLevel <= maxLevels ? `<button class="btn primary block" data-next-level>${icon('play', 14)} 挑战第 ${nextLevel} 关</button>` : ''}
          <div class="cresult-action-row">
            <button class="btn ghost" data-again>${practice ? '再练一次' : '再刷本关'}</button>
            <button class="btn ghost" data-back-map>返回地图</button>
          </div>
        </div>
      </div>`;

    const starNodes = root.querySelectorAll('.cresult-star');
    starNodes.forEach((node, i) => {
      if (i >= shownStars) return;
      if (reduceMotion()) {
        node.classList.add('is-on');
        return;
      }
      const timer = setTimeout(() => {
        node.classList.add('is-on');
        sfx.playStar(i);
      }, 170 * i + 100);
      starTimers.push(timer);
    });

    root.querySelectorAll('[data-word]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const word = store.allWords().find((w) => w.id === btn.dataset.word);
        if (word) openWordDetail(word);
      });
    });
    root.querySelectorAll('[data-say-w]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sfx.unlock();
        speak(btn.dataset.sayW, { accent: store.getState().settings.accent, rate: speakRate() });
      });
    });
    root.querySelectorAll('[data-fav-w]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const on = store.toggleFav(btn.dataset.favW);
        btn.classList.toggle('is-on', on);
        btn.innerHTML = on ? iconFilled('star', 15) : icon('star', 15);
        toast(on ? '已收藏' : '已取消收藏');
      });
    });
    root.querySelector('[data-again]')?.addEventListener('click', () => startLevel(r.round.level, { wrongOnly: r.round.wrongOnly }));
    root.querySelector('[data-next-level]')?.addEventListener('click', () => startLevel(Math.min(maxLevels, nextLevel)));
    root.querySelector('[data-back-map]')?.addEventListener('click', () => {
      scrollToCurrent = true;
      renderLevelMap();
    });
  }

  /* ------------------------------------------------------------
     4. wrongbook：错题本
     ------------------------------------------------------------ */

  function renderWrongBook() {
    mode = 'wrongbook';
    round = null;
    clearTimers();
    detachKeys();
    syncChrome(false);
    const list = store.wrongWords();

    root.dataset.mode = 'wrongbook';
    root.innerHTML = `
      <div class="cwrong">
        <header class="ch-head">
          <div class="ch-head-main">
            <h1>错题本</h1>
            <span class="ch-head-sub">${list.length} 个词 · 已同步至复习队列</span>
          </div>
          <button class="icon-btn plain" data-back aria-label="返回地图">${icon('arrowLeft', 18)}</button>
        </header>
        ${
          list.length
            ? `<div class="cwrong-list">
                ${list.map(({ word, card }) => `<div class="cwrong-row">
                  <button class="cwrong-item" data-word="${esc(word.id)}">
                    <span class="cwrong-main">
                      <b>${esc(word.w)}</b>
                      <span>${esc((word.defs && word.defs[0] && word.defs[0][1]) || '')}</span>
                    </span>
                    <span class="cwrong-meta">
                      <em>错 ${Number(card.challengeWrong) || 1} 次</em>
                      <i>${esc(relTime(card.challengeWrongAt))}</i>
                    </span>
                  </button>
                  <button class="icon-btn plain" data-say-w="${esc(word.w)}" aria-label="朗读">${icon('volume', 15)}</button>
                </div>`).join('')}
              </div>`
            : emptyState('check', '错题本已清空', '闯关时答错的词会自动收进这里，并同步送入记忆曲线。')
        }
        <div class="cwrong-actions">
          <button class="btn primary" data-practice ${list.length ? '' : 'disabled'}>${icon('play', 14)} 只练错题</button>
          <button class="btn ghost" data-go-review ${list.length ? '' : 'disabled'}>去复习页</button>
          <button class="btn ghost" data-back>返回地图</button>
          <button class="btn ghost danger" data-clear ${list.length ? '' : 'disabled'}>清除标记</button>
        </div>
      </div>`;

    root.querySelectorAll('[data-back]').forEach((btn) => btn.addEventListener('click', () => {
      scrollToCurrent = false;
      renderLevelMap();
    }));
    root.querySelectorAll('[data-word]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const word = store.allWords().find((w) => w.id === btn.dataset.word);
        if (word) openWordDetail(word);
      });
    });
    root.querySelectorAll('[data-say-w]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sfx.unlock();
        speak(btn.dataset.sayW, { accent: store.getState().settings.accent, rate: speakRate() });
      });
    });
    root.querySelector('[data-practice]')?.addEventListener('click', () => {
      if (!store.wrongWords().length) return;
      const modeId = store.challengeMode();
      startLevel(currentLevelOf(store.challengeLevels(modeId), modeId), { wrongOnly: true });
    });
    root.querySelector('[data-go-review]')?.addEventListener('click', () => {
      if (typeof opts.onGoReview === 'function') opts.onGoReview();
      else window.__wordhive?.switchTab?.('review');
    });
    root.querySelector('[data-clear]')?.addEventListener('click', async () => {
      const ok = await confirmSheet({
        title: '清除错题标记？',
        text: '只移除「闯关错题」标记，这些词仍在复习队列里、到期时间不变。',
        confirmText: '清除',
        danger: true
      });
      if (!ok) return;
      const n = store.clearAllWrongMarks();
      toast(n ? `已清除 ${n} 个标记` : '没有可清除的标记');
      renderWrongBook();
    });
  }

  /* ------------------------------------------------------------
     5. 奖励二级页：精灵扭蛋（单抽 + 十连 + 揭晓弹层 + 821 搜索图鉴）
     ------------------------------------------------------------ */

  function openGachaReveal(items, { ten = false, newCount = 0, totalDust = 0, onEquip } = {}) {
    const first = items[0];
    const rarityMeta = (r) => RARITY[r] || RARITY.common;
    const html = ten
      ? `<div class="gacha-reveal is-ten">
          <div class="gr-summary">
            <span>新获得 <b>${newCount}</b> 只</span>
            <i></i>
            <span>转化碎片 <b>+${totalDust}</b></span>
          </div>
          <div class="gr-grid">
            ${items.map((it, idx) => {
              const rm = rarityMeta(it.rarity);
              return `<div class="gr-cell r-${esc(it.rarity)}" style="--i:${idx}">
                <div class="gr-art">${it.spirit.art}</div>
                <b class="gr-name">${esc(it.spirit.name)}</b>
                <span class="gr-tag" style="color:${rm.color}">${it.isNew ? 'NEW' : `+${it.dust} 碎片`}</span>
              </div>`;
            }).join('')}
          </div>
        </div>`
      : `<div class="gacha-reveal is-one r-${esc(first.rarity)}">
          <div class="gr-hero-art">${first.spirit.art}</div>
          <span class="gr-badge">${rarityBadge(first.rarity)} <em style="color:${rarityMeta(first.rarity).color}">${esc(rarityMeta(first.rarity).name)}</em></span>
          <h3 class="gr-hero-name">${esc(first.spirit.name)}</h3>
          <p class="gr-hero-desc">${esc(first.spirit.desc)}</p>
          <div class="gr-status">${first.isNew ? '新收录进图鉴' : `已拥有 · 自动转化为 ${first.dust} 碎片`}</div>
          <button class="btn primary block" data-equip-now="${esc(first.spirit.id)}">立即出战</button>
        </div>`;

    const node = h(html);
    const sheet = openSheet({
      title: ten ? '十连抽结果' : '精灵降临',
      content: node
    });
    node.querySelector('[data-equip-now]')?.addEventListener('click', (e) => {
      const id = e.currentTarget.dataset.equipNow;
      store.equipSpirit(id);
      sfx.playCorrect(2);
      toast(`已派出「${first.spirit.name}」出战`);
      sheet.close();
      onEquip?.();
    });
  }

  function openGacha() {
    const body = h('<div class="creward"></div>');
    const page = pushPage({ title: '精灵与图鉴', subtitle: `共 ${SPIRITS.length} 只可收集`, content: body });

    let gachaFilter = 'all';
    let rarityFilter = 'all';
    let searchQuery = '';
    let gachaPage = 0;
    let dexList = SPIRITS;
    let dexListKey = '';

    const rarityOf = (s) => RARITY[s.rarity] || RARITY.common;

    const cardHTML = (s, cs) => {
      const owned = cs.spirits[s.id];
      const equipped = cs.equippedSpirit === s.id;
      const dustCost = DUST_COST[s.rarity] || DUST_COST.common;
      const rarity = rarityOf(s);
      return `<div class="cspirit r-${esc(s.rarity)}${owned ? '' : ' is-locked'}${equipped ? ' is-equipped' : ''}">
        <span class="cspirit-rar" style="color:${rarity.color}">${esc(rarity.name)}</span>
        <div class="cspirit-art">${s.art}</div>
        <div class="cspirit-name">${esc(s.name)}</div>
        <p class="cspirit-desc">${esc(s.desc)}</p>
        ${
          owned
            ? `<button class="chip-btn${equipped ? ' on' : ''}" data-equip="${esc(s.id)}">${equipped ? '出战中' : '出战'}</button>`
            : `<button class="chip-btn" data-exchange="${esc(s.id)}" ${cs.spiritDust < dustCost ? 'disabled' : ''}>兑换 ${dustCost}</button>`
        }
      </div>`;
    };

    function renderHero() {
      const hero = body.querySelector('[data-hero]');
      if (!hero) return;
      const cs = store.getState().challengeState;
      const pity = Math.min(PITY_MAX, Math.round(Number(cs.pity) || 0));
      const ownedCount = Object.keys(cs.spirits).length;
      const eq = spiritById(cs.equippedSpirit);
      hero.innerHTML = `
        <div class="creward-hero-row">
          <div>
            <div class="creward-k">星币余额</div>
            <b class="creward-coins">✦ ${cs.coins}</b>
          </div>
          <div class="creward-side">
            <div>碎片 <b>${cs.spiritDust}</b></div>
            <div>收集 <b>${ownedCount}</b> / ${SPIRITS.length}</div>
          </div>
        </div>
        ${eq ? `<div class="creward-equipped">
          <span class="ceq-art">${eq.art}</span>
          <span>当前出战：<b>${esc(eq.name)}</b> · ${esc(eq.desc)}</span>
        </div>` : ''}
        <div class="creward-pity">
          <div class="row between">
            <span>稀有保底进度</span>
            <b>${pity} / ${PITY_MAX}</b>
          </div>
          <i><em style="width:${Math.round((pity / PITY_MAX) * 100)}%"></em></i>
        </div>
        <div class="gacha-btns">
          <button class="btn ghost" data-draw="1" ${cs.coins < DRAW_COST ? 'disabled' : ''}>单抽 · ${DRAW_COST} ✦</button>
          <button class="btn primary" data-draw="10" ${cs.coins < store.DRAW_TEN_COST ? 'disabled' : ''}>十连 · ${store.DRAW_TEN_COST} ✦ <em>9折</em></button>
        </div>`;
    }

    function renderDex() {
      const cs = store.getState().challengeState;
      const q = searchQuery.trim().toLowerCase();
      const cacheKey = `${gachaFilter}|${rarityFilter}|${q}|${Object.keys(cs.spirits).length}`;
      if (cacheKey !== dexListKey) {
        let base;
        if (gachaFilter === 'owned') base = SPIRITS.filter((s) => cs.spirits[s.id]);
        else if (gachaFilter === 'missing') base = SPIRITS.filter((s) => !cs.spirits[s.id]);
        else if (DEX_STATUS_FILTERS.has(gachaFilter)) base = SPIRITS;
        else base = dexIndexByType().get(gachaFilter) || [];

        if (rarityFilter !== 'all') base = base.filter((s) => s.rarity === rarityFilter);
        if (q) {
          base = base.filter((s) =>
            String(s.name || '').toLowerCase().includes(q)
            || String(s.id || '').toLowerCase().includes(q)
            || String(s.typeZh || '').includes(q)
          );
        }
        dexList = base;
        dexListKey = cacheKey;
      }

      const total = dexList.length;
      const pages = Math.max(1, Math.ceil(total / DEX_PAGE_SIZE));
      if (gachaPage > pages - 1) gachaPage = pages - 1;
      if (gachaPage < 0) gachaPage = 0;
      const from = gachaPage * DEX_PAGE_SIZE;
      const slice = dexList.slice(from, from + DEX_PAGE_SIZE);

      const countEl = body.querySelector('[data-dex-count]');
      if (countEl) countEl.textContent = total === SPIRITS.length ? `共 ${total}` : `命中 ${total} / ${SPIRITS.length}`;

      const isType = !DEX_STATUS_FILTERS.has(gachaFilter);
      body.querySelectorAll('[data-filter]').forEach((btn) => {
        const on = isType ? btn.dataset.filter === 'all' : btn.dataset.filter === gachaFilter;
        btn.classList.toggle('on', on);
        btn.setAttribute('aria-pressed', String(on));
      });
      body.querySelectorAll('[data-rar]').forEach((btn) => {
        const on = btn.dataset.rar === rarityFilter;
        btn.classList.toggle('on', on);
        btn.setAttribute('aria-pressed', String(on));
      });
      body.querySelectorAll('[data-ptype]').forEach((btn) => {
        const on = isType ? btn.dataset.ptype === gachaFilter : btn.dataset.ptype === 'all';
        btn.classList.toggle('on', on);
        btn.setAttribute('aria-pressed', String(on));
      });

      const grid = body.querySelector('[data-dex-grid]');
      if (grid) {
        grid.innerHTML = slice.length
          ? slice.map((s) => cardHTML(s, cs)).join('')
          : emptyNote(q ? `没有找到包含「${searchQuery.trim()}」的精灵` : (DEX_EMPTY[gachaFilter] || '这个筛选下没有精灵'));
      }

      const pager = body.querySelector('[data-dex-pager]');
      if (pager) {
        pager.innerHTML = pages > 1
          ? `<button class="cdex-page" data-goto="-1" ${gachaPage <= 0 ? 'disabled' : ''}>上一页</button>
             <span class="cdex-pageinfo">第 ${gachaPage + 1} / ${pages} 页</span>
             <button class="cdex-page" data-goto="1" ${gachaPage >= pages - 1 ? 'disabled' : ''}>下一页</button>`
          : '';
      }
    }

    function scrollToDexHead() {
      const bar = body.querySelector('[data-dex-bar]');
      const sc = body.parentElement;
      if (!bar || !sc || typeof sc.scrollTop !== 'number') return;
      const delta = bar.getBoundingClientRect().top - sc.getBoundingClientRect().top;
      sc.scrollTop = Math.max(0, sc.scrollTop + delta - 8);
    }

    const renderAll = () => {
      renderHero();
      renderDex();
    };

    const doDraw = (times) => {
      sfx.unlock();
      if (times === 10) {
        const res = store.drawSpiritTen();
        if (!res.ok) return toast(`星币不足，十连需要 ${store.DRAW_TEN_COST} ✦`);
        sfx.playGacha(res.bestRarity);
        renderAll();
        openGachaReveal(res.items, { ten: true, newCount: res.newCount, totalDust: res.totalDust });
        return;
      }
      const res = store.drawSpirit();
      if (!res.ok) return toast(`星币不足，单抽需要 ${DRAW_COST} ✦`);
      sfx.playGacha(res.rarity);
      renderAll();
      openGachaReveal([res], {
        ten: false,
        onEquip: () => {
          renderAll();
          if (mode === 'levelmap') renderLevelMap();
        }
      });
    };

    body.innerHTML = `
      <section class="creward-hero card" data-hero></section>

      <div class="section-title cdex-head">
        <span>精灵图鉴</span>
        <em data-dex-count></em>
      </div>

      <div class="cdex-bar" data-dex-bar>
        <div class="cdex-search">
          ${icon('search', 15)}
          <input type="search" data-dex-search placeholder="搜索精灵名或属性（如 皮卡丘 / 猫头鹰 / 火）" autocomplete="off" />
        </div>
        <div class="cdex-row">
          <button class="chip-btn" data-filter="all" aria-pressed="true">全部</button>
          <button class="chip-btn" data-filter="owned" aria-pressed="false">已获得</button>
          <button class="chip-btn" data-filter="missing" aria-pressed="false">未获得</button>
        </div>
        <div class="cdex-row">
          <button class="chip-btn" data-rar="all" aria-pressed="true">全部稀有度</button>
          <button class="chip-btn" data-rar="common" aria-pressed="false">普通</button>
          <button class="chip-btn" data-rar="rare" aria-pressed="false">稀有</button>
          <button class="chip-btn" data-rar="epic" aria-pressed="false">史诗</button>
        </div>
        <div class="cdex-types">
          <button class="chip-btn" data-ptype="all" aria-pressed="true">全部属性</button>
          ${POKEDEX_TYPES.map((t) => `<button class="chip-btn" data-ptype="${esc(t.key)}" aria-pressed="false">${esc(t.name)}</button>`).join('')}
        </div>
      </div>

      <div class="cspirit-grid" data-dex-grid></div>
      <div class="cdex-pager" data-dex-pager></div>
      <p class="tiny muted" style="padding:0 16px 16px">重复精灵自动转为碎片（普通 3 / 稀有 8 / 史诗 20）</p>`;

    body.querySelector('[data-hero]')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-draw]');
      if (btn && !btn.disabled) doDraw(Number(btn.dataset.draw) || 1);
    });

    let searchTimer = 0;
    body.querySelector('[data-dex-search]')?.addEventListener('input', (e) => {
      clearTimeout(searchTimer);
      const val = e.target.value;
      searchTimer = setTimeout(() => {
        searchQuery = val;
        gachaPage = 0;
        renderDex();
      }, 100);
    });

    body.querySelector('[data-dex-bar]')?.addEventListener('click', (e) => {
      const rarHit = e.target.closest('[data-rar]');
      if (rarHit) {
        rarityFilter = rarHit.dataset.rar;
        gachaPage = 0;
        renderDex();
        return;
      }
      const hit = e.target.closest('[data-filter]') || e.target.closest('[data-ptype]');
      if (!hit) return;
      const next = hit.dataset.filter || hit.dataset.ptype;
      if (!next || next === gachaFilter) return;
      gachaFilter = next;
      gachaPage = 0;
      renderDex();
      scrollToDexHead();
    });

    body.querySelector('[data-dex-pager]')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-goto]');
      if (!btn || btn.disabled) return;
      gachaPage += Number(btn.dataset.goto) || 0;
      renderDex();
      scrollToDexHead();
    });

    body.querySelector('[data-dex-grid]')?.addEventListener('click', (e) => {
      const equipBtn = e.target.closest('[data-equip]');
      if (equipBtn) {
        const id = equipBtn.dataset.equip;
        const nextId = store.getState().challengeState.equippedSpirit === id ? '' : id;
        store.equipSpirit(nextId);
        sfx.playCorrect();
        renderAll();
        if (mode === 'levelmap') renderLevelMap();
        return;
      }
      const exchangeBtn = e.target.closest('[data-exchange]');
      if (exchangeBtn) {
        const res = store.exchangeSpirit(exchangeBtn.dataset.exchange);
        if (!res.ok) return toast(res.reason === 'no_dust' ? '碎片不够' : '兑换失败');
        sfx.playPass();
        toast(`兑换成功：${res.spirit.name}`);
        renderAll();
      }
    });

    renderAll();
    return page;
  }

  /* ------------------------------------------------------------
     6. 记忆树（5 阶段成长时间轴 + 滋养飘字 + 摘果）
     ------------------------------------------------------------ */

  function openTree() {
    const body = h('<div class="creward"></div>');
    pushPage({ title: '记忆树', subtitle: '陪伴词汇共同生长', content: body });

    const floatPop = (text) => {
      const stage = body.querySelector('.ctree-stage');
      if (!stage) return;
      const pop = h(`<span class="ctree-pop">${esc(text)}</span>`);
      stage.appendChild(pop);
      setTimeout(() => pop.remove(), 900);
    };

    const render = () => {
      const t = store.treeStatus();
      const cs = store.getState().challengeState;
      const prevNeed = TREE.stages[t.stage]?.need || 0;
      const span = t.nextNeed ? Math.max(1, t.nextNeed - prevNeed) : 1;
      const pct = t.nextNeed ? Math.min(100, Math.round(((t.growth - prevNeed) / span) * 100)) : 100;

      body.innerHTML = `
        <section class="ctree card">
          <div class="ctree-stage">
            <div class="ctree-glow" aria-hidden="true"></div>
            <div class="ctree-art">${treeArtOf(t.stage)}</div>
          </div>
          <div class="ctree-name">${esc(t.name)}${t.ripe ? ' · 已成熟' : ''}</div>
          <div class="ctree-bar"><i style="width:${pct}%"></i></div>
          <p class="tiny muted">成长值 <b>${t.growth}</b>${t.nextNeed ? ` / ${t.nextNeed}（下一阶段：${esc(t.nextName)}）` : ' · 已达最高阶段'}</p>

          <div class="ctree-steps" aria-label="成长阶段">
            ${TREE.stages.map((s, idx) => `
              <div class="ct-step${idx < t.stage ? ' is-done' : idx === t.stage ? ' is-now' : ''}">
                <i></i>
                <span>${esc(s.name)}</span>
              </div>`).join('')}
          </div>

          <div class="ctree-stats">
            <span>浇水 ${t.water}</span>
            <i></i>
            <span>阳光 ${t.sun}</span>
            <i></i>
            <span>余额 <b>✦ ${cs.coins}</b></span>
          </div>
        </section>

        <div class="ctree-actions">
          <div class="ctree-care-row">
            <button class="btn ghost" data-water>浇水 +${TREE.growthWater} · ${TREE.costDrop} ✦</button>
            <button class="btn ghost" data-sun>晒太阳 +${TREE.growthSun} · ${TREE.costSun} ✦</button>
          </div>
          <button class="btn primary block" data-harvest ${t.canHarvest ? '' : 'disabled'}>
            ${t.canHarvest ? `采摘记忆果 · +${t.harvestCoins} ✦` : t.ripe ? '今天已摘果，明天再来' : '结果后每日可摘果'}
          </button>
        </div>`;

      body.querySelector('[data-water]')?.addEventListener('click', () => {
        const res = store.waterTree('water');
        if (!res.ok) return toast('星币不足');
        sfx.playCoin();
        render();
        floatPop(`+${TREE.growthWater} 成长`);
      });
      body.querySelector('[data-sun]')?.addEventListener('click', () => {
        const res = store.waterTree('sun');
        if (!res.ok) return toast('星币不足');
        sfx.playCoin();
        render();
        floatPop(`+${TREE.growthSun} 成长`);
      });
      body.querySelector('[data-harvest]')?.addEventListener('click', () => {
        const res = store.harvestTree();
        if (!res.ok) return toast(res.reason === 'too_soon' ? '今天已摘过' : '树还没结果');
        sfx.playPass();
        render();
        floatPop(`+${res.coins} ✦`);
        toast(`摘果成功，星币 +${res.coins}`);
        if (mode === 'levelmap') renderLevelMap();
      });
    };
    render();
  }

  /* ------------------------------------------------------------
     7. 商店 & 三牌选一 3D 幸运翻牌
     ------------------------------------------------------------ */

  function openShop() {
    const body = h('<div class="creward"></div>');
    pushPage({ title: '探险商店', subtitle: '轨迹皮肤 · 星芒特效 · 音色工坊 · 幸运翻牌', content: body });
    let tab = 'vine';
    const tabs = [
      { id: 'vine', name: '轨迹皮肤' },
      { id: 'fx', name: '星芒特效' },
      { id: 'sfx', name: '答题音色' },
      { id: 'tools', name: '闯关道具' },
      { id: 'flip', name: '幸运翻牌' }
    ];

    const render = () => {
      const cs = store.getState().challengeState;
      body.innerHTML = `
        <div class="creward-top">
          <span class="chip amber">✦ ${cs.coins} 星币</span>
          <span class="chip">碎片 ${cs.spiritDust}</span>
        </div>
        <div class="creward-tabs" role="tablist">
          ${tabs.map((t) => `<button role="tab" data-tab="${t.id}" aria-selected="${tab === t.id}" class="${tab === t.id ? 'on' : ''}">${esc(t.name)}</button>`).join('')}
        </div>
        <div class="creward-body" data-shop-body></div>`;

      body.querySelectorAll('[data-tab]').forEach((btn) => btn.addEventListener('click', () => {
        tab = btn.dataset.tab;
        render();
      }));

      const host = body.querySelector('[data-shop-body]');
      if (tab === 'tools') host.innerHTML = toolsHTML();
      else if (tab === 'flip') host.innerHTML = flipHTML();
      else host.innerHTML = cosmeticsHTML(tab);
      bindShop(host);
    };

    const toolsHTML = () => `
      <div class="cshop-grid">
        ${TOOLS.map((tool) => {
          const price = store.toolPrice(tool.id);
          return `<div class="cshop-card">
            <div class="cshop-stage">
              ${tool.tag ? `<span class="cshop-badge">${esc(tool.tag)}</span>` : ''}
              <div class="cshop-art">${shopArtOf('tool', tool.id)}</div>
            </div>
            <div class="cshop-name">${esc(tool.name)}</div>
            <p class="cshop-desc">${esc(tool.desc)}</p>
            <div class="cshop-meta"><b>✦ ${price}</b><span>每关限 ${tool.limit} 次</span></div>
          </div>`;
        }).join('')}
      </div>
      <p class="tiny muted" style="padding:10px 16px 16px">道具在答题底部随用随扣，出战「猫头鹰 / 钢 / 岩石」类精灵可享折扣。</p>`;

    const cosmeticsHTML = (type) => {
      const list = type === 'vine' ? VINES : type === 'sfx' ? SFX_PACKS : STAR_FX;
      const cs = store.getState().challengeState;
      const equippedId = cs.equipped[type];
      return `<div class="cshop-grid">
        ${list.map((item) => {
          const owned = Number(item.price) === 0 || cs.ownedCosmetics.includes(item.id);
          const on = equippedId === item.id;
          const badge = on ? '<span class="cshop-badge is-on">使用中</span>'
            : item.badge ? `<span class="cshop-badge is-new">${esc(item.badge)}</span>` : '';
          const previewBtn = type === 'sfx'
            ? `<button class="cshop-preview-btn" data-preview-sfx="${esc(item.id)}" aria-label="试听 ${esc(item.name)}" title="试听">${icon('volume', 13)}<span>试听</span></button>`
            : '';
          return `<div class="cshop-card${on ? ' is-on' : ''}">
            <div class="cshop-stage">
              ${badge}
              ${previewBtn}
              <div class="cshop-art">${shopArtOf(type, item.id) || item.art || ''}</div>
            </div>
            <div class="cshop-name">${esc(item.name)}</div>
            <p class="cshop-desc">${esc(item.desc || '')}</p>
            ${
              owned
                ? `<button class="chip-btn${on ? ' on' : ''}" data-equip="${esc(item.id)}" data-type="${type}" ${on ? 'disabled' : ''}>${on ? '使用中' : '装备'}</button>`
                : `<button class="chip-btn cshop-buy" data-buy="${esc(item.id)}" ${cs.coins < Number(item.price) ? 'disabled' : ''}>${Number(item.price)} ✦ 购买</button>`
            }
          </div>`;
        }).join('')}
      </div>`;
    };

    const flipHTML = () => {
      const st = store.flipStatus();
      const canFlip = st.freeLeft > 0 || st.coins >= FLIP.paidCost;
      return `<section class="cflip card">
        <div class="cflip-head">
          <b>三牌选一 · 幸运揭晓</b>
          <span>${st.freeLeft ? '今日免费 1 次' : `再翻一次需 ${FLIP.paidCost} ✦`}</span>
        </div>
        <div class="cflip-trio" data-flip-trio>
          ${[0, 1, 2].map((idx) => `
            <button class="cflip-card" data-flip-idx="${idx}" ${canFlip ? '' : 'disabled'} aria-label="翻开第 ${idx + 1} 张牌">
              <span class="cflip-back">${icon('gift', 26)}<em>点我</em></span>
              <span class="cflip-front" data-front="${idx}">?</span>
            </button>`).join('')}
        </div>
        <button class="btn ghost block" data-flip-reset hidden>再来一轮</button>
      </section>`;
    };

    function bindShop(host) {
      host.querySelectorAll('[data-preview-sfx]').forEach((btn) => btn.addEventListener('click', (e) => {
        e.stopPropagation();
        sfx.previewPack(btn.dataset.previewSfx);
      }));

      host.querySelectorAll('[data-buy]').forEach((btn) => btn.addEventListener('click', () => {
        const res = store.buyCosmetic(btn.dataset.buy);
        if (!res.ok) return toast(res.reason === 'no_coins' ? '星币不足' : '已拥有');
        sfx.playCoin();
        toast(`已购买并装备：${res.item.name}`);
        render();
        if (mode === 'levelmap') renderLevelMap();
      }));

      host.querySelectorAll('[data-equip]').forEach((btn) => btn.addEventListener('click', () => {
        const ok = store.equipCosmetic(btn.dataset.type, btn.dataset.equip);
        if (!ok) return toast('尚未拥有');
        sfx.setPack(store.getState().challengeState.equipped.sfx);
        sfx.playCorrect();
        toast('已切换装备');
        render();
        if (mode === 'levelmap') renderLevelMap();
      }));

      let flipping = false;
      host.querySelectorAll('[data-flip-idx]').forEach((cardBtn) => {
        cardBtn.addEventListener('click', () => {
          if (flipping) return;
          const idx = Number(cardBtn.dataset.flipIdx);
          const res = store.doFlipThree(idx);
          if (!res.ok) {
            toast(res.reason === 'no_coins' ? `星币不足（需要 ${FLIP.paidCost} ✦）` : '暂时无法翻牌');
            return;
          }
          flipping = true;
          sfx.unlock();
          sfx.playFlip();

          const allCards = [...host.querySelectorAll('[data-flip-idx]')];
          allCards.forEach((c) => { c.disabled = true; });
          res.cards.forEach((cInfo, i) => {
            const front = host.querySelector(`[data-front="${i}"]`);
            if (front) front.innerHTML = `<b>${esc(cInfo.text)}</b>${cInfo.won ? '<em>获得</em>' : '<em>擦肩</em>'}`;
          });

          cardBtn.classList.add('is-flipped', 'is-won');
          setTimeout(() => {
            sfx.playCoin();
            toast(`恭喜获得：${res.text}`);
            allCards.forEach((c, i) => {
              if (i !== idx) c.classList.add('is-flipped', 'is-decoy');
            });
            const live = store.getState().challengeState;
            const top = body.querySelector('.creward-top');
            if (top) top.innerHTML = `<span class="chip amber">✦ ${live.coins} 星币</span><span class="chip">碎片 ${live.spiritDust}</span>`;
            const resetBtn = host.querySelector('[data-flip-reset]');
            if (resetBtn) {
              const st = store.flipStatus();
              resetBtn.hidden = false;
              resetBtn.textContent = st.freeLeft ? '免费再翻一轮' : `再来一轮 · ${FLIP.paidCost} ✦`;
              resetBtn.disabled = !st.freeLeft && live.coins < FLIP.paidCost;
            }
            if (mode === 'levelmap') renderLevelMap();
          }, reduceMotion() ? 180 : 460);
        });
      });

      host.querySelector('[data-flip-reset]')?.addEventListener('click', () => render());
    }

    render();
  }

  /* ------------------------------------------------------------
     渲染入口 / 生命周期导出
     ------------------------------------------------------------ */

  function render() {
    syncSfx();
    if (mode === 'answered' && round) return;
    if (mode === 'playing') {
      if (round) renderPlaying();
      else renderLevelMap();
      return;
    }
    if (mode === 'result') {
      renderResult();
      return;
    }
    if (mode === 'wrongbook') {
      renderWrongBook();
      return;
    }
    renderLevelMap();
  }

  function pause() {
    flushPendingReveal();
    clearTimers();
    detachKeys();
    stopSpeaking();
    syncChrome(false);
  }

  function resume() {
    syncSfx();
    if ((mode === 'playing' || mode === 'answered') && round) {
      attachQuizKeys();
      syncChrome(true);
      if (mode === 'playing') renderPlaying();
      return;
    }
    syncChrome(false);
    render();
  }

  render();
  return {
    el,
    pause,
    resume,
    refresh: render,
    destroy: () => {
      clearTimers();
      detachKeys();
      stopSpeaking();
      syncChrome(false);
    }
  };
}

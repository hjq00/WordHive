/**
 * 闯关音效：Web Audio 程序化合成（零依赖、无二进制音频资源）。
 *
 * 为什么不放 .mp3：
 *   - APK 体积零增长、不需要处理资源路径（www 相对路径在不同 WebView 下容易踩坑）；
 *   - 音色可数据驱动：`src/data/rewards.js` 的 SFX_PACKS 只描述波形与音高，
 *     这里负责合成，新增音效包只加数据。
 *
 * 硬性要求（见任务文档第 7 节）：
 *   - AudioContext 懒创建，首次用户手势后 resume()（移动端自动播放策略）；
 *   - 音量克制（master gain ≤ 0.12），短促不刺耳；
 *   - 无 Web Audio / 创建失败 → 静默降级，不抛错、不白屏；
 *   - 关闭开关后所有播放函数直接 return。
 */
import { sfxPackById } from '../data/rewards.js';

/** 总音量上限：短提示音足够清楚，又不会在安静环境里刺耳 */
const MASTER_GAIN = 0.12;

/** 当前是否启用（由 settings.challenge.sound 同步） */
let enabled = true;

/** 当前音效包 id（由 equipped.sfx 同步） */
let packId = 'default';

/** 懒创建的 AudioContext 与总线增益 */
let ctx = null;
let master = null;
/** 创建失败过就不要再反复尝试（某些 WebView 会直接抛异常） */
let broken = false;

/**
 * 取（并按需创建）AudioContext。
 * @returns {AudioContext|null}
 */
function context() {
  if (broken) return null;
  if (ctx) {
    /* 已存在但被挂起（切后台、来电、移动端自动播放策略、iOS interrupted）：
       每次取用都尝试恢复。resume() 是幂等的，running 状态下不会被调用。 */
    if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
      if (typeof ctx.resume === 'function') ctx.resume().catch(() => {});
    }
    return ctx;
  }
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) {
    broken = true;
    return null;
  }
  try {
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = MASTER_GAIN;
    master.connect(ctx.destination);
  } catch (_) {
    ctx = null;
    master = null;
    broken = true;
  }
  if (ctx && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

/**
 * 首次用户手势后调用，把被浏览器/WebView 挂起的上下文恢复。
 * 幂等：状态不是 suspended 时什么都不做。
 */
export function unlock() {
  const c = context();
  if (!c) return;
  try {
    if (c.state === 'suspended' && typeof c.resume === 'function') c.resume().catch(() => {});
  } catch (_) {
    /* 静默降级 */
  }
}

/* 页面从后台回到前台时恢复音频上下文：Android WebView / iOS 切后台会挂起它，
   不恢复的话之后所有音效都是静默的（旧版「有时候没有音效」的根因之一）。 */
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) unlock();
  });
}

/**
 * 音效开关。`false` 时所有播放函数立即返回。
 * @param {boolean} value
 */
export function setEnabled(value) {
  enabled = value !== false;
}

/** @returns {boolean} */
export function isEnabled() {
  return enabled;
}

/**
 * 切换音效包（id 来自 SFX_PACKS 数据表；不存在则回落到默认包）。
 * @param {string} id
 */
export function setPack(id) {
  packId = sfxPackById(id).id;
}

/**
 * 合成单个音符。
 * @param {number} freq 频率（Hz）
 * @param {number} at 起始时间（AudioContext 时间轴）
 * @param {number} dur 时长（秒）
 * @param {OscillatorType} wave 波形
 */
function note(freq, at, dur, wave) {
  const c = context();
  if (!c || !master) return;
  const f = Math.max(40, Math.min(6000, Number(freq) || 440));
  try {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = wave || 'sine';
    osc.frequency.setValueAtTime(f, at);
    /* 8ms 起音 + 指数衰减，避免爆音；指数曲线不能到 0，收尾用 0.0001 */
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.9, at + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(gain);
    gain.connect(master);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  } catch (_) {
    /* 单个音符失败不影响其它音符 */
  }
}

/** 当前音效包配置 */
function pack() {
  return sfxPackById(packId);
}

/**
 * 播放一组音：按 ratios 相对 baseFreq 逐个叠放。
 * @param {number} baseFreq
 * @param {number[]} ratios
 * @param {number} step 每个音的间隔（秒）
 * @param {number} dur 单音时长（秒）
 * @param {OscillatorType} wave
 */
function sequence(baseFreq, ratios, step, dur, wave) {
  const c = context();
  if (!c) return;
  const list = Array.isArray(ratios) && ratios.length ? ratios : [1];
  const now = c.currentTime + 0.005;
  list.forEach((ratio, i) => {
    note(baseFreq * (Number(ratio) || 1), now + i * step, dur, wave);
  });
}

/** 连击可升的最高档位（每档 1 个半音，最多升 4 个，避免变成刺耳的高频） */
export const MAX_COMBO_TIER = 4;

/**
 * 答对：上行双音（默认 660 → 880Hz，正弦波，柔和衰减）。
 *
 * v1.6：支持传入「连击档位」`comboTier`（0–4），每档把整段音高升 1 个半音，
 * 让连击越多音越亮，但不改变音量（master gain 仍是 0.12，实际峰值 ≈0.108 ≤ 0.14）。
 * 不传参时行为与旧版完全一致（档位 0）。
 *
 * @param {number} [comboTier=0] 0–4 档
 */
export function playCorrect(comboTier = 0) {
  if (!enabled) return;
  const p = pack();
  const tier = Math.max(0, Math.min(MAX_COMBO_TIER, Math.round(Number(comboTier) || 0)));
  /* 十二平均律：每档 1 个半音 */
  const bend = Math.pow(2, tier / 12);
  sequence(660 * bend, p.correct, p.duration * 0.85, p.duration * 1.8, p.wave);
}

/** 答错：下行短音（默认 300 → 200Hz，三角波，80ms） */
export function playWrong() {
  if (!enabled) return;
  const p = pack();
  sequence(300, p.wrong, p.duration * 0.8, p.duration * 1.6, p.wave === 'sine' ? 'triangle' : p.wave);
}

/** 通关 / 三星：三音上行庆祝 */
export function playPass() {
  if (!enabled) return;
  sequence(523, [1, 1.26, 1.5], 0.1, 0.22, 'sine');
}

/** 结算星级逐颗点亮：第 0/1/2 颗依次升高大三和弦（C5 → E5 → G5） */
export function playStar(index = 0) {
  if (!enabled) return;
  const freqs = [523.25, 659.25, 783.99];
  const f = freqs[Math.max(0, Math.min(2, Math.round(Number(index) || 0)))];
  sequence(f, [1, 1.5], 0.04, 0.16, 'sine');
}

/** 扭蛋揭晓：按稀有度层次递增 */
export function playGacha(rarity = 'common') {
  if (!enabled) return;
  if (rarity === 'epic') {
    sequence(523.25, [1, 1.25, 1.5, 2, 2.5], 0.07, 0.24, 'triangle');
    return;
  }
  if (rarity === 'rare') {
    sequence(493.88, [1, 1.25, 1.5, 2], 0.065, 0.18, 'sine');
    return;
  }
  sequence(440, [1, 1.25, 1.5], 0.06, 0.14, 'sine');
}

/** 星币入账的小提示音 */
export function playCoin() {
  if (!enabled) return;
  sequence(1180, [1, 1.5], 0.06, 0.1, 'sine');
}

/**
 * 商店试听指定音效包（不受当前已装备包影响，若全局静音则临时唤醒一次让用户听清）。
 * @param {string} id
 */
export function previewPack(id) {
  unlock();
  const p = sfxPackById(id);
  sequence(660, p.correct, p.duration * 0.85, p.duration * 1.8, p.wave);
}

/** 翻牌翻开的小音效 */
export function playFlip() {
  if (!enabled) return;
  sequence(440, [1, 1.2, 1.5, 1.8], 0.055, 0.09, 'triangle');
}

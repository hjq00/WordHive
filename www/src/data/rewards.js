/**
 * 闯关奖励数据表（精灵 / 装扮 / 道具 / 称号 / 记忆树 / 翻牌）。
 *
 * 设计原则（用户明确要求「后续会持续扩充」）：
 *   - 本文件只放**数据**，不含任何逻辑分支；逻辑（扭蛋、养成、商店）在
 *     `src/core/store.js` 与 `src/views/challenge.js` 里，且只按 id / 表字段读取。
 *   - 新增一只精灵 = 往 `SPIRITS` 末尾追加一项；扭蛋池、图鉴、出战选择会自动包含，
 *     不需要改任何逻辑代码。
 *   - 所有 `art` 都是可直接 innerHTML 的字符串（原创 12 只走内联 SVG / 位图兜底，
 *     图鉴 809 只走 `<img>`），颜色取 CSS 变量，因此浅色 / 深色 / 蓝主题 / 灰主题下
 *     都能自适应；不写死十六进制颜色。
 *   - `id` 稳定不可变：存档里按 id 引用，改名可以，改 id 会丢用户进度。
 */

import { SPIRIT_ART } from './art/spirits.js';
import { POKEDEX } from './pokedex.js';

/** 图鉴属性筛选表（18 个属性，按图鉴出现顺序）；视图只按表字段生成筛选条 */
export { POKEDEX_TYPES } from './pokedex.js';

/* ============================================================
   稀有度
   ============================================================ */

/** 稀有度元信息：概率、重复转碎片数量、展示名与色 */
export const RARITY = {
  common: { key: 'common', name: '普通', rate: 0.7, dust: 3, color: 'var(--muted)' },
  rare: { key: 'rare', name: '稀有', rate: 0.25, dust: 8, color: 'var(--sky)' },
  epic: { key: 'epic', name: '史诗', rate: 0.05, dust: 20, color: 'var(--amber)' }
};

/** 稀有度顺序，从低到高（保底判定用） */
export const RARITY_ORDER = ['common', 'rare', 'epic'];

/** 单抽价格（星币） */
export const DRAW_COST = 10;

/** 保底：连续这么多抽必出稀有及以上 */
export const PITY_MAX = 10;

/** 碎片兑换指定精灵的价格（按稀有度） */
export const DUST_COST = { common: 15, rare: 40, epic: 90 };

/* ============================================================
   精灵（12 只种子内容 · common 5 / rare 4 / epic 3）
   ============================================================ */

/**
 * 精灵被动说明（全部为「轻度被动」，不影响 SRS 判定与题目难度）：
 *   firstClearBonus  每日首通奖励额外 +n 星币
 *   starBonus        单次拿到 3 星时额外 +n 星币
 *   toolDiscount     闯关道具价格 -n 星币（最低 1）
 *   slowSpeak        自动发音语速略慢（更易听清）
 *   flipBonus        幸运翻牌得到的星币 +n
 *   none             纯陪伴
 */
const SPIRITS_BASE = [
  {
    id: 'sprout',
    name: '词芽',
    type: 'grass',
    typeZh: '草',
    rarity: 'common',
    desc: '每日首通额外 +1 ✦',
    perk: { type: 'firstClearBonus', value: 1 },
    weight: 26,
    art:
      '<svg viewBox="0 0 48 48" fill="none" stroke="var(--accent-2)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M24 40V22"/><path d="M24 24c-7 0-11-4-11-9 6 0 11 3 11 9z"/><path d="M24 28c6 0 10-4 10-9-5 0-10 3-10 9z"/>' +
      '<circle cx="18" cy="17" r="1.4" fill="var(--accent)"/></svg>'
  },
  {
    id: 'dewdrop',
    name: '露珠',
    type: 'water',
    typeZh: '水',
    rarity: 'common',
    desc: '安静地陪着你背词',
    perk: { type: 'none', value: 0 },
    weight: 20,
    art:
      '<svg viewBox="0 0 48 48" fill="none" stroke="var(--sky)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M24 8c7 9 11 13 11 19a11 11 0 0 1-22 0c0-6 4-10 11-19z"/><path d="M19 28c1 4 4 6 7 6"/>' +
      '<circle cx="24" cy="12" r="1.6" fill="var(--sky)"/></svg>'
  },
  {
    id: 'pebble',
    name: '石灵',
    type: 'rock',
    typeZh: '岩石',
    rarity: 'common',
    desc: '把该记的词都稳稳压住',
    perk: { type: 'none', value: 0 },
    weight: 20,
    art:
      '<svg viewBox="0 0 48 48" fill="none" stroke="var(--muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M12 30c0-8 5-14 12-14s12 6 12 14a9 9 0 0 1-9 8H21a9 9 0 0 1-9-8z"/>' +
      '<path d="M18 27h4M28 27h2"/><path d="M21 33c2 1 4 1 6 0"/></svg>'
  },
  {
    id: 'sparkle',
    name: '微光',
    type: 'electric',
    typeZh: '电',
    rarity: 'common',
    desc: '拿到 3 星时额外 +1 ✦',
    perk: { type: 'starBonus', value: 1 },
    weight: 20,
    art:
      '<svg viewBox="0 0 48 48" fill="none" stroke="var(--amber)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M24 8l3.6 9.4L37 21l-9.4 3.6L24 34l-3.6-9.4L11 21l9.4-3.6z"/>' +
      '<path d="M36 32l1.6 4.2L42 38l-4.4 1.8L36 44l-1.6-4.2L30 38l4.4-1.8z"/></svg>'
  },
  {
    id: 'leaf',
    name: '叶灵',
    type: 'grass',
    typeZh: '草',
    rarity: 'common',
    desc: '每天来都会掉一片叶子',
    perk: { type: 'none', value: 0 },
    weight: 14,
    art:
      '<svg viewBox="0 0 48 48" fill="none" stroke="var(--accent-2)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M38 10C22 11 12 19 12 30c0 4 2 7 5 8 10 2 21-8 21-28z"/><path d="M18 36c5-8 11-14 18-18"/></svg>'
  },
  {
    id: 'owl',
    name: '猫头鹰',
    type: 'flying',
    typeZh: '飞行',
    rarity: 'rare',
    desc: '道具价格 -2 ✦',
    perk: { type: 'toolDiscount', value: 2 },
    weight: 30,
    art:
      '<svg viewBox="0 0 48 48" fill="none" stroke="var(--sky)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M12 18c0-6 5-10 12-10s12 4 12 10v9c0 7-5 12-12 12s-12-5-12-12z"/>' +
      '<path d="M12 18l-4-6 7 1M36 18l4-6-7 1"/><circle cx="19" cy="24" r="3.2"/><circle cx="29" cy="24" r="3.2"/>' +
      '<circle cx="19" cy="24" r="1.1" fill="var(--sky)"/><circle cx="29" cy="24" r="1.1" fill="var(--sky)"/>' +
      '<path d="M24 28l-2 3h4z"/></svg>'
  },
  {
    id: 'dragon',
    name: '拼读龙',
    type: 'dragon',
    typeZh: '龙',
    rarity: 'rare',
    desc: '自动发音语速更慢更清楚',
    perk: { type: 'slowSpeak', value: 1 },
    weight: 28,
    art:
      '<svg viewBox="0 0 48 48" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M10 34c0-9 6-16 15-16 6 0 10 3 12 7"/><path d="M37 25l5-4-1 7"/>' +
      '<path d="M15 22c-2-4-1-8 2-8s3 4 1 8z"/><circle cx="31" cy="26" r="1.4" fill="var(--accent)"/>' +
      '<path d="M20 34c3 3 7 4 11 3"/><path d="M24 34v4M30 37l-2 3"/></svg>'
  },
  {
    id: 'fox',
    name: '灵狐',
    type: 'dark',
    typeZh: '恶',
    rarity: 'rare',
    desc: '翻牌得到的星币 +1',
    perk: { type: 'flipBonus', value: 1 },
    weight: 24,
    art:
      '<svg viewBox="0 0 48 48" fill="none" stroke="var(--amber)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M8 14l4 8c-2 8 3 14 12 14s14-6 12-14l4-8-9 3c-4-2-10-2-14 0z"/>' +
      '<circle cx="19" cy="26" r="1.5" fill="var(--amber)"/><circle cx="29" cy="26" r="1.5" fill="var(--amber)"/>' +
      '<path d="M24 31v3"/></svg>'
  },
  {
    id: 'deer',
    name: '鹿鸣',
    type: 'normal',
    typeZh: '一般',
    rarity: 'rare',
    desc: '每日首通额外 +1 ✦',
    perk: { type: 'firstClearBonus', value: 1 },
    weight: 18,
    art:
      '<svg viewBox="0 0 48 48" fill="none" stroke="var(--accent-ink)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M24 18c-6 0-10 4-10 10 0 8 5 12 10 12s10-4 10-12c0-6-4-10-10-10z"/>' +
      '<path d="M18 18c-3-6-6-7-6-7M18 18c1-5-1-8-1-8M30 18c3-6 6-7 6-7M30 18c-1-5 1-8 1-8"/>' +
      '<circle cx="20" cy="29" r="1.4" fill="var(--accent-ink)"/><circle cx="28" cy="29" r="1.4" fill="var(--accent-ink)"/></svg>'
  },
  {
    id: 'whale',
    name: '鲸歌',
    type: 'water',
    typeZh: '水',
    rarity: 'epic',
    desc: '每日首通额外 +2 ✦',
    perk: { type: 'firstClearBonus', value: 2 },
    weight: 40,
    art:
      '<svg viewBox="0 0 48 48" fill="none" stroke="var(--sky)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M6 26c6-8 14-11 22-9 4 1 8 4 10 8-3 1-5 4-5 7-6 4-14 5-21 2-4-2-6-5-6-8z"/>' +
      '<path d="M38 25c2-4 5-5 9-4-2 3-2 6 0 8-4 1-7-1-9-4z"/>' +
      '<circle cx="16" cy="25" r="1.5" fill="var(--sky)"/><path d="M20 34c2 2 5 3 8 2"/></svg>'
  },
  {
    id: 'phoenix',
    name: '火羽',
    type: 'fire',
    typeZh: '火',
    rarity: 'epic',
    desc: '拿到 3 星时额外 +2 ✦',
    perk: { type: 'starBonus', value: 2 },
    weight: 34,
    art:
      '<svg viewBox="0 0 48 48" fill="none" stroke="var(--rose)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M24 40c-8 0-14-6-14-13 0-8 7-13 14-19 7 6 14 11 14 19 0 7-6 13-14 13z"/>' +
      '<path d="M24 34c-4 0-6-3-6-6s3-5 6-9c3 4 6 6 6 9s-2 6-6 6z"/><path d="M24 38v4"/></svg>'
  },
  {
    id: 'galaxy',
    name: '星屑',
    type: 'psychic',
    typeZh: '超能',
    rarity: 'epic',
    desc: '翻牌得到的星币 +2',
    perk: { type: 'flipBonus', value: 2 },
    weight: 26,
    art:
      '<svg viewBox="0 0 48 48" fill="none" stroke="var(--accent-2)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<circle cx="24" cy="24" r="15"/><path d="M9 24h30"/><ellipse cx="24" cy="24" rx="6" ry="15"/>' +
      '<circle cx="34" cy="14" r="2" fill="var(--accent-2)"/><circle cx="14" cy="33" r="1.5" fill="var(--accent-2)"/></svg>'
  }
];

/**
 * 全部可收集精灵：12 只原创（有专属技能 + 内联 SVG / 位图）+ 809 只外部图鉴。
 *
 * 原创 12 只是初始 / 特殊精灵，必须排在最前（图鉴「全部」第一页就能看到它们）。
 * 它们的 art 取自 `art/spirits.js` 的位图；未命中时保留表内的老 SVG 兜底，
 * 不会让图鉴出现空白。图鉴 id 与这 12 个不冲突（已逐一核对），因此
 * `spiritById()` 的 find 不会误命中。合并只在模块加载时做一次，之后所有页面共用同一份数组引用。
 */
export const SPIRITS = [
  ...SPIRITS_BASE.map((s) => ({ ...s, art: SPIRIT_ART[s.id] || s.art })),
  ...POKEDEX
];

/* ============================================================
   藤蔓皮肤（关卡地图中间那条「藤蔓」的外观）
   price 为 0 表示默认拥有；其余需用星币购买后永久持有
   ============================================================ */

export const VINES = [
  {
    id: 'default',
    name: '翡翠山径',
    price: 0,
    desc: '随主题色自适应的经典轨迹',
    colors: { stroke: 'var(--accent-soft)', bead: 'var(--accent)' },
    art:
      '<svg viewBox="0 0 48 48" fill="none" stroke="var(--accent)" stroke-width="2.4" stroke-linecap="round"><path d="M12 40C14 28 34 26 36 8"/></svg>'
  },
  {
    id: 'ocean',
    name: '冰川峡湾',
    price: 20,
    desc: '清冽冰湖青色光轨',
    colors: { stroke: 'rgba(42, 140, 181, .22)', bead: '#2A8CB5' },
    art:
      '<svg viewBox="0 0 48 48" fill="none" stroke="#2A8CB5" stroke-width="2.4" stroke-linecap="round"><path d="M12 40C14 28 34 26 36 8"/></svg>'
  },
  {
    id: 'galaxy',
    name: '紫微星轨',
    price: 40,
    desc: '暮紫星云流光山径',
    colors: { stroke: 'rgba(130, 100, 220, .24)', bead: '#8264DC' },
    art:
      '<svg viewBox="0 0 48 48" fill="none" stroke="#8264DC" stroke-width="2.4" stroke-linecap="round"><path d="M12 40C14 28 34 26 36 8"/></svg>'
  },
  {
    id: 'amber_gold',
    name: '鎏金御道',
    price: 50,
    badge: 'NEW',
    desc: '博物馆暖琥珀鎏金光轨',
    colors: { stroke: 'rgba(212, 144, 34, .24)', bead: '#D49022' },
    art:
      '<svg viewBox="0 0 48 48" fill="none" stroke="#D49022" stroke-width="2.4" stroke-linecap="round"><path d="M12 40C14 28 34 26 36 8"/></svg>'
  },
  {
    id: 'sakura',
    name: '绯樱花径',
    price: 60,
    desc: '珊瑚樱粉落英轨迹',
    colors: { stroke: 'rgba(216, 99, 126, .22)', bead: '#D8637E' },
    art:
      '<svg viewBox="0 0 48 48" fill="none" stroke="#D8637E" stroke-width="2.4" stroke-linecap="round"><path d="M12 40C14 28 34 26 36 8"/></svg>'
  },
  {
    id: 'mint_neon',
    name: '极光青碧',
    price: 65,
    badge: 'NEW',
    desc: '高饱和翡翠极光轨迹',
    colors: { stroke: 'rgba(16, 185, 129, .24)', bead: '#10B981' },
    art:
      '<svg viewBox="0 0 48 48" fill="none" stroke="#10B981" stroke-width="2.4" stroke-linecap="round"><path d="M12 40C14 28 34 26 36 8"/></svg>'
  },
  {
    id: 'obsidian_ink',
    name: '瑞士墨线',
    price: 75,
    badge: 'NEW',
    desc: '极简建筑高对比墨黑 / 象牙轨',
    colors: { stroke: 'var(--line-strong)', bead: 'var(--ink)' },
    art:
      '<svg viewBox="0 0 48 48" fill="none" stroke="var(--ink)" stroke-width="2.4" stroke-linecap="round"><path d="M12 40C14 28 34 26 36 8"/></svg>'
  },
  {
    id: 'sunset_coral',
    name: '日落熔金',
    price: 85,
    badge: 'NEW',
    desc: '暮霞赤金探险轨迹',
    colors: { stroke: 'rgba(223, 100, 62, .24)', bead: '#DF643E' },
    art:
      '<svg viewBox="0 0 48 48" fill="none" stroke="#DF643E" stroke-width="2.4" stroke-linecap="round"><path d="M12 40C14 28 34 26 36 8"/></svg>'
  }
];

/* ============================================================
   答对音效包（供 sfx.js 程序化合成，无音频资源）
   notes 为相对频率倍率：1 = 基准音
   ============================================================ */

export const SFX_PACKS = [
  {
    id: 'default',
    name: '清风双音',
    price: 0,
    desc: '柔和克制的正弦双音',
    wave: 'sine',
    correct: [1, 1.335],
    wrong: [1, 0.667],
    duration: 0.09
  },
  {
    id: 'piano',
    name: '大调钢琴',
    price: 15,
    desc: '干净温暖的三度分解和弦',
    wave: 'triangle',
    correct: [1, 1.26, 1.5],
    wrong: [1, 0.75],
    duration: 0.12
  },
  {
    id: 'xylophone',
    name: '清脆木琴',
    price: 15,
    desc: '轻盈短促的木质敲击',
    wave: 'square',
    correct: [1.5, 2],
    wrong: [1.2, 0.9],
    duration: 0.06
  },
  {
    id: 'cute',
    name: '元气气泡',
    price: 15,
    desc: '轻快跃动的高音小气泡',
    wave: 'sine',
    correct: [1.8, 2.4],
    wrong: [1.2, 0.8],
    duration: 0.07
  },
  {
    id: 'kalimba',
    name: '拇指琴',
    price: 25,
    badge: 'NEW',
    desc: '空灵温润的五声泛音',
    wave: 'triangle',
    correct: [1, 1.125, 1.5],
    wrong: [1, 0.75],
    duration: 0.13
  },
  {
    id: 'chime',
    name: '京都风铃',
    price: 30,
    badge: 'NEW',
    desc: '清透晶莹的高频风铃和弦',
    wave: 'sine',
    correct: [1.5, 1.875, 2.25],
    wrong: [1.1, 0.85],
    duration: 0.14
  },
  {
    id: 'arcade',
    name: '复古街机',
    price: 35,
    badge: 'NEW',
    desc: '8-bit 轻快上行通关琶音',
    wave: 'square',
    correct: [1, 1.25, 1.5, 2],
    wrong: [0.9, 0.7],
    duration: 0.055
  }
];

/* ============================================================
   星星掉落特效（结算页实时生效）
   ============================================================ */

export const STAR_FX = [
  { id: 'default', name: '经典实星', price: 0, desc: '温润克制的默认星徽', anim: 'none' },
  { id: 'gold', name: '鎏金耀斑', price: 25, desc: '点亮时迸发暖琥珀辉光', anim: 'gold' },
  { id: 'rainbow', name: '棱镜虹光', price: 25, desc: '三星逐颗流转多彩霓虹', anim: 'rainbow' },
  { id: 'aurora', name: '极光脉冲', price: 35, badge: 'NEW', desc: '翡翠与天青极光呼吸光晕', anim: 'aurora' },
  { id: 'sakura_fx', name: '落樱星芒', price: 45, badge: 'NEW', desc: '绯樱微光轻旋绽放', anim: 'sakura_fx' },
  { id: 'supernova', name: '超新星环', price: 60, badge: 'NEW', desc: '高能星环脉冲 + 鎏金连闪', anim: 'supernova' }
];

/* ============================================================
   闯关道具
   ============================================================ */

export const TOOLS = [
  { id: 'fifty', name: '五五开', tag: '排除干扰', price: 8, desc: '直接划掉两个错误选项', limit: 1 },
  { id: 'initial', name: '首字母提示', tag: '拼写线索', price: 5, desc: '揭示答案单词首字母与词长', limit: 2 },
  { id: 'reroll', name: '临场换题', tag: '重抽新词', price: 6, desc: '更换一道同关卡难度新题', limit: 2 }
];

/* ============================================================
   称号（按累计关卡星数，0–90）
   ============================================================ */

export const TITLES = [
  { min: 0, max: 19, name: '词汇新苗' },
  { min: 20, max: 49, name: '词汇学徒' },
  { min: 50, max: 74, name: '词汇达人' },
  { min: 75, max: 90, name: '词汇大师' }
];

/** 关卡星上限（30 关 × 3 星） */
export const MAX_STARS = 90;

/* ============================================================
   记忆树
   ============================================================ */

export const TREE = {
  /** 一滴水 / 一份阳光的星币价格 */
  costDrop: 5,
  costSun: 5,
  /** 每滴水 / 每份阳光增加的成长值 */
  growthWater: 6,
  growthSun: 10,
  /** 结果后摘果获得的星币 */
  harvestCoins: 5,
  /** 两次摘果的最小间隔（毫秒）：24 小时 */
  harvestGap: 86400000,
  /** 五个阶段：名字 + 进入该阶段所需的成长值 */
  stages: [
    { name: '种子', need: 0 },
    { name: '幼苗', need: 30 },
    { name: '小树', need: 80 },
    { name: '开花', need: 160 },
    { name: '结果', need: 260 }
  ]
};

/* ============================================================
   幸运翻牌
   ============================================================ */

export const FLIP = {
  /** 每日免费次数 */
  freePerDay: 1,
  /** 加翻一次的价格 */
  paidCost: 5,
  /** 每次翻牌的奖池（按权重随机；coins 用 [min, max] 区间） */
  pool: [
    { id: 'coin_s', name: '星币', kind: 'coins', min: 3, max: 8, weight: 40, art: 'var(--amber)' },
    { id: 'coin_l', name: '星币', kind: 'coins', min: 10, max: 15, weight: 12, art: 'var(--amber)' },
    { id: 'dust_s', name: '精灵碎片', kind: 'dust', min: 5, max: 10, weight: 26, art: 'var(--sky)' },
    { id: 'dust_l', name: '精灵碎片', kind: 'dust', min: 12, max: 20, weight: 10, art: 'var(--sky)' },
    { id: 'dust_epic', name: '史诗碎片', kind: 'dust', min: 3, max: 3, weight: 6, art: 'var(--rose)' },
    { id: 'tool', name: '随机道具', kind: 'tool', weight: 6, art: 'var(--accent)' }
  ]
};

/* ============================================================
   便捷查表（逻辑文件用这些函数，避免到处 find）
   ============================================================ */

export const spiritById = (id) => SPIRITS.find((s) => s.id === id) || null;
export const vineById = (id) => VINES.find((v) => v.id === id) || VINES[0];
export const sfxPackById = (id) => SFX_PACKS.find((p) => p.id === id) || SFX_PACKS[0];
export const starFxById = (id) => STAR_FX.find((f) => f.id === id) || STAR_FX[0];
export const toolById = (id) => TOOLS.find((t) => t.id === id) || null;

/** 累计星数对应的称号（数据表驱动，新增分档只改表） */
export function titleOf(stars) {
  const n = Math.max(0, Number(stars) || 0);
  return TITLES.find((t) => n >= t.min && n <= t.max) || TITLES[TITLES.length - 1];
}

/** 装扮总表：商店页按类型取用，避免在视图里写死四张表 */
export const COSMETICS = {
  vine: VINES,
  sfx: SFX_PACKS,
  fx: STAR_FX
};

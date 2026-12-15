import { BOOKS, ALL_WORDS, WORD_MAP, getBook } from '../data/books.js';
import { DAY, blankCard, schedule, retention, stateLabel, migrateCard, memTierOf } from './srs.js';
import {
  SPIRITS,
  spiritById,
  DRAW_COST,
  PITY_MAX,
  DUST_COST,
  RARITY,
  TREE,
  FLIP,
  TOOLS,
  COSMETICS,
  titleOf
} from '../data/rewards.js';
import {
  starsOf,
  isPassed,
  levelStars,
  MODES,
  modeOf,
  DEFAULT_MODE,
  maxLevelsOf,
  LEVEL_QCOUNT
} from './challenge.js';

const KEY = 'wordhive.app.v1';
const round = (v, n) => { const p = 10 ** n; return Math.round(v * p) / p; };
const listeners = new Set();

const DEFAULTS = {
  version: 3,
  createdAt: 0,
  settings: {
    bookId: 'kaoyan',
    dailyNew: 20,
    flexible: true,
    remindAt: '20:00',
    ttsRate: 0.9,
    autoSpeak: true,
    accent: 'us',
    onlineVoice: true,
    dark: false,
    palette: 'green',
    /* 视频课在线地址前缀：填了之后按「前缀 + 文件名」在线播放 */
    videoBase: '',
    sensitivity: 'standard',
    /* 背词模式：
       - 'swipe'  上下刷词（默认）＝滑动卡片，按停留时长自动判定，底部三档按钮兜底修正
       - 'choose' 选择模式＝完全不看停留时间，必须点「不认识 / 模糊 / 认识」才进下一张，滑动无效
       对学习新词、复习、收藏队列一律生效。 */
    recallMode: 'swipe',
    showDwell: true,
    api: { base: 'https://open.bigmodel.cn/api/paas/v4', key: '', model: 'glm-4-flash' },
    watchSite: '',
    targetRetention: 0.9,
    /* 每日复习上限（含重学词）；0 = 不限。演示/统计接口默认仍返回全部到期词 */
    reviewDailyMax: 60,
    notifySmart: true,
    notifyMax: 2,
    notifyTone: 'gentle',
    /* 仅在有到期词时提醒：默认关，清完复习的日子仍保留一条基线提醒，避免用户彻底失联 */
    notifyOnlyDue: false,
    /* 是否已经在启动时走过一次通知授权流程：true 后不再自动弹系统权限框 */
    notifyAsked: false,
    /* 闯关模式设置：与 settings 其余项同源持久化（闯关页与「我的」双向同步）。
       qCount 固定 20，换档 UI 已删除——字段保留是为了兼容旧备份。 */
    challenge: {
      qCount: LEVEL_QCOUNT, // 每关题数：固定 20
      sound: true // 对/错音效开关，与全局 autoSpeak（读单词）互相独立
    }
  },
  cards: {},
  favs: [],
  days: {},
  lastRemind: '',
  notifyLog: [],
  demo: false,
  /* 闯关模式数据：关卡星（成就，不可消费）+ 星币（流通）+ 收集与养成。
     v1.8 起进度按模式拆分：progress[modeId] = { '1': rec, ... }，
     旧扁平 levels 在 withChallengeDefaults 里迁移到 progress.cet6。 */
  challengeState: {
    mode: DEFAULT_MODE, // 当前模式 id（非法值归一回 DEFAULT_MODE）
    progress: {}, // { [modeId]: { '1': { stars, bestAccuracy, attempts, lastAt } } }
    history: [], // 最近 20 次关卡记录（条目含 mode 字段）
    coins: 0, // 星币余额
    coinDay: '', // 星币每日计数归属日（dateKey）
    coinDaily: { review: 0, firstClear: 0, reviewWords: 0 }, // 当日已领次数 / 已清复习词数
    coinLog: [], // 星币流水，便于排查
    spirits: {}, // { [spiritId]: { count, obtainedAt } }
    spiritDust: 0, // 精灵碎片
    pity: 0, // 扭蛋保底计数，满 10 必出稀有及以上
    equippedSpirit: '', // 当前出战精灵 id（同时只生效 1 只）
    tree: { water: 0, sun: 0, growth: 0, stage: 0, lastHarvest: '' },
    ownedCosmetics: [], // 已购装扮 id
    equipped: { vine: 'default', sfx: 'default', fx: 'default' },
    flipDay: '', // 幸运翻牌归属日
    flipFreeUsed: false // 当日免费翻是否已用
  }
};

/** 老用户可能存了空串 base/model：合并后补回默认值，密钥永远不设默认 */
function withApiDefaults(settings) {
  const api = { ...DEFAULTS.settings.api, ...((settings || {}).api || {}) };
  if (!String(api.base || '').trim()) api.base = DEFAULTS.settings.api.base;
  if (!String(api.model || '').trim()) api.model = DEFAULTS.settings.api.model;
  return { ...(settings || {}), api };
}

function migrateState(s) {
  /* 背词模式：v3 之前的存档没有这个字段（旧备份、手工改坏的 JSON 同理），
     缺省 / 非法值一律归一到上下刷词。这一句必须在下面的 early return 之前。 */
  if (s.settings && s.settings.recallMode !== 'choose') s.settings.recallMode = 'swipe';
  const cards = Object.values(s.cards || {});
  const need = s.version < 3 || cards.some((c) => c && (
    c.alg !== 3
    || !(Number(c.s) > 0)
    || !(Number(c.d) >= 1)
    || !(Number(c.relearnStep) >= -1)
    || c.lastG == null
  ));
  if (!need) return;
  Object.keys(s.cards || {}).forEach((id) => { s.cards[id] = migrateCard(s.cards[id]); });
  s.version = 3;
}

/** 非负整数，脏数据一律归零 */
const int0 = (v) => {
  const n = Math.round(Number(v) || 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** 取字符串，非字符串一律回落到兜底值 */
const str = (v, fallback = '') => (typeof v === 'string' ? v : fallback);

/**
 * 老版本可能存了 `passedLevels: N`（已通关数）。
 * 换算成前 N 关各 2 星 —— 至少保住用户进度，不要直接丢弃。
 * 旧扁平进度一律归属默认模式（cet6）。
 * @param {number} passed
 * @returns {object} levels
 */
function migratePassedLevels(passed) {
  const max = maxLevelsOf(DEFAULT_MODE);
  const n = Math.min(max, Math.max(0, Math.round(Number(passed) || 0)));
  const levels = {};
  for (let i = 1; i <= n; i += 1) {
    levels[String(i)] = { stars: 2, bestAccuracy: 0.6, attempts: 1, lastAt: 0 };
  }
  return levels;
}

/**
 * 单条关卡记录归一：星钳到 0–3、正确率钳到 0–1、计数归零兜底。
 * @param {object} rec 原始记录
 * @returns {object} 干净的关卡记录
 */
function normalizeLevelRec(rec) {
  const stars = Math.min(3, Math.max(0, Math.round(Number(rec.stars) || 0)));
  const acc = Number(rec.bestAccuracy);
  return {
    stars,
    bestAccuracy: Number.isFinite(acc) ? Math.min(1, Math.max(0, acc)) : 0,
    attempts: int0(rec.attempts),
    lastAt: int0(rec.lastAt)
  };
}

/**
 * 归一一个模式的关卡进度：键必须是 1..该模式 maxLevels 内的整数，其余丢弃。
 * @param {object} src 原始 levels 对象
 * @param {string} modeId 模式 id
 * @returns {object} 干净的 levels 对象
 */
function normalizeProgressLevels(src, modeId) {
  const max = maxLevelsOf(modeId);
  const out = {};
  if (!src || typeof src !== 'object' || Array.isArray(src)) return out;
  Object.keys(src).forEach((k) => {
    const n = Math.round(Number(k));
    const rec = src[k];
    if (!Number.isFinite(n) || n < 1 || n > max || !rec || typeof rec !== 'object') return;
    out[String(n)] = normalizeLevelRec(rec);
  });
  return out;
}

/**
 * 补齐 / 归一闯关相关字段（老存档、旧备份、手工改坏的 JSON 都要能进来）。
 * 只做「缺什么补什么 + 脏值归一」，不猜测用户意图、不丢进度。
 *
 * @param {object} target 完整 state（会被原地补字段）
 * @returns {object} 同一个 target
 */
function withChallengeDefaults(target) {
  const s = target || {};
  /* ---- settings.challenge ---- */
  const settings = s.settings || (s.settings = {});
  const rawChallenge = settings.challenge && typeof settings.challenge === 'object' ? settings.challenge : {};
  /* qCount 固定 20：换档 UI 已删除，旧存档里的任何档位一律归一到 20 */
  settings.challenge = { qCount: LEVEL_QCOUNT, sound: rawChallenge.sound !== false };

  /* ---- challengeState ---- */
  const raw = s.challengeState && typeof s.challengeState === 'object' ? s.challengeState : {};

  /* ---- 各模式进度 progress ---- */
  const progressSrc = raw.progress && typeof raw.progress === 'object' && !Array.isArray(raw.progress) ? raw.progress : {};
  const progress = {};
  MODES.forEach((m) => {
    progress[m.id] = normalizeProgressLevels(progressSrc[m.id], m.id);
  });

  /* 旧扁平 levels 迁移：归一后合并进默认模式（旧数据优先，覆盖同键），
     迁移完即丢弃，存档里不再保留扁平 levels。 */
  const legacySrc = raw.levels && typeof raw.levels === 'object' && !Array.isArray(raw.levels) ? raw.levels : null;
  if (legacySrc && Object.keys(legacySrc).length) {
    const legacy = normalizeProgressLevels(legacySrc, DEFAULT_MODE);
    if (raw.passedLevels != null) Object.assign(legacy, migratePassedLevels(raw.passedLevels));
    Object.assign(progress[DEFAULT_MODE], legacy);
  } else if (raw.passedLevels != null) {
    Object.assign(progress[DEFAULT_MODE], migratePassedLevels(raw.passedLevels));
  }

  const daily = raw.coinDaily && typeof raw.coinDaily === 'object' ? raw.coinDaily : {};
  const tree = raw.tree && typeof raw.tree === 'object' ? raw.tree : {};
  const equipped = raw.equipped && typeof raw.equipped === 'object' ? raw.equipped : {};
  const spirits = raw.spirits && typeof raw.spirits === 'object' && !Array.isArray(raw.spirits) ? raw.spirits : {};
  const spiritsClean = {};
  Object.keys(spirits).forEach((id) => {
    if (!spiritById(id)) return; // 表里已删除的精灵直接丢弃，避免图鉴出现空条目
    const rec = spirits[id] || {};
    spiritsClean[id] = { count: Math.max(1, int0(rec.count)), obtainedAt: int0(rec.obtainedAt) };
  });

  const owned = Array.isArray(raw.ownedCosmetics)
    ? raw.ownedCosmetics.filter((id) => typeof id === 'string' && id)
    : [];

  s.challengeState = {
    mode: MODES.some((m) => m.id === raw.mode) ? raw.mode : DEFAULT_MODE,
    progress,
    history: Array.isArray(raw.history)
      ? raw.history.filter((h) => h && typeof h === 'object').slice(0, 20)
      : [],
    coins: int0(raw.coins),
    coinDay: str(raw.coinDay),
    coinDaily: {
      review: int0(daily.review),
      firstClear: int0(daily.firstClear),
      reviewWords: int0(daily.reviewWords)
    },
    coinLog: Array.isArray(raw.coinLog) ? raw.coinLog.slice(-40) : [],
    spirits: spiritsClean,
    spiritDust: int0(raw.spiritDust),
    pity: Math.min(PITY_MAX - 1, int0(raw.pity)),
    equippedSpirit: spiritsClean[str(raw.equippedSpirit)] ? str(raw.equippedSpirit) : '',
    tree: {
      water: int0(tree.water),
      sun: int0(tree.sun),
      growth: int0(tree.growth),
      stage: Math.min(TREE.stages.length - 1, int0(tree.stage)),
      lastHarvest: str(tree.lastHarvest)
    },
    ownedCosmetics: owned,
    equipped: {
      vine: pickCosmetic('vine', equipped.vine, owned),
      sfx: pickCosmetic('sfx', equipped.sfx, owned),
      fx: pickCosmetic('fx', equipped.fx, owned)
    },
    flipDay: str(raw.flipDay),
    flipFreeUsed: raw.flipFreeUsed === true
  };
  return s;
}

/**
 * 装扮 id 归一：默认装扮（price 0）始终可用，其余必须在 owned 列表里。
 * 表里不存在的 id 一律回落到该类型的默认装扮。
 */
function pickCosmetic(type, id, owned) {
  const list = COSMETICS[type] || [];
  const fallback = (list[0] && list[0].id) || 'default';
  const item = list.find((x) => x.id === id);
  if (!item) return fallback;
  if (Number(item.price) === 0 || owned.includes(item.id)) return item.id;
  return fallback;
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULTS);
    const parsed = JSON.parse(raw);
    const next = {
      ...structuredClone(DEFAULTS),
      ...parsed,
      settings: withApiDefaults({ ...DEFAULTS.settings, ...(parsed.settings || {}) }),
      cards: parsed.cards || {},
      favs: Array.isArray(parsed.favs) ? parsed.favs : [],
      days: parsed.days || {}
    };
    /* 闯关字段补齐必须在 migrateState 之前：老存档没有这些字段 */
    withChallengeDefaults(next);
    migrateState(next);
    return next;
  } catch {
    return structuredClone(DEFAULTS);
  }
}

const state = load();
if (!state.createdAt) state.createdAt = Date.now();
/* 旧版本备份没有 accent 字段；非法值也一并归一，避免把所有发音判成英音 */
if (state.settings.accent !== 'uk') state.settings.accent = 'us';

let timer = null;
function persist() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* 存储满或被禁用时静默降级，不影响当前会话 */
    }
  }, 120);
}

function emit() {
  persist();
  listeners.forEach((fn) => {
    try {
      fn(state);
    } catch (err) {
      console.error(err);
    }
  });
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getState() {
  return state;
}

export function update(mutator, silent = false) {
  mutator(state);
  if (silent) persist();
  else emit();
}

/* ---------------- 日期 ---------------- */
export const dateKey = (d = new Date()) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

const today = () => dateKey();

function touchDay() {
  const key = today();
  if (!state.days[key]) state.days[key] = { learn: 0, review: 0 };
  return state.days[key];
}

/* ---------------- 词书与队列 ---------------- */
export function currentBook() {
  return getBook(state.settings.bookId);
}

export function bookWords(bookId = state.settings.bookId) {
  return getBook(bookId).words;
}

export function bookProgress(bookId = state.settings.bookId) {
  const words = bookWords(bookId);
  const learned = words.filter((w) => state.cards[w.id]).length;
  const mastered = words.filter((w) => state.cards[w.id]?.state === 'mastered').length;
  return { total: words.length, learned, mastered, pct: words.length ? learned / words.length : 0 };
}

/** 今日新词：本书里还没学过的词 */
/**
 * 今日新词队列。
 *
 * 词库里若有「句子级词条」（`w.sent`，如六级写作的整句表达），每组固定留
 * `SENT_QUOTA` 个名额给句子——否则按词库顺序排在前面的单词永远先被背走，
 * 句子要等好几天才轮到。句子不够时名额自动还给普通词。
 */
const SENT_QUOTA = 4;

export function newQueue(limit = state.settings.dailyNew) {
  const n = Math.max(0, limit);
  const words = bookWords().filter((w) => !state.cards[w.id]);
  const plain = words.filter((w) => !w.sent);
  const sents = words.filter((w) => w.sent);
  if (!sents.length) return plain.slice(0, n);

  const takeSent = Math.min(sents.length, Math.min(SENT_QUOTA, n));
  const takePlain = Math.min(plain.length, n - takeSent);
  /* 普通词不够时，用剩下的句子补满 */
  const extraSent = Math.min(sents.length - takeSent, n - takeSent - takePlain);
  return [...plain.slice(0, takePlain), ...sents.slice(0, takeSent + extraSent)];
}

export function newLeft() {
  return bookWords().filter((w) => !state.cards[w.id]).length;
}

export function learnedToday() {
  return state.days[today()]?.learn || 0;
}

/**
 * 到期复习队列。
 *
 * @param {number} [now] 基准时间（毫秒）
 * @param {object} [opts]
 * @param {number} [opts.limit=Infinity] 最多返回多少条（统计/通知不传 = 全部）
 * @param {boolean} [opts.strengthFirst=false] true 时按记忆持久度升序（弱词先复习），
 *   同档再按 due 升序；复习页显式传 true。
 * @returns {{word: object, card: object}[]}
 */
export function dueQueue(now = Date.now(), { limit = Infinity, strengthFirst = false } = {}) {
  const list = Object.entries(state.cards)
    .filter(([, c]) => c.due <= now)
    .map(([id, c]) => ({ word: WORD_MAP.get(id), card: c }))
    .filter((x) => x.word)
    .sort((a, b) => {
      if (strengthFirst) {
        const byTier = memTierOf(a.card) - memTierOf(b.card);
        if (byTier) return byTier;
      }
      return a.card.due - b.card.due;
    });
  const n = Number(limit);
  return Number.isFinite(n) && n >= 0 ? list.slice(0, n) : list;
}

/**
 * 今日复习计划：配额、已完成量、还能排多少。
 *
 * `reviewDailyMax` 是每日最多「开始复习」的到期词数（0 = 不限）。
 * doneToday 取 `state.days[today].review`（当天所有复习判定，含重学链）。
 *
 * @param {number} [now]
 * @returns {{dueTotal:number, planned:number, doneToday:number, limit:number, remaining:number, unlimited:boolean}}
 */
export function reviewPlan(now = Date.now()) {
  const nowMs = Number(now) || Date.now();
  const dueTotal = dueQueue(nowMs).length;
  const rawLimit = Math.max(0, Math.round(Number(state.settings.reviewDailyMax) || 0));
  const limit = rawLimit || Infinity;
  const doneToday = int0((state.days[dateKey(nowMs)] || {}).review);
  /* 今日计划 = 已复习 + 剩余到期，再按上限截断；remaining 是还能排进 deck 的量 */
  const planned = Math.min(doneToday + dueTotal, limit);
  const remaining = Math.max(0, planned - doneToday);
  return { dueTotal, planned, doneToday, limit, remaining, unlimited: !rawLimit };
}

export function upcomingQueue(now = Date.now()) {
  return Object.entries(state.cards)
    .filter(([, c]) => c.due > now)
    .map(([id, c]) => ({ word: WORD_MAP.get(id), card: c }))
    .filter((x) => x.word)
    .sort((a, b) => a.card.due - b.card.due);
}

export function favWords() {
  return state.favs.map((id) => WORD_MAP.get(id)).filter(Boolean);
}

export function isFav(id) {
  return state.favs.includes(id);
}

export function toggleFav(id) {
  const i = state.favs.indexOf(id);
  if (i >= 0) state.favs.splice(i, 1);
  else state.favs.unshift(id);
  emit();
  return state.favs.includes(id);
}

/* ---------------- 评分写入 ---------------- */
export function gradeWord(id, grade, meta = {}) {
  const word = WORD_MAP.get(id);
  if (!word) return null;
  const prev = state.cards[id];
  const next = schedule(prev || blankCard(), grade, Date.now(), state.settings.targetRetention);
  next.auto = !!meta.auto;
  next.dwell = Math.round(meta.dwell || 0);
  next.grade = grade;
  state.cards[id] = next;

  const day = touchDay();
  if (prev) day.review += 1;
  else day.learn += 1;

  state.lastGrade = { id, grade, at: Date.now(), auto: !!meta.auto };
  emit();
  return next;
}

export function clearCard(id) {
  delete state.cards[id];
  emit();
}

/* ---------------- 统计 ---------------- */
export function stats() {
  const cards = Object.values(state.cards);
  const counts = { new: 0, learning: 0, review: 0, mastered: 0 };
  cards.forEach((c) => {
    counts[stateLabel(c).key] += 1;
  });
  const book = currentBook();
  counts.new = Math.max(0, book.words.length - cards.filter((c) => book.words.some((w) => w.id === c.id)).length);

  const day = state.days[today()] || { learn: 0, review: 0 };
  const totalLearned = cards.length;
  const avgRetention = cards.length
    ? cards.reduce((sum, c) => sum + retention(c), 0) / cards.length
    : 0;
  const avgStability = cards.length ? round(cards.reduce((a, c) => a + (Number(c.s) || 0), 0) / cards.length, 2) : 0;
  const avgDifficulty = cards.length ? round(cards.reduce((a, c) => a + (Number(c.d) || 0), 0) / cards.length, 1) : 0;

  return {
    counts,
    today: day,
    totalLearned,
    favCount: state.favs.length,
    avgRetention,
    avgStability,
    avgDifficulty,
    streak: streak(),
    dueCount: dueQueue().length
  };
}

export function streak() {
  let n = 0;
  const cursor = new Date();
  const has = (key) => {
    const d = state.days[key];
    return d && d.learn + d.review > 0;
  };
  if (!has(dateKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  for (let i = 0; i < 400; i += 1) {
    if (!has(dateKey(cursor))) break;
    n += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return n;
}

export function weekSeries() {
  const out = [];
  const labels = ['日', '一', '二', '三', '四', '五', '六'];
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const rec = state.days[dateKey(d)] || { learn: 0, review: 0 };
    out.push({ label: i === 0 ? '今天' : labels[d.getDay()], ...rec, key: dateKey(d) });
  }
  return out;
}

/** 未来 7 天的到期分布 */
export function dueForecast() {
  const now = Date.now();
  const out = [];
  for (let i = 0; i < 7; i += 1) {
    const start = now + i * DAY;
    const end = start + DAY;
    const n = Object.values(state.cards).filter((c) => c.due >= start && c.due < end).length;
    out.push({ day: i, n });
  }
  return out;
}

/* ---------------- 设置 ---------------- */
export function recordNotify(at = Date.now()) {
  update((s) => {
    if (!Array.isArray(s.notifyLog)) s.notifyLog = [];
    s.notifyLog.push(at);
    if (s.notifyLog.length > 20) s.notifyLog = s.notifyLog.slice(-20);
  }, true);
}

export function setSetting(path, value) {
  const keys = path.split('.');
  let obj = state.settings;
  for (let i = 0; i < keys.length - 1; i += 1) obj = obj[keys[i]];
  obj[keys[keys.length - 1]] = value;
  emit();
}

export function switchBook(id) {
  if (!BOOKS.some((b) => b.id === id)) return;
  state.settings.bookId = id;
  emit();
}

/* ---------------- 背词模式 ---------------- */

/**
 * 当前背词模式（永远是合法值）。
 * @returns {'swipe'|'choose'} swipe 上下刷词 / choose 选择模式
 */
export function recallMode() {
  return state.settings.recallMode === 'choose' ? 'choose' : 'swipe';
}

/**
 * 切换背词模式（「我的」页分段控件调用）。
 * 非法值归一到 swipe；写入后立即持久化并广播，study 视图据此重挂卡片队列。
 * @param {'swipe'|'choose'} mode
 * @returns {'swipe'|'choose'} 实际生效的模式
 */
export function setRecallMode(mode) {
  const next = mode === 'choose' ? 'choose' : 'swipe';
  state.settings.recallMode = next;
  emit();
  return next;
}

/* ---------------- 数据 ---------------- */
export function exportData() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `wordhive-backup-${today()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function importData(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result));
        if (!data.cards || !data.settings) throw new Error('格式不正确');
        state.cards = data.cards;
        state.settings = withApiDefaults({ ...DEFAULTS.settings, ...data.settings });
        if (state.settings.accent !== 'uk') state.settings.accent = 'us';
        state.favs = data.favs || [];
        state.days = data.days || {};
        /* 旧备份没有 challengeState：整块补默认；有但不完整的按字段归一 */
        state.challengeState = data.challengeState && typeof data.challengeState === 'object'
          ? data.challengeState
          : structuredClone(DEFAULTS.challengeState);
        withChallengeDefaults(state);
        migrateState(state);
        emit();
        resolve(true);
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = reject;
    reader.readAsText(file);
  });
}

export function resetAll() {
  localStorage.removeItem(KEY);
  const fresh = structuredClone(DEFAULTS);
  fresh.createdAt = Date.now();
  Object.keys(state).forEach((k) => delete state[k]);
  Object.assign(state, fresh);
  emit();
}

/* ---------------- 演示数据（?demo=1） ---------------- */
export function seedDemo() {
  if (state.demo) return;
  const now = Date.now();
  const words = BOOKS[0].words.slice(0, 8);
  const plan = [
    { interval: 34, state: 'mastered', ago: 9, reps: 5 },
    { interval: 26, state: 'mastered', ago: 12, reps: 4 },
    { interval: 4, state: 'review', due: -2.3, reps: 3 },
    { interval: 3, state: 'review', due: -1.2, reps: 3 },
    { interval: 2, state: 'review', due: -0.2, reps: 2 },
    { interval: 1, state: 'review', due: -0.1, reps: 2 },
    { interval: 0.4, state: 'learning', due: 0.08, reps: 1 },
    { interval: 0.5, state: 'learning', due: 0.2, reps: 1 }
  ];
  words.forEach((w, i) => {
    const p = plan[i];
    const due = p.due !== undefined ? now + p.due * DAY : now + p.interval * DAY;
    const ago = p.ago !== undefined ? p.ago : Math.max(0.3, p.interval * 0.7);
    state.cards[w.id] = migrateCard({
      ...blankCard(),
      state: p.state,
      interval: p.interval,
      ease: 2.4 + (i % 3) * 0.1,
      reps: p.reps,
      lapses: i % 3 === 0 ? 1 : 0,
      last: now - ago * DAY,
      due,
      hist: []
    });
  });
  state.favs = [BOOKS[0].words[2]?.id, BOOKS[0].words[3]?.id, BOOKS[0].words[5]?.id].filter(Boolean);
  const counts = [
    { learn: 12, review: 18 },
    { learn: 20, review: 26 },
    { learn: 8, review: 12 },
    { learn: 22, review: 30 },
    { learn: 15, review: 24 },
    { learn: 10, review: 16 },
    { learn: 12, review: 28 }
  ];
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    state.days[dateKey(d)] = counts[6 - i];
  }
  /* 演示闯关进度：前 4 关已通关、第 5 关待挑战、少量星币/碎片与 4 只精灵，方便预览全链路 */
  const cs = state.challengeState;
  cs.mode = DEFAULT_MODE;
  cs.progress[DEFAULT_MODE] = {
    1: { stars: 3, bestAccuracy: 0.95, attempts: 1, lastAt: now - 3 * DAY },
    2: { stars: 3, bestAccuracy: 0.9, attempts: 1, lastAt: now - 2 * DAY },
    3: { stars: 2, bestAccuracy: 0.75, attempts: 2, lastAt: now - DAY },
    4: { stars: 3, bestAccuracy: 0.85, attempts: 1, lastAt: now - 3600000 * 5 }
  };
  cs.coins = 128;
  cs.spiritDust = 36;
  cs.pity = 4;
  cs.spirits = {
    sprout: { count: 2, obtainedAt: now - 3 * DAY },
    owl: { count: 1, obtainedAt: now - 2 * DAY },
    sparkle: { count: 1, obtainedAt: now - DAY },
    fox: { count: 1, obtainedAt: now - 3600000 * 6 }
  };
  cs.equippedSpirit = 'owl';
  cs.tree = { water: 5, sun: 4, growth: 70, stage: 1, lastHarvest: '' };
  state.demo = true;
  emit();
}

export function allWords() {
  return ALL_WORDS;
}

/* ============================================================
   闯关模式：数据读取
   ============================================================ */

/** 闯关原始数据（mode / progress / history / 星币 / 精灵 / 树 / 装扮） */
export function challengeData() {
  return state.challengeState;
}

/** 当前模式 id（归一后的，永远合法） */
export function challengeMode() {
  return modeOf(state.challengeState.mode).id;
}

/**
 * 某一模式的关卡进度对象（'1' → rec）。不传用当前模式。
 * @param {string} [modeId]
 * @returns {object}
 */
export function challengeLevels(modeId) {
  const cs = state.challengeState;
  const id = modeOf(modeId || cs.mode).id;
  return cs.progress[id] || (cs.progress[id] = {});
}

/** 闯关设置（音效开关；qCount 固定 20，字段保留只为兼容旧备份读取方） */
export function challengeSettings() {
  const c = state.settings.challenge || {};
  return {
    qCount: LEVEL_QCOUNT,
    sound: c.sound !== false
  };
}

/**
 * 写闯关设置（闯关页与「我的」都走这里，保证两处永远同源）。
 * qCount 已固定 20（换档 UI 删除）：写入任何档位都归一到 20，仅作 API 兼容保留。
 * @param {'qCount'|'sound'} key
 * @param {number|boolean} value
 */
export function setChallengeSetting(key, value) {
  if (key === 'qCount') {
    setSetting('challenge.qCount', LEVEL_QCOUNT);
    return LEVEL_QCOUNT;
  }
  if (key === 'sound') {
    const on = value !== false;
    setSetting('challenge.sound', on);
    return on;
  }
  return null;
}

/**
 * 切换闯关模式（进度按模式独立存储，切换只影响视图与后续结算）。
 * @param {string} id 模式 id（非法值忽略）
 * @returns {boolean} 是否切换成功
 */
export function setChallengeMode(id) {
  const next = modeOf(id);
  if (next.id === challengeMode() && state.challengeState.mode === next.id) return false;
  state.challengeState.mode = next.id;
  emit();
  return true;
}

/**
 * 累计关卡星 / 星币 / 碎片 / 称号，供地图头部与「我的」展示。
 * 统计口径是**单个模式**：total / maxStars / levels 都针对传入模式（缺省当前模式）。
 * @param {string} [modeId]
 */
export function challengeSummary(modeId) {
  const cs = state.challengeState;
  const id = modeOf(modeId || cs.mode).id;
  const levels = challengeLevels(id);
  const maxLevels = maxLevelsOf(id);
  let total = 0;
  let passedCount = 0;
  let perfectCount = 0;
  for (let i = 1; i <= maxLevels; i += 1) {
    const st = levelStars(levels, i);
    total += st;
    if (isPassed(st)) passedCount += 1;
    if (st >= 3) perfectCount += 1;
  }
  return {
    modeId: id,
    modeName: modeOf(id).name,
    levels,
    total,
    maxStars: maxLevels * 3,
    passedCount,
    perfectCount,
    maxLevels,
    coins: cs.coins,
    dust: cs.spiritDust,
    spiritCount: Object.keys(cs.spirits || {}).length,
    title: titleOf(total)
  };
}

/* ============================================================
   闯关模式：错题本（= 复习卡片 + challengeWrong 标记的筛选视图）
   ============================================================ */

/**
 * 答错一个词：
 *   1) 走现成的 gradeWord(id, 0, { source: 'challenge' })，由 srs.js 把它置成
 *      learning / interval 0 / due = now + 10 分钟 / lapses +1；
 *   2) 在卡片上补 challengeWrong / challengeWrongAt 两个标记字段；
 *   3) emit() 一次，刷新 tabbar 角标与通知排期。
 *
 * 注意：**答对不调用 gradeWord**，避免和复习页重复计分。
 *
 * @param {string} wordId
 * @returns {object|null} 更新后的卡片
 */
export function markChallengeWrong(wordId) {
  if (!WORD_MAP.get(wordId)) return null;
  const card = gradeWord(wordId, 0, { source: 'challenge' });
  if (!card) return null;
  const live = state.cards[wordId];
  if (!live) return null;
  live.challengeWrong = int0(live.challengeWrong) + 1;
  live.challengeWrongAt = Date.now();
  emit();
  return live;
}

/**
 * 错题本列表：带 challengeWrong 标记的卡片，按最近答错时间降序。
 * 不另存数据 —— 和复习队列天然一致。
 * @returns {{word: object, card: object}[]}
 */
export function wrongWords() {
  return Object.entries(state.cards)
    .filter(([, c]) => c && Number(c.challengeWrong) > 0)
    .map(([id, c]) => ({ word: WORD_MAP.get(id), card: c }))
    .filter((x) => x.word)
    .sort((a, b) => (Number(b.card.challengeWrongAt) || 0) - (Number(a.card.challengeWrongAt) || 0));
}

/** 错题数量（tabbar / 关卡地图入口用，不构造整个列表） */
export function wrongCount() {
  return Object.values(state.cards).filter((c) => c && Number(c.challengeWrong) > 0).length;
}

/**
 * 清除单个词的错题标记：只 delete 标记字段，绝不动 due / s / d / l / reps / lapses。
 * @param {string} wordId
 */
export function clearWrongMark(wordId) {
  const card = state.cards[wordId];
  if (!card || !card.challengeWrong) return false;
  delete card.challengeWrong;
  delete card.challengeWrongAt;
  emit();
  return true;
}

/** 清除全部错题标记（不动任何 FSRS 字段） */
export function clearAllWrongMarks() {
  let n = 0;
  Object.values(state.cards).forEach((card) => {
    if (!card || !Number(card.challengeWrong)) return;
    delete card.challengeWrong;
    delete card.challengeWrongAt;
    n += 1;
  });
  if (n) emit();
  return n;
}

/* ============================================================
   闯关模式：结算与星币
   ============================================================ */

/** 各来源的每日星币上限（coins） */
const COIN_CAPS = { firstClear: 2, review: 3 };

/** 跨日重置星币每日计数 */
function rollCoinDay(now = Date.now()) {
  const cs = state.challengeState;
  const key = dateKey(now);
  if (cs.coinDay === key) return false;
  cs.coinDay = key;
  cs.coinDaily = { review: 0, firstClear: 0, reviewWords: 0 };
  return true;
}

/**
 * 内部加币（不 emit，按来源上限裁剪）。调用方负责 emit。
 * @param {number} n
 * @param {string} reason firstClear / review / stars / spirit / harvest / flip / misc
 * @returns {number} 实际入账数量
 */
function addCoins(n, reason = 'misc') {
  const amount = Math.round(Number(n) || 0);
  if (amount <= 0) return 0;
  rollCoinDay();
  const cs = state.challengeState;
  let granted = amount;
  const cap = COIN_CAPS[reason];
  if (cap != null) {
    const used = reason === 'review' ? int0(cs.coinDaily.review) : int0(cs.coinDaily.firstClear);
    granted = Math.max(0, Math.min(amount, cap - used));
    if (!granted) return 0;
    if (reason === 'review') cs.coinDaily.review = used + granted;
    else cs.coinDaily.firstClear = used + granted;
  }
  cs.coins += granted;
  cs.coinLog.push({ at: Date.now(), n: granted, reason });
  if (cs.coinLog.length > 40) cs.coinLog = cs.coinLog.slice(-40);
  return granted;
}

/**
 * 赚星币（按来源每日上限裁剪，跨日自动重置）。
 * @param {number} amount
 * @param {string} [reason]
 * @returns {number} 实际入账数量
 */
export function earnCoins(amount, reason = 'misc') {
  const granted = addCoins(amount, reason);
  if (granted) emit();
  return granted;
}

/**
 * 花星币。
 * @param {number} amount
 * @returns {boolean} 余额不足返回 false
 */
export function spendCoins(amount) {
  const n = Math.max(0, Math.round(Number(amount) || 0));
  const cs = state.challengeState;
  if (!n) return false;
  if (cs.coins < n) return false;
  cs.coins -= n;
  emit();
  return true;
}

/**
 * 复习得星币：每清 20 个到期复习词 +1 ✦，每日最多 3 次。
 * 复习页在一组复习结束后把「清掉的词数」传进来即可（可累积）。
 * @param {number} cleared 本次清掉的到期词数
 * @returns {number} 本次发出的星币数
 */
export function creditReviewCoins(cleared = 1) {
  const n = Math.max(0, Math.round(Number(cleared) || 0));
  if (!n) return 0;
  rollCoinDay();
  const cs = state.challengeState;
  cs.coinDaily.reviewWords = int0(cs.coinDaily.reviewWords) + n;
  let granted = 0;
  let guard = 0;
  while (cs.coinDaily.reviewWords >= 20 && int0(cs.coinDaily.review) < COIN_CAPS.review && guard < 10) {
    guard += 1;
    cs.coinDaily.reviewWords -= 20;
    const got = addCoins(1, 'review');
    granted += got;
    if (!got) break;
  }
  if (int0(cs.coinDaily.review) >= COIN_CAPS.review) cs.coinDaily.reviewWords = 0;
  if (granted) emit();
  return granted;
}

/**
 * 结算一关。
 *
 * 星级：accuracy = correct / qCount（不四舍五入）→ starsOf。
 * 记录只升不降：progress[mode][level].stars = max(旧, 新)，attempts +1。
 * 1 星 / 0 星也会写入进度（保留尝试次数），只是不解锁下一关。
 * history 条目带 mode 字段，星币结算逻辑不变。
 *
 * @param {string} mode 模式 id（非法值自动回落默认模式）
 * @param {{level:number, bookId?:string, qCount:number, correct:number}} cfg
 * @returns {{stars:number, passed:boolean, isNewRecord:boolean, accuracy:number, coinsEarned:number, bestStars:number}}
 */
export function finishLevel(mode, { level, bookId, qCount, correct } = {}) {
  const modeId = modeOf(mode).id;
  const maxLevels = maxLevelsOf(modeId);
  const lv = Math.min(maxLevels, Math.max(1, Math.round(Number(level) || 1)));
  const q = Math.max(1, Math.round(Number(qCount) || 1));
  const c = Math.min(q, Math.max(0, Math.round(Number(correct) || 0)));
  const accuracy = c / q;
  const stars = starsOf(accuracy);
  const passed = isPassed(stars);

  const cs = state.challengeState;
  if (!cs.progress[modeId] || typeof cs.progress[modeId] !== 'object') cs.progress[modeId] = {};
  const levels = cs.progress[modeId];
  const prev = levels[String(lv)] || { stars: 0, bestAccuracy: 0, attempts: 0, lastAt: 0 };
  const prevStars = int0(prev.stars);
  const bestStars = Math.max(prevStars, stars);
  const isNewRecord = stars > prevStars;

  levels[String(lv)] = {
    stars: bestStars,
    bestAccuracy: Math.max(Number(prev.bestAccuracy) || 0, accuracy),
    attempts: int0(prev.attempts) + 1,
    lastAt: Date.now()
  };

  cs.history.unshift({
    at: Date.now(),
    mode: modeId,
    level: lv,
    bookId: bookId || modeOf(modeId).bookId,
    qCount: q,
    correct: c,
    accuracy: Math.round(accuracy * 1000) / 1000,
    stars,
    passed
  });
  if (cs.history.length > 20) cs.history = cs.history.slice(0, 20);

  /* ---- 星币：每日首通 +2 ✦、3 星 +1 ✦，出战精灵被动额外加成 ---- */
  rollCoinDay();
  const perk = equippedPerk();
  let coinsEarned = 0;
  if (passed) {
    const first = addCoins(2, 'firstClear');
    coinsEarned += first;
    if (first && perk.type === 'firstClearBonus') coinsEarned += addCoins(perk.value, 'spirit');
  }
  if (stars === 3) {
    coinsEarned += addCoins(1, 'stars');
    if (perk.type === 'starBonus') coinsEarned += addCoins(perk.value, 'spirit');
  }

  emit();
  return { stars, passed, isNewRecord, accuracy, coinsEarned, bestStars };
}

/* ============================================================
   闯关模式：精灵扭蛋
   ============================================================ */

/** 当前出战精灵的被动（没有或数据表里查不到时返回 none） */
export function equippedPerk() {
  const spirit = spiritById(state.challengeState.equippedSpirit);
  return (spirit && spirit.perk) || { type: 'none', value: 0 };
}

/**
 * 一个道具在当前出战精灵下的实际价格（猫头鹰类被动会打折，最低 1 ✦）。
 * @param {string} id 道具 id（见 rewards.TOOLS）
 * @returns {number}
 */
export function toolPrice(id) {
  const tool = TOOLS.find((t) => t.id === id);
  if (!tool) return 0;
  const perk = equippedPerk();
  const discount = perk.type === 'toolDiscount' ? Math.max(0, Number(perk.value) || 0) : 0;
  return Math.max(1, Math.round(Number(tool.price) - discount));
}

/** 按权重抽一个元素（rng 可注入） */
function pickByWeight(list, rng) {
  const items = Array.isArray(list) ? list.filter(Boolean) : [];
  if (!items.length) return null;
  const total = items.reduce((sum, x) => sum + Math.max(1, Number(x.weight) || 1), 0);
  let r = rng() * total;
  for (const item of items) {
    r -= Math.max(1, Number(item.weight) || 1);
    if (r <= 0) return item;
  }
  return items[items.length - 1];
}

/** 抽稀有度：保底时只在 rare / epic 之间按原始概率比例选择 */
function rollRarity(rng, forceRare) {
  const rare = RARITY.rare.rate;
  const epic = RARITY.epic.rate;
  const r = rng();
  if (forceRare) return r < epic / (epic + rare) ? 'epic' : 'rare';
  if (r < epic) return 'epic';
  if (r < epic + rare) return 'rare';
  return 'common';
}

/**
 * 精灵扭蛋（一次抽）。
 * 重复精灵自动转碎片（普通 3 / 稀有 8 / 史诗 20）。
 * pity 每抽 +1，到 PITY_MAX 必出稀有及以上并归零。
 *
 * @param {() => number} [rng]
 * @returns {{ok:boolean, reason?:string, spirit?:object, isNew?:boolean, dust?:number, rarity?:string, pity?:number}}
 */
export function drawSpirit(rng = Math.random) {
  const cs = state.challengeState;
  if (cs.coins < DRAW_COST) return { ok: false, reason: 'no_coins' };
  cs.coins -= DRAW_COST;
  cs.pity = Math.min(PITY_MAX - 1, int0(cs.pity)) + 1;
  const forceRare = cs.pity >= PITY_MAX;
  const rarity = rollRarity(rng, forceRare);
  const pool = SPIRITS.filter((s) => s.rarity === rarity);
  const spirit = pickByWeight(pool.length ? pool : SPIRITS, rng);
  if (!spirit) return { ok: false, reason: 'empty_pool' };

  let dust = 0;
  let isNew = false;
  const owned = cs.spirits[spirit.id];
  if (owned) {
    dust = (RARITY[spirit.rarity] || RARITY.common).dust;
    owned.count = int0(owned.count) + 1;
    owned.obtainedAt = owned.obtainedAt || Date.now();
    cs.spiritDust += dust;
  } else {
    cs.spirits[spirit.id] = { count: 1, obtainedAt: Date.now() };
    isNew = true;
  }
  if (rarity !== 'common') cs.pity = 0;
  emit();
  return { ok: true, spirit, isNew, dust, rarity, pity: cs.pity };
}

/** 十连抽价格：9 折优惠（90 ✦），且保证至少出 1 只稀有及以上 */
export const DRAW_TEN_COST = Math.round(DRAW_COST * 9);

/**
 * 精灵十连抽：一次性结算 10 抽，仅 emit() 一次。
 * 延续现有保底计数（pity），每满 PITY_MAX 必出稀有及以上。
 *
 * @param {() => number} [rng]
 * @returns {{ok:boolean, reason?:string, items?:Array<object>, newCount?:number, totalDust?:number, bestRarity?:string, pity?:number}}
 */
export function drawSpiritTen(rng = Math.random) {
  const cs = state.challengeState;
  if (cs.coins < DRAW_TEN_COST) return { ok: false, reason: 'no_coins' };
  cs.coins -= DRAW_TEN_COST;

  const items = [];
  let newCount = 0;
  let totalDust = 0;
  let bestRarity = 'common';
  const rank = { common: 0, rare: 1, epic: 2 };

  for (let i = 0; i < 10; i += 1) {
    cs.pity = Math.min(PITY_MAX - 1, int0(cs.pity)) + 1;
    const forceRare = cs.pity >= PITY_MAX;
    const rarity = rollRarity(rng, forceRare);
    const pool = SPIRITS.filter((s) => s.rarity === rarity);
    const spirit = pickByWeight(pool.length ? pool : SPIRITS, rng);
    if (!spirit) continue;

    let dust = 0;
    let isNew = false;
    const owned = cs.spirits[spirit.id];
    if (owned) {
      dust = (RARITY[spirit.rarity] || RARITY.common).dust;
      owned.count = int0(owned.count) + 1;
      owned.obtainedAt = owned.obtainedAt || Date.now();
      cs.spiritDust += dust;
      totalDust += dust;
    } else {
      cs.spirits[spirit.id] = { count: 1, obtainedAt: Date.now() };
      isNew = true;
      newCount += 1;
    }
    if (rarity !== 'common') cs.pity = 0;
    if (rank[rarity] > rank[bestRarity]) bestRarity = rarity;
    items.push({ spirit, isNew, dust, rarity });
  }

  emit();
  return { ok: true, items, newCount, totalDust, bestRarity, pity: cs.pity };
}

/**
 * 碎片兑换指定精灵。
 * @param {string} id
 * @returns {{ok:boolean, reason?:string, spirit?:object, cost?:number}}
 */
export function exchangeSpirit(id) {
  const spirit = spiritById(id);
  if (!spirit) return { ok: false, reason: 'unknown' };
  const cs = state.challengeState;
  if (cs.spirits[id]) return { ok: false, reason: 'owned' };
  const cost = DUST_COST[spirit.rarity] || DUST_COST.common;
  if (cs.spiritDust < cost) return { ok: false, reason: 'no_dust' };
  cs.spiritDust -= cost;
  cs.spirits[id] = { count: 1, obtainedAt: Date.now() };
  emit();
  return { ok: true, spirit, cost };
}

/**
 * 设置出战精灵（同时只生效一只）。传空串 = 取消出战。
 * @param {string} id
 */
export function equipSpirit(id) {
  const cs = state.challengeState;
  if (!id) {
    cs.equippedSpirit = '';
    emit();
    return true;
  }
  if (!cs.spirits[id]) return false;
  cs.equippedSpirit = id;
  emit();
  return true;
}

/* ============================================================
   闯关模式：记忆树
   ============================================================ */

/** 成长值 → 阶段下标 */
function stageOf(growth) {
  const g = int0(growth);
  let stage = 0;
  TREE.stages.forEach((s, i) => {
    if (g >= s.need) stage = i;
  });
  return stage;
}

/** 记忆树状态（阶段 / 下一阶段需求 / 今日能否摘果） */
export function treeStatus() {
  const t = state.challengeState.tree;
  const growth = int0(t.growth);
  const stage = stageOf(growth);
  const next = TREE.stages[stage + 1] || null;
  const ripe = stage >= TREE.stages.length - 1;
  return {
    water: int0(t.water),
    sun: int0(t.sun),
    growth,
    stage,
    name: TREE.stages[stage].name,
    ripe,
    nextNeed: next ? next.need : null,
    nextName: next ? next.name : null,
    canHarvest: ripe && t.lastHarvest !== dateKey(),
    lastHarvest: t.lastHarvest,
    harvestCoins: TREE.harvestCoins
  };
}

/**
 * 浇水 / 施肥（花星币换成长值）。
 * @param {'water'|'sun'} kind
 * @returns {{ok:boolean, reason?:string, growth?:number, stage?:number}}
 */
export function waterTree(kind = 'water') {
  const cs = state.challengeState;
  const isSun = kind === 'sun';
  const cost = isSun ? TREE.costSun : TREE.costDrop;
  if (cs.coins < cost) return { ok: false, reason: 'no_coins' };
  cs.coins -= cost;
  const t = cs.tree;
  if (isSun) {
    t.sun = int0(t.sun) + 1;
    t.growth = int0(t.growth) + TREE.growthSun;
  } else {
    t.water = int0(t.water) + 1;
    t.growth = int0(t.growth) + TREE.growthWater;
  }
  t.stage = stageOf(t.growth);
  emit();
  return { ok: true, growth: t.growth, stage: t.stage };
}

/**
 * 摘果：树到「结果」阶段后每天一次，换 5 ✦。
 * @returns {{ok:boolean, reason?:string, coins?:number}}
 */
export function harvestTree() {
  const t = state.challengeState.tree;
  const stage = stageOf(t.growth);
  if (stage < TREE.stages.length - 1) return { ok: false, reason: 'not_ripe' };
  if (t.lastHarvest === dateKey()) return { ok: false, reason: 'too_soon' };
  t.lastHarvest = dateKey();
  const gained = addCoins(TREE.harvestCoins, 'harvest');
  emit();
  return { ok: true, coins: gained };
}

/* ============================================================
   闯关模式：装扮 / 商店
   ============================================================ */

/**
 * 购买装扮（一次购买永久拥有），买完自动装备。
 * @param {string} id
 * @returns {{ok:boolean, reason?:string, item?:object, type?:string}}
 */
export function buyCosmetic(id) {
  const cs = state.challengeState;
  let item = null;
  let type = '';
  for (const key of Object.keys(COSMETICS)) {
    const found = COSMETICS[key].find((x) => x.id === id);
    if (found) {
      item = found;
      type = key;
      break;
    }
  }
  if (!item) return { ok: false, reason: 'unknown' };
  if (Number(item.price) === 0 || cs.ownedCosmetics.includes(id)) return { ok: false, reason: 'owned' };
  if (cs.coins < Number(item.price)) return { ok: false, reason: 'no_coins' };
  cs.coins -= Number(item.price);
  cs.ownedCosmetics.push(id);
  cs.equipped[type] = id;
  emit();
  return { ok: true, item, type };
}

/**
 * 装备已拥有的装扮（默认装扮始终可用）。
 * @param {'vine'|'sfx'|'fx'} type
 * @param {string} id
 */
export function equipCosmetic(type, id) {
  const list = COSMETICS[type];
  const cs = state.challengeState;
  if (!list) return false;
  const item = list.find((x) => x.id === id);
  if (!item) return false;
  if (Number(item.price) > 0 && !cs.ownedCosmetics.includes(id)) return false;
  cs.equipped[type] = id;
  emit();
  return true;
}

/* ============================================================
   闯关模式：幸运翻牌
   ============================================================ */

/** 跨日重置翻牌 */
function rollFlipDay() {
  const cs = state.challengeState;
  const key = dateKey();
  if (cs.flipDay !== key) {
    cs.flipDay = key;
    cs.flipFreeUsed = false;
  }
}

/** 今日翻牌状态：免费次数 / 加翻价格 */
export function flipStatus() {
  rollFlipDay();
  const cs = state.challengeState;
  return {
    freeLeft: cs.flipFreeUsed ? 0 : FLIP.freePerDay,
    cost: FLIP.paidCost,
    coins: cs.coins,
    pool: FLIP.pool
  };
}

/**
 * 翻一次牌。免费次数用完后花 FLIP.paidCost ✦ 加翻。
 * @param {() => number} [rng]
 * @returns {{ok:boolean, reason?:string, prize?:object, text?:string}}
 */
export function doFlip(rng = Math.random) {
  rollFlipDay();
  const cs = state.challengeState;
  if (cs.flipFreeUsed) {
    if (cs.coins < FLIP.paidCost) return { ok: false, reason: 'no_coins' };
    cs.coins -= FLIP.paidCost;
  } else {
    cs.flipFreeUsed = true;
  }

  const prize = pickByWeight(FLIP.pool, rng);
  if (!prize) return { ok: false, reason: 'empty_pool' };

  let text = prize.name;
  if (prize.kind === 'coins') {
    const min = Math.max(1, int0(prize.min) || 1);
    const max = Math.max(min, int0(prize.max) || min);
    const bonus = (() => {
      const perk = equippedPerk();
      return perk.type === 'flipBonus' ? Math.max(0, Number(perk.value) || 0) : 0;
    })();
    const n = min + Math.floor(rng() * (max - min + 1)) + bonus;
    cs.coins += n;
    text = `星币 +${n}`;
  } else if (prize.kind === 'dust') {
    const min = Math.max(1, int0(prize.min) || 1);
    const max = Math.max(min, int0(prize.max) || min);
    const n = min + Math.floor(rng() * (max - min + 1));
    cs.spiritDust += n;
    text = `精灵碎片 +${n}`;
  } else if (prize.kind === 'tool') {
    /* 道具按关内购买、不囤积：翻到道具直接折成等值星币 */
    const tool = TOOLS[Math.floor(rng() * TOOLS.length) % TOOLS.length] || TOOLS[0];
    const worth = Math.round(Number(tool.price) || 0);
    cs.coins += worth;
    text = `${tool.name} → 星币 +${worth}`;
  }
  emit();
  return { ok: true, prize, text };
}

/**
 * 三牌选一幸运翻牌：
 *   玩家从 3 张卡里翻开 chosenIndex 那一张（真实发奖），
 *   另外 2 张同步生成「擦肩而过」的展示奖品（不入账），大幅提升翻牌仪式感。
 *
 * @param {number} chosenIndex 0 | 1 | 2
 * @param {() => number} [rng]
 * @returns {{ok:boolean, reason?:string, chosenIndex?:number, cards?:Array<{prize:object,text:string,won:boolean}>, prize?:object, text?:string}}
 */
export function doFlipThree(chosenIndex = 1, rng = Math.random) {
  const res = doFlip(rng);
  if (!res.ok) return res;
  const pick = Math.max(0, Math.min(2, Math.round(Number(chosenIndex) || 0)));
  const previewText = (prize) => {
    if (!prize) return '神秘奖品';
    if (prize.kind === 'coins') {
      const n = Math.max(1, int0(prize.min) || 1) + Math.floor(rng() * (Math.max(1, int0(prize.max) - int0(prize.min) + 1)));
      return `星币 +${n}`;
    }
    if (prize.kind === 'dust') {
      const n = Math.max(1, int0(prize.min) || 1) + Math.floor(rng() * (Math.max(1, int0(prize.max) - int0(prize.min) + 1)));
      return `精灵碎片 +${n}`;
    }
    const tool = TOOLS[Math.floor(rng() * TOOLS.length) % TOOLS.length] || TOOLS[0];
    return `${tool.name} → +${tool.price} ✦`;
  };
  const cards = [0, 1, 2].map((idx) => {
    if (idx === pick) return { prize: res.prize, text: res.text, won: true };
    const decoy = pickByWeight(FLIP.pool, rng) || FLIP.pool[0];
    return { prize: decoy, text: previewText(decoy), won: false };
  });
  return { ok: true, chosenIndex: pick, cards, prize: res.prize, text: res.text };
}

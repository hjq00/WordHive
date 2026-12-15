/**
 * 闯关模式核心：出题引擎 + 星级 / 解锁纯函数。
 *
 * 约束：
 *   - 纯函数优先，无 DOM、无副作用；随机源可注入（`opts.rng`），便于 Node 单测。
 *   - 只有 `buildRound()` 在**未注入 pool** 时会去 store 取词表，方便在视图里直接调用；
 *     注入 `pool` 后完全脱离 store，可在 node 里直接跑。
 *   - 不改 SRS 任何逻辑：答错时由 store.markChallengeWrong 调 gradeWord，本模块不碰卡片。
 *
 * v1.6 新增「三种题型混排」：
 *   en2zh  看词选义（英文 + 音标 → 中文四选一，原有题型）
 *   zh2en  看义选词（中文大字 → 英文单词四选一）
 *   audio  听音辨义（隐藏拼写，只有发音按钮 + 音标 → 中文四选一）
 * 方向由 `opts.direction` 指定，缺省 `'en2zh'`，因此所有旧调用（如视图里的
 * `applyReroll`）无需修改即可继续工作。
 *
 * v1.7 增量：每个 option 除 `text` / `correct` 外还带 `en` / `zh` / `wordId` /
 * `placeholder`，供反馈态显示「另一侧」词条；取值统一走 `revealTextOf()`。
 * 旧字段语义一字未改，纯增量，无迁移（题目不落盘，`store.js` 对 questions/options 零引用）。
 */
import * as store from './store.js';
import { BOOKS } from '../data/books.js';

/** 每关固定题数（换档 UI 已删除，此值即唯一真源） */
export const LEVEL_QCOUNT = 20;

/**
 * 关卡数 = 词书词数 ÷ 每关题数，向上取整。
 * 保证词库被关卡全覆盖（最后一关允许「short」少题），词库增删时关卡数自动跟随。
 * cet6-days 1259 词 → 63 关；kaoyan-5500 2068 词 → 104 关；
 * kaoyan-all 聚合去重（2068 + 1308 按 w 去重）→ 147 关。
 */
const levelsForBook = (bookId) => {
  const book = BOOKS.find((b) => b.id === bookId);
  const size = book && Array.isArray(book.words) ? book.words.length : 0;
  return Math.max(1, Math.ceil(size / LEVEL_QCOUNT));
};

/**
 * 闯关模式常量：三个模式各自绑定词书与关卡数，进度互相独立。
 * maxLevels 不写死——按「词书词数 ÷ 20 向上取整」在模块加载时算出。
 */
export const MODES = [
  {
    id: 'cet6',
    name: '六级核心词',
    short: '六级核心',
    bookId: 'cet6-days',
    maxLevels: levelsForBook('cet6-days'),
    theme: 'grass',
    biome: '晨曦翠谷',
    island: './assets/art/map/island-grass.webp'
  },
  {
    id: 'kaoyan-core',
    name: '考研核心词',
    short: '考研核心',
    bookId: 'kaoyan-5500',
    maxLevels: levelsForBook('kaoyan-5500'),
    theme: 'snow',
    biome: '雪岭云径',
    island: './assets/art/map/island-snow.webp'
  },
  {
    id: 'kaoyan-all',
    name: '考研全部词',
    short: '考研全词',
    bookId: 'kaoyan-all',
    maxLevels: levelsForBook('kaoyan-all'),
    theme: 'lava',
    biome: '熔岩星峰',
    island: './assets/art/map/island-lava.webp'
  }
];

/** 默认模式：六级核心词 */
export const DEFAULT_MODE = 'cet6';

/** 所有模式的关卡数上限（clampLevel 的兜底上限，防脏数据撑爆地图） */
const MAX_LEVEL_CAP = MODES.reduce((m, x) => Math.max(m, x.maxLevels), 0);

/**
 * 按 id 取模式定义；非法 id 一律回落默认模式（向后兼容的唯一入口）。
 * @param {string} [id]
 * @returns {{id: string, name: string, bookId: string, maxLevels: number, theme: string}}
 */
export function modeOf(id) {
  return MODES.find((m) => m.id === id) || MODES[0];
}

/** 某模式的关卡总数 */
export function maxLevelsOf(id) {
  return modeOf(id).maxLevels;
}

/** 四选一 */
export const OPTION_COUNT = 4;

/** 达到这个星数才算通关（≥2 星解锁下一关） */
export const PASS_STARS = 2;

/**
 * 释义超过这个长度就截断，避免撑破选项卡片。
 *
 * v1.7 从 18 降到 14：360px 视口下 `.cq-body` 可用宽度只有 230px
 * （360 − cplay padding 36 − opt padding/border 30 − key/mark/gap 64），
 * 14 个汉字 × 16px = 224px 刚好单行；18 个汉字 = 288px 必然折成两行，
 * 折行后 4 个选项会占掉 360×640 视口的全部预算。
 */
export const MAX_ANSWER_CHARS = 14;

/** 截断后的目标长度（留一个字给省略号） */
const TRUNCATE_TO = 13;

/** 干扰项最多重抽次数（防止双答案时死循环） */
const MAX_RETRY = 20;

/** 全部题型（顺序即优先级，en2zh 是兜底题型） */
export const DIRECTIONS = ['en2zh', 'zh2en', 'audio'];

/** 各题型占比：en2zh 50% / audio 30% / zh2en 20% */
export const DIRECTION_MIX = { en2zh: 0.5, audio: 0.3, zh2en: 0.2 };

/** 一关开头的固定题型数量（降低起步认知负荷） */
export const FIXED_EN_HEAD = 2;

/** 英文干扰项「子串判重」的最短长度：太短的词（a / in / on）会被误杀整池 */
const MIN_SUB_LEN_EN = 4;

/** 区域主题名：按序循环取用（模式最多 5 区，列表足够；更多则循环） */
const REGION_THEME_NAMES = ['晨曦林地', '藤蔓幽谷', '云端石径', '星辉峰顶', '苍穹之巅'];

/** 每个区域的目标关数（约 30 关一区，实际按模式关数均分） */
const REGION_TARGET_SIZE = 30;

/** 区域解锁阈值：need = 前一区可获总星的 70%，向上取整（第 1 区恒为 0） */
const REGION_NEED_RATIO = 0.7;

/** regionsOf 的按模式缓存（纯派生数据，模块加载后不变） */
const regionCache = new Map();

/**
 * 某模式的关卡分区：每约 30 关切成一个区域（63 关 → 32+31 两区；
 * 104 关 → 26×4 区；147 关 → 30+30+29+29+29 五区，余数给靠前的区），
 * 进下一区需要累计星数达标（制造「回头刷 3 星」的动机）。
 *
 * need 取「进入该区前累计可获星数」的 70% 向上取整——**累计口径**：
 * 第 2 区 need 基于 1 区星数、第 3 区基于 1+2 区星数……以此类推。
 * 若只按「前一区」的星数算，各区的 need 会全部相等（如 63），
 * 攒够 63 星就会一口气解锁全部区域，分区机制就失效了。
 *
 * @param {string} [modeId]
 * @returns {{id: number, from: number, to: number, name: string, need: number, stars: number}[]}
 *   stars = 本区可获星数上限（levels × 3），供视图与解锁计算复用
 */
export function regionsOf(modeId) {
  const id = modeOf(modeId).id;
  if (regionCache.has(id)) return regionCache.get(id);
  const max = maxLevelsOf(id);
  const count = Math.max(1, Math.round(max / REGION_TARGET_SIZE));
  const base = Math.floor(max / count);
  let rem = max % count;
  const regions = [];
  let from = 1;
  let capacity = 0; // 进入本区前累计可获得的星数上限
  for (let i = 0; i < count; i += 1) {
    const size = base + (rem > 0 ? 1 : 0);
    if (rem > 0) rem -= 1;
    const to = from + size - 1;
    regions.push({
      id: i + 1,
      from,
      to,
      name: REGION_THEME_NAMES[i % REGION_THEME_NAMES.length],
      need: i === 0 ? 0 : Math.ceil(capacity * REGION_NEED_RATIO),
      stars: size * 3
    });
    capacity += size * 3;
    from = to + 1;
  }
  regionCache.set(id, regions);
  return regions;
}

/**
 * 已解锁的区域数量（区域按序解锁，need 只依赖前一区星数，故可线性扫描）。
 * 视图据此决定渲染哪些区域：1..已解锁数完整渲染，下一区只出横幅。
 * @param {object} levels 该模式的关卡进度
 * @param {string} [modeId]
 * @returns {number} 1..regions.length
 */
export function unlockedRegionCount(levels, modeId = DEFAULT_MODE) {
  const regions = regionsOf(modeId);
  let n = 1;
  for (let i = 1; i < regions.length; i += 1) {
    if (starsBefore(regions[i], levels, modeId) >= regions[i].need) n = i + 1;
    else break;
  }
  return n;
}

const clampLevel = (level, maxLevels = MAX_LEVEL_CAP) =>
  Math.min(maxLevels, Math.max(1, Math.round(Number(level) || 1)));

/** 文本归一化（比较干扰项是否重复时用） */
const normalize = (text) => String(text ?? '').replace(/\s+/g, '').trim();

/**
 * 比较用的键：去空白 + 转小写。
 * 中文不受影响（小写只作用于 ASCII），英文则忽略大小写去重。
 * @param {unknown} text
 * @returns {string}
 */
const key = (text) => normalize(text).toLowerCase();

/**
 * 按字符数安全截断（用 Array.from 避免把 emoji / 全角字符切成半个）。
 * @param {string} text
 * @param {number} limit
 * @returns {string}
 */
function clip(text, limit) {
  const chars = Array.from(String(text ?? ''));
  if (chars.length <= limit) return chars.join('');
  return `${chars.slice(0, TRUNCATE_TO).join('')}…`;
}

/* ============================================================
   1. 中文答案提取 / 题型
   ============================================================ */

/**
 * 取一个词的「主义」：`defs[0][1]` 去掉词性前缀后取分号前第一段。
 * 取不到时回退到完整中文；仍为空返回空串（调用方据此跳过该词）。
 *
 * @param {object} word
 * @returns {string}
 */
export function answerTextOf(word) {
  const defs = word && Array.isArray(word.defs) ? word.defs : [];
  if (!defs.length) return '';
  const first = defs[0];
  const zh = Array.isArray(first) ? String(first[1] ?? '') : String(first ?? '');
  const primary = zh.split('；')[0].split(';')[0].trim();
  const text = primary || zh.trim();
  if (!text) return '';
  return clip(text, MAX_ANSWER_CHARS);
}

/**
 * 取一个词的英文拼写（去首尾空白）。
 * @param {object} word
 * @returns {string}
 */
export function spellOf(word) {
  return String((word && word.w) || '').trim();
}

/**
 * 归一题型：非法值一律回落 `'en2zh'`（向后兼容的唯一入口）。
 * @param {unknown} value
 * @returns {'en2zh'|'zh2en'|'audio'}
 */
export function normalizeDirection(value) {
  const v = String(value ?? '').trim();
  return DIRECTIONS.includes(v) ? v : 'en2zh';
}

/**
 * 「另一侧」取哪个字段。
 *
 * 统一规则：**另一侧 = 与 `option.text` 相反的那一侧**。
 *   - `en2zh` / `audio`：选项第一行是中文释义 → 揭示**英文**（audio 原本完全藏拼写，
 *     这是它唯一的拼写学习时刻）；
 *   - `zh2en`：选项第一行本身就是英文单词 → 揭示**中文**（再显示一遍英文是纯冗余）。
 *
 * 用函数而不是在 option 上存 `reveal` 字段：`applyReroll` 会用同一 `direction`
 * 重建整题，字段不会过期；函数是单一真源，视图层不需要判断题型。
 *
 * @param {string} direction 题型（非法值按 `en2zh` 处理）
 * @returns {'en'|'zh'}
 */
export function revealSideOf(direction) {
  return normalizeDirection(direction) === 'zh2en' ? 'zh' : 'en';
}

/**
 * 取选项的「另一侧」文本。
 *
 * 占位符选项（词池不足时补的假选项）或字段缺失时返回空串——
 * 视图据此不渲染第二行内容，但**仍然保留占位高度**，保证 4 个选项高度一致。
 *
 * @param {{en?: string, zh?: string, placeholder?: boolean}} option
 * @param {string} direction 题型
 * @returns {string}
 */
export function revealTextOf(option, direction) {
  if (!option || option.placeholder) return '';
  const side = revealSideOf(direction);
  return String(option[side] || '').trim();
}

/* ============================================================
   2. 星级 / 解锁
   ============================================================ */

/**
 * 正确率 → 星级。
 * 0.8 以上 3 星、0.6 以上 2 星、0.4 以上 1 星、其余 0 星。
 * 用未四舍五入的原值判定，避免 0.7999 被算成 3 星。
 *
 * @param {number} accuracy 0–1
 * @returns {number} 0–3
 */
export function starsOf(accuracy) {
  const a = Number(accuracy);
  if (!Number.isFinite(a)) return 0;
  if (a >= 0.8) return 3;
  if (a >= 0.6) return 2;
  if (a >= 0.4) return 1;
  return 0;
}

/** ≥2 星才算通关 */
export const isPassed = (stars) => (Number(stars) || 0) >= PASS_STARS;

/** 取某关已记录的最高星 */
export function levelStars(levels, level) {
  const rec = (levels || {})[String(level)];
  const n = Math.round(Number(rec && rec.stars) || 0);
  return Math.min(3, Math.max(0, n));
}

/** 累计关卡星（0–maxLevels × 3），modeId 缺省为默认模式 */
export function totalStars(levels, modeId = DEFAULT_MODE) {
  const max = maxLevelsOf(modeId);
  let sum = 0;
  for (let i = 1; i <= max; i += 1) sum += levelStars(levels, i);
  return sum;
}

/** 线性解锁：第 1 关永远解锁；第 n 关需第 n-1 关已通关 */
export function isUnlocked(level, levels, modeId = DEFAULT_MODE) {
  const lv = clampLevel(level, maxLevelsOf(modeId));
  if (lv <= 1) return true;
  return isPassed(levelStars(levels, lv - 1));
}

/** 关卡 → 分区（按模式的分区表） */
export function regionOf(level, modeId = DEFAULT_MODE) {
  const lv = clampLevel(level, maxLevelsOf(modeId));
  const regions = regionsOf(modeId);
  return regions.find((r) => lv >= r.from && lv <= r.to) || regions[regions.length - 1];
}

/** 前 N 关累计星数（用于分区解锁判定），N 被钳到模式关卡数内 */
export function starsBefore(region, levels, modeId = DEFAULT_MODE) {
  const to = Math.max(0, Math.min(maxLevelsOf(modeId), region.from - 1));
  let sum = 0;
  for (let i = 1; i <= to; i += 1) sum += levelStars(levels, i);
  return sum;
}

/** 分区是否已解锁（第 1 区永远解锁） */
export function regionUnlocked(level, levels, modeId = DEFAULT_MODE) {
  const region = regionOf(level, modeId);
  if (!region.need) return true;
  return starsBefore(region, levels, modeId) >= region.need;
}

/**
 * 是否真的可以进入：线性解锁 + 分区解锁都满足。
 * @param {number} level
 * @param {object} levels 该模式的关卡进度（store.challengeLevels(modeId)）
 * @param {string} [modeId] 模式 id（缺省默认模式）
 */
export function canPlay(level, levels, modeId = DEFAULT_MODE) {
  return isUnlocked(level, levels, modeId) && regionUnlocked(level, levels, modeId);
}

/** 当前关：第一个还没通关的关卡（全部通关则返回最后一关） */
export function currentLevelOf(levels, modeId = DEFAULT_MODE) {
  const max = maxLevelsOf(modeId);
  for (let i = 1; i <= max; i += 1) {
    if (!isPassed(levelStars(levels, i))) return i;
  }
  return max;
}

/** 未解锁时给用户的原因文案 */
export function lockReasonOf(level, levels, modeId = DEFAULT_MODE) {
  const lv = clampLevel(level, maxLevelsOf(modeId));
  if (isUnlocked(lv, levels, modeId) && !regionUnlocked(lv, levels, modeId)) {
    const region = regionOf(lv, modeId);
    const have = starsBefore(region, levels, modeId);
    return `「${region.name}」需要前 ${region.from - 1} 关累计 ${region.need} 星（当前 ${have} 星）`;
  }
  return `先通过第 ${Math.max(1, lv - 1)} 关`;
}

/**
 * 里程碑关卡：[1, 25%, 50%, 75%, max] 取整、去重、升序。
 * 视图按「里程碑数组里的下标」取文案（first / quarter / half / threeQuarter / final）。
 * @param {string} [modeId]
 * @returns {number[]}
 */
export function milestoneLevelsOf(modeId = DEFAULT_MODE) {
  const max = maxLevelsOf(modeId);
  const at = (p) => Math.max(1, Math.round(max * p));
  const list = [1, at(0.25), at(0.5), at(0.75), max];
  return [...new Set(list)].sort((a, b) => a - b);
}

/* ============================================================
   3. 随机工具（可注入 rng）
   ============================================================ */

/**
 * Fisher-Yates 洗牌，返回新数组，不改原数组。
 * @template T
 * @param {T[]} list
 * @param {() => number} rng
 * @returns {T[]}
 */
export function shuffled(list, rng = Math.random) {
  const out = Array.isArray(list) ? list.slice() : [];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1)) % (i + 1);
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

/** 从数组里不重复抽 n 个（顺序随机） */
function sample(list, n, rng) {
  const count = Math.max(0, Math.min(list.length, Math.round(Number(n) || 0)));
  return shuffled(list, rng).slice(0, count);
}

/** 按 id 去重，保持首次出现顺序 */
function dedupeById(list) {
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (!item || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

/* ============================================================
   4. 生成一道题
   ============================================================ */

/**
 * 判断一个干扰项文本是否可用：
 *   1) 与正确答案文本相同（忽略大小写 / 空白）→ 不用；
 *   2) 与正确答案互为子串（「增加」vs「增加；增大」/ increase vs increases）→ 不用，
 *      但仅当较短者长度 ≥ minSubLen 时才判重，否则 a / an / in 这类短词会误杀整池；
 *   3) 与已用过的选项重复 → 不用。
 *
 * @param {string} text
 * @param {Set<string>} used 已用选项的 key 集合
 * @param {number} [minSubLen=1] 子串判重的最短长度
 * @returns {boolean}
 */
function acceptable(text, used, minSubLen = 1) {
  const t = key(text);
  if (!t) return false;
  if (used.has(t)) return false;
  for (const u of used) {
    if (u === t) return false;
    const shorter = Math.min(u.length, t.length);
    if (shorter < minSubLen) continue;
    if (u.includes(t) || t.includes(u)) return false;
  }
  return true;
}

/**
 * 用给定单词生成一道四选一。
 *
 * 方向（`opts.direction`）：
 *   - `'en2zh'`（默认）：题干 = 英文单词，选项 = 中文释义
 *   - `'zh2en'`：题干 = 中文释义，选项 = 英文单词（大小写不敏感去重，优先同词性）
 *   - `'audio'`：题干 = 空（隐藏拼写，由视图放大喇叭按钮），选项 = 中文释义
 * 缺英文拼写时 `zh2en` / `audio` 自动退回 `en2zh`，保证四选结构不塌。
 *
 * @param {object} word 正确项词对象
 * @param {object[]} pool 干扰项词池（通常是当前词书全部词）
 * @param {{rng?: () => number, extraPool?: object[], optionCount?: number, direction?: string}} [opts]
 * @returns {{
 *   wordId: string,
 *   word: object,
 *   direction: 'en2zh'|'zh2en'|'audio',
 *   prompt: {direction: string, text: string, ph: string, hideSpelling: boolean},
 *   answer: string,
 *   options: {text: string, correct: boolean, en: string, zh: string, wordId: string, placeholder: boolean}[],
 *   answerIndex: number
 * }|null}
 */
export function buildQuestion(word, pool, opts = {}) {
  if (!word) return null;

  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
  const optionCount = Math.max(2, Math.round(Number(opts.optionCount) || OPTION_COUNT));
  const zhText = answerTextOf(word);
  const enText = spellOf(word);
  if (!zhText) return null;

  /* 方向兜底：zh2en 的选项、audio 的发音都需要英文拼写 */
  let direction = normalizeDirection(opts.direction);
  if (!enText && (direction === 'zh2en' || direction === 'audio')) direction = 'en2zh';
  if (!enText && direction === 'en2zh') return null; // 连题干都显示不出来

  /** 选项方向：zh2en 的选项是英文单词 */
  const isEnOptions = direction === 'zh2en';
  /** 正确答案文本 = 正确选项的显示文本 */
  const answer = isEnOptions ? enText : zhText;
  /** 题干主文本：en2zh → 英文；zh2en → 中文；audio → 空（隐藏拼写） */
  const stemText = isEnOptions ? zhText : direction === 'audio' ? '' : enText;

  const answerPos = String((Array.isArray(word.defs) && word.defs[0] && word.defs[0][0]) || '');

  /* 候选干扰项：主池 + 可选补充池（错题模式下用整本书补足） */
  const source = [
    ...(Array.isArray(pool) ? pool : []),
    ...(Array.isArray(opts.extraPool) ? opts.extraPool : [])
  ];
  const used = new Set([key(answer)]);
  const candidates = [];
  const seenWord = new Set([word.id]);
  for (const w of source) {
    if (!w || seenWord.has(w.id)) continue;
    seenWord.add(w.id);
    const text = isEnOptions ? spellOf(w) : answerTextOf(w);
    if (!text) continue;
    /* 两个词可能是同一拼写（record 名/动）：按文本先去重，省掉无效重抽 */
    const textKey = key(text);
    if (used.has(textKey)) continue;
    used.add(textKey);
    const pos = String((Array.isArray(w.defs) && w.defs[0] && w.defs[0][0]) || '');
    /* v1.7：候选同时带上双侧文本与词 id，选项才能在反馈态显示「另一侧」词条 */
    candidates.push({
      text,
      textKey,
      samePos: !!answerPos && pos === answerPos,
      en: spellOf(w),
      zh: answerTextOf(w),
      wordId: String(w.id || '')
    });
  }

  const options = [{
    text: answer,
    correct: true,
    en: enText,
    zh: zhText,
    wordId: String(word.id || ''),
    placeholder: false
  }];
  const usedText = new Set([key(answer)]);
  const samePosList = candidates.filter((c) => c.samePos);
  const minSubLen = isEnOptions ? MIN_SUB_LEN_EN : 1;

  /* 同词性优先：每 3 次尝试里有 2 次优先从同词性候选里抽 */
  let guard = 0;
  const guardMax = MAX_RETRY * optionCount;
  while (options.length < optionCount && guard < guardMax) {
    guard += 1;
    const preferSame = samePosList.length > 0 && guard % 3 !== 0;
    const bucket = preferSame ? samePosList : candidates;
    if (!bucket.length) break;
    const idx = Math.floor(rng() * bucket.length) % bucket.length;
    const cand = bucket[idx];
    if (!cand || !acceptable(cand.text, usedText, minSubLen)) continue;
    usedText.add(cand.textKey);
    options.push({
      text: cand.text,
      correct: false,
      en: cand.en,
      zh: cand.zh,
      wordId: cand.wordId,
      placeholder: false
    });
  }

  /* 词池实在不够：用占位文案补足，四选结构不能塌 */
  let filler = 0;
  while (options.length < optionCount) {
    filler += 1;
    const placeholder = isEnOptions ? `— ${filler}` : `（暂无更多释义 ${filler}）`;
    if (usedText.has(key(placeholder))) break;
    usedText.add(key(placeholder));
    options.push({ text: placeholder, correct: false, en: '', zh: '', wordId: '', placeholder: true });
  }

  const shuffledOptions = shuffled(options, rng);
  const answerIndex = shuffledOptions.findIndex((o) => o.correct);
  return {
    wordId: word.id,
    word,
    direction,
    prompt: {
      direction,
      text: stemText,
      ph: String(word.ph || ''),
      hideSpelling: direction === 'audio'
    },
    answer,
    options: shuffledOptions,
    answerIndex: answerIndex >= 0 ? answerIndex : 0
  };
}

/* ============================================================
   5. 生成一关
   ============================================================ */

/**
 * 规划一关的题型序列（纯函数，便于单测）。
 *
 * 规则：
 *   - 总体占比 en2zh 50% / audio 30% / zh2en 20%（`DIRECTION_MIX`）；
 *   - 前 `FIXED_EN_HEAD`（2）题固定 en2zh，降低起步认知负荷；
 *   - 题数 ≥ 5 时保证三种题型都出现（各保底 1 题）；
 *   - 题数很少（≤3）时退化为「en2zh + audio」，绝不因为凑题型而牺牲固定开头。
 *
 * @param {number} count 题数
 * @param {() => number} [rng=Math.random]
 * @returns {Array<'en2zh'|'zh2en'|'audio'>}
 */
export function planDirections(count, rng = Math.random) {
  const total = Math.max(0, Math.round(Number(count) || 0));
  if (!total) return [];

  const fixed = Math.min(total, FIXED_EN_HEAD);
  const allThree = total >= 5;

  let zh = Math.round(total * DIRECTION_MIX.zh2en);
  let audio = Math.round(total * DIRECTION_MIX.audio);
  if (allThree) {
    zh = Math.max(1, zh);
    audio = Math.max(1, audio);
  }
  let en = total - zh - audio;

  /* 固定开头已经占掉 fixed 个 en2zh 名额：不够时从 zh / audio 回收（保底不动） */
  if (en < fixed) {
    let deficit = fixed - en;
    const zhFloor = allThree ? 1 : 0;
    const audioFloor = allThree ? 1 : 0;
    const takeZh = Math.min(deficit, Math.max(0, zh - zhFloor));
    zh -= takeZh;
    deficit -= takeZh;
    const takeAudio = Math.min(deficit, Math.max(0, audio - audioFloor));
    audio -= takeAudio;
    deficit -= takeAudio;
    en = total - zh - audio;
  }

  const plan = [];
  for (let i = 0; i < fixed; i += 1) plan.push('en2zh');

  const rest = [];
  for (let i = 0; i < Math.max(0, en - fixed); i += 1) rest.push('en2zh');
  for (let i = 0; i < zh; i += 1) rest.push('zh2en');
  for (let i = 0; i < audio; i += 1) rest.push('audio');

  return plan.concat(shuffled(rest, rng));
}

/**
 * 生成一整关的题目。
 *
 * @param {object} cfg
 * @param {string} [cfg.bookId] 词书 id；不传用当前词书
 * @param {number} [cfg.level=1] 关卡号（用于难度轻微递增与可复现）
 * @param {number} [cfg.qCount=LEVEL_QCOUNT] 本关题数
 * @param {boolean} [cfg.wrongOnly=false] 只用错题词出题
 * @param {object[]} [cfg.pool] 直接注入题目池（单测用，注入后不读 store）
 * @param {() => number} [cfg.rng=Math.random]
 * @returns {{level:number, bookId:string, qCount:number, requested:number, short:boolean, poolSize:number, plan:string[], questions:object[]}}
 */
export function buildRound({ bookId, level = 1, qCount = LEVEL_QCOUNT, wrongOnly = false, pool, rng = Math.random } = {}) {
  const book = bookId || store.getState().settings.bookId;
  const requested = Math.max(1, Math.round(Number(qCount) || 1));

  /* 题目池：优先用注入池；错题模式用带 challengeWrong 标记的卡片词 */
  let source = Array.isArray(pool) ? pool : null;
  if (!source) {
    source = wrongOnly ? store.wrongWords().map((x) => x.word) : store.bookWords(book);
  }
  /* 三种题型都需要英文拼写（zh2en 的选项 / audio 的发音），因此拼写为空也跳过。
     释义还必须是真中文：词库里约有 30 个词的首义是 OCR 碎片（如 "（with"、"（struck"），
     这类词作 zh2en 题干时不可答、作干扰项时会污染选项，统一在可用池里剔掉。 */
  const HAS_CJK = /[\u4e00-\u9fff]/;
  const cleanMeaning = (w) => {
    const t = answerTextOf(w);
    return Boolean(t) && HAS_CJK.test(t);
  };
  /* 句子级词条（w.sent）不进四选一：选项是整句长表达，四个堆在一起会撑破一屏，
     也不适合"辨析"式答题。它们只在学习/复习卡片里以自评方式背。 */
  const usable = dedupeById((source || []).filter((w) => w && spellOf(w) && cleanMeaning(w) && !w.sent));

  /* 干扰项池：用整本书，选项更像真实考试（错题池很小，否则干扰项全是同批词）。
     同样要剔除无中文释义的词，否则中文选项里会混进 "（with" 这种碎片。 */
  const distractorPool = (() => {
    const raw = (() => {
      if (Array.isArray(pool)) return pool;
      try {
        const words = store.bookWords(book);
        return words && words.length ? words : usable;
      } catch (_) {
        return usable;
      }
    })();
    const clean = raw.filter((w) => w && spellOf(w) && cleanMeaning(w));
    /* 兜底：清洗后不足 4 个就没法组干扰项，退回原池，保证四选一不塌 */
    return clean.length >= OPTION_COUNT ? clean : raw;
  })();

  /* 按关卡号确定性切片：第 L 关主考本书第 [(L-1)*requested, L*requested) 词，
     确保打通全部关卡 = 100% 覆盖整本词书，且每关可预览核心词；
     错题模式或注入小池则从 usable 全池抽样。切片内仍洗牌保持答题新鲜感。 */
  const lv = clampLevel(level);
  let picked;
  if (wrongOnly || Array.isArray(pool) || usable.length <= requested) {
    picked = sample(usable, Math.min(requested, usable.length), rng);
  } else {
    const start = (lv - 1) * requested;
    const slice = usable.slice(start, start + requested);
    picked = slice.length ? shuffled(slice, rng) : sample(usable, Math.min(requested, usable.length), rng);
  }
  const plan = planDirections(picked.length, rng);
  const questions = [];
  picked.forEach((w, i) => {
    const q = buildQuestion(w, distractorPool, {
      rng,
      extraPool: usable,
      direction: plan[i] || 'en2zh'
    });
    if (q) questions.push(q);
  });

  return {
    level: lv,
    bookId: book,
    qCount: questions.length,
    requested,
    short: questions.length < requested,
    poolSize: usable.length,
    plan: questions.map((q) => q.direction),
    questions
  };
}

/** 按模式缓存清洗后的可出题词表（惰性构建，避免地图渲染每个节点重复扫整本词书） */
const usablePoolCache = new Map();
function usablePoolOf(modeId) {
  const m = modeOf(modeId);
  if (usablePoolCache.has(m.id)) return usablePoolCache.get(m.id);
  const raw = store.bookWords(m.bookId) || [];
  const HAS_CJK = /[\u4e00-\u9fff]/;
  const usable = dedupeById(
    raw.filter((w) => w && spellOf(w) && !w.sent && HAS_CJK.test(answerTextOf(w)))
  );
  usablePoolCache.set(m.id, usable);
  return usable;
}

/**
 * 预览某模式某一关的专属词条（供地图点击「关卡简报抽屉」使用）。
 * 与 buildRound() 使用完全相同的过滤与切片口径，保证预览即所考。
 *
 * @param {string} modeId
 * @param {number} level
 * @param {number} [limit=6]
 * @returns {{total:number, words:object[]}}
 */
export function levelPreviewOf(modeId, level, limit = 6) {
  const m = modeOf(modeId);
  const usable = usablePoolOf(m.id);
  const lv = clampLevel(level, m.maxLevels);
  const start = (lv - 1) * LEVEL_QCOUNT;
  const slice = usable.slice(start, start + LEVEL_QCOUNT);
  return {
    total: slice.length || Math.min(LEVEL_QCOUNT, usable.length),
    words: slice.slice(0, Math.max(1, limit))
  };
}

/**
 * O(1) 获取某模式某一关的代表词（用于地图节点词汇铭牌展示）。
 * @param {string} modeId
 * @param {number} level
 * @returns {string}
 */
export function levelAnchorWordOf(modeId, level) {
  const m = modeOf(modeId);
  const usable = usablePoolOf(m.id);
  const lv = clampLevel(level, m.maxLevels);
  const word = usable[(lv - 1) * LEVEL_QCOUNT];
  return word ? spellOf(word) : '';
}

/** 供视图显示：进度文案「第 k / N 题」 */
export function progressText(index, total) {
  const k = Math.max(1, Math.min(total || 1, (Number(index) || 0) + 1));
  return `第 ${k} / ${Math.max(1, total || 1)} 题`;
}

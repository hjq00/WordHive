/**
 * 闯关模式核心：出题引擎 + 星级 / 解锁纯函数。
 *
 * 约束：
 *   - 纯函数优先，无 DOM、无副作用；随机源可注入（`opts.rng`），便于 Node 单测。
 *   - 只有 `buildRound()` 在**未注入 pool** 时会去 store 取词表，方便在视图里直接调用；
 *     注入 `pool` 后完全脱离 store，可在 node 里直接跑。
 *   - 不改 SRS 任何逻辑：答错时由 store.markChallengeWrong 调 gradeWord，本模块不碰卡片。
 */
import * as store from './store.js';

/** 关卡上限（先做 30 关，线性解锁） */
export const MAX_LEVELS = 30;

/** 四选一 */
export const OPTION_COUNT = 4;

/** 达到这个星数才算通关（≥2 星解锁下一关） */
export const PASS_STARS = 2;

/** 释义超过这个长度就截断，避免撑破选项卡片 */
export const MAX_ANSWER_CHARS = 18;

/** 截断后的目标长度 */
const TRUNCATE_TO = 16;

/** 干扰项最多重抽次数（防止双答案时死循环） */
const MAX_RETRY = 20;

/** 关卡分区：进下一区需要前一区累计星数达标（制造「回头刷 3 星」的动机） */
export const REGIONS = [
  { id: 1, from: 1, to: 10, name: '词汇森林', need: 0 },
  { id: 2, from: 11, to: 20, name: '短语山谷', need: 25 },
  { id: 3, from: 21, to: 30, name: '长句高峰', need: 52 }
];

const clampLevel = (level) => Math.min(MAX_LEVELS, Math.max(1, Math.round(Number(level) || 1)));

/** 文本归一化（比较干扰项是否重复时用） */
const normalize = (text) => String(text ?? '').replace(/\s+/g, '').trim();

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
   1. 中文答案提取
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

/** 累计关卡星（0–90） */
export function totalStars(levels) {
  let sum = 0;
  for (let i = 1; i <= MAX_LEVELS; i += 1) sum += levelStars(levels, i);
  return sum;
}

/** 线性解锁：第 1 关永远解锁；第 n 关需第 n-1 关已通关 */
export function isUnlocked(level, levels) {
  const lv = clampLevel(level);
  if (lv <= 1) return true;
  return isPassed(levelStars(levels, lv - 1));
}

/** 关卡 → 分区 */
export function regionOf(level) {
  const lv = clampLevel(level);
  return REGIONS.find((r) => lv >= r.from && lv <= r.to) || REGIONS[REGIONS.length - 1];
}

/** 前 N 关累计星数（用于分区解锁判定） */
export function starsBefore(region, levels) {
  const to = Math.max(0, Math.min(MAX_LEVELS, region.from - 1));
  let sum = 0;
  for (let i = 1; i <= to; i += 1) sum += levelStars(levels, i);
  return sum;
}

/** 分区是否已解锁（第 1 区永远解锁） */
export function regionUnlocked(level, levels) {
  const region = regionOf(level);
  if (!region.need) return true;
  return starsBefore(region, levels) >= region.need;
}

/**
 * 是否真的可以进入：线性解锁 + 分区解锁都满足。
 * @param {number} level
 * @param {object} levels store.challengeState.levels
 */
export function canPlay(level, levels) {
  return isUnlocked(level, levels) && regionUnlocked(level, levels);
}

/** 当前关：第一个还没通关的关卡（全部通关则返回最后一关） */
export function currentLevelOf(levels) {
  for (let i = 1; i <= MAX_LEVELS; i += 1) {
    if (!isPassed(levelStars(levels, i))) return i;
  }
  return MAX_LEVELS;
}

/** 未解锁时给用户的原因文案 */
export function lockReasonOf(level, levels) {
  const lv = clampLevel(level);
  if (isUnlocked(lv, levels) && !regionUnlocked(lv, levels)) {
    const region = regionOf(lv);
    const have = starsBefore(region, levels);
    return `「${region.name}」需要前 ${region.from - 1} 关累计 ${region.need} 星（当前 ${have} 星）`;
  }
  return `先通过第 ${Math.max(1, lv - 1)} 关`;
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
 *   1) 与正确答案文本完全相同 → 不用；
 *   2) 与正确答案互为子串（「增加」vs「增加；增大」）→ 不用；
 *   3) 与已用过的选项重复 → 不用。
 */
function acceptable(text, used) {
  const t = normalize(text);
  if (!t) return false;
  if (used.has(t)) return false;
  for (const u of used) {
    if (u.includes(t) || t.includes(u)) return false;
  }
  return true;
}

/**
 * 用给定单词生成一道四选一。
 *
 * @param {object} word 正确项词对象
 * @param {object[]} pool 干扰项词池（通常是当前词书全部词）
 * @param {{rng?: () => number, extraPool?: object[], optionCount?: number}} [opts]
 * @returns {{wordId: string, word: object, answer: string, options: {text: string, correct: boolean}[], answerIndex: number}|null}
 */
export function buildQuestion(word, pool, opts = {}) {
  const answer = answerTextOf(word);
  if (!word || !answer) return null;

  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
  const optionCount = Math.max(2, Math.round(Number(opts.optionCount) || OPTION_COUNT));
  const answerPos = String((Array.isArray(word.defs) && word.defs[0] && word.defs[0][0]) || '');

  /* 候选干扰项：主池 + 可选补充池（错题模式下用整本书补足） */
  const source = [
    ...(Array.isArray(pool) ? pool : []),
    ...(Array.isArray(opts.extraPool) ? opts.extraPool : [])
  ];
  const candidates = [];
  const seenWord = new Set([word.id]);
  for (const w of source) {
    if (!w || seenWord.has(w.id)) continue;
    seenWord.add(w.id);
    const text = answerTextOf(w);
    if (!text) continue;
    const pos = String((Array.isArray(w.defs) && w.defs[0] && w.defs[0][0]) || '');
    candidates.push({ text, samePos: !!answerPos && pos === answerPos });
  }

  const used = new Set([normalize(answer)]);
  const options = [{ text: answer, correct: true }];
  const samePosList = candidates.filter((c) => c.samePos);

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
    if (!cand || !acceptable(cand.text, used)) continue;
    used.add(normalize(cand.text));
    options.push({ text: cand.text, correct: false });
  }

  /* 词池实在不够：用占位文案补足，四选结构不能塌 */
  let filler = 0;
  while (options.length < optionCount) {
    filler += 1;
    const placeholder = `（暂无更多释义 ${filler}）`;
    if (used.has(normalize(placeholder))) break;
    used.add(normalize(placeholder));
    options.push({ text: placeholder, correct: false });
  }

  const shuffledOptions = shuffled(options, rng);
  const answerIndex = shuffledOptions.findIndex((o) => o.correct);
  return {
    wordId: word.id,
    word,
    answer,
    options: shuffledOptions,
    answerIndex: answerIndex >= 0 ? answerIndex : 0
  };
}

/* ============================================================
   5. 生成一关
   ============================================================ */

/**
 * 生成一整关的题目。
 *
 * @param {object} cfg
 * @param {string} [cfg.bookId] 词书 id；不传用当前词书
 * @param {number} [cfg.level=1] 关卡号（用于难度轻微递增与可复现）
 * @param {number} [cfg.qCount=10] 本关题数
 * @param {boolean} [cfg.wrongOnly=false] 只用错题词出题
 * @param {object[]} [cfg.pool] 直接注入题目池（单测用，注入后不读 store）
 * @param {() => number} [cfg.rng=Math.random]
 * @returns {{level:number, bookId:string, qCount:number, requested:number, short:boolean, poolSize:number, questions:object[]}}
 */
export function buildRound({ bookId, level = 1, qCount = 10, wrongOnly = false, pool, rng = Math.random } = {}) {
  const book = bookId || store.getState().settings.bookId;
  const requested = Math.max(1, Math.round(Number(qCount) || 1));

  /* 题目池：优先用注入池；错题模式用带 challengeWrong 标记的卡片词 */
  let source = Array.isArray(pool) ? pool : null;
  if (!source) {
    source = wrongOnly ? store.wrongWords().map((x) => x.word) : store.bookWords(book);
  }
  const usable = dedupeById((source || []).filter((w) => w && answerTextOf(w)));

  /* 干扰项池：用整本书，选项更像真实考试（错题池很小，否则干扰项全是同批词） */
  const distractorPool = (() => {
    if (Array.isArray(pool)) return pool;
    try {
      const words = store.bookWords(book);
      return words && words.length ? words : usable;
    } catch (_) {
      return usable;
    }
  })();

  const picked = sample(usable, Math.min(requested, usable.length), rng);
  const questions = [];
  for (const w of picked) {
    const q = buildQuestion(w, distractorPool, { rng, extraPool: usable });
    if (q) questions.push(q);
  }

  return {
    level: clampLevel(level),
    bookId: book,
    qCount: questions.length,
    requested,
    short: questions.length < requested,
    poolSize: usable.length,
    questions: shuffled(questions, rng)
  };
}

/** 供视图显示：进度文案「第 k / N 题」 */
export function progressText(index, total) {
  const k = Math.max(1, Math.min(total || 1, (Number(index) || 0) + 1));
  return `第 ${k} / ${Math.max(1, total || 1)} 题`;
}

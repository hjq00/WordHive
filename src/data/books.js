/**
 * 词书入口
 * 当前只保留资料库「六级核心词 1–7 天」，其余词书已按要求移除。
 */
import { CET6_DAYS } from './words/cet6-days.js';
import { CET6_WRITING } from './words/cet6-writing.js';
import { ECDICT_CET4 } from './words/ecdict-cet4.js';
import { ECDICT_CET6 } from './words/ecdict-cet6.js';
import { ECDICT_KY } from './words/ecdict-ky.js';
import { HONGBAO_OCR } from './words/hongbao.js';
import { KAOYAN_5500 } from './words/kaoyan-5500.js';
import { ZHENTI_WORDS } from './words/zhenti-words.js';
import { ENRICHMENT } from './enrichment.js';

/**
 * 聚合词书：考研核心词 + 十年真题词，按 `w` 去重合并（保留先出现的）。
 *
 * 必须**浅拷贝**每个词条：两本源书的 words 数组里是同一批对象引用，
 * 直接合并的话，底部 BOOKS.forEach 的 id / book 注入会把源书词条的
 * id 改写成 `kaoyan-all-N`，源书的抽题 / 复习就全乱了。
 */
function mergeByW(...lists) {
  const seen = new Set();
  const out = [];
  for (const list of lists) {
    for (const word of list || []) {
      const key = String((word && word.w) || '').trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push({ ...word });
    }
  }
  return out;
}

const KAOYAN_ALL_WORDS = mergeByW(KAOYAN_5500, ZHENTI_WORDS);

export const BOOKS = [
  {
    id: 'cet6-writing',
    name: '六级写作翻译热词',
    subtitle: '资料库答案卷 · 32 类 390 条',
    short: '写',
    color: '#8A3FA8',
    kind: 'exam',
    words: CET6_WRITING
  },
  {
    id: 'hongbao',
    name: '红宝书 · 考研必考词',
    subtitle: '扫描版 OCR · 建议抽查',
    short: '红',
    color: '#B8442F',
    kind: 'exam',
    words: HONGBAO_OCR
  },
  {
    id: 'kaoyan-5500',
    name: '考研 5500 · 你还在背单词吗',
    subtitle: '329 页全文重建 · 收录 2068 词',
    short: '五',
    color: '#955E12',
    kind: 'exam',
    words: KAOYAN_5500
  },
  {
    id: 'zhenti-words',
    name: '红宝书 · 十年真题词汇',
    subtitle: '扫描版 OCR · 真题重难点词',
    short: '真',
    color: '#2A7D33',
    kind: 'exam',
    words: ZHENTI_WORDS
  },
  {
    id: 'cet6-days',
    name: '六级核心词 · 1–7 天',
    subtitle: '资料库 · 每天 180 词 · 共 1259 词',
    short: '六',
    color: '#1F7C87',
    kind: 'exam',
    words: CET6_DAYS
  },
  {
    id: 'kaoyan-all',
    name: '考研全部词',
    subtitle: `核心词 + 十年真题词去重合并 · 共 ${KAOYAN_ALL_WORDS.length} 词`,
    short: '研',
    color: '#6D4C9F',
    kind: 'exam',
    words: KAOYAN_ALL_WORDS
  },
  /* ---- ECDICT 词库（开源英汉词典 77 万词条，按考试标签分册，按词频排序） ---- */
  { id: 'ecdict-cet4', name: '四级核心词 · ECDICT', subtitle: 'CET4 标签 3847 词 · 词频排序', short: '四', color: '#2E6FA8', kind: 'exam', words: ECDICT_CET4 },
  { id: 'ecdict-cet6', name: '六级核心词 · ECDICT', subtitle: 'CET6 标签 5402 词 · 词频排序', short: '六', color: '#3F6E52', kind: 'exam', words: ECDICT_CET6 },
  { id: 'ecdict-ky', name: '考研词库 · ECDICT', subtitle: '考研标签 4796 词 · 词频排序', short: '研', color: '#8A5A2B', kind: 'exam', words: ECDICT_KY },
]

BOOKS.forEach((book) => {
  book.words.forEach((word, index) => {
    word.id = `${book.id}-${index}`;
    word.book = book.id;
    word.bookName = book.name;
    word.kind = book.kind;
  });
});

export const ALL_WORDS = BOOKS.flatMap((book) => book.words);
export const WORD_MAP = new Map(ALL_WORDS.map((word) => [word.id, word]));

/* 用开放数据源补全每个词的详情；已有字段优先保留 */
ALL_WORDS.forEach((word) => {
  const extra = ENRICHMENT[word.w.toLowerCase()];
  if (!extra) return;
  if (!word.ph) word.ph = extra.ph || '';
  for (const key of ['defs', 'mnes', 'ex', 'real', 'root', 'der', 'syn', 'ant']) {
    const value = extra[key];
    if (value == null) continue;
    if (Array.isArray(value) && !value.length) continue;
    if (word[key] == null || (Array.isArray(word[key]) && !word[key].length)) word[key] = value;
  }
  if (extra.annot) word.annot = extra.annot;
});

export function getBook(id) {
  return BOOKS.find((book) => book.id === id) || BOOKS[0];
}

export function findWord(text) {
  const lower = String(text || '').toLowerCase();
  return ALL_WORDS.find((word) => word.w.toLowerCase() === lower) || null;
}

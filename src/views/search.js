import { icon } from '../core/icons.js';
import { esc, emptyState, pushPage } from '../core/ui.js';
import { ALL_WORDS, BOOKS } from '../data/books.js';
import { openWordDetail } from './detail.js';
import { hasAIKey, lookupEntry } from '../core/ai.js';
import * as store from '../core/store.js';

/** 已绑定过的按钮，避免同一节点反复绑定（视图 rerender 时会复用 el） */
const boundButtons = new WeakSet();

/** 未输入时的占位提示 */
const HINT_HTML = '<p class="tiny muted" style="margin:10px 2px;line-height:1.7">输入英文或中文开始搜索</p>';

/** 英文结果上限，避免长查询把页面塞满 */
const MAX_RESULTS = 60;

/** 中文释义匹配上限 */
const MAX_ZH_RESULTS = 20;

/** AI 成功时附带的本地候选上限 */
const MAX_LOCAL_SIDE = 8;

/** 防抖时长（毫秒） */
const DEBOUNCE_MS = 120;

/** 免费在线英文词典（无需 key，返回 CORS 头 Access-Control-Allow-Origin: *） */
const DICT_API = 'https://api.dictionaryapi.dev/api/v2/entries/en/';

/** 是否包含中文（用于判断查询语言） */
const isZh = (s) => /[\u4e00-\u9fff]/.test(String(s || ''));

/**
 * 右上角搜词入口按钮的 HTML。
 * @returns {string}
 */
export function searchButtonHTML() {
  return `<button class="icon-btn" data-open-search aria-label="搜词">${icon('search', 18)}</button>`;
}

/**
 * 绑定一个搜词按钮。
 * @param {HTMLButtonElement} btn
 */
function bindOne(btn) {
  if (!btn || boundButtons.has(btn)) return;
  boundButtons.add(btn);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    openSearchPage();
  });
}

/**
 * 在 root（以及可选的 page）内绑定所有搜词按钮。
 * 传入 page 时用 api.page 或 body 都可以；null 安全、可重复调用。
 *
 * @param {Element|null} root 主视图根元素或二级页元素
 * @param {Element|null} [page] 额外的查找范围（二级页 api.page / body）
 */
export function bindSearchButton(root, page) {
  if (root && typeof root.querySelectorAll === 'function') {
    root.querySelectorAll('[data-open-search]').forEach(bindOne);
  }
  if (page && page !== root) {
    if (typeof page.matches === 'function' && page.matches('[data-open-search]')) bindOne(page);
    if (typeof page.querySelectorAll === 'function') {
      page.querySelectorAll('[data-open-search]').forEach(bindOne);
    }
  }
}

/**
 * 英文匹配：前缀优先，其次包含；忽略大小写；同拼写跨书去重。
 * @param {string} raw
 * @returns {Array<object>} 词条列表
 */
function matchWords(raw) {
  const q = String(raw || '').trim().toLowerCase();
  if (!q) return [];
  const starts = [];
  const contains = [];
  const seen = new Set();
  for (const w of ALL_WORDS) {
    const name = String(w.w || '').toLowerCase();
    if (seen.has(name)) continue;
    if (name.startsWith(q)) {
      starts.push(w);
      seen.add(name);
    } else if (name.includes(q)) {
      contains.push(w);
      seen.add(name);
    }
    if (starts.length + contains.length >= MAX_RESULTS) break;
  }
  return [...starts, ...contains];
}

/**
 * 中文释义匹配：在 defs 的中文列里做包含匹配，按命中的释义位置排序后去重。
 * @param {string} raw
 * @returns {Array<object>} 词条列表
 */
function matchLocalZh(raw) {
  const q = String(raw || '').trim();
  if (!q) return [];
  const hits = [];
  const seen = new Set();
  for (const w of ALL_WORDS) {
    if (seen.has(w.id)) continue;
    const defs = Array.isArray(w.defs) ? w.defs : [];
    const at = defs.findIndex((d) => String(d?.[1] || '').includes(q));
    if (at < 0) continue;
    seen.add(w.id);
    hits.push({ w, at });
  }
  return hits
    .sort((a, b) => a.at - b.at)
    .slice(0, MAX_ZH_RESULTS)
    .map((x) => x.w);
}

/** 从本地词条 id 反查词书 short，作为卡片来源标记 */
function bookShortOf(entry) {
  const id = String(entry.localId || '');
  const bookId = id.slice(0, id.lastIndexOf('-'));
  const book = BOOKS.find((b) => b.id === bookId);
  return book?.short || '词';
}

/** 文案截断，避免长释义把结果卡片撑破 */
function clip(text, n = 60) {
  const s = String(text || '');
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

/** 词典接口偶尔给协议相对的音频地址，补成 https 才能播放 */
function normalizeAudio(audio) {
  const a = String(audio || '').trim();
  return a.startsWith('//') ? `https:${a}` : a;
}

/**
 * 把本地 / AI / 免费词典三种来源统一成同一种结构。
 *
 * @param {'ai'|'local'|'dict'} source
 * @param {object} raw 原始数据
 * @param {string} query 用户查询
 * @returns {object} 统一词条
 */
export function normalize(source, raw, query) {
  const q = String(query || '').trim();
  if (source === 'local') {
    const w = raw || {};
    const defs = Array.isArray(w.defs) ? w.defs : [];
    const first = defs[0] || [];
    return {
      source: 'local',
      word: w.w || q,
      phonetic: w.ph || '',
      translation: first[1] || '',
      pos: first[0] || '',
      definitions: defs.map(([pos, zh]) => ({ pos: pos || '', zh: zh || '', en: '' })),
      roots: '',
      phrases: [],
      example: { en: '', zh: '' },
      notes: '',
      audio: '',
      localId: w.id || '',
      bookName: w.bookName || ''
    };
  }

  if (source === 'ai') {
    const d = raw || {};
    return {
      source: 'ai',
      word: d.word || q,
      phonetic: d.phonetic || '',
      translation: d.translation || '',
      pos: d.pos || d.definitions?.[0]?.pos || '',
      definitions: Array.isArray(d.definitions)
        ? d.definitions.map((x) => ({ pos: x?.pos || '', zh: x?.zh || '', en: x?.en || '' }))
        : [],
      roots: d.roots || '',
      phrases: Array.isArray(d.phrases)
        ? d.phrases.map((x) => ({ en: x?.en || '', zh: x?.zh || '' }))
        : [],
      example: { en: d.example?.en || '', zh: d.example?.zh || '' },
      notes: d.notes || '',
      audio: '',
      localId: '',
      bookName: ''
    };
  }

  const d = raw || {};
  const meanings = Array.isArray(d.meanings) ? d.meanings : [];
  return {
    source: 'dict',
    word: d.word || q,
    phonetic: d.phonetic || '',
    translation: meanings[0]?.en || '',
    pos: meanings[0]?.pos || '',
    definitions: meanings.map((m) => ({ pos: m?.pos || '', zh: '', en: m?.en || '' })),
    roots: '',
    phrases: [],
    example: { en: meanings[0]?.example || '', zh: '' },
    notes: '',
    audio: d.audio || '',
    localId: '',
    bookName: ''
  };
}

/**
 * 查免费在线英文词典；404 视为「没有这个词」，其它失败向上抛。
 * @param {string} word
 * @returns {Promise<object|null>}
 */
async function fetchDictionary(word) {
  const url = DICT_API + encodeURIComponent(String(word || '').trim().toLowerCase());
  let controller = null;
  let timer = 0;
  let signal;
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    signal = AbortSignal.timeout(8000);
  } else {
    controller = new AbortController();
    signal = controller.signal;
    timer = setTimeout(() => controller.abort(), 8000);
  }
  try {
    const res = await fetch(url, { signal });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`在线词典返回 ${res.status}`);
    const list = await res.json();
    const data = Array.isArray(list) ? list[0] : null;
    if (!data) return null;
    const ph = data.phonetics?.find((p) => p && p.audio);
    return {
      word: data.word || word,
      phonetic: data.phonetic || data.phonetics?.[0]?.text || '',
      audio: normalizeAudio(ph?.audio),
      meanings: (data.meanings || [])
        .map((m) => ({
          pos: m.partOfSpeech || '',
          en: m.definitions?.[0]?.definition || '',
          example: m.definitions?.[0]?.example || ''
        }))
        .slice(0, 5)
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * 统一词条卡片：折叠时显示来源 / 词 / 音标词性 / 摘要，展开后显示完整分层信息。
 * 本地词条默认也是展开而非跳转，底部才提供「打开完整详解」。
 *
 * @param {object} entry normalize() 的结果
 * @param {number} idx 序号（用于 data-card 定位）
 * @returns {string} HTML
 */
function entryCardHTML(entry, idx) {
  const src = entry.source === 'ai' ? 'AI' : entry.source === 'dict' ? '在线' : bookShortOf(entry);
  const sub = [entry.phonetic, entry.pos].filter(Boolean).join(' · ');
  const summary = clip(
    entry.translation || entry.definitions?.[0]?.zh || entry.definitions?.[0]?.en || '',
    70
  );

  const defs = (entry.definitions || [])
    .map((d) => {
      const pos = d.pos ? `<span class="ui-badge outline">${esc(d.pos)}</span>` : '';
      const en = d.en ? `<span class="tiny muted">${esc(d.en)}</span>` : '';
      return `<div class="ed-def">${pos}<div class="ed-def-body"><p>${esc(d.zh || d.en || '')}</p>${d.zh && d.en ? en : ''}</div></div>`;
    })
    .join('');

  const roots = entry.roots
    ? `<div class="ed-block"><div class="ed-label">词根词缀</div><p>${esc(entry.roots)}</p></div>`
    : '';
  const phrases = entry.phrases?.length
    ? `<div class="ed-block"><div class="ed-label">常用短语</div>${entry.phrases
        .map((p) => `<div class="ed-phrase"><b>${esc(p.en)}</b><span>${esc(p.zh)}</span></div>`)
        .join('')}</div>`
    : '';
  const example = entry.example?.en
    ? `<div class="ed-block"><div class="ed-label">例句</div><p>${esc(entry.example.en)}</p>${
        entry.example.zh ? `<p class="tiny muted">${esc(entry.example.zh)}</p>` : ''
      }</div>`
    : '';
  const notes = entry.notes
    ? `<div class="ed-block"><div class="ed-label">记忆提示</div><p>${esc(entry.notes)}</p></div>`
    : '';
  const actions = [
    entry.audio
      ? `<button class="chip-btn" data-audio="${esc(entry.audio)}">${icon('volume', 13)} 播放发音</button>`
      : '',
    entry.localId
      ? `<button class="chip-btn" data-word="${esc(entry.localId)}">${icon('bookOpen', 13)} 打开完整详解</button>`
      : ''
  ]
    .filter(Boolean)
    .join('');

  return `<div class="search-card" data-card="${idx}">
    <button class="sc-head" data-entry-toggle aria-expanded="false">
      <span class="sc-src">${esc(src)}</span>
      <span class="sc-main">
        <span class="sc-title">${esc(entry.word || '')}</span>
        <span class="sc-sub">${esc(sub)}</span>
      </span>
      <span class="sc-chev">${icon('chevronRight', 16)}</span>
    </button>
    <p class="sc-summary">${esc(summary)}</p>
    <div class="entry-detail" hidden>
      ${defs ? `<div class="ed-block"><div class="ed-label">释义</div>${defs}</div>` : ''}
      ${roots}${phrases}${example}${notes}
      ${actions ? `<div class="ed-actions">${actions}</div>` : ''}
    </div>
  </div>`;
}

/**
 * 打开搜词二级页：AI 优先，失败自动回退本地词库与免费词典。
 * @returns {object} pushPage 返回的页面 api
 */
export function openSearchPage() {
  let timer = 0;
  /** 查询竞态令牌：只接受最后一次查询的结果 */
  let seq = 0;
  const content = `<div class="search-page">
    <div class="field">
      <label>输入英文或中文</label>
      <input type="search" data-q placeholder="如 abandon / 放弃" autocomplete="off">
    </div>
    <div class="search-results" data-results>${HINT_HTML}</div>
  </div>`;

  const api = pushPage({
    title: '搜词',
    subtitle: '中英互查 · AI 释义',
    content,
    onClose: () => {
      if (timer) clearTimeout(timer);
      seq += 1;
    }
  });
  const input = api.body.querySelector('[data-q]');
  const results = api.body.querySelector('[data-results]');

  /**
   * 主查询流程。
   * 1) 有密钥时先问 AI（加载态 + 12s 超时）
   * 2) 同时取本地候选（英文前缀/包含，中文释义包含）
   * 3) AI 失败则回退本地；本地也没有再试免费英文词典
   * 4) 全部落空时给出错误态（可重试）或空状态
   *
   * @param {string} value
   */
  const run = async (value) => {
    if (!results) return;
    const mySeq = ++seq;
    const q = String(value || '').trim();
    if (!q) {
      results.innerHTML = HINT_HTML;
      return;
    }

    const settings = store.getState().settings;
    const zh = isZh(q);
    /* 本地候选同步计算，与 AI 请求并行推进 */
    const localWords = zh ? matchLocalZh(q) : matchWords(q);

    let aiEntry = null;
    let aiError = null;
    if (hasAIKey(settings)) {
      results.innerHTML = '<div class="search-state"><span class="spinner"></span><p>正在查询 AI 词典…</p></div>';
      const res = await lookupEntry(q, settings);
      if (mySeq !== seq) return;
      if (res.ok && res.data && !res.data.error) {
        /* 「返回空结果」也必须回退：模型偶尔会给出空对象或只有 word 没有释义 */
        const candidate = normalize('ai', res.data, q);
        const hasContent = (candidate.definitions && candidate.definitions.some((d) => d.zh || d.en))
          || !!candidate.translation;
        if (hasContent) {
          aiEntry = candidate;
        } else {
          aiError = { ok: false, code: 'empty', message: 'AI 没有返回有效释义' };
        }
      } else {
        aiError = res;
      }
    }

    if (aiEntry) {
      const localEntries = localWords
        .filter((w) => w.id !== aiEntry.localId)
        .slice(0, MAX_LOCAL_SIDE)
        .map((w) => normalize('local', w, q));
      results.innerHTML = `<div class="search-tip">AI 结果</div><div class="search-cards">${[aiEntry, ...localEntries]
        .map((e, i) => entryCardHTML(e, i))
        .join('')}</div>`;
      return;
    }

    if (localWords.length) {
      const tip =
        aiError && (aiError.code === 'timeout' || aiError.code === 'error' || aiError.code === 'empty')
          ? '<div class="search-tip">AI 暂不可用，已回退本地词库</div>'
          : '';
      results.innerHTML = `${tip}<div class="search-cards">${localWords
        .map((w, i) => entryCardHTML(normalize('local', w, q), i))
        .join('')}</div>`;
      return;
    }

    /* 仅在英文查询且 AI 不是「未配置密钥」时，尝试免费英文词典 */
    if (!zh && aiError && aiError.code !== 'no_key') {
      try {
        const dict = await fetchDictionary(q);
        if (mySeq !== seq) return;
        if (dict) {
          results.innerHTML = `<div class="search-cards">${entryCardHTML(normalize('dict', dict, q), 0)}</div>`;
          return;
        }
      } catch {
        /* 词典也失败时继续走下面的提示 */
      }
    }

    if (mySeq !== seq) return;
    if (aiError && aiError.code !== 'not_a_word' && aiError.code !== 'no_key') {
      const msg = aiError.message || '请稍后重试';
      results.innerHTML = `<div class="search-state is-error">${icon('info', 20)}<p>查询失败：${esc(msg)}</p><button class="ui-btn outline sm" data-retry>重试</button></div>`;
      return;
    }
    results.innerHTML = emptyState('search', '没有找到', '试试换个拼写，或输入中文释义');
  };

  input?.addEventListener('input', (e) => {
    if (timer) clearTimeout(timer);
    const value = e.target.value;
    timer = setTimeout(() => run(value), DEBOUNCE_MS);
  });

  /* 事件委托：结果区重绘后无需重新绑定 */
  results?.addEventListener('click', (e) => {
    const t = e.target;

    const toggle = t.closest ? t.closest('[data-entry-toggle]') : null;
    if (toggle) {
      const detail = toggle.closest('.search-card')?.querySelector('.entry-detail');
      if (!detail) return;
      detail.hidden = !detail.hidden;
      toggle.setAttribute('aria-expanded', String(!detail.hidden));
      return;
    }

    const audioBtn = t.closest ? t.closest('[data-audio]') : null;
    if (audioBtn) {
      const url = audioBtn.dataset.audio;
      if (!url) return;
      try {
        const p = new Audio(url).play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {
        /* 当前 WebView 不支持时静默 */
      }
      return;
    }

    const retry = t.closest ? t.closest('[data-retry]') : null;
    if (retry) {
      run(input?.value || '');
      return;
    }

    const target = t.closest ? t.closest('[data-word]') : null;
    if (!target) return;
    const word = ALL_WORDS.find((w) => w.id === target.dataset.word);
    if (word) openWordDetail(word);
  });

  setTimeout(() => input?.focus(), 0);
  return api;
}

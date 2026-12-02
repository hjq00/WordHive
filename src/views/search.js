import { icon } from '../core/icons.js';
import { esc, emptyState, pushPage } from '../core/ui.js';
import { ALL_WORDS } from '../data/books.js';
import { openWordDetail } from './detail.js';
import { hasAIKey, lookupEntry } from '../core/ai.js';
import * as store from '../core/store.js';
import { speak } from '../core/speech.js';

/** 已绑定过的按钮，避免同一节点反复绑定（视图 rerender 时会复用 el） */
const boundButtons = new WeakSet();

/** 未输入时的占位提示 */
const HINT_HTML = '<p class="tiny muted" style="margin:10px 2px;line-height:1.7">输入英文或中文开始搜索</p>';

/** 未配置密钥时输入框下方的常驻提示（只渲染一次，不随输入重复刷新） */
const AI_OFF_TIP = '<div class="search-tip">AI 释义未启用：去「我的 → 大模型」填写 BigModel 密钥后即可查任意词</div>';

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
 * 把 AI 失败原因翻译成用户能看懂的回退提示。
 * @param {{code?:string,message?:string}|null} aiError
 * @returns {string} 空串表示不需要提示
 */
function aiFallbackTip(aiError) {
  if (!aiError) return '';
  if (aiError.code === 'no_key') return 'AI 未启用（缺少密钥），已回退本地词库';
  if (aiError.code === 'timeout') return 'AI 响应超时，已回退本地词库';
  if (aiError.code === 'empty') return 'AI 未返回有效释义，已回退本地词库';
  if (aiError.code === 'error') {
    return `AI 请求失败（${clip(aiError.message || '未知错误', 40)}），已回退本地词库`;
  }
  return '';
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
 * 精确匹配优先：查询串与某个词条拼写完全一致时，把它换到第一位做主词条。
 * @param {Array<object>} words 本地词（默认读 .w）或统一词条（传 key='word'）
 * @param {string} raw
 * @param {string} [key='w'] 拼写字段名
 * @returns {Array<object>}
 */
function exactFirst(words, raw, key = 'w') {
  const q = String(raw || '').trim().toLowerCase();
  const list = Array.isArray(words) ? words.slice() : [];
  if (!q || list.length < 2) return list;
  const at = list.findIndex((w) => String(w?.[key] || '').toLowerCase() === q);
  if (at > 0) {
    const [hit] = list.splice(at, 1);
    list.unshift(hit);
  }
  return list;
}

/**
 * 主词条直出（有道式）：大字单词 + 音标/发音 + 按词性分组的编号释义 + 词根/短语/例句/提示 + 操作。
 * 所有可选区块为空时不渲染。
 *
 * @param {object} entry normalize() 的结果
 * @returns {string} HTML
 */
export function entryDetailHTML(entry) {
  const word = entry?.word || '';
  const srcLabel = entry?.source === 'ai' ? 'AI' : entry?.source === 'dict' ? '在线' : (entry?.bookName || '词库');
  const badgeClass = entry?.source === 'ai' ? 'accent' : entry?.source === 'dict' ? 'sky' : 'outline';

  /* 按词性分组；pos 为空归到「释义」，组内保持原顺序并编号 */
  const groups = new Map();
  (entry?.definitions || []).forEach((d) => {
    const text = String(d.zh || d.en || '').trim();
    if (!text) return;
    const pos = String(d.pos || '').trim() || '释义';
    if (!groups.has(pos)) groups.set(pos, []);
    groups.get(pos).push({ text, en: d.zh && d.en ? String(d.en).trim() : '' });
  });
  if (!groups.size && entry?.translation) {
    groups.set(String(entry.pos || '').trim() || '释义', [{ text: String(entry.translation), en: '' }]);
  }
  const defsHTML = [...groups.entries()]
    .map(([pos, list]) => `<div class="dict-defgroup">
      <span class="dict-pos">${esc(pos)}</span>
      <div class="dict-def-list">
        ${list
          .map(
            (d, i) => `<div class="dict-def">
              <span class="dict-num">${i + 1}.</span>
              <span class="dict-def-text">${esc(d.text)}${d.en ? `<span class="dict-def-en">${esc(d.en)}</span>` : ''}</span>
            </div>`
          )
          .join('')}
      </div>
    </div>`)
    .join('');

  const roots = entry?.roots
    ? `<div class="dict-sec"><div class="dict-sec-title">词根词缀</div><p class="dict-roots">${esc(entry.roots)}</p></div>`
    : '';
  const phrases = entry?.phrases?.length
    ? `<div class="dict-sec"><div class="dict-sec-title">常用短语</div>${entry.phrases
        .filter((p) => p.en || p.zh)
        .map((p) => `<div class="dict-phrase"><b>${esc(p.en || '')}</b>${p.zh ? `<span>${esc(p.zh)}</span>` : ''}</div>`)
        .join('')}</div>`
    : '';
  const example = entry?.example?.en
    ? `<div class="dict-sec"><div class="dict-sec-title">例句</div><div class="dict-ex">
        <p class="dict-ex-en">${esc(entry.example.en)}</p>
        ${entry.example.zh ? `<p class="dict-ex-zh">${esc(entry.example.zh)}</p>` : ''}
        <div class="dict-ex-actions">
          <button class="dict-speak" data-say-ex="us" data-text="${esc(entry.example.en)}">US</button>
          <button class="dict-speak" data-say-ex="uk" data-text="${esc(entry.example.en)}">UK</button>
        </div>
      </div></div>`
    : '';
  const notes = entry?.notes
    ? `<div class="dict-sec"><div class="dict-sec-title">记忆提示</div><p class="dict-roots">${esc(entry.notes)}</p></div>`
    : '';

  return `<article class="dict-entry">
    <div class="dict-hero">
      <div class="dict-hero-main">
        <h2 class="dict-word">${esc(word)}</h2>
        <div class="dict-hero-meta">
          ${entry?.phonetic ? `<span class="dict-phon">${esc(entry.phonetic)}</span>` : ''}
          <button class="dict-speak" data-say="us" data-text="${esc(word)}">US</button>
          <button class="dict-speak" data-say="uk" data-text="${esc(word)}">UK</button>
        </div>
      </div>
      <span class="ui-badge ${badgeClass}">${esc(srcLabel)}</span>
    </div>
    ${defsHTML ? `<div class="dict-defs">${defsHTML}</div>` : ''}
    ${roots}${phrases}${example}${notes}
    <div class="dict-actions"><button class="ui-btn outline block sm" data-open-full>查看完整详解</button></div>
  </article>`;
}

/**
 * 其他结果：紧凑单行列表；data-pick 索引对应 currentEntries。
 * @param {Array<object>} entries 当前全部结果（第 0 项是主词条）
 * @returns {string} HTML
 */
export function otherListHTML(entries) {
  if (!Array.isArray(entries) || entries.length < 2) return '';
  return `<div class="dict-sec">
    <div class="dict-sec-title">其他结果</div>
    <div class="dict-others">
      ${entries
        .slice(1)
        .map((e, i) => {
          const idx = i + 1;
          const first = e.translation || e.definitions?.[0]?.zh || e.definitions?.[0]?.en || '';
          return `<button class="dict-other" data-pick="${idx}">
            <b>${esc(e.word || '')}</b>
            ${e.phonetic ? `<span class="dict-other-phon">${esc(e.phonetic)}</span>` : ''}
            <span class="dict-other-def">${esc(clip(first, 60))}</span>
          </button>`;
        })
        .join('')}
    </div>
  </div>`;
}

/**
 * 把统一词条还原成 openWordDetail 需要的 word 对象。
 * 本地词优先返回真实对象（复习状态、收藏都正常）；AI / 词典结果构造虚拟词条，
 * 并通过 __virtual 标记让详情页隐藏收藏按钮，避免虚拟 id 污染收藏计数。
 *
 * @param {object} entry normalize() 的结果
 * @returns {object|null} 可直接传给 openWordDetail 的词条
 */
export function toWord(entry) {
  if (!entry) return null;
  if (entry.source === 'local' && entry.localId) {
    const found = ALL_WORDS.find((w) => w.id === entry.localId);
    if (found) return found;
  }

  const base = String(entry.word || '').trim();
  if (!base) return null;
  const word = {
    id: `virtual:${entry.source}:${base.toLowerCase()}`,
    w: base,
    ph: entry.phonetic || '',
    defs: (entry.definitions || [])
      .map((d) => [d.pos || '', d.zh || d.en || ''])
      .filter((d) => d[1]),
    note: entry.notes || '',
    ex: entry.example && entry.example.en
      ? { en: entry.example.en, zh: entry.example.zh || '' }
      : null,
    mnes: entry.roots ? [{ t: '词根词缀', x: entry.roots }] : [],
    der: (entry.phrases || [])
      .map((p) => [p.en || '', p.zh || ''])
      .filter((p) => p[0]),
    kind: 'exam',
    bookName: entry.source === 'ai' ? 'AI 释义' : '在线词典',
    __virtual: true
  };
  if (!word.defs.length && entry.translation) word.defs = [['', entry.translation]];
  return word;
}

/**
 * 打开搜词二级页：AI 优先，失败自动回退本地词库与免费词典。
 * @returns {object} pushPage 返回的页面 api
 */
export function openSearchPage() {
  let timer = 0;
  /** 查询竞态令牌：只接受最后一次查询的结果 */
  let seq = 0;
  /** 当前渲染结果集：data-pick 索引直接对应这里，避免把展示序号当数据下标 */
  let currentEntries = [];
  const aiReady = hasAIKey(store.getState().settings);
  const content = `<div class="search-page">
    <div class="field">
      <label>输入英文或中文</label>
      <input type="search" data-q placeholder="如 abandon / 放弃" autocomplete="off">
    </div>
    ${aiReady ? '' : AI_OFF_TIP}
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
   * 渲染主词条 + 其他结果。
   * @param {Array<object>} entries 第 0 项为主词条
   * @param {string} [tip] 顶部提示 HTML
   */
  const paint = (entries, tip = '') => {
    if (!results) return;
    currentEntries = entries;
    const main = entries[0];
    results.innerHTML = main ? `${tip}${entryDetailHTML(main)}${otherListHTML(entries)}` : tip;
  };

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
      currentEntries = [];
      results.innerHTML = HINT_HTML;
      return;
    }
    currentEntries = [];

    const settings = store.getState().settings;
    const zh = isZh(q);
    const localWords = zh ? matchLocalZh(q) : matchWords(q);
    const canAI = hasAIKey(settings);

    /* 本地命中就立即渲染（毫秒级），AI 只做异步增强。
       之前是「等 AI 回来才渲染」，每次输入都要干等 1–3 秒，体感很慢。 */
    let localRendered = false;
    if (localWords.length) {
      const entries = exactFirst(localWords, q).map((w) => normalize('local', w, q));
      const tip = canAI ? '<div class="search-tip" data-ai-tip>AI 释义补全中…</div>' : '';
      paint(entries, tip);
      localRendered = true;
    } else if (canAI) {
      results.innerHTML = '<div class="search-state"><span class="spinner"></span><p>正在查询 AI 词典…</p></div>';
    }

    let aiEntry = null;
    let aiError = null;
    if (canAI) {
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
    } else {
      aiError = { ok: false, code: 'no_key', message: '未配置 API 密钥' };
    }

    if (aiEntry) {
      const localEntries = exactFirst(localWords, q)
        .filter((w) => w.id !== aiEntry.localId)
        .slice(0, MAX_LOCAL_SIDE)
        .map((w) => normalize('local', w, q));
      /* 若本地存在与查询完全同拼写的词，仍把它放到主位（AI 结果顺延到其他结果） */
      paint(exactFirst([aiEntry, ...localEntries], q, 'word'));
      return;
    }

    if (localRendered) {
      /* 本地结果已经在屏幕上，AI 失败只替换顶部提示，不整页重绘闪一下 */
      const tipText = aiFallbackTip(aiError);
      const tipEl = results.querySelector('[data-ai-tip]');
      if (tipEl) {
        if (tipText) tipEl.textContent = tipText;
        else tipEl.remove();
      }
      return;
    }

    /* 仅在英文查询且 AI 不是「未配置密钥」时，尝试免费英文词典 */
    if (!zh && aiError && aiError.code !== 'no_key') {
      try {
        const dict = await fetchDictionary(q);
        if (mySeq !== seq) return;
        if (dict) {
          paint([normalize('dict', dict, q)]);
          return;
        }
      } catch {
        /* 词典也失败时继续走下面的提示 */
      }
    }

    if (mySeq !== seq) return;
    if (aiError && aiError.code === 'no_key') {
      results.innerHTML = `<div class="search-state">${icon('info', 20)}<p>AI 未配置，本地也无此词。去「我的 → 大模型」填写密钥后可查任意词</p></div>`;
      return;
    }
    if (aiError && aiError.code !== 'not_a_word') {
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

    const pick = t.closest ? t.closest('[data-pick]') : null;
    if (pick) {
      const idx = Number(pick.dataset.pick);
      const entry = currentEntries[idx];
      if (!entry) return;
      /* 把选中的词换到主词条位置，其余保持原顺序 */
      paint([entry, ...currentEntries.filter((_, i) => i !== idx)]);
      results.scrollTop = 0;
      api.body.scrollTop = 0;
      return;
    }

    const say = t.closest ? t.closest('[data-say]') : null;
    if (say) {
      const text = say.dataset.text || currentEntries[0]?.word || '';
      if (!text) return;
      try {
        speak(text, {
          accent: say.dataset.say === 'uk' ? 'uk' : 'us',
          rate: store.getState().settings.ttsRate
        });
      } catch {
        /* 当前 WebView 不支持发音时静默 */
      }
      return;
    }

    const sayEx = t.closest ? t.closest('[data-say-ex]') : null;
    if (sayEx) {
      const text = sayEx.dataset.text || '';
      if (!text) return;
      try {
        speak(text, {
          accent: sayEx.dataset.sayEx === 'uk' ? 'uk' : 'us',
          rate: store.getState().settings.ttsRate
        });
      } catch {
        /* 当前 WebView 不支持发音时静默 */
      }
      return;
    }

    const full = t.closest ? t.closest('[data-open-full]') : null;
    if (full) {
      const word = toWord(currentEntries[0]);
      if (word) openWordDetail(word);
      return;
    }

    const retry = t.closest ? t.closest('[data-retry]') : null;
    if (retry) {
      run(input?.value || '');
    }
  });

  setTimeout(() => input?.focus(), 0);
  return api;
}

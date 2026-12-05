/**
 * 闯关模式页面。
 *
 * 五态（互斥，避免「点了选项还在答题」的竞态）：
 *   levelmap  关卡地图（开心消消乐式：蜿蜒路径 + 左右交错节点 + 星级徽章）
 *   playing   答题中（新题入场自动发音，选项四选一）
 *   answered  反馈（约 900ms 后自动推进；也可点「下一题」立即推进）
 *   result    结算（正确率 + 逐颗点亮星级 + 错题列表）
 *   wrongbook 错题本（= 复习队列里带 challengeWrong 标记的筛选视图）
 *
 * 硬约束：
 *   - 全部用 `h()` / 字符串拼 DOM，文本一律 `esc()`；零依赖。
 *   - 答错走 `store.markChallengeWrong()`（内部 gradeWord → FSRS 10 分钟后到期）；
 *     答对**不**调用 gradeWord。
 *   - 所有 setTimeout 在 `pause()` / 退出时清理，避免视图销毁后回调 DOM。
 *   - 音效走 `sfx.js`（Web Audio 程序化合成），发音走 `speech.js`。
 */
import { icon, iconFilled } from '../core/icons.js';
import { esc, h, toast, confirmSheet, openSheet, pushPage, emptyState, relTime } from '../core/ui.js';
import * as store from '../core/store.js';
import { speak, stopSpeaking } from '../core/speech.js';
import { openWordDetail } from './detail.js';
import { searchButtonHTML, bindSearchButton } from './search.js';
import * as sfx from '../core/sfx.js';
import {
  SPIRITS,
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
  MAX_LEVELS,
  buildQuestion,
  buildRound,
  canPlay,
  currentLevelOf,
  isPassed,
  levelStars,
  lockReasonOf,
  progressText,
  regionUnlocked,
  REGIONS,
  starsOf
} from '../core/challenge.js';

/** 反馈停留时长：900ms 后自动下一题 */
const FEEDBACK_MS = 900;

/** 关卡地图行高（px）：节点纵向间距 */
const ROW_H = 96;

/** 第一个节点的纵向起点 */
const PAD_TOP = 56;

/** 节点左右交错的两个横坐标（百分比） */
const LEFT_X = 26;
const RIGHT_X = 74;

/** 选项字母 */
const KEYS = ['A', 'B', 'C', 'D', 'E', 'F'];

const reduceMotion = () => {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (_) {
    return false;
  }
};

/** 手绘挂锁（icons.js 没有锁形图标，又不能引资源） */
function lockIcon(size = 13) {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10" rx="2.4"/><path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7"/></svg>`;
}

/** 三颗星的星级行：实星 / 空星都带非颜色信号（实心 vs 描边） */
function starRow(stars, size = 13) {
  const n = Math.max(0, Math.min(3, Math.round(Number(stars) || 0)));
  let out = '';
  for (let i = 0; i < 3; i += 1) {
    out += i < n
      ? iconFilled('star', size, 'star-on')
      : icon('star', size, 'star-off');
  }
  return `<span class="star-row" aria-hidden="true">${out}</span>`;
}

/** 关卡节点坐标（奇数关偏左、偶数关偏右） */
function nodePos(level) {
  const index = Math.max(0, level - 1);
  return {
    x: level % 2 === 1 ? LEFT_X : RIGHT_X,
    y: PAD_TOP + index * ROW_H
  };
}

/** 蜿蜒路径：穿过所有节点中心的平滑曲线 */
function mapPathD() {
  const points = [];
  for (let level = 1; level <= MAX_LEVELS; level += 1) points.push(nodePos(level));
  if (!points.length) return '';
  let d = `M ${points[0].x} 0 L ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const cur = points[i];
    const midY = (prev.y + cur.y) / 2;
    d += ` C ${prev.x} ${midY}, ${cur.x} ${midY}, ${cur.x} ${cur.y}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x} ${last.y + ROW_H * 0.7}`;
  return d;
}

/**
 * 创建闯关页视图。
 * @param {{onGoReview?: () => void, onGoStudy?: () => void}} [opts]
 * @returns {{el: HTMLElement, pause: () => void, resume: () => void, refresh: () => void, destroy: () => void}}
 */
export function createChallengeView(opts = {}) {
  const el = h('<div class="screen"></div>');
  const root = h('<div class="challenge-page" data-mode="levelmap"></div>');
  el.appendChild(root);

  /** 当前状态：levelmap / playing / answered / result / wrongbook */
  let mode = 'levelmap';
  /** 当前关卡数据：{ level, bookId, qCount, questions, index, correct, wrongIds, toolUses, hintCount, toolsEnabled, wrongOnly } */
  let round = null;
  /** 选项锁：防止快速连点记两次答案 */
  let locked = false;
  /** 反馈计时器 / 自动发音计时器 / 星级点亮计时器集合 */
  let feedbackTimer = null;
  let speakTimer = null;
  let starTimers = [];
  /** 地图进入时是否要把当前关滚到视野中间 */
  let scrollToCurrent = true;
  /** 结算数据快照（用于 result 态渲染） */
  let lastResult = null;

  /* ------------------------------------------------------------
     生命周期
     ------------------------------------------------------------ */

  function clearTimers() {
    clearTimeout(feedbackTimer);
    clearTimeout(speakTimer);
    feedbackTimer = null;
    speakTimer = null;
    starTimers.forEach((t) => clearTimeout(t));
    starTimers = [];
  }

  function syncSfx() {
    const settings = store.challengeSettings();
    sfx.setEnabled(settings.sound);
    sfx.setPack(store.getState().challengeState.equipped.sfx);
  }

  /* ------------------------------------------------------------
     顶栏 / 通用交互
     ------------------------------------------------------------ */

  function headHTML(subtitle) {
    return `<header class="ch-head">
      <div class="ch-head-main">
        <b>闯关</b>
        <span class="ch-head-sub">${esc(subtitle)}</span>
      </div>
      <div class="ch-head-actions">${searchButtonHTML()}</div>
    </header>`;
  }

  /* ------------------------------------------------------------
     levelmap：关卡地图
     ------------------------------------------------------------ */

  function renderLevelMap() {
    /* 重绘前先记住地图滚动位置：切 tab 回来不能跳回顶部 */
    const prevScroll = root.querySelector('[data-map-scroll]')?.scrollTop || 0;
    mode = 'levelmap';
    round = null;
    locked = false;
    clearTimers();

    const cs = store.getState().challengeState;
    const levels = cs.levels;
    const summary = store.challengeSummary();
    const current = currentLevelOf(levels);
    const qCount = store.challengeSettings().qCount;
    const sound = store.challengeSettings().sound;
    const wrongN = store.wrongCount();
    const pathHeight = PAD_TOP + (MAX_LEVELS - 1) * ROW_H + ROW_H;

    const nodes = [];
    for (let level = 1; level <= MAX_LEVELS; level += 1) {
      const pos = nodePos(level);
      const stars = levelStars(levels, level);
      const playable = canPlay(level, levels);
      const isCurrent = level === current && playable;
      const label = playable
        ? `第 ${level} 关，${stars ? `历史 ${stars} 星` : '未挑战'}`
        : `第 ${level} 关，未解锁`;
      const classes = [
        'map-node',
        playable ? 'is-open' : 'is-locked',
        isCurrent ? 'is-current' : '',
        stars >= 3 ? 'is-perfect' : ''
      ].filter(Boolean).join(' ');
      nodes.push(`<button class="${classes}" data-level="${level}" style="left:${pos.x}%;top:${pos.y}px" aria-label="${esc(label)}">
        <span class="node-badge">
          <span class="node-num">${level}</span>
          ${playable ? '' : `<span class="node-lock">${lockIcon(12)}</span>`}
        </span>
        ${stars ? starRow(stars, 12) : '<span class="node-stars-empty">未挑战</span>'}
        ${isCurrent ? '<span class="node-tag">当前</span>' : ''}
      </button>`);
    }

    const regionMarks = REGIONS.map((region) => {
      const pos = nodePos(region.from);
      const unlocked = regionUnlocked(region.from, levels);
      const needText = region.need ? ` · 需前 ${region.from - 1} 关 ${region.need}★` : '';
      return `<div class="map-region${unlocked ? '' : ' is-locked'}" style="top:${pos.y - 48}px">
        <span>${esc(region.name)}</span><em>${region.from}–${region.to}${esc(needText)}</em>
      </div>`;
    }).join('');

    root.dataset.mode = 'levelmap';
    root.innerHTML = `
      <div class="challenge-map">
        ${headHTML(`${summary.total} / ${summary.maxStars} 星 · ${summary.title.name}`)}
        <div class="map-tools" role="toolbar" aria-label="闯关工具">
          <button class="map-tool" data-open-wrong>${icon('trash', 14)} 错题本${wrongN ? `<i>${wrongN}</i>` : ''}</button>
          <button class="map-tool" data-open-qcount>${icon('tune', 14)} 每关 ${qCount} 题</button>
          <button class="map-tool" data-open-sound aria-pressed="${sound}">${sound ? icon('volume', 14) : icon('headphones', 14)} 音效${sound ? '开' : '关'}</button>
          <button class="map-tool accent" data-open-gacha>${icon('sparkles', 14)} 精灵</button>
          <button class="map-tool accent" data-open-tree>${icon('award', 14)} 记忆树</button>
          <button class="map-tool accent" data-open-shop>${icon('layers', 14)} 商店</button>
        </div>
        <div class="map-scroll" data-map-scroll>
          <div class="map-path" style="height:${pathHeight}px">
            <svg class="map-vine" viewBox="0 0 100 ${pathHeight}" preserveAspectRatio="none" aria-hidden="true">
              <path d="${mapPathD()}" vector-effect="non-scaling-stroke" />
            </svg>
            ${regionMarks}
            ${nodes.join('')}
          </div>
        </div>
      </div>`;

    bindLevelMap();
    bindSearchButton(root);

    const scroll = root.querySelector('[data-map-scroll]');
    const curNode = root.querySelector('.map-node.is-current');
    /* 切 tab 回来会走 render() 重绘地图，滚动容器节点换了、scrollTop 会归零。
       根因与复习页内层 tab 跳顶相同（重建了滚动容器），解法也一样：
       重绘前记下位置、重绘后写回，只有「首次进入 / 结算返回」才居中当前关。 */
    if (scroll) {
      if (scrollToCurrent && curNode) {
        /* 回调里重新查节点：首次进入时 switchTab 会紧跟一次 resume()→render()，
           旧滚动节点已断开，必须取最新的那个才能滚到当前关。 */
        requestAnimationFrame(() => {
          const live = root.querySelector('[data-map-scroll]');
          const node = root.querySelector('.map-node.is-current');
          if (!live || !node || !live.isConnected) return;
          const top = node.offsetTop - live.clientHeight / 2;
          live.scrollTop = Math.max(0, top);
        });
      } else if (prevScroll > 0) {
        scroll.scrollTop = prevScroll;
      }
    }
    scrollToCurrent = false;
  }

  function bindLevelMap() {
    root.querySelectorAll('[data-level]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const level = Number(btn.dataset.level);
        const levels = store.getState().challengeState.levels;
        if (!canPlay(level, levels)) {
          toast(lockReasonOf(level, levels));
          return;
        }
        startLevel(level);
      });
    });
    root.querySelector('[data-open-wrong]')?.addEventListener('click', renderWrongBook);
    root.querySelector('[data-open-qcount]')?.addEventListener('click', openQCountSheet);
    root.querySelector('[data-open-sound]')?.addEventListener('click', () => {
      const next = !store.challengeSettings().sound;
      store.setChallengeSetting('sound', next);
      syncSfx();
      if (next) sfx.playCorrect();
      toast(next ? '对/错音效已开启' : '对/错音效已关闭');
      renderLevelMap();
    });
    root.querySelector('[data-open-gacha]')?.addEventListener('click', openGacha);
    root.querySelector('[data-open-tree]')?.addEventListener('click', openTree);
    root.querySelector('[data-open-shop]')?.addEventListener('click', openShop);
  }

  function openQCountSheet() {
    const current = store.challengeSettings().qCount;
    const content = h(`<div class="ch-qcount">
      <p class="ch-sheet-tip">每关题目越多，一局时间越长，但星级判定比例不变。</p>
      <div class="ch-qcount-grid">
        ${store.CHALLENGE_QCOUNTS.map(
          (n) => `<button class="ch-qcount-opt${n === current ? ' on' : ''}" data-n="${n}">${n} 题</button>`
        ).join('')}
      </div>
    </div>`);
    const sheet = openSheet({ title: '每关题数', content });
    content.querySelectorAll('[data-n]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.setChallengeSetting('qCount', Number(btn.dataset.n));
        sheet.close();
        toast(`每关题数设为 ${btn.dataset.n} 题`);
        renderLevelMap();
      });
    });
  }

  /* ------------------------------------------------------------
     playing：开始一关
     ------------------------------------------------------------ */

  function startLevel(level, { wrongOnly = false } = {}) {
    const settings = store.challengeSettings();
    const levels = store.getState().challengeState.levels;
    const bookId = store.getState().settings.bookId;
    const built = buildRound({ bookId, level, qCount: settings.qCount, wrongOnly });

    if (!built.questions.length) {
      toast(wrongOnly ? '错题本是空的，先去闯几关吧' : '这本词书可出题的词不够，试试别的词书');
      return;
    }

    round = {
      level,
      bookId,
      qCount: built.qCount,
      questions: built.questions,
      index: 0,
      correct: 0,
      wrongIds: [],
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
    renderPlaying();
    if (built.short) {
      toast(`本书可出题词不足，本关共 ${built.qCount} 题`);
    }
  }

  function currentQuestion() {
    return round ? round.questions[round.index] : null;
  }

  function toolRowHTML() {
    if (!round || !round.toolsEnabled) {
      return `<div class="cq-tools is-off"><span>${icon('info', 13)} 首通不能使用道具，重刷已通关关卡时可用</span></div>`;
    }
    return `<div class="cq-tools">
      ${TOOLS.map((tool) => {
        const used = round.toolUses[tool.id] || 0;
        const price = store.toolPrice(tool.id);
        const left = Math.max(0, tool.limit - used);
        return `<button class="cq-tool" data-tool="${tool.id}" ${left <= 0 ? 'disabled' : ''}>
          ${esc(tool.name)}<i>${esc(String(price))} ✦ · 剩 ${left}</i>
        </button>`;
      }).join('')}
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
    root.dataset.mode = 'playing';
    const total = round.qCount;
    const pct = Math.round((round.index / total) * 100);

    root.innerHTML = `
      <div class="cplay">
        <header class="cplay-head">
          <button class="icon-btn plain" data-exit aria-label="退出本关">${icon('close', 18)}</button>
          <div class="cplay-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}">
            <i style="width:${pct}%"></i>
          </div>
          <span class="cplay-count">${esc(progressText(round.index, total))}</span>
        </header>
        <div class="cplay-body">
          <div class="cplay-word">
            <b class="cplay-word-text">${esc(q.word.w)}</b>
            <div class="cplay-word-meta">
              ${q.word.ph ? `<span class="cplay-ph">${esc(q.word.ph)}</span>` : ''}
              <button class="icon-btn plain cplay-speak" data-speak aria-label="朗读单词">${icon('volume', 16)}</button>
            </div>
          </div>
          <div class="cplay-hint" data-hint hidden></div>
          <div class="cplay-options" data-options>
            ${q.options.map((opt, i) => `<button class="cq-opt" data-opt="${i}">
              <span class="cq-key">${KEYS[i] || i + 1}</span>
              <span class="cq-txt">${esc(opt.text)}</span>
              <span class="cq-mark" aria-hidden="true"></span>
            </button>`).join('')}
          </div>
          <div class="cplay-feedback" data-feedback aria-live="polite"></div>
        </div>
        <footer class="cplay-foot">
          ${toolRowHTML()}
          <button class="btn primary block" data-next hidden>下一题</button>
        </footer>
      </div>`;

    root.querySelector('[data-exit]')?.addEventListener('click', () => {
      confirmSheet({
        title: '退出本关？',
        text: '本关进度不保存；已答错的词已经进入复习队列，不会丢。',
        confirmText: '退出',
        danger: true
      }).then((ok) => {
        if (!ok) return;
        clearTimers();
        stopSpeaking();
        renderLevelMap();
      });
    });
    root.querySelector('[data-speak]')?.addEventListener('click', () => {
      const word = currentQuestion()?.word;
      if (!word) return;
      sfx.unlock();
      speak(word.w, { accent: store.getState().settings.accent, rate: speakRate() });
    });
    root.querySelectorAll('[data-opt]').forEach((btn) => {
      btn.addEventListener('click', () => choose(Number(btn.dataset.opt)));
    });
    root.querySelectorAll('[data-tool]').forEach((btn) => {
      btn.addEventListener('click', () => useTool(btn.dataset.tool));
    });
    root.querySelector('[data-next]')?.addEventListener('click', () => advance());

    autoSpeak();
  }

  /** 出战精灵「拼读龙」会让语速略慢，更容易听清 */
  function speakRate() {
    const perk = store.equippedPerk();
    const base = Number(store.getState().settings.ttsRate) || 0.9;
    return perk.type === 'slowSpeak' ? Math.max(0.6, base * 0.85) : base;
  }

  /** 每题进入 playing、DOM 就位后自动发音一次（受 settings.autoSpeak 控制） */
  function autoSpeak() {
    clearTimeout(speakTimer);
    if (store.getState().settings.autoSpeak === false) return;
    speakTimer = setTimeout(() => {
      if (mode !== 'playing') return;
      const q = currentQuestion();
      if (!q) return;
      speak(q.word.w, { accent: store.getState().settings.accent, rate: speakRate() });
    }, 120);
  }

  /** 答题：立即锁定，禁止二次点击 */
  function choose(index) {
    if (locked || mode !== 'playing' || !round) return;
    const q = currentQuestion();
    if (!q) return;
    locked = true;
    mode = 'answered';

    const correct = index === q.answerIndex;
    const optionNodes = root.querySelectorAll('[data-opt]');
    optionNodes.forEach((node, i) => {
      node.disabled = true;
      node.classList.add('is-locked');
      if (i === q.answerIndex) {
        node.classList.add('is-correct');
        node.querySelector('.cq-mark')?.insertAdjacentHTML('beforeend', icon('check', 16));
      } else if (i === index) {
        node.classList.add('is-wrong');
        node.querySelector('.cq-mark')?.insertAdjacentHTML('beforeend', icon('close', 16));
      } else {
        node.classList.add('is-faded');
      }
    });

    const feedback = root.querySelector('[data-feedback]');
    if (feedback) {
      feedback.innerHTML = correct
        ? `<span class="is-good">${icon('check', 14)} 正确</span>`
        : `<span class="is-bad">${icon('close', 14)} 错误 · 正确答案：${esc(q.options[q.answerIndex].text)}</span>`;
    }

    if (correct) {
      round.correct += 1;
      sfx.playCorrect();
    } else {
      round.wrongIds.push(q.wordId);
      store.markChallengeWrong(q.wordId); // → FSRS 10 分钟后到期 + 错题标记
      sfx.playWrong();
    }

    const nextBtn = root.querySelector('[data-next]');
    if (nextBtn) {
      nextBtn.hidden = false;
      nextBtn.textContent = round.index + 1 >= round.qCount ? '查看结果' : '下一题';
    }

    clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => {
      feedbackTimer = null;
      if (mode === 'answered') advance();
    }, FEEDBACK_MS);
  }

  /** 推进到下一题 / 结算 */
  function advance() {
    if (!round) return;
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
    const first = foot.querySelector('.cq-tools');
    if (first) {
      const wrap = h(toolRowHTML());
      first.replaceWith(wrap);
      wrap.querySelectorAll('[data-tool]').forEach((btn) => {
        btn.addEventListener('click', () => useTool(btn.dataset.tool));
      });
    }
  }

  /** 五五开：去掉两个错误选项（保留正确答案 + 1 个干扰项） */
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
    toast('已去掉两个错误选项');
  }

  /** 首字母提示 */
  function applyInitial() {
    const q = currentQuestion();
    if (!q) return;
    const first = String(q.word.w || '').trim().slice(0, 1).toUpperCase();
    const hint = root.querySelector('[data-hint]');
    if (!hint) return;
    hint.hidden = false;
    hint.innerHTML = `${icon('bulb', 14)} 首字母：<b>${esc(first)}</b> · 共 ${esc(String(q.word.w.length))} 个字母`;
  }

  /** 重掷：换一道同难度的题（不重复本关已出现的词） */
  function applyReroll() {
    const q = currentQuestion();
    if (!q) return;
    const usedIds = new Set(round.questions.map((x) => x.wordId));
    const bookWords = store.bookWords(round.bookId);
    const candidate = bookWords.find((w) => !usedIds.has(w.id) && w.defs && w.defs[0]);
    if (!candidate) {
      toast('没有可换的题目了');
      return;
    }
    const next = buildQuestion(candidate, bookWords, { extraPool: bookWords });
    if (!next) {
      toast('换题失败，请再试一次');
      return;
    }
    round.questions[round.index] = next;
    renderPlaying();
    toast('已换一题');
  }

  /* ------------------------------------------------------------
     result：结算
     ------------------------------------------------------------ */

  function finishRound() {
    if (!round) {
      renderLevelMap();
      return;
    }
    clearTimers();
    stopSpeaking();

    /* 错题练习不是一次「关卡挑战」：不写 levels / 不解锁 / 不发星币，
       否则用户会靠练错题白拿关卡星，星级体系就贬值了。 */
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
        round: { ...round }
      };
    } else {
      const res = store.finishLevel({
        level: round.level,
        bookId: round.bookId,
        qCount: round.qCount,
        correct: round.correct
      });
      lastResult = { ...res, practice: false, round: { ...round } };
    }

    mode = 'result';
    renderResult();
    if (lastResult.stars > 0) sfx.playPass();
    if (lastResult.coinsEarned > 0) setTimeout(() => sfx.playCoin(), 260);
  }

  function resultCopy(stars) {
    if (stars >= 3) return { title: '完美通关', text: '三颗星全亮，这一关的词都记住了。', tone: 'good' };
    if (stars === 2) return { title: '通关', text: '已解锁下一关，可以继续往前走了。', tone: 'good' };
    if (stars === 1) return { title: '未通关', text: '拿到 1 星不解锁；再刷一次就能过。', tone: 'warn' };
    return { title: '再来一次', text: '这一关还不太熟，先看看错题再刷一遍。', tone: 'bad' };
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
    const practice = r.practice === true;
    /* 错题练习不计关卡星：结算页不出现星级行，改为一句静态说明，
       避免「点亮星星」与「不计星」自相矛盾（QA F2）。星级计算本身不动。 */
    const shownStars = practice ? 0 : stars;
    const copy = practice
      ? { title: '练习完成', text: '练完直接回地图。', tone: 'good' }
      : resultCopy(stars);
    const nextLevel = r.round.level + 1;
    const wrongList = r.round.wrongIds
      .map((id) => store.allWords().find((w) => w.id === id))
      .filter(Boolean);

    root.dataset.mode = 'result';
    root.innerHTML = `
      <div class="cresult">
        <div class="cresult-head">
          <span class="cresult-level">${practice ? '错题练习' : `第 ${r.round.level} 关`}</span>
          <b class="cresult-title ${copy.tone}">${esc(copy.title)}</b>
          <p class="cresult-text">${esc(copy.text)}</p>
        </div>

        ${
          practice
            ? `<p class="cresult-practice">${icon('info', 13)} 错题练习不计关卡星</p>`
            : `<div class="cresult-stars" data-stars aria-label="本局 ${stars} 星">${[0, 1, 2].map((i) => `<span class="cresult-star" data-i="${i}">${iconFilled('star', 26)}</span>`).join('')}</div>`
        }
        <div class="cresult-record">
          ${
            practice
              ? '<span class="chip">错题练习 · 不计星</span>'
              : isNewRecord
                ? `<span class="chip accent">${icon('arrowUp', 12)} 新纪录</span>`
                : `<span class="chip">历史最高 ${r.bestStars} 星</span>`
          }
          ${coinsEarned ? `<span class="chip amber">✦ +${coinsEarned}</span>` : ''}
        </div>

        <div class="cresult-metrics">
          <div class="cresult-metric"><b>${correct}/${total}</b><span>答对</span></div>
          <i class="cresult-div" aria-hidden="true"></i>
          <div class="cresult-metric"><b>${Math.round(accuracy * 100)}%</b><span>正确率</span></div>
          <i class="cresult-div" aria-hidden="true"></i>
          <div class="cresult-metric"><b>${practice ? '—' : stars}</b><span>本局星</span></div>
        </div>

        ${r.round.hintCount ? `<p class="tiny muted cresult-hint">本局使用道具 ${r.round.hintCount} 次</p>` : ''}

        ${
          wrongList.length
            ? `<div class="cresult-sub">错题 ${wrongList.length} 个 · 已进入复习队列</div>
              <div class="cresult-wrong">
                ${wrongList.map((w) => `<button class="cresult-wrong-item" data-word="${esc(w.id)}">
                  <b>${esc(w.w)}</b><span>${esc((w.defs && w.defs[0] && w.defs[0][1]) || '')}</span>
                </button>`).join('')}
              </div>`
            : `<div class="cresult-sub is-good">${icon('check', 13)} 全对，没有错题</div>`
        }

        <div class="cresult-actions">
          <button class="btn ghost" data-again>${practice ? '再练一次' : '再刷本关'}</button>
          ${!practice && passed && nextLevel <= MAX_LEVELS ? `<button class="btn primary" data-next-level>下一关</button>` : ''}
          <button class="btn ghost" data-back-map>返回关卡地图</button>
        </div>
      </div>`;

    /* 星级逐颗点亮：唯一的 authored moment，尊重 prefers-reduced-motion */
    const starNodes = root.querySelectorAll('.cresult-star');
    starNodes.forEach((node, i) => {
      if (i >= shownStars) return;
      if (reduceMotion()) {
        node.classList.add('is-on');
        return;
      }
      const timer = setTimeout(() => node.classList.add('is-on'), 140 * i + 60);
      starTimers.push(timer);
    });

    root.querySelectorAll('[data-word]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const word = store.allWords().find((w) => w.id === btn.dataset.word);
        if (word) openWordDetail(word);
      });
    });
    root.querySelector('[data-again]')?.addEventListener('click', () => startLevel(r.round.level, { wrongOnly: r.round.wrongOnly }));
    root.querySelector('[data-next-level]')?.addEventListener('click', () => startLevel(Math.min(MAX_LEVELS, nextLevel)));
    root.querySelector('[data-back-map]')?.addEventListener('click', () => {
      scrollToCurrent = true;
      renderLevelMap();
    });
  }

  /* ------------------------------------------------------------
     wrongbook：错题本（复习队列的筛选视图）
     ------------------------------------------------------------ */

  function renderWrongBook() {
    mode = 'wrongbook';
    round = null;
    clearTimers();
    const list = store.wrongWords();

    root.dataset.mode = 'wrongbook';
    root.innerHTML = `
      <div class="cwrong">
        <header class="ch-head">
          <div class="ch-head-main">
            <b>错题本</b>
            <span class="ch-head-sub">${list.length} 个词 · 已进入复习队列</span>
          </div>
          <button class="icon-btn plain" data-back aria-label="返回">${icon('arrowLeft', 18)}</button>
        </header>
        ${
          list.length
            ? `<div class="cwrong-list">
                ${list.map(({ word, card }) => `<button class="cwrong-item" data-word="${esc(word.id)}">
                  <span class="cwrong-main">
                    <b>${esc(word.w)}</b>
                    <span>${esc((word.defs && word.defs[0] && word.defs[0][1]) || '')}</span>
                  </span>
                  <span class="cwrong-meta">
                    <em>错 ${Number(card.challengeWrong) || 1} 次</em>
                    <i>${esc(relTime(card.challengeWrongAt))}</i>
                  </span>
                </button>`).join('')}
              </div>`
            : emptyState('check', '还没有错题', '闯关时答错的词会自动收进这里，并进入复习队列。')
        }
        <div class="cwrong-actions">
          <button class="btn ghost" data-back>返回地图</button>
          <button class="btn primary" data-practice ${list.length ? '' : 'disabled'}>只练错题</button>
          <button class="btn ghost" data-go-review ${list.length ? '' : 'disabled'}>去复习</button>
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
    root.querySelector('[data-practice]')?.addEventListener('click', () => {
      if (!store.wrongWords().length) return;
      startLevel(currentLevelOf(store.getState().challengeState.levels), { wrongOnly: true });
    });
    root.querySelector('[data-go-review]')?.addEventListener('click', () => {
      if (typeof opts.onGoReview === 'function') opts.onGoReview();
      else window.__wordhive?.switchTab?.('review');
    });
    root.querySelector('[data-clear]')?.addEventListener('click', async () => {
      const ok = await confirmSheet({
        title: '清除错题标记？',
        text: '只清除「闯关错题」标记，这些词仍在复习队列里、到期时间不变。',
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
     奖励二级页：扭蛋 / 记忆树 / 商店
     ------------------------------------------------------------ */

  function openGacha() {
    const body = h('<div class="creward"></div>');
    const page = pushPage({ title: '精灵扭蛋', content: body });
    const draw = () => {
      const res = store.drawSpirit();
      if (!res.ok) {
        toast(res.reason === 'no_coins' ? `星币不足，抽一次需要 ${DRAW_COST} ✦` : '暂时抽不了');
        return;
      }
      sfx.unlock();
      if (res.isNew) sfx.playPass();
      else sfx.playCoin();
      toast(res.isNew ? `获得新精灵：${res.spirit.name}` : `重复精灵 → 碎片 +${res.dust}`);
      render();
    };
    const exchange = (id) => {
      const res = store.exchangeSpirit(id);
      if (!res.ok) {
        toast(res.reason === 'no_dust' ? '碎片不够' : res.reason === 'owned' ? '已经拥有这只精灵了' : '兑换失败');
        return;
      }
      sfx.playPass();
      toast(`兑换成功：${res.spirit.name}`);
      render();
    };
    const render = () => {
      const cs = store.getState().challengeState;
      const pity = Math.min(PITY_MAX, Math.round(Number(cs.pity) || 0));
      body.innerHTML = `
        <section class="creward-hero card">
          <div class="creward-hero-row">
            <div>
              <div class="creward-k">星币余额</div>
              <b class="creward-coins">✦ ${cs.coins}</b>
            </div>
            <div class="creward-side">
              <div>碎片 <b>${cs.spiritDust}</b></div>
              <div>图鉴 <b>${Object.keys(cs.spirits).length}/${SPIRITS.length}</b></div>
            </div>
          </div>
          <div class="creward-pity">
            <span>保底进度 ${pity}/${PITY_MAX}</span>
            <i><em style="width:${Math.round((pity / PITY_MAX) * 100)}%"></em></i>
          </div>
          <button class="btn primary block" data-draw>抽一次 · ${DRAW_COST} ✦</button>
        </section>

        <div class="section-title">精灵图鉴</div>
        <div class="cspirit-grid">
          ${SPIRITS.map((s) => {
            const owned = cs.spirits[s.id];
            const equipped = cs.equippedSpirit === s.id;
            const dustCost = DUST_COST[s.rarity] || DUST_COST.common;
            return `<div class="cspirit${owned ? '' : ' is-locked'}${equipped ? ' is-equipped' : ''}">
              <div class="cspirit-art" style="color:${RARITY[s.rarity].color}">${s.art}</div>
              <div class="cspirit-name">${esc(s.name)}<em style="color:${RARITY[s.rarity].color}">${esc(RARITY[s.rarity].name)}</em></div>
              <p class="cspirit-desc">${esc(s.desc)}</p>
              ${
                owned
                  ? `<button class="chip-btn" data-equip="${esc(s.id)}" ${equipped ? 'disabled' : ''}>${equipped ? '出战中' : '出战'}</button>`
                  : `<button class="chip-btn" data-exchange="${esc(s.id)}" ${cs.spiritDust < dustCost ? 'disabled' : ''}>碎片兑换 ${dustCost}</button>`
              }
            </div>`;
          }).join('')}
        </div>
        <p class="tiny muted" style="padding:0 4px 16px">重复精灵会自动转成碎片（普通 3 / 稀有 8 / 史诗 20）。新增精灵只改数据表，不需要动逻辑。</p>`;
      body.querySelector('[data-draw]')?.addEventListener('click', draw);
      body.querySelectorAll('[data-equip]').forEach((btn) => btn.addEventListener('click', () => {
        const id = btn.dataset.equip;
        store.equipSpirit(store.getState().challengeState.equippedSpirit === id ? '' : id);
        sfx.playCorrect();
        render();
      }));
      body.querySelectorAll('[data-exchange]').forEach((btn) => btn.addEventListener('click', () => exchange(btn.dataset.exchange)));
    };
    render();
    return page;
  }

  /** 记忆树 SVG：随 stage 换形态（纯装饰） */
  function treeArt(stage) {
    const s = Math.max(0, Math.min(TREE.stages.length - 1, Number(stage) || 0));
    const parts = [
      '<svg viewBox="0 0 120 130" fill="none" stroke-linecap="round" stroke-linejoin="round">',
      '<path d="M20 118h80" stroke="var(--line-strong)" stroke-width="2"/>'
    ];
    if (s === 0) {
      parts.push('<ellipse cx="60" cy="112" rx="9" ry="7" fill="var(--amber-soft)" stroke="var(--amber)" stroke-width="1.6"/>');
    } else {
      const trunkH = 26 + s * 16;
      parts.push(`<path d="M60 116V${116 - trunkH}" stroke="var(--amber)" stroke-width="3"/>`);
      const crown = 10 + s * 7;
      parts.push(`<circle cx="60" cy="${112 - trunkH - crown * 0.3}" r="${crown}" fill="var(--accent-soft)" stroke="var(--accent)" stroke-width="1.8"/>`);
      if (s >= 2) {
        parts.push(`<circle cx="${60 - crown * 0.75}" cy="${112 - trunkH + crown * 0.2}" r="${crown * 0.62}" fill="var(--accent-soft)" stroke="var(--accent)" stroke-width="1.6"/>`);
        parts.push(`<circle cx="${60 + crown * 0.75}" cy="${112 - trunkH + crown * 0.1}" r="${crown * 0.66}" fill="var(--accent-soft)" stroke="var(--accent)" stroke-width="1.6"/>`);
      }
      if (s >= 3) {
        parts.push(`<circle cx="${60 - crown * 0.4}" cy="${112 - trunkH - crown * 0.5}" r="3" fill="var(--rose)"/>`);
        parts.push(`<circle cx="${60 + crown * 0.35}" cy="${112 - trunkH - crown * 0.8}" r="2.6" fill="var(--rose)"/>`);
      }
      if (s >= 4) {
        parts.push(`<circle cx="${60 - crown * 0.5}" cy="${112 - trunkH + crown * 0.5}" r="4" fill="var(--amber)"/>`);
        parts.push(`<circle cx="${60 + crown * 0.55}" cy="${112 - trunkH + crown * 0.1}" r="4" fill="var(--amber)"/>`);
      }
    }
    parts.push('</svg>');
    return parts.join('');
  }

  function openTree() {
    const body = h('<div class="creward"></div>');
    pushPage({ title: '记忆树', content: body });
    const render = () => {
      const t = store.treeStatus();
      const cs = store.getState().challengeState;
      const pct = t.nextNeed ? Math.min(100, Math.round((t.growth / t.nextNeed) * 100)) : 100;
      body.innerHTML = `
        <section class="ctree card">
          <div class="ctree-art">${treeArt(t.stage)}</div>
          <div class="ctree-name">${esc(t.name)}${t.ripe ? ' · 已结果' : ''}</div>
          <div class="ctree-bar"><i style="width:${pct}%"></i></div>
          <p class="tiny muted">成长值 ${t.growth}${t.nextNeed ? ` / ${t.nextNeed}（下一阶段：${esc(t.nextName)}）` : ' · 已到最高阶段'}</p>
          <div class="ctree-stats">
            <span>浇水 ${t.water}</span><span>阳光 ${t.sun}</span><span>星币 ✦ ${cs.coins}</span>
          </div>
        </section>
        <div class="ctree-actions">
          <button class="btn ghost" data-water>浇水 · ${TREE.costDrop} ✦</button>
          <button class="btn ghost" data-sun>晒太阳 · ${TREE.costSun} ✦</button>
          <button class="btn primary" data-harvest ${t.canHarvest ? '' : 'disabled'}>摘果 +${t.harvestCoins} ✦</button>
        </div>
        <p class="tiny muted" style="padding:0 4px 16px">树到「结果」阶段后每天可以摘一次果。纯装饰 + 小奖励，不逼氪。</p>`;

      body.querySelector('[data-water]')?.addEventListener('click', () => {
        const res = store.waterTree('water');
        if (!res.ok) return toast('星币不足');
        sfx.playCoin();
        render();
      });
      body.querySelector('[data-sun]')?.addEventListener('click', () => {
        const res = store.waterTree('sun');
        if (!res.ok) return toast('星币不足');
        sfx.playCoin();
        render();
      });
      body.querySelector('[data-harvest]')?.addEventListener('click', () => {
        const res = store.harvestTree();
        if (!res.ok) {
          toast(res.reason === 'too_soon' ? '今天已经摘过了，明天再来' : '树还没结果');
          return;
        }
        sfx.playPass();
        toast(`摘果成功，星币 +${res.coins}`);
        render();
      });
    };
    render();
  }

  function openShop() {
    const body = h('<div class="creward"></div>');
    pushPage({ title: '商店', content: body });
    let tab = 'tools';
    const tabs = [
      { id: 'tools', name: '道具' },
      { id: 'vine', name: '藤蔓' },
      { id: 'sfx', name: '音效' },
      { id: 'fx', name: '星星特效' },
      { id: 'flip', name: '幸运翻牌' }
    ];

    const render = () => {
      const cs = store.getState().challengeState;
      body.innerHTML = `
        <div class="creward-top"><span class="chip amber">✦ ${cs.coins}</span><span class="chip">碎片 ${cs.spiritDust}</span></div>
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
            <div class="cshop-name">${esc(tool.name)}</div>
            <p class="cshop-desc">${esc(tool.desc)}</p>
            <div class="cshop-meta"><span>✦ ${price}</span><span>每关限 ${tool.limit} 次</span></div>
            <p class="tiny muted">在答题页底部购买使用；首通不可用。</p>
          </div>`;
        }).join('')}
      </div>
      <p class="tiny muted" style="padding:0 4px 16px">出战「猫头鹰」类精灵时道具价格会下调。</p>`;

    const cosmeticsHTML = (type) => {
      const list = type === 'vine' ? VINES : type === 'sfx' ? SFX_PACKS : STAR_FX;
      const equippedId = store.getState().challengeState.equipped[type];
      return `<div class="cshop-grid">
        ${list.map((item) => {
          const owned = Number(item.price) === 0 || store.getState().challengeState.ownedCosmetics.includes(item.id);
          const on = equippedId === item.id;
          return `<div class="cshop-card${on ? ' is-on' : ''}">
            <div class="cshop-art">${item.art || ''}</div>
            <div class="cshop-name">${esc(item.name)}</div>
            <p class="cshop-desc">${esc(item.desc || '')}</p>
            ${
              owned
                ? `<button class="chip-btn" data-equip="${esc(item.id)}" data-type="${type}" ${on ? 'disabled' : ''}>${on ? '使用中' : '装备'}</button>`
                : `<button class="chip-btn" data-buy="${esc(item.id)}" ${store.getState().challengeState.coins < Number(item.price) ? 'disabled' : ''}>${Number(item.price)} ✦</button>`
            }
          </div>`;
        }).join('')}
      </div>`;
    };

    const flipHTML = () => {
      const st = store.flipStatus();
      return `<section class="cflip card">
        <div class="cflip-card" data-flip-card>
          <span class="cflip-back">${icon('sparkles', 30)}</span>
          <span class="cflip-front" data-flip-front>?</span>
        </div>
        <p class="tiny muted">每天免费翻 1 次；用完后 ${FLIP.paidCost} ✦ 加翻一次。</p>
        <button class="btn primary block" data-flip ${st.freeLeft ? '' : st.coins < FLIP.paidCost ? 'disabled' : ''}>
          ${st.freeLeft ? '免费翻一张' : `加翻 · ${FLIP.paidCost} ✦`}
        </button>
      </section>`;
    };

    function bindShop(host) {
      host.querySelectorAll('[data-buy]').forEach((btn) => btn.addEventListener('click', () => {
        const res = store.buyCosmetic(btn.dataset.buy);
        if (!res.ok) {
          toast(res.reason === 'no_coins' ? '星币不足' : '已经拥有了');
          return;
        }
        sfx.playCoin();
        toast(`已购买并装备：${res.item.name}`);
        render();
      }));
      host.querySelectorAll('[data-equip]').forEach((btn) => btn.addEventListener('click', () => {
        const ok = store.equipCosmetic(btn.dataset.type, btn.dataset.equip);
        if (!ok) return toast('还没拥有这件装扮');
        sfx.setPack(store.getState().challengeState.equipped.sfx);
        sfx.playCorrect();
        toast('已装备');
        render();
      }));
      host.querySelector('[data-flip]')?.addEventListener('click', (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        const res = store.doFlip();
        if (!res.ok) {
          toast(res.reason === 'no_coins' ? `星币不足（需要 ${FLIP.paidCost} ✦）` : '翻牌失败');
          render();
          return;
        }
        sfx.unlock();
        sfx.playFlip();
        const front = host.querySelector('[data-flip-front]');
        const card = host.querySelector('[data-flip-card]');
        if (front && card) {
          front.textContent = res.text;
          card.classList.add('is-flipped');
        }
        /* 说明：这里**不整体重渲染**，否则翻开的卡片会立刻翻回去。
           只更新顶部星币与按钮状态，让结果留在卡面上。 */
        setTimeout(() => {
          sfx.playCoin();
          toast(res.text);
          const live = store.getState().challengeState;
          const top = body.querySelector('.creward-top');
          if (top) {
            top.innerHTML = `<span class="chip amber">✦ ${live.coins}</span><span class="chip">碎片 ${live.spiritDust}</span>`;
          }
          const st = store.flipStatus();
          const nextFree = st.freeLeft > 0;
          btn.textContent = nextFree ? '免费翻一张' : `加翻 · ${FLIP.paidCost} ✦`;
          btn.disabled = !nextFree && live.coins < FLIP.paidCost;
        }, reduceMotion() ? 200 : 620);
      });
    }

    render();
  }

  /* ------------------------------------------------------------
     渲染入口 / 生命周期
     ------------------------------------------------------------ */

  function render() {
    syncSfx();
    if (mode === 'playing' || mode === 'answered') {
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
    clearTimers();
    stopSpeaking();
  }

  function resume() {
    syncSfx();
    /* 从别的 tab 回来：正在答题就继续当前题（不重发自动发音，避免与上次叠加） */
    if ((mode === 'playing' || mode === 'answered') && round) {
      if (mode === 'playing') renderPlaying();
      return;
    }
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
      stopSpeaking();
    }
  };
}

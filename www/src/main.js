import { icon } from './core/icons.js';
import { esc, h, toast } from './core/ui.js';
import * as store from './core/store.js';
import { initThemeControl } from './core/theme.js';
import * as notify from './core/notify.js';
import { planNotifications, peakStudyHour } from './core/notify-plan.js';
import { createStudyView } from './views/study.js';
import { createReviewView } from './views/review.js';
import { createLibraryView } from './views/library.js';
import { createChallengeView } from './views/challenge.js';
import { createMeView } from './views/me.js';
import { playWordHiveIntro } from './views/intro.js';

/* 底部导航固定 5 项：学习 / 复习 / 闯关 / 素材 / 我的，闯关居正中间。
 * AI 已并入复习页（子页签），不再单列 tab（v1.5）。 */
const TABS = [
  { id: 'study', name: '学习', icon: 'home' },
  { id: 'review', name: '复习', icon: 'refresh' },
  { id: 'challenge', name: '闯关', icon: 'award' },
  { id: 'library', name: '素材', icon: 'book' },
  { id: 'me', name: '我的', icon: 'user' }
];

const screens = document.getElementById('screens');
const tabbar = document.getElementById('tabbar');

let current = 'study';
let view = null;
let lastDue = -1;

function applyTheme() {
  const dark = !!store.getState().settings.dark;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const palette = store.getState().settings.palette;
  document.documentElement.dataset.palette = ['green', 'blue', 'gray'].includes(palette) ? palette : 'green';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0f1412' : '#f5f6f4');
}

function renderTabbar() {
  const due = store.dueQueue().length;
  // 首建或切换 tab 时重建；其余情况只增量更新角标，避免每次评分都重建整个 tabbar 造成卡顿
  if (!tabbar.querySelector('[data-tab]')) {
    tabbar.innerHTML = TABS.map(
      (t) => `<button class="tab ${current === t.id ? 'active' : ''}" data-tab="${t.id}" aria-label="${t.name}">
        ${icon(t.icon, 21)}
        <span>${t.name}</span>
        ${t.id === 'review' && due ? `<span class="badge">${due > 99 ? '99+' : due}</span>` : ''}
      </button>`
    ).join('');
    tabbar.querySelectorAll('[data-tab]').forEach((btn) =>
      btn.addEventListener('click', () => switchTab(btn.dataset.tab))
    );
    lastDue = due;
    return;
  }
  tabbar.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === current));
  if (due !== lastDue) {
    const reviewBtn = tabbar.querySelector('[data-tab="review"]');
    let badge = reviewBtn.querySelector('.badge');
    if (due) {
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'badge';
        reviewBtn.appendChild(badge);
      }
      badge.textContent = due > 99 ? '99+' : due;
    } else {
      badge?.remove();
    }
    lastDue = due;
  }
}

/** 深链 `?tab=ai` 需要在复习页创建时就把子页签指向「AI 学习」 */
let pendingReviewSub = null;

function makeView(tab) {
  // 学习页完成一组 → 去复习；复习页 / 收藏队列 / AI 本篇词汇完成一组 → 去学习。
  // 两边参数名不同，分别传对：study 与 me 用 onGoReview，review 与 ai 用 onGoStudy。
  const opts = { onGoReview: () => switchTab('review') };
  if (tab === 'study') {
    return createStudyView({
      ...opts,
      onBookChange: () => renderTabbar(),
      onGoChallenge: () => switchTab('challenge')
    });
  }
  if (tab === 'review') {
    /* review.js 契约：createReviewView({ onGoStudy, initialSub })
     * 深链 ?tab=ai 时在**创建时**就把子页签定到 'ai'（方案 A，推荐）；
     * 其余情况显式传 'overview'，不依赖默认值。 */
    return createReviewView({
      onGoStudy: () => switchTab('study'),
      initialSub: pendingReviewSub === 'ai' ? 'ai' : 'overview'
    });
  }
  if (tab === 'challenge') return createChallengeView({ ...opts, onGoStudy: () => switchTab('study') });
  if (tab === 'library') return createLibraryView();
  return createMeView({ ...opts, onNotifyChange: refreshNotificationPlan });
}

/* 视图缓存：切 tab 时复用已建好的视图（每次销毁重建会让主线程卡一下） */
const viewCache = new Map();
let enterTimer = null;
let refreshRaf = null;

/** 新视图入场动画：只动 opacity / transform，走合成层不触发重排 */
function playEnter(el) {
  el.classList.remove('is-entering');
  // 先读一次布局，保证同一个 tab 连点时动画能重播
  void el.offsetWidth;
  el.classList.add('is-entering');
  clearTimeout(enterTimer);
  enterTimer = setTimeout(() => el.classList.remove('is-entering'), 260);
}

/**
 * 视图内主滚动容器的位置快照。
 * 缓存视图重新渲染会换掉 DOM 节点，滚动位置会丢，切回来时用这个恢复。
 * 只处理 `.page`（卡片列表页）；学习的 `.deck` 靠自身元素不被替换来保留位置，
 * 一旦它被重建（换词书/再来一组）就应该回到第 0 张，不能强行恢复旧位置。
 */
function snapshotScroll(el) {
  const node = el.querySelector('.page');
  return node ? node.scrollTop : 0;
}

function restoreScroll(el, top) {
  if (!top) return;
  const node = el.querySelector('.page');
  if (node) node.scrollTop = top;
}

/**
 * 切换底部 tab。
 *
 * 顺序刻意是「先给视觉反馈，再做重活」：
 * 1) 旧视图立刻 display:none，新视图立刻显示（缓存命中时零成本）；
 * 2) 立即更新 tabbar active 态，点击的按钮马上有响应；
 * 3) 数据刷新推迟到下一帧（requestAnimationFrame），不挡入场动画。
 */
function switchTab(tab) {
  if (!TABS.some((t) => t.id === tab)) return;
  if (view && current === tab) return;

  const prev = view;
  let next = viewCache.get(tab);
  let created = false;

  if (!next) {
    created = true;
    next = makeView(tab);
    viewCache.set(tab, next);
    // 先隐藏再插入，避免新视图在旧视图旁边闪一帧
    if (prev) next.el.style.display = 'none';
    screens.appendChild(next.el);
  }

  current = tab;
  view = next;

  if (prev && prev !== next) {
    prev.el.classList.remove('is-entering');
    prev.el.style.display = 'none';
    prev.pause?.();
  }

  next.el.style.display = '';
  playEnter(next.el);
  renderTabbar();
  // 只有首次创建视图才回到顶部；切回缓存视图保留原滚动位置
  if (created) window.scrollTo(0, 0);
  next.resume?.();

  if (refreshRaf) cancelAnimationFrame(refreshRaf);
  refreshRaf = requestAnimationFrame(() => {
    refreshRaf = null;
    // 新建的视图自己已经渲染过一次，不必再来一遍
    if (created) return;
    const refresh = next.refresh || next.rerender;
    if (!refresh) return;
    const scrollTop = snapshotScroll(next.el);
    refresh();
    restoreScroll(next.el, scrollTop);
  });
}

/* 提醒 */
let reminderTimer = null;
function checkReminder() {
  const st = store.getState();
  const dueList = store.dueQueue();
  const due = dueList.length;
  if (!due) return;
  const nowDate = new Date();

  /* 与 refreshNotificationPlan 共用同一份上下文：交给 planNotifications 决定当前该说什么 */
  const now = nowDate.getTime();
  const overdueCount = dueList.filter((x) => x.card.due < now - 3600000).length;
  const log = st.notifyLog || [];
  const peak = peakStudyHour(Object.values(st.cards), now);
  const plan = planNotifications({
    now,
    dueCount: due,
    overdueCount,
    stats: store.stats(),
    settings: st.settings,
    dayKey: store.dateKey(nowDate),
    lastNotifyAt: log.length ? Math.max(...log) : 0,
    peak,
    notifyToday: log.filter((t) => store.dateKey(new Date(t)) === store.dateKey(nowDate)).length
  });
  const slot = plan.slots && plan.slots[0];
  /* 智能时段到点才提醒；plan 无槽位时回退到固定 remindAt */
  const [fallbackH, fallbackM] = String(st.settings.remindAt || '20:00').split(':').map(Number);
  const gate = slot ? (slot.hour * 60 + slot.minute) : (fallbackH * 60 + fallbackM);
  if (nowDate.getHours() * 60 + nowDate.getMinutes() < gate) return;
  if (st.lastRemind === store.dateKey(nowDate)) return;
  store.update((s) => {
    s.lastRemind = store.dateKey(nowDate);
  }, true);
  const title = slot ? slot.title : 'WordHive · 该复习了';
  const body = slot ? slot.body : `今天有 ${due} 个词到期，5 分钟就能清完。`;
  const priority = slot ? slot.priority : undefined;
  Promise.resolve(notify.notifySmart({ title, body, priority }))
    .then((ok) => { if (ok === false) notify.notifyDue(due); })
    .catch(() => notify.notifyDue(due));
  showReminder(due, body);
  store.recordNotify();
}

function showReminder(count, body) {
  document.querySelector('.reminder')?.remove();
  const bar = h(`<div class="reminder">
    <span class="r-ic">${icon('clock', 17)}</span>
    <div class="r-txt"><b>${count} 个词到点了</b><span>${esc(body || '按记忆曲线，现在复习最省力')}</span></div>
    <button class="r-go" data-go>去复习</button>
    <button class="r-x" data-x aria-label="关闭">${icon('close', 14)}</button>
  </div>`);
  document.getElementById('app').appendChild(bar);
  bar.querySelector('[data-go]').addEventListener('click', () => {
    bar.remove();
    switchTab('review');
    const start = document.querySelector('[data-start]');
    start?.click();
  });
  bar.querySelector('[data-x]').addEventListener('click', () => bar.remove());
  setTimeout(() => bar.remove(), 15000);
}

/* 智能通知排期：按到期负荷 / 学习高峰合并生成，800ms 防抖避免同帧多次评分反复重排 */
let planTimer = null;
let planDay = '';
let planSig = '';
/* 本次运行是否已成功排过提醒：用户可能在系统设置里刚打开权限，回前台要能补排 */
let planReady = false;
async function refreshNotificationPlan() {
  try {
    const st = store.getState();
    const now = Date.now();
    const due = store.dueQueue(now);
    const overdueCount = due.filter((x) => x.card.due < now - 3600000).length;
    const peak = peakStudyHour(Object.values(st.cards), now);
    const log = st.notifyLog || [];
    const plan = planNotifications({
      now,
      dueCount: due.length,
      overdueCount,
      stats: store.stats(),
      settings: st.settings,
      dayKey: store.dateKey(now),
      lastNotifyAt: log.length ? Math.max(...log) : 0,
      peak,
      notifyToday: log.filter((t) => store.dateKey(new Date(t)) === store.dateKey(now)).length
    });
    const perm = await notify.status();
    if (perm.display !== 'granted') return;
    const ok = await notify.schedulePlan(plan);
    if (ok !== false) planReady = true;
  } catch (err) {
    console.error(err);
  }
}

/**
 * 首次启动主动申请一次通知权限。
 *
 * 之前权限只能在「我的」页手动点「开启通知」拿，而新用户从第一屏直接进学习页，
 * 永远不会授权 → schedulePlan 拿不到 granted → 到点提醒从来没注册过。
 * 只弹一次：走完流程（无论同意/拒绝）立刻把 settings.notifyAsked 置 true。
 */
let notifyAskOnce = false;
async function ensureNotifyPermission() {
  if (notifyAskOnce) return;
  try {
    if (store.getState().settings.notifyAsked === true) return;
    notifyAskOnce = true;
    let granted = false;
    try {
      granted = await notify.request();
    } catch (_) {
      /* Web 端在无用户手势时 requestPermission 可能抛错，忽略即可 */
      granted = false;
    }
    store.setSetting('notifyAsked', true);
    if (granted) await refreshNotificationPlan();
  } catch (err) {
    console.error(err);
  }
}
function debounceRefreshPlan() {
  clearTimeout(planTimer);
  planTimer = setTimeout(refreshNotificationPlan, 800);
}

/* 启动 */
const params = new URLSearchParams(location.search);
if (params.get('demo') === '1') store.seedDemo();
if (params.get('dark') === '1') store.update((s) => { s.settings.dark = true; }, true);
if (params.get('noanim') === '1') document.documentElement.classList.add('no-anim');

/**
 * 深链 `?tab=ai`：AI 已并入复习页，旧链接不能失效——
 * 进复习 tab 并把子页签切到「AI 学习」。
 *
 * review.js 由另一位工程师重构，暴露的钩子形式未定，这里三种都试：
 *   1) 视图对象上的 gotoAI() / setSub('ai')
 *   2) window 上的 'wordhive:review-sub' 自定义事件（detail.sub = 'ai'）
 *   3) window.__wordhive.gotoAI()
 * 任一实现即可生效，都没实现时至少落到复习 tab 首屏，不会报错。
 */
function applyReviewSub() {
  const rv = viewCache.get('review');
  if (rv && typeof rv.gotoAI === 'function') {
    rv.gotoAI();
    return;
  }
  if (rv && typeof rv.setSub === 'function') {
    rv.setSub('ai');
    return;
  }
  try {
    window.dispatchEvent(new CustomEvent('wordhive:review-sub', { detail: { sub: 'ai' } }));
  } catch (_) {
    /* 老 WebView 不支持 CustomEvent 构造时忽略 */
  }
  if (window.__wordhive && typeof window.__wordhive.gotoAI === 'function') window.__wordhive.gotoAI();
}

function openReviewAI() {
  pendingReviewSub = 'ai';
  if (current === 'review') {
    applyReviewSub();
  } else {
    switchTab('review');
  }
  pendingReviewSub = null;
  /* 视图若在 switchTab 里首次创建，它的子页签可能晚一帧才就绪 */
  requestAnimationFrame(() => applyReviewSub());
}

initThemeControl();
const initialTab = params.get('tab');
if (initialTab === 'ai') {
  openReviewAI();
} else {
  switchTab(TABS.some((t) => t.id === initialTab) ? initialTab : 'study');
}

/* 首次进入首页（或未指定深链 tab）播放 WordHive「金蜂入蜜 · 蜂窝网络」开场创意动画 */
if ((!initialTab || initialTab === 'study') && params.get('nointro') !== '1') {
  playWordHiveIntro();
}

const deepWord = params.get('word');
if (deepWord) {
  setTimeout(async () => {
    const { WORD_MAP } = await import('./data/books.js');
    const { openWordDetail } = await import('./views/detail.js');
    const word = WORD_MAP.get(deepWord);
    if (word) openWordDetail(word);
  }, 250);
}

// 智能通知排期：启动时算一次（内部检查授权；未授权也保留应用内提醒条）
planDay = store.dateKey();
refreshNotificationPlan();
// 延迟一点再要权限：别和首屏渲染、首组词加载抢主线程 / 打断操作
setTimeout(ensureNotifyPermission, 2500);

checkReminder();
reminderTimer = setInterval(checkReminder, 60000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  const day = store.dateKey();
  if (day !== planDay) {
    planDay = day;
    refreshNotificationPlan();
  } else {
    /* 用户可能在系统设置里刚打开通知权限；回前台时若还没排过就补排一次 */
    notify.status().then((st) => {
      if (st.display === 'granted' && (planSig === '' || !planReady)) {
        refreshNotificationPlan();
      }
    }).catch(() => {});
  }
  checkReminder();
});

let tabbarRaf = null;
store.subscribe(() => {
  // 同一帧内的多次评分合并成一次 tabbar 更新，避免背一组时重复重排 dueQueue
  if (tabbarRaf) cancelAnimationFrame(tabbarRaf);
  tabbarRaf = requestAnimationFrame(() => {
    tabbarRaf = null;
    renderTabbar();
    const dueNow = store.dueQueue().length;
    const reminder = document.querySelector('.reminder');
    if (reminder && !dueNow) reminder.remove();
    const st = store.getState();
    const s = st.settings;
    const sig = JSON.stringify([dueNow, (st.notifyLog || []).length,
      s.remindAt, s.notifySmart, s.notifyMax, s.notifyTone, s.targetRetention]);
    if (sig !== planSig) {
      planSig = sig;
      debounceRefreshPlan();
    }
  });
});

window.addEventListener('beforeunload', () => clearInterval(reminderTimer));

/* 便于调试 */
window.__wordhive = { store, switchTab, toast, refreshNotificationPlan, notify };

if (params.get('debug') === '1') {
  setTimeout(() => {
    const r = (sel) => {
      const el = document.querySelector(sel);
      return el ? Math.round(el.getBoundingClientRect().width * 10) / 10 : null;
    };
    const info = {
      innerWidth,
      dpr: devicePixelRatio,
      scrollWidth: document.documentElement.scrollWidth,
      app: r('.app'),
      screens: r('.screens'),
      tabbar: r('#tabbar'),
      card: r('.word-card'),
      slide: r('.slide'),
      deck: r('.deck'),
      sheet: r('.sheet'),
      sheetH: (() => {
        const el = document.querySelector('.sheet');
        return el ? Math.round(el.getBoundingClientRect().height) : null;
      })(),
      bodyScroll: (() => {
        const el = document.querySelector('.sheet-body');
        return el ? [el.scrollHeight, el.clientHeight] : null;
      })()
    };
    document.title = JSON.stringify(info);
    const pre = document.createElement('pre');
    pre.id = 'dbg';
    pre.textContent = JSON.stringify(info);
    pre.style.cssText = 'position:fixed;bottom:0;left:0;z-index:9999;font-size:10px;background:#fff;color:#000;padding:4px';
    document.body.appendChild(pre);
  }, 600);
}

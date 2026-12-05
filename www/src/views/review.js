import { icon } from '../core/icons.js';
import { esc, h, relTime, toast } from '../core/ui.js';
import * as store from '../core/store.js';
import { relativeDue, stateLabel, retention } from '../core/srs.js';
import { openDeckPage } from './study.js';
import { openWordDetail } from './detail.js';
import { searchButtonHTML, bindSearchButton } from './search.js';
import { createAIView } from './ai.js';

/**
 * 复习页（复习概览 + AI 学习两个子页）。
 *
 * 视觉体系：与开始界面共用一套 token（surface / 1px line / radius-xl / shadow-md），
 * 所有图表都是内联 SVG 或纯 CSS，没有引入任何图表库。
 *
 * 数据全部来自真实 store：
 * - `store.stats()`：counts / today / totalLearned / favCount / avgRetention / streak / dueCount
 * - `store.weekSeries()`：最近 7 天 { label, learn, review, key }
 * - `store.dueForecast()`：未来 7 天到期数 { day, n }
 * - `store.getState().days`：按天累计 { [dateKey]: { learn, review } }，热力图数据源
 * - `store.getState().cards[*].hist`：每次判定记录 [{ t, g, i }]，g 取 0/1/2
 * - `store.getState().settings.dailyNew`：每日新词目标
 * - `store.getState().cards[*].interval`：记忆持久度分档依据（下次复习间隔，天）；
 *   同卡片的 `retention()` 累加即「预计仍记得的词数」（概率期望，非精确值）
 *
 * 交互约定（v1.5 重构）：
 * - 页面骨架（页头 / 子页签 / 两个子页容器）只在首次进入时建一次；
 * - 内层单词列表 tab 只替换 `#tab-body` 的内容，不重建 `.page`（滚动容器），因此不跳顶；
 * - 所有点击走根节点上的**事件委托**，局部重绘后无需重新绑定，也不会重复触发；
 * - AI 视图 `createAIView()` 只创建一次并缓存，子页切换只改 `display`。
 */

/** 热力图列数（一列 = 一周） */
const HEAT_WEEKS = 5;
/** 热力图统计窗口：最近 30 个自然日（含今天） */
const HEAT_WINDOW = 30;
/** 正确率趋势对比的最小样本量（判定条数）；任一周不足则显示「暂无对比」 */
const TREND_MIN_SAMPLE = 5;

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** 归一化比例 → 整数百分比 */
function pctOf(v) {
  return Math.round(clamp01(v) * 100);
}

/** 保留 2 位小数，避免把 42.30769230769231% 写进 style 属性 */
function round2(v) {
  return Math.round(v * 100) / 100;
}

/** 横轴标签读屏化：'今天' / '一' → '今天' / '周一' */
function weekName(label) {
  return label === '今天' ? '今天' : `周${label}`;
}

/**
 * 单值环形进度。用 `pathLength="100"` 把 dasharray 直接写成百分比，
 * 省掉周长计算，也避免浮点误差导致接缝。
 *
 * @param {object} cfg
 * @param {number} cfg.percent 0-1
 * @param {string} cfg.ariaLabel 读屏文本
 * @param {string} cfg.centerTop 圆心主文本
 * @param {string} cfg.centerBottom 圆心辅文本
 * @param {number} [cfg.size=92] 视觉直径（px）
 * @param {number} [cfg.stroke=8] 线宽（viewBox 单位）
 * @returns {string} HTML
 */
function ringHTML({ percent, ariaLabel, centerTop, centerBottom, size = 92, stroke = 8 }) {
  const r = (120 - stroke) / 2;
  const p = Math.round(clamp01(percent) * 100);
  // p === 0 时用 butt，否则 round 的端点会在起点留下一个孤立的圆点
  const cap = p > 0 ? 'round' : 'butt';
  return `<div class="rv-ring" style="width:${size}px;height:${size}px">
    <svg viewBox="0 0 120 120" role="img" aria-label="${esc(ariaLabel)}">
      <circle cx="60" cy="60" r="${r}" fill="none" stroke="var(--line)" stroke-width="${stroke}"/>
      <circle cx="60" cy="60" r="${r}" fill="none" stroke="var(--accent)" stroke-width="${stroke}"
        stroke-linecap="${cap}" pathLength="100" stroke-dasharray="${p} ${100 - p}"
        stroke-dashoffset="0" transform="rotate(-90 60 60)"/>
    </svg>
    <div class="rv-ring-label"><b>${esc(centerTop)}</b><span>${esc(centerBottom)}</span></div>
  </div>`;
}

/**
 * 学习量分档（5 档）：0 / 1–4 / 5–11 / 12–20 / 21+。
 *
 * @param {number} total 当天 learn + review 总量
 * @returns {0|1|2|3|4} 0 = 无记录
 */
function heatLevel(total) {
  if (total <= 0) return 0;
  if (total <= 4) return 1;
  if (total <= 11) return 2;
  if (total <= 20) return 3;
  return 4;
}

/**
 * 近 30 天学习热力图：5 列（周）× 7 行（周一 → 周日）。
 *
 * 网格恒定 35 格：最后一列是本周（今天落在其中），往前 4 周。
 * 只有落在「最近 30 个自然日」窗口内的格子才取数并显示颜色，
 * 窗口外的格子（首列偏早的几天 + 最后一列今天之后的几天）留透明占位，
 * 保证 5 列版式稳定的同时，颜色语义始终等于「近 30 天」。
 *
 * @param {Record<string, {learn?:number, review?:number}>} days store.getState().days
 * @param {string} todayKey 今天（YYYY-MM-DD，本地时区）
 * @returns {string} HTML
 */
function heatmapHTML(days, todayKey) {
  const today = new Date(`${todayKey}T00:00:00`);
  if (Number.isNaN(today.getTime())) return '';
  const dowIdx = (today.getDay() + 6) % 7; // 周一 = 0 … 周日 = 6
  const gridStart = new Date(today);
  gridStart.setDate(gridStart.getDate() - dowIdx - (HEAT_WEEKS - 1) * 7);
  const windowStart = new Date(today);
  windowStart.setDate(windowStart.getDate() - (HEAT_WINDOW - 1));

  const cells = [];
  let activeDays = 0;
  let peak = 0;
  let firstKey = '';
  for (let i = 0; i < HEAT_WEEKS * 7; i += 1) {
    const d = new Date(gridStart);
    d.setDate(d.getDate() + i);
    const inWindow = d >= windowStart && d <= today;
    const rec = (inWindow && days[store.dateKey(d)]) || null;
    const learn = rec ? Number(rec.learn) || 0 : 0;
    const review = rec ? Number(rec.review) || 0 : 0;
    const total = learn + review;
    if (inWindow && !firstKey) firstKey = store.dateKey(d);
    if (total > 0) {
      activeDays += 1;
      peak = Math.max(peak, total);
    }
    cells.push({
      key: store.dateKey(d),
      inWindow,
      learn,
      review,
      total,
      level: heatLevel(total)
    });
  }

  // 30 天全 0：给一句克制的占位，不画一片空网格
  if (!activeDays) {
    return '<p class="rv-empty-note">最近 30 天还没有学习记录，背一组词后这里会亮起来。</p>';
  }

  const firstDay = new Date(`${firstKey}T00:00:00`);
  const mFrom = (Number.isNaN(firstDay.getTime()) ? today : firstDay).getMonth() + 1;
  const mTo = today.getMonth() + 1;
  const rangeText = mFrom === mTo ? `${mFrom} 月` : `${mFrom} 月 → ${mTo} 月`;
  const aria = `近 30 天学习热力图：共 ${activeDays} 天有学习记录，单日最多 ${peak} 词`;
  const cellsHTML = cells
    .map((c) => {
      if (!c.inWindow) return '<span class="rv-heat-cell is-void"></span>';
      const tip = `${c.key} · 新学 ${c.learn} · 复习 ${c.review}`;
      return `<span class="rv-heat-cell lv${c.level}" title="${esc(tip)}"></span>`;
    })
    .join('');

  return `<div class="rv-heat" role="img" aria-label="${esc(aria)}">
    <div class="rv-heat-body" aria-hidden="true">
      <div class="rv-heat-days"><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span><span>日</span></div>
      <div class="rv-heat-grid">${cellsHTML}</div>
    </div>
    <div class="rv-heat-foot">
      <span class="rv-heat-range">${esc(rangeText)}</span>
      <div class="rv-heat-legend" aria-hidden="true">
        <span class="rv-heat-cap">少</span>
        <i class="rv-heat-cell lv0"></i><i class="rv-heat-cell lv1"></i><i class="rv-heat-cell lv2"></i><i class="rv-heat-cell lv3"></i><i class="rv-heat-cell lv4"></i>
        <span class="rv-heat-cap">多</span>
      </div>
    </div>
  </div>`;
}

/* ============================================================
   记忆持久度（对标「记忆持久度」）
   回答「我记得牢不牢」：按下次复习间隔把已学词分 5 档，
   用一条 100% 宽的横向堆叠条呈现 + 图例给绝对值。
   ============================================================ */

/**
 * 记忆持久度分 5 档（唯一定义，文案与配色都按这张表）。
 *
 * 口径：`card.interval` 是「下次复习间隔（天）」，间隔越长说明调度器判断
 * 这个词记得越牢（FSRS 里对应更大的稳定度 S）。
 *
 * 区间为左闭右开：<1 / [1,7) / [7,21) / [21,60) / ≥60。
 * 即 interval = 7 落在「7–21 天」档，interval = 60 落在「≥60 天」档（末端档含 60）。
 */
const DURA_TIERS = [
  { id: 'd0', name: '<1 天', hint: '刚学，最容易忘' },
  { id: 'd1', name: '1–7 天', hint: '短期记忆' },
  { id: 'd2', name: '7–21 天', hint: '正在转入长期' },
  { id: 'd3', name: '21–60 天', hint: '已进入长期' },
  { id: 'd4', name: '≥60 天', hint: '长期记忆' }
];

/**
 * 单个 interval（天）落在哪一档。
 *
 * @param {number} interval 下次复习间隔（天）
 * @returns {0|1|2|3|4} 档位下标（越大越牢）
 */
function duraTier(interval) {
  const d = Number(interval) || 0;
  if (d < 1) return 0;
  if (d < 7) return 1;
  if (d < 21) return 2;
  if (d < 60) return 3;
  return 4;
}

/**
 * 记忆持久度统计。
 *
 * `remember` 的口径（重要，别当成精确值）：
 * - `retention(card)` 是「此刻还能想起这个词」的**概率**（0–1）；
 * - 把全书已学词的 retention 累加，得到的是「预计仍记得的词数」的**期望值**，
 *   四舍五入后作为一个正向估计呈现（对标 Anki 的 estimated total knowledge）。
 * - 它是估算，不是实测：没有任何一次判定能证明某个词「一定还记得」。
 *
 * @param {Record<string, object>} cards store.getState().cards（只含已学词）
 * @returns {{counts:number[], learned:number, remember:number}}
 */
function durabilityStats(cards) {
  const counts = [0, 0, 0, 0, 0];
  let learned = 0;
  let expected = 0;
  Object.values(cards).forEach((c) => {
    counts[duraTier(c.interval)] += 1;
    learned += 1;
    expected += retention(c);
  });
  return { counts, learned, remember: Math.round(expected) };
}

/**
 * 各档词数 → 整数百分比。用最大余数法，保证合计**恰好** 100（不用 ±1 凑数）。
 * 0 词的档位不参与进位，避免图例出现「0 词 1%」。
 *
 * @param {number[]} counts 各档词数
 * @param {number} total 已学词总数
 * @returns {number[]} 与 counts 等长的整数百分比
 */
function spreadPct(counts, total) {
  if (!total) return counts.map(() => 0);
  const raw = counts.map((n) => (n / total) * 100);
  const out = raw.map((v) => Math.floor(v));
  let rest = 100 - out.reduce((sum, v) => sum + v, 0);
  const order = raw
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac);
  for (let k = 0; k < order.length && rest > 0; k += 1) {
    if (!counts[order[k].i]) continue;
    out[order[k].i] += 1;
    rest -= 1;
  }
  return out;
}

/**
 * 记忆持久度卡内容：一句正向估算 + 100% 横向堆叠条 + 图例。
 *
 * 为什么用横向堆叠条而不是甜甜圈：长度可以直接比较，
 * 5 段小比例在环形上会糊成一片角块。
 *
 * @param {{counts:number[], learned:number, remember:number}} stats durabilityStats() 的结果
 * @param {boolean} animate 仅首次出现时播一次宽度展开（之后刷新不再重播）
 * @returns {string} HTML
 */
function durabilityHTML(stats, animate) {
  const { counts, learned, remember } = stats;
  // 一个词都没学过：给一句克制占位，不画空条
  if (!learned) {
    return '<p class="rv-empty-note">还没有学过的词。背完第一组，这里会显示你记得多牢。</p>';
  }

  const pcts = spreadPct(counts, learned);
  const aria = `记忆持久度分布：共 ${learned} 词，${DURA_TIERS.map(
    (t, i) => `${t.name} ${counts[i]} 词 ${pcts[i]}%`
  ).join('，')}`;

  // 只有非 0 的档位才画段，0 宽段不占位也不加 title
  const segs = DURA_TIERS.map((t, i) =>
    counts[i]
      ? `<i class="rv-dura-seg ${t.id}" style="--w:${pcts[i]}%" title="${esc(
          `${t.name} · ${counts[i]} 词 · ${pcts[i]}%（${t.hint}）`
        )}"></i>`
      : ''
  ).join('');

  // 图例保留全部 5 档（刻度顺序完整），0 词的档位压淡
  const rows = DURA_TIERS.map(
    (t, i) => `<li class="rv-dura-row${counts[i] ? '' : ' is-zero'}">
          <i class="rv-dura-swatch ${t.id}" aria-hidden="true"></i>
          <span class="rv-dura-name">${esc(t.name)}</span>
          <b class="rv-dura-count">${counts[i]} 词</b>
          <span class="rv-dura-pct">${pcts[i]}%</span>
        </li>`
  ).join('');

  return `<div class="rv-dura">
        <p class="rv-dura-know" title="保持率是概率估算，累加起来就是「预计仍记得的词数」，不是实测值">
          预计还记得 <b>${remember}</b> 词 <span>/ 共学 ${learned} 词</span>
        </p>
        <div class="rv-dura-bar${animate ? ' is-anim' : ''}" role="img" aria-label="${esc(aria)}">${segs}</div>
        <ul class="rv-dura-legend">${rows}</ul>
      </div>`;
}

/**
 * 正确率口径（唯一定义，页面文案也按这个口径写）：
 *   recognized = 所有卡片 hist 中 g === 2（认识）的条数
 *   total      = 所有卡片 hist 的总条数
 *   正确率     = recognized / total；total 为 0 时返回 null（显示「暂无数据」，不是 0%）
 *
 * @param {Record<string, object>} cards
 * @returns {{hit:number,total:number,pct:number|null}}
 */
function accuracyOf(cards) {
  let hit = 0;
  let total = 0;
  Object.values(cards).forEach((c) => {
    (c.hist || []).forEach((e) => {
      total += 1;
      if (e.g === 2) hit += 1;
    });
  });
  return { hit, total, pct: total ? hit / total : null };
}

/**
 * 把 hist 的 `t` 按本地日期聚合：一天一条 { hit, total }。
 * 7 天柱与「比上周」趋势共用这一份聚合结果，避免重复遍历卡片。
 *
 * @param {Record<string, object>} cards
 * @returns {Map<string, {hit:number,total:number}>}
 */
function histByDay(cards) {
  const byDay = new Map();
  Object.values(cards).forEach((c) => {
    (c.hist || []).forEach((e) => {
      const key = store.dateKey(new Date(e.t));
      const rec = byDay.get(key) || { hit: 0, total: 0 };
      rec.total += 1;
      if (e.g === 2) rec.hit += 1;
      byDay.set(key, rec);
    });
  });
  return byDay;
}

/**
 * 最近 7 天逐日正确率。没有记录的那天返回 pct = null（画极淡占位，不画 0 宽柱）。
 *
 * @param {Map<string, {hit:number,total:number}>} byDay histByDay() 的结果
 * @param {Array<{label:string,key:string}>} series store.weekSeries()（顺序即横轴顺序）
 * @returns {Array<{label:string,key:string,total:number,pct:number|null}>}
 */
function dailyAccuracy(byDay, series) {
  return series.map((d) => {
    const rec = byDay.get(d.key);
    const total = rec ? rec.total : 0;
    return { label: d.label, key: d.key, total, pct: total ? rec.hit / total : null };
  });
}

/**
 * 正确率趋势：最近 7 天（含今天） vs 再往前 7 天，按判定条数加权平均后取百分点差。
 * 任一周样本 < TREND_MIN_SAMPLE 时返回 null（页面显示「暂无对比」）。
 *
 * @param {Map<string, {hit:number,total:number}>} byDay histByDay() 的结果
 * @param {string} todayKey 今天（YYYY-MM-DD，本地时区）
 * @returns {{delta:number,curPct:number,prevPct:number,curTotal:number,prevTotal:number}|null}
 */
function accuracyTrend(byDay, todayKey) {
  const anchor = new Date(`${todayKey}T00:00:00`);
  if (Number.isNaN(anchor.getTime())) return null;

  /** 取 [fromOffset, toOffset]（相对今天的天偏移，含两端）的合计 */
  const sum = (fromOffset, toOffset) => {
    let hit = 0;
    let total = 0;
    for (let off = fromOffset; off <= toOffset; off += 1) {
      const d = new Date(anchor);
      d.setDate(d.getDate() + off);
      const rec = byDay.get(store.dateKey(d));
      if (!rec) continue;
      hit += rec.hit;
      total += rec.total;
    }
    return { hit, total };
  };

  const cur = sum(-6, 0);
  const prev = sum(-13, -7);
  if (cur.total < TREND_MIN_SAMPLE || prev.total < TREND_MIN_SAMPLE) return null;

  const curPct = (cur.hit / cur.total) * 100;
  const prevPct = (prev.hit / prev.total) * 100;
  return {
    delta: Math.round(curPct) - Math.round(prevPct),
    curPct,
    prevPct,
    curTotal: cur.total,
    prevTotal: prev.total
  };
}

/**
 * 「比上周 ±N%」趋势胶囊。
 *
 * @param {{delta:number,curTotal:number,prevTotal:number}|null} trend accuracyTrend() 的结果
 * @returns {string} HTML
 */
function trendHTML(trend) {
  if (!trend) return '<span class="rv-acc-trend is-none">暂无对比</span>';
  const { delta } = trend;
  const cls = delta > 0 ? 'is-up' : delta < 0 ? 'is-down' : 'is-flat';
  const arrow = delta > 0 ? '↑' : delta < 0 ? '↓' : '=';
  const sign = delta > 0 ? '+' : '';
  const label = delta === 0 ? '比上周 持平' : `比上周 ${sign}${delta}%`;
  const tip = `本周 ${trend.curTotal} 条判定，上周 ${trend.prevTotal} 条判定`;
  return `<span class="rv-acc-trend ${cls}" title="${esc(tip)}">${arrow} ${esc(label)}</span>`;
}

/** 正确率迷你柱：固定高度轨道，空数据日只显示一条极淡占位，避免布局跳动 */
function accuracyBars(list) {
  const aria = `最近 7 天正确率：${list
    .map((d) => `${weekName(d.label)} ${d.pct === null ? '无记录' : `${pctOf(d.pct)}%`}`)
    .join('，')}`;
  return `<div class="acc-bars" role="img" aria-label="${esc(aria)}">
    ${list
      .map((d) => {
        const has = d.pct !== null;
        const height = has ? Math.max(6, pctOf(d.pct)) : 4;
        return `<div class="acc-col"${has ? ` title="${esc(d.key)} · ${pctOf(d.pct)}%（${d.total} 条记录）"` : ''}>
          <div class="acc-track"><i class="${has ? '' : 'ghost'}" style="height:${height}%"></i></div>
          <span class="acc-lbl">${esc(d.label)}</span>
        </div>`;
      })
      .join('')}
  </div>`;
}

/** 最近 7 天趋势：双色堆叠柱（新学 accent / 复习 sky），今天那根加描边标记 */
function trendBars(series) {
  const totals = series.map((s) => s.learn + s.review);
  const max = Math.max(1, ...totals);
  if (totals.every((n) => n === 0)) {
    return `<p class="rv-empty-note">最近 7 天还没有学习记录，背一组词之后这里会出现节奏。</p>`;
  }
  const aria = `最近 7 天：${series
    .map((s) => `${weekName(s.label)}新学 ${s.learn} 复习 ${s.review}`)
    .join('，')}`;
  return `<div class="trend" role="img" aria-label="${esc(aria)}">
    ${series
      .map((s, i) => {
        const total = s.learn + s.review;
        const height = total ? Math.max(5, Math.round((total / max) * 100)) : 3;
        const learnShare = total ? round2((s.learn / total) * 100) : 0;
        const isToday = i === series.length - 1;
        return `<div class="trend-col"${total ? ` title="${esc(s.key)} · 新学 ${s.learn} · 复习 ${s.review}"` : ''}>
          <div class="trend-stack${isToday ? ' is-today' : ''}${total ? '' : ' empty'}" style="height:${height}%">
            ${s.learn ? `<i class="nw" style="height:${learnShare}%"></i>` : ''}
            ${s.review ? `<i class="rv" style="height:${round2(100 - learnShare)}%"></i>` : ''}
          </div>
          <span class="trend-lbl">${esc(s.label)}</span>
        </div>`;
      })
      .join('')}
  </div>`;
}

/** 未来 7 天到期负荷：紧凑条形 + 顶部次数，全 0 时给一句克制的占位 */
function forecastBars(list) {
  const max = Math.max(1, ...list.map((d) => d.n));
  const total = list.reduce((sum, d) => sum + d.n, 0);
  if (!total) {
    return `<p class="rv-empty-note">未来 7 天没有到期的词，可以放心往后推。</p>`;
  }
  const aria = `未来 7 天到期：${list
    .map((d) => `${d.day === 0 ? '今天' : `${d.day} 天后`} ${d.n} 词`)
    .join('，')}`;
  return `<div class="fc" role="img" aria-label="${esc(aria)}">
    ${list
      .map((d) => {
        const height = d.n ? Math.max(8, Math.round((d.n / max) * 100)) : 4;
        return `<div class="fc-col" title="${d.day === 0 ? '今天' : `${d.day} 天后`} · ${d.n} 词">
          <span class="fc-num">${d.n || ''}</span>
          <div class="fc-track"><i class="${d.n ? '' : 'ghost'}" style="height:${height}%"></i></div>
          <span class="fc-lbl">${d.day === 0 ? '今天' : `+${d.day}`}</span>
        </div>`;
      })
      .join('')}
  </div>`;
}

/** shadcn 风格空状态 */
function emptyState(iconName, title, desc) {
  return `<div class="ui-empty">${icon(iconName, 30)}<b>${esc(title)}</b><p>${esc(desc)}</p></div>`;
}

/**
 * 复习页视图工厂。
 *
 * 滚动约定：`.page`（`#rv-overview`）是唯一的滚动容器。内层 tab 切换只替换
 * `#tab-body` 的内容，骨架与滚动容器节点都不重建，所以滚动位置天然保持。
 *
 * @param {object} [cfg]
 * @param {Function} [cfg.onGoStudy] 复习组 / 收藏队列 / AI 本篇词汇做完后，
 *   完成页「去学习」按钮的跳转动作（由 main.js 传入 switchTab('study')）
 * @param {'overview'|'ai'} [cfg.initialSub] 初始子页签；`?tab=ai` 深链时传 'ai'
 * @returns {{el: HTMLElement, destroy: Function, rerender: Function,
 *   gotoAI: Function, gotoOverview: Function}}
 */
export function createReviewView({ onGoStudy, initialSub } = {}) {
  const el = h('<div class="screen"></div>');

  /** 内层单词列表 tab：待复习 / 今日已学 / 收藏 / 已掌握 */
  let tab = 'due';
  /** 外层子页签：复习概览 / AI 学习 */
  let sub = initialSub === 'ai' ? 'ai' : 'overview';
  /** AI 视图只创建一次并缓存（重复创建会重复绑定事件、丢输入状态） */
  let aiView = null;
  /** 骨架是否已建（页面骨架只建一次） */
  let built = false;
  /** 复习概览的滚动位置：子页切走时被 display:none 清零，切回来要还原 */
  let overviewTop = 0;
  /** 记忆持久度堆叠条是否已播过展开动效（只在首次出现时播一次，刷新不重播） */
  let duraAnimated = false;
  /** 内层 tab 的数据缓存：切 tab 直接复用，不重算、不重建整页 */
  let listCache = {
    due: [],
    learned: [],
    favs: [],
    mastered: [],
    tabs: [
      { id: 'due', name: '待复习', count: 0 },
      { id: 'learned', name: '今日已学', count: 0 },
      { id: 'fav', name: '收藏', count: 0 },
      { id: 'mastered', name: '已掌握', count: 0 }
    ]
  };

  /** 今日已学：card.last 落在今天 */
  function learnedToday() {
    const key = store.dateKey();
    const start = new Date(`${key}T00:00:00`).getTime();
    return Object.entries(store.getState().cards)
      .filter(([, c]) => c.last >= start)
      .sort((a, b) => b[1].last - a[1].last)
      .map(([id, card]) => ({ word: store.allWords().find((w) => w.id === id), card }))
      .filter((x) => x.word);
  }

  /**
   * 建页面骨架：页头 + 子页签 + 两个子页容器。只执行一次。
   * 页头里的「连续 N 天」用 `[data-streak]` 做增量更新，不随数据刷新重建。
   */
  function buildSkeleton() {
    if (built) return;
    built = true;
    el.innerHTML = `
      <div class="rv-top">
        <div class="rv-head">
          <h1>复习</h1>
          <div class="row" style="gap:8px;align-items:center">
            ${searchButtonHTML()}
            <span class="ui-badge accent" data-streak></span>
          </div>
        </div>
        <div class="rv-subtabs" role="tablist" aria-label="复习页子页">
          <button class="rv-subtab" role="tab" data-sub="overview" aria-selected="false">复习概览</button>
          <button class="rv-subtab" role="tab" data-sub="ai" aria-selected="false">AI 学习</button>
        </div>
      </div>
      <div class="page rv-page" id="rv-overview"></div>
      <div class="rv-ai-host" id="rv-ai-host"></div>`;

    // 所有交互走事件委托：局部重绘后不必重新绑定，也不会重复触发
    el.addEventListener('click', onRootClick);
    bindSearchButton(el);
  }

  /** 顶部「连续 N 天」徽章增量更新 */
  function syncStreak(streak) {
    const badge = el.querySelector('[data-streak]');
    if (badge) badge.innerHTML = `${icon('flame', 12)} 连续 ${streak} 天`;
  }

  /** 子页签选中态 */
  function syncSubTabs() {
    el.querySelectorAll('[data-sub]').forEach((b) => {
      b.setAttribute('aria-selected', String(b.dataset.sub === sub));
    });
  }

  /** 内层 tab 选中态（只改属性，不重建节点） */
  function syncInnerTabs() {
    el.querySelectorAll('[data-tab]').forEach((b) => {
      b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    });
  }

  /**
   * 局部刷新内层 tab 内容：只替换 `#tab-body`，滚动容器 `.page` 不受影响。
   */
  function renderTabBody() {
    const body = el.querySelector('#tab-body');
    if (!body) return;
    body.innerHTML = tabBodyHTML();
    syncInnerTabs();
  }

  /**
   * 切内层 tab：更新按钮态 + 局部替换列表内容（不重建整页，因此不跳顶）。
   *
   * @param {string} next 目标 tab id
   */
  function setInnerTab(next) {
    if (!listCache.tabs.some((t) => t.id === next)) return;
    if (next === tab) return;
    tab = next;
    renderTabBody();
  }

  /** 挂载 / 显示子页（AI 视图懒创建，之后只切 display） */
  function applySub() {
    const isAI = sub === 'ai';
    if (isAI && !aiView) {
      aiView = createAIView({ onGoStudy });
      el.querySelector('#rv-ai-host')?.appendChild(aiView.el);
    }
    const overview = el.querySelector('#rv-overview');
    const host = el.querySelector('#rv-ai-host');
    if (overview) overview.style.display = isAI ? 'none' : '';
    if (host) host.style.display = isAI ? '' : 'none';
    syncSubTabs();
  }

  /**
   * 切外层子页签：复习概览 ↔ AI 学习。只切 display，不重建视图。
   *
   * display:none 会让概览的 scrollTop 归零，所以切走前记下来、切回来时还原
   * （记在闭包变量里，而不是再从元素上读——元素隐藏后读到的是 0）。
   *
   * @param {'overview'|'ai'} next
   */
  function setSub(next) {
    if (next !== 'ai' && next !== 'overview') return;
    if (next === sub) return;
    const overview = el.querySelector('#rv-overview');
    if (sub === 'overview' && overview) overviewTop = overview.scrollTop;
    sub = next;
    applySub();
    if (next === 'overview' && overview) overview.scrollTop = overviewTop;
  }

  /**
   * 渲染「复习概览」子页的全部内容（hero / 热力图 / 指标 / 图表 / 单词列表）。
   * 只替换 `#rv-overview` 的 innerHTML，`.page` 节点本身不动。
   */
  function renderOverview() {
    const stats = store.stats();
    const due = store.dueQueue();
    const now = Date.now();
    const overdue = due.filter((x) => x.card.due < now - 3600000).length;
    const dueToday = due.length - overdue;
    const favs = store.favWords();
    const learned = learnedToday();
    const cards = store.getState().cards;
    const settings = store.getState().settings;

    const mastered = Object.entries(cards)
      .filter(([, c]) => c.state === 'mastered')
      .map(([id]) => store.allWords().find((w) => w.id === id))
      .filter(Boolean);

    /* 内层 tab 数据缓存：切 tab 时复用，不必重算 */
    listCache = {
      due,
      learned,
      favs,
      mastered,
      tabs: [
        { id: 'due', name: '待复习', count: due.length },
        { id: 'learned', name: '今日已学', count: learned.length },
        { id: 'fav', name: '收藏', count: favs.length },
        { id: 'mastered', name: '已掌握', count: mastered.length }
      ]
    };

    const reviewing = stats.counts.review + stats.counts.learning;
    const todayDone = learned.length;

    /* ---- 今日目标环（今日已学 / 每日新词目标） ---- */
    const target = Math.max(1, Number(settings.dailyNew) || 1);
    // 待复习为 0 → 环按「已完成」显示 100%，与文案一致
    const goalRatio = due.length ? clamp01(todayDone / target) : 1;
    const goalLabel = due.length
      ? `今日已学 ${todayDone} / 目标 ${target}，完成 ${pctOf(goalRatio)}%`
      : '今天的词都清完了';

    /* ---- 全书进度 ----
       未学量常常是几千词，塞进环里会把其余几段压成看不见的细弧，
       所以直接用一条细进度条呈现，数值与占比照样给全。 */
    const learnedTotal = stats.counts.mastered + stats.counts.review + stats.counts.learning;
    const newCount = stats.counts.new;
    const bookTotal = Math.max(1, learnedTotal + newCount);
    const bookPct = (learnedTotal / bookTotal) * 100;

    /* ---- 正确率（含「比上周」趋势） ---- */
    const series = store.weekSeries();
    const acc = accuracyOf(cards);
    const byDay = histByDay(cards);
    const dailyAcc = dailyAccuracy(byDay, series);
    const todayKey = store.dateKey();
    const trend = accuracyTrend(byDay, todayKey);
    const accText = acc.pct === null ? '暂无数据' : `${pctOf(acc.pct)}%`;

    /* ---- 保持率着色阈值 ---- */
    const retentionValue = pctOf(stats.avgRetention);
    const retentionClass =
      stats.avgRetention < 0.6 ? 'is-bad' : stats.avgRetention >= 0.8 ? 'is-good' : '';

    /* ---- 记忆持久度（5 档分布 + 预计仍记得的词数） ---- */
    const dura = durabilityStats(cards);

    const days = store.getState().days || {};

    const overviewEl = el.querySelector('#rv-overview');
    if (!overviewEl) return;
    // 首次渲染才播展开动效；之后任何一次刷新都不重播
    const duraAnim = !duraAnimated;
    duraAnimated = true;
    overviewEl.innerHTML = `
      <section class="rv-hero">
        <div class="rv-hero-main">
          <div class="rv-hero-label">今天待复习</div>
          <div class="rv-hero-num">${due.length}<span>词</span></div>
          <p class="rv-hero-meta">${
            due.length
              ? `逾期 <b>${overdue}</b> · 今天到期 <b>${dueToday}</b>`
              : '今天的词都清完了，明天再来'
          }</p>
          <div class="rv-hero-actions">
            <button class="ui-btn default" data-start ${due.length ? '' : 'disabled'}>
              ${icon('play', 14)} ${due.length ? '开始复习' : '暂无到期'}
            </button>
            ${favs.length ? `<button class="ui-btn ghost sm" data-fav-deck>${icon('star', 13)} 收藏 ${favs.length}</button>` : ''}
          </div>
        </div>
        ${ringHTML({
          percent: goalRatio,
          ariaLabel: `${goalLabel}，环形进度 ${pctOf(goalRatio)}%`,
          centerTop: `${pctOf(goalRatio)}%`,
          centerBottom: '今日目标'
        })}
      </section>

      <section class="rv-card rv-heat-card">
        <div class="ui-card-header">
          <div>
            <h3 class="ui-card-title">学习热力图</h3>
            <p class="ui-card-desc">每天背了多少词，深浅一眼看出坚持度</p>
          </div>
          <span class="rv-heat-scope">近 30 天</span>
        </div>
        ${heatmapHTML(days, todayKey)}
      </section>

      <div class="rv-metrics">
        <div class="rv-metric"><b>${stats.counts.mastered}</b><span>已掌握</span></div>
        <div class="rv-metric"><b>${reviewing}</b><span>复习中</span></div>
        <div class="rv-metric" title="保持率：预计还能想起的比例，按记忆强度与距上次复习的天数估算">
          <b class="${retentionClass}">${retentionValue}%</b><span>保持率</span>
        </div>
        <div class="rv-metric"><b>${todayDone}</b><span>今日已学</span></div>
      </div>

      <section class="rv-card rv-dura-card">
        <div class="ui-card-header">
          <div>
            <h3 class="ui-card-title">记忆持久度</h3>
            <p class="ui-card-desc">按下次复习间隔分档，间隔越长说明记得越牢</p>
          </div>
          <span class="rv-dura-scope" title="已学词 = 学过至少一次的词">已学 ${dura.learned} 词</span>
        </div>
        ${durabilityHTML(dura, duraAnim)}
      </section>

      <div class="rv-grid">
        <section class="rv-card">
          <div class="ui-card-header">
            <div>
              <h3 class="ui-card-title">正确率</h3>
              <p class="ui-card-desc">${acc.total
                ? `答对 ${acc.hit} / ${acc.total} 次判定记录`
                : '还没有判定记录'}</p>
            </div>
          </div>
          <div class="rv-acc-head">
            <b class="rv-acc-num${acc.pct === null ? ' is-empty' : ''}">${esc(accText)}</b>
            ${trendHTML(trend)}
            <span class="rv-acc-hint">「认识」占全部判定的比例</span>
          </div>
          ${accuracyBars(dailyAcc)}
          <div class="rv-progress">
            <div class="rv-progress-track"><i style="width:${round2(bookPct)}%"></i></div>
            <p class="rv-progress-txt">
              全书进度 <b>${bookPct.toFixed(1)}%</b> · 已学 <b>${learnedTotal}</b> / 共 <b>${bookTotal}</b> 词
            </p>
          </div>
        </section>

        <section class="rv-card">
          <div class="ui-card-header">
            <div>
              <h3 class="ui-card-title">复习趋势</h3>
              <p class="ui-card-desc">最近 7 天，新学与复习</p>
            </div>
            <div class="rv-card-key">
              <span><i class="k-nw" aria-hidden="true"></i>新学</span>
              <span><i class="k-rv" aria-hidden="true"></i>复习</span>
            </div>
          </div>
          ${trendBars(series)}
        </section>

        <section class="rv-card">
          <div class="ui-card-header">
            <div>
              <h3 class="ui-card-title">未来 7 天到期</h3>
              <p class="ui-card-desc">明天该背多少</p>
            </div>
          </div>
          ${forecastBars(store.dueForecast())}
        </section>
      </div>

      <div class="ui-section-head rv-list-head"><h2>单词列表</h2><span>点词查看详解</span></div>
      <div class="ui-tabs" role="tablist">
        ${listCache.tabs
          .map(
            (t) =>
              `<button class="ui-tab" role="tab" data-tab="${t.id}" aria-selected="${tab === t.id}">${t.name} ${t.count}</button>`
          )
          .join('')}
      </div>
      <div id="tab-body" class="rv-tab-body">${tabBodyHTML()}</div>
      <p class="rv-note">
        保持率＝预计还能想起的比例（按记忆强度与距上次复习的天数估算）。
        不认识 10 分钟后重现；模糊与认识按目标保持率自动拉长间隔。
      </p>`;

    syncStreak(stats.streak);
  }

  /**
   * 整体刷新（数据变了 / 复习完一组 / 详情页关闭后）。
   * 只重建 `#rv-overview` 的内容，`.page` 滚动容器保留，并显式兜底一次滚动位置。
   */
  function refreshAll() {
    const overview = el.querySelector('#rv-overview');
    // 概览正显示时读元素；被 AI 子页挡住时读记忆值（隐藏元素 scrollTop 恒为 0）
    const keepTop = overview && sub === 'overview' ? overview.scrollTop : overviewTop;
    renderOverview();
    if (overview) overview.scrollTop = keepTop;
    overviewTop = keepTop;
  }

  /** 首次渲染：建骨架 + 渲染概览 + 显示当前子页 */
  function render() {
    buildSkeleton();
    refreshAll();
    applySub();
  }

  function itemHTML(word, badgeHtml, metaText) {
    return `<button class="ui-item" data-word="${word.id}">
      <span class="ui-item-thumb" style="font-family:var(--font-serif);font-size:15px;font-weight:600">${esc(word.w.slice(0, 1).toUpperCase())}</span>
      <span class="ui-item-body">
        <span class="ui-item-title">${esc(word.w)}</span>
        <span class="ui-item-sub">${esc(metaText)}</span>
        <span class="ui-item-meta">${badgeHtml}</span>
      </span>
      <span class="ui-item-chev">${icon('chevronRight', 16)}</span>
    </button>`;
  }

  /** 当前 tab 的列表内容（纯渲染，读 listCache） */
  function tabBodyHTML() {
    const { due, learned, favs, mastered } = listCache;
    if (tab === 'due') {
      if (!due.length) return emptyState('check', '没有到期的词', '去学新词，或明天再来。记忆曲线会把词送回来。');
      const now = Date.now();
      const groups = [
        { name: '已逾期', list: due.filter((x) => x.card.due < now - 3600000) },
        { name: '今天到期', list: due.filter((x) => x.card.due >= now - 3600000) }
      ].filter((g) => g.list.length);
      return `<div class="ui-list">${groups.map((g) => `
        <div>
          <div class="ui-section-head" style="margin-bottom:6px"><h2>${g.name}</h2><span>${g.list.length} 词</span></div>
          ${g.list.map(({ word, card }) => itemHTML(word,
            `<span class="ui-badge ${card.state === 'learning' ? 'rose' : 'sky'}">${stateLabel(card).name}</span><span class="ui-badge outline">${relativeDue(card.due)}</span>`,
            word.defs?.[0] ? `${word.defs[0][0]} ${word.defs[0][1]}` : (word.ph || '大纲词')
          )).join('')}
        </div>`).join('')}</div>`;
    }
    if (tab === 'learned') {
      if (!learned.length) return emptyState('clock', '今天还没背词', '去学习页背一组，背完的词会出现在这里。');
      return `<div class="ui-list">${learned.map(({ word, card }) => itemHTML(word,
        `<span class="ui-badge ${['rose','amber','accent'][card.grade ?? 2]}">${['不认识','模糊','认识'][card.grade ?? 2]}</span><span class="ui-badge outline">${relTime(card.last)}</span>`,
        word.defs?.[0] ? `${word.defs[0][0]} ${word.defs[0][1]}` : (word.ph || '大纲词')
      )).join('')}</div>`;
    }
    if (tab === 'fav') {
      if (!favs.length) return emptyState('star', '还没有收藏', '在词卡右上角点星标，生词会留在这里。');
      return `<div style="margin-bottom:10px"><button class="ui-btn outline block sm" data-fav-deck>${icon('play', 13)} 复习收藏 ${favs.length}</button></div>
      <div class="ui-list">${favs.map((w) => {
        const c = store.getState().cards[w.id];
        return itemHTML(w, `<span class="ui-badge outline">${c ? relativeDue(c.due) : '未学'}</span>`,
          w.defs?.[0] ? `${w.defs[0][0]} ${w.defs[0][1]}` : (w.ph || '大纲词'));
      }).join('')}</div>`;
    }
    if (!mastered.length) return emptyState('award', '还没有已掌握的词', '连续答对、间隔拉到 21 天以上，词就会进入这里。');
    return `<div class="ui-list">${mastered.map((w) => {
      const c = store.getState().cards[w.id];
      return itemHTML(w,
        `<span class="ui-badge accent">保持率 ${Math.round(retention(c) * 100)}%</span><span class="ui-badge outline">间隔 ${Math.round(c.interval)} 天</span>`,
        w.defs?.[0] ? `${w.defs[0][0]} ${w.defs[0][1]}` : (w.ph || '大纲词'));
    }).join('')}</div>`;
  }

  /** 打开「开始复习」队列 */
  function startReviewDeck() {
    const list = store.dueQueue();
    if (!list.length) return;
    openDeckPage({
      title: '复习',
      subtitle: `${list.length} 个到期词 · 停留即判定`,
      words: list.map((x) => x.word),
      mode: 'review',
      // 复习完这组 → 完成页显示「去学习」，点了关掉卡片页并切到学习 tab
      onDone: refreshAll,
      onGo: () => onGoStudy?.()
    });
  }

  /** 打开「收藏」队列 */
  function startFavDeck() {
    const list = store.favWords();
    if (!list.length) return toast('收藏夹是空的');
    openDeckPage({
      title: '收藏复习',
      subtitle: `${list.length} 个词 · 收藏队列`,
      words: list,
      mode: 'fav',
      onDone: refreshAll,
      // 收藏队列是学习侧的补充练习，做完同样引导回学习页
      onGo: () => onGoStudy?.()
    });
  }

  /**
   * 根节点事件委托：一次绑定覆盖骨架与所有局部重绘出来的节点。
   *
   * @param {MouseEvent} e
   */
  function onRootClick(e) {
    const t = e.target;
    if (!t || typeof t.closest !== 'function') return;

    const subBtn = t.closest('[data-sub]');
    if (subBtn) {
      setSub(subBtn.dataset.sub);
      return;
    }

    const tabBtn = t.closest('[data-tab]');
    if (tabBtn) {
      setInnerTab(tabBtn.dataset.tab);
      return;
    }

    if (t.closest('[data-start]')) {
      startReviewDeck();
      return;
    }

    if (t.closest('[data-fav-deck]')) {
      startFavDeck();
      return;
    }

    const wordBtn = t.closest('[data-word]');
    if (wordBtn) {
      const word = store.allWords().find((w) => w.id === wordBtn.dataset.word);
      // 详情页里可能改了收藏 / 判定，关闭后整体刷新（滚动位置由 refreshAll 兜底）
      if (word) openWordDetail(word, { onClose: refreshAll });
    }
  }

  render();

  return {
    el,
    destroy() {
      aiView?.destroy?.();
    },
    rerender: render,
    /** 供 main.js 的 `?tab=ai` 深链调用：切到「AI 学习」子页 */
    gotoAI: () => setSub('ai'),
    /** 切回「复习概览」子页 */
    gotoOverview: () => setSub('overview')
  };
}

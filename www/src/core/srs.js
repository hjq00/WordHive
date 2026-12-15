/** 记忆调度：三档反馈 + FSRS 风格间隔重复（目标保持率可调） */

export const DAY = 86400000;
export const MIN = 60000;
export const ALG_VERSION = 3;
export const DEFAULT_TARGET = 0.9;

/** lapse 重学链（天）：10 分钟 → 1 天 → 3 天；走完才回正常调度 */
export const RELEARN_STEPS = [10 / 1440, 1, 3];
/** 正常间隔抖动 ±5%，避免同一天到期的词堆成山 */
export const FUZZ = 0.05;

export const GRADES = [
  { key: 0, name: '不认识', short: '忘记', color: 'rose' },
  { key: 1, name: '模糊', short: '模糊', color: 'amber' },
  { key: 2, name: '认识', short: '认识', color: 'accent' }
];

/**
 * 记忆持久度 5 档：按稳定度 `s`（天）划分。
 *
 * 为什么按 s 而不是 interval：interval 是「下次复习间隔」，会被目标保持率
 * 整体拉伸，且 grade 0 时恒为 0（所有失败词都会挤进同一档）。s 是 FSRS
 * 对「这个词能记多久」的直接估计，更适合表达持久度。
 */
export const MEM_TIERS = [
  { key: 'd0', name: '易忘', short: '易忘', color: 'rose', hint: 's < 1 天，刚记住，最容易忘' },
  { key: 'd1', name: '初记', short: '初记', color: 'amber', hint: '1 ≤ s < 7 天，短期记忆' },
  { key: 'd2', name: '渐稳', short: '渐稳', color: 'sky', hint: '7 ≤ s < 21 天，正在转入长期' },
  { key: 'd3', name: '稳固', short: '稳固', color: 'accent', hint: '21 ≤ s < 60 天，已进入长期' },
  { key: 'd4', name: '长期', short: '长期', color: 'teal', hint: 's ≥ 60 天，长期记忆' }
];

export function blankCard() {
  return {
    state: 'new', ease: 2.5, interval: 0, due: 0,
    reps: 0, lapses: 0, last: 0, hist: [],
    s: 0, d: 5, alg: ALG_VERSION,
    /* relearnStep = -1 表示不在重学链；0/1/2 表示链上第几步 */
    relearnStep: -1, lastG: -1
  };
}

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const round = (v, n) => { const p = 10 ** n; return Math.round(v * p) / p; };

/** 卡片落在哪一档记忆持久度（0–4）；无卡 / s<=0 按最弱档 */
export function memTierOf(card) {
  const s = Number(card && card.s) || 0;
  if (s < 1) return 0;
  if (s < 7) return 1;
  if (s < 21) return 2;
  if (s < 60) return 3;
  return 4;
}

/** 0–100 的记忆强度分：s 做对数映射，便于 UI 直观展示 */
export function strengthOf(card) {
  const s = Math.max(0.4, Number(card && card.s) || 0);
  return clamp(Math.round((Math.log10(s + 1) / Math.log10(3651)) * 100), 1, 100);
}

/** 计算下次复习；grade: 0 不认识 / 1 模糊 / 2 认识 */
export function schedule(card, grade, now = Date.now(), target = DEFAULT_TARGET) {
  const c = { ...blankCard(), ...card, hist: [...(card.hist || [])] };
  let S = Number(c.s) > 0 ? Number(c.s) : 0;
  let D = clamp(Number(c.d) || 5, 1, 10);
  let interval = 0;
  let handled = false;

  /* ---- 重学链：lapse 后 10 分钟 → 1 天 → 3 天，成功走完才回正常调度 ----
     判断只看 relearnStep（-1 = 不在链里）：blankCard 的新卡 reps=0，不会误入。
     注意不能用 lastG===0 判断——链上每成功一步都会把 lastG 覆盖成 1/2。 */
  const step = Number(c.relearnStep);
  const inChain = Number(c.reps) > 0 && step >= 0 && step < RELEARN_STEPS.length;

  if (inChain) {
    if (grade === 0) {
      /* 链内又忘：回到第 0 步，10 分钟后再来；链内不重复累加 lapses */
      D = clamp(D + 0.9, 1, 10);
      c.relearnStep = 0;
      c.interval = 0;
      c.due = now + RELEARN_STEPS[0] * DAY;
      c.state = 'learning';
      handled = true;
    } else {
      const next = step + 1;
      /* 完成一步 = 至少达到该步间隔对应的稳定度，保证退出链时接得上正常调度 */
      S = clamp(Math.max(S, RELEARN_STEPS[Math.min(next, RELEARN_STEPS.length - 1)] * 1.5), 0.4, 3650);
      if (next < RELEARN_STEPS.length) {
        c.relearnStep = next;
        interval = RELEARN_STEPS[next];
        c.interval = interval;
        c.due = now + interval * DAY;
        c.state = 'review';
        handled = true;
      } else {
        c.relearnStep = -1; /* 链走完，落回下面的正常 S 调度 */
      }
    }
  }

  if (!handled) {
    if (c.reps === 0 || S <= 0) {
      S = (grade === 0 ? 0.5 : grade === 1 ? 1.2 : 2.5) * clamp((11 - D) / 6, 0.6, 1.4);
      D = clamp(D + (grade === 0 ? 0.9 : grade === 1 ? 0.3 : -0.3), 1, 10);
      if (grade === 0) { interval = 0; c.due = now + 10 * MIN; }
      else {
        interval = 9 * S * (1 / target - 1);
        if (grade === 1) interval *= 0.6;
      }
    } else {
      const t = Math.max(0, (now - (c.last || now)) / DAY);
      const R = 1 / (1 + t / (9 * S));
      D = clamp(D + (grade === 0 ? 0.9 : grade === 1 ? 0.3 : -0.3), 1, 10);
      if (grade > 0) {
        const gain = grade === 2 ? 2.2 : 0.8;
        S = clamp(S * (1 + gain * (1 - R) * (11 - D) / 10), 0.4, 3650);
        interval = 9 * S * (1 / target - 1);
        if (grade === 1) interval *= 0.6;
      } else {
        S = clamp(S * 0.4, 0.4, 3650);
        interval = 0; c.due = now + 10 * MIN;
      }
    }

    if (grade > 0) {
      interval = clamp(interval, 0.5, 365);
      /* 抖动只作用于正常调度，重学链的 10 分钟 / 1 天 / 3 天保持精确 */
      const jitter = 1 + (Math.random() * 2 - 1) * FUZZ;
      c.interval = clamp(interval * jitter, 0.5, 365);
      c.due = now + c.interval * DAY;
      c.state = c.interval >= 30 && c.reps >= 5 ? 'mastered' : 'review';
      c.relearnStep = -1;
    } else {
      c.interval = 0;
      c.lapses += 1;
      c.state = 'learning';
      c.relearnStep = 0;
    }
  }

  c.ease = clamp(2.8 - (D - 1) / 9 * 1.5, 1.3, 2.8);
  c.s = round(S, 2); c.d = round(D, 1); c.alg = ALG_VERSION;
  c.lastG = grade;
  c.reps += 1; c.last = now;
  c.hist.push({ t: now, g: grade, i: round(c.interval, 1), s: round(S, 2), d: round(D, 1) });
  if (c.hist.length > 12) c.hist = c.hist.slice(-12);
  return c;
}

export function previewIntervals(card, now = Date.now(), target = DEFAULT_TARGET) {
  return GRADES.map((g) => {
    const next = schedule(card, g.key, now, target);
    return { ...g, next, label: next.interval === 0 ? '10 分钟后' : formatInterval(next.interval) };
  });
}

export function formatInterval(days) {
  if (days < 1) { const hours = Math.max(1, Math.round(days * 24)); return `${hours} 小时后`; }
  if (days < 30) return `${Math.round(days)} 天后`;
  if (days < 365) return `${Math.round(days / 30)} 个月后`;
  return `${(days / 365).toFixed(1)} 年后`;
}

export function relativeDue(due, now = Date.now()) {
  const diff = due - now;
  if (diff <= -DAY) return `逾期 ${Math.floor(-diff / DAY)} 天`;
  if (diff <= 0) return '现在到期';
  if (diff < DAY) return `${Math.max(1, Math.round(diff / 3600000))} 小时后`;
  return `${Math.round(diff / DAY)} 天后`;
}

export function retention(card, now = Date.now()) {
  if (!card) return 0;
  const S = Number(card.s) > 0 ? card.s : Math.max(0.5, Number(card.interval) || 0) * 1.4;
  const t = Math.max(0, (now - (card.last || now)) / DAY);
  return clamp(1 / (1 + t / (9 * S)), 0, 1);
}

/**
 * 旧卡迁移：补齐 v3 字段。已有有效 s/d 的卡片**绝不重算** s/d，
 * 只补 relearnStep / lastG / alg，避免升级算法时把用户的记忆强度冲掉。
 */
export function migrateCard(card) {
  if (!card || typeof card !== 'object') return card;
  const hasSD = Number(card.s) > 0 && Number(card.d) >= 1;
  const s = hasSD ? Number(card.s) : Math.max(0.5, Number(card.interval) || 0) * 1.4;
  const d = hasSD
    ? Number(card.d)
    : clamp(1 + (2.8 - clamp(Number(card.ease) || 2.5, 1.3, 2.8)) / 1.5 * 9, 1, 10);
  const step = Number(card.relearnStep);
  const lastG = Number(card.lastG);
  return {
    ...card,
    s: round(s, 2),
    d: round(d, 1),
    alg: ALG_VERSION,
    relearnStep: step === 0 || step === 1 || step === 2 ? step : -1,
    lastG: lastG === 0 || lastG === 1 || lastG === 2 ? lastG : -1
  };
}

export function stateLabel(card) {
  if (!card || card.reps === 0) return { key: 'new', name: '未学', color: '#8a948d' };
  if (card.state === 'mastered') return { key: 'mastered', name: '已掌握', color: '#2c6a52' };
  if (card.state === 'learning' || card.interval < 1) return { key: 'learning', name: '学习中', color: '#b04f49' };
  return { key: 'review', name: '复习中', color: '#356b8c' };
}

/**
 * 记忆树 5 阶段 + 商店物品 + 稀有度徽章的手写漫画风 SVG（v1.7 · 路径 A）。
 *
 * 与 src/data/art/spirits.js 完全同一套结构契约：
 *   - 根：<svg viewBox="…" fill="none" stroke-linecap="round"
 *              stroke-linejoin="round" role="img" aria-label="中文名">
 *   - 五个顶层 <g>，顺序固定：art-outline → art-fill → art-shade → art-ink → art-hi
 *   - art-ink 内 class 只允许 o / o-thick / s / d，且必须同时出现 o 与 o-thick
 *   - 颜色只用 var(--…)；线宽只在 art-ink 的子元素上用 class 表达
 *   - 平涂无渐变；暗部是硬边块 + 3~5 道 45° 排线（class="d"）
 *   - 高光只 1~2 处，全在光源侧（左上）
 *   - art-outline 与 art-ink 共用同一份 d，靠 CSS stroke-width: 8 垫出
 *     (8-3)/2 = 2.5 单位的贴纸白边；浅色 / 深色主题共用
 *
 * 画布：
 *   记忆树 0 0 120 130   → 实际显示 120×130px（1:1）
 *   商店物品 / 徽章 0 0 48 48 → 实际显示 46×46px（1 单位 ≈ 0.958px）
 *
 * 生长连续性：5 阶段共用同一块土丘和同一棵树；种子 → 两片子叶 → 三丛叶
 * → 蓝紫花 4 朵 → 琥珀果 3 枚（右侧枝条被压弯）。造型一路向右歪，不居中。
 *
 * ── 接线方（主理人）需要的 CSS 与 spirits.js 头部完全一致，不重复 ──────
 *   .art-outline { stroke: var(--art-outline); fill: var(--art-outline);
 *                  stroke-width: 8; stroke-linejoin: round; }
 *   .art-ink     { stroke: var(--art-ink); fill: none; }
 *   .art-ink .o { stroke-width: 3 }  .art-ink .o-thick { stroke-width: 4.5 }
 *   .art-ink .s { stroke-width: 2 }  .art-ink .d       { stroke-width: 1.2 }
 *   .art-shade   { fill: var(--art-shade) }   .art-hi { fill: var(--art-hi) }
 * ────────────────────────────────────────────────────────────────────────
 */

/* ============================================================
   记忆树 5 阶段（数组下标 = TREE.stages 下标 0..4）
   ============================================================ */

export const TREE_ART = [
  '<img src="./assets/art/tree/0-seed.webp" alt="记忆树种子" width="120" height="130" loading="lazy" decoding="async" draggable="false">',
  '<img src="./assets/art/tree/1-seedling.webp" alt="记忆树幼苗" width="120" height="130" loading="lazy" decoding="async" draggable="false">',
  '<img src="./assets/art/tree/2-sapling.webp" alt="记忆树小树" width="120" height="130" loading="lazy" decoding="async" draggable="false">',
  '<img src="./assets/art/tree/3-bloom.webp" alt="记忆树开花" width="120" height="130" loading="lazy" decoding="async" draggable="false">',
  '<img src="./assets/art/tree/4-fruit.webp" alt="记忆树结果" width="120" height="130" loading="lazy" decoding="async" draggable="false">'
];

/* ============================================================
   商店物品（48×48 viewBox；显示 46×46px）
   ------------------------------------------------------------
   key 用「类别_原始 id」避免碰撞：VINES / SFX_PACKS / STAR_FX
   三张表里都有 id="default"，直接用原始 id 会互相覆盖。
   SHOP_ART_ALIAS 给出「原始 id → 规范 key」的映射，其中只有
   不冲突的 id 才收录；接线用 shopArtKey(kind, id) 最稳。
   ============================================================ */

const SHOP_ART_SVG = {
  /* ---- 藤蔓皮肤 default：素藤，随主题色 ---- */
  vine_default: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="藤蔓·默认">
    <g class="art-outline">
      <path d="M11.5 43C9 33 21 29 21.5 19 22 12 26 10 28 6L31.5 8C29.5 12 25.5 14 25 19.5 24.5 30 14 34 15.5 43Z"/>
      <path d="M20 31C13 24 5 25 3.5 33 8.5 40 17 39 20 31Z"/>
      <path d="M24.5 21C30 11.5 40 11 45 17.5 40.5 27 30 28 24.5 21Z"/>
    </g>
    <g class="art-fill">
      <path d="M11.5 43C9 33 21 29 21.5 19 22 12 26 10 28 6L31.5 8C29.5 12 25.5 14 25 19.5 24.5 30 14 34 15.5 43Z" fill="var(--accent-2)"/>
      <path d="M20 31C13 24 5 25 3.5 33 8.5 40 17 39 20 31Z" fill="var(--accent)"/>
      <path d="M24.5 21C30 11.5 40 11 45 17.5 40.5 27 30 28 24.5 21Z" fill="var(--accent)"/>
    </g>
    <g class="art-shade">
      <path d="M45 17.5C40.5 27 30 28 24.5 21 31 23 37 21 40.5 16 43 16 45 17.5Z" fill="var(--art-shade)"/>
    </g>
    <g class="art-ink">
      <path class="o" d="M11.5 43C9 33 21 29 21.5 19 22 12 26 10 28 6"/>
      <path class="o-thick" d="M31.5 8C29.5 12 25.5 14 25 19.5 24.5 30 14 34 15.5 43"/>
      <path class="o" d="M20 31C13 24 5 25 3.5 33 8.5 40 17 39 20 31Z"/>
      <path class="o" d="M24.5 21C30 11.5 40 11 45 17.5 40.5 27 30 28 24.5 21Z"/>
      <path class="o-thick" d="M45 17.5C40.5 27 30 28 24.5 21"/>
      <path class="s" d="M6 32C11 30.5 16 30.5 19.5 31"/>
      <path class="s" d="M27 20C33 19.5 38 19.5 42 19"/>
      <path class="d" d="M35 21l3-3M38 20l3-3M12 43l3-3M10 37l3-3"/>
    </g>
    <g class="art-hi">
      <path d="M6 30C8.5 27.5 12 27 15.5 28.5 12 29 9 31 7.5 34.5 6.5 33.5 6 31.5 6 30Z" fill="var(--art-hi)"/>
    </g>
  </svg>`,

  /* ---- 藤蔓皮肤 ocean：海带般的波浪叶 + 气泡 ---- */
  vine_ocean: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="藤蔓·海洋">
    <g class="art-outline">
      <path d="M10 43C12 34 20 32 18 24 16.5 17 22 13 26 8L29 11C25.5 15 20 19 21.5 25 23.5 33 15 37 14 43Z"/>
      <path d="M19.5 29C12 21.5 5 23 4 30 9.5 37.5 17 36 19.5 29Z"/>
      <path d="M25 17C29.5 9.5 38 9.5 41.5 15 37 24 29.5 24.5 25 17Z"/>
      <circle cx="38" cy="30" r="3.2"/>
      <circle cx="34" cy="38" r="2.2"/>
    </g>
    <g class="art-fill">
      <path d="M10 43C12 34 20 32 18 24 16.5 17 22 13 26 8L29 11C25.5 15 20 19 21.5 25 23.5 33 15 37 14 43Z" fill="var(--sky)"/>
      <path d="M19.5 29C12 21.5 5 23 4 30 9.5 37.5 17 36 19.5 29Z" fill="var(--accent-2)"/>
      <path d="M25 17C29.5 9.5 38 9.5 41.5 15 37 24 29.5 24.5 25 17Z" fill="var(--sky)"/>
      <circle cx="38" cy="30" r="3.2" fill="var(--sky-soft)"/>
      <circle cx="34" cy="38" r="2.2" fill="var(--sky-soft)"/>
    </g>
    <g class="art-shade">
      <path d="M41.5 15C37 24 29.5 24.5 25 17 32 18.5 37 16 40 12 41 12.5 41.5 14 41.5 15Z" fill="var(--art-shade)"/>
    </g>
    <g class="art-ink">
      <path class="o" d="M10 43C12 34 20 32 18 24 16.5 17 22 13 26 8"/>
      <path class="o-thick" d="M29 11C25.5 15 20 19 21.5 25 23.5 33 15 37 14 43"/>
      <path class="o" d="M19.5 29C12 21.5 5 23 4 30 9.5 37.5 17 36 19.5 29Z"/>
      <path class="o" d="M25 17C29.5 9.5 38 9.5 41.5 15 37 24 29.5 24.5 25 17Z"/>
      <path class="o-thick" d="M41.5 15C37 24 29.5 24.5 25 17"/>
      <circle class="d" cx="38" cy="30" r="3.2"/>
      <circle class="d" cx="34" cy="38" r="2.2"/>
      <path class="s" d="M7 29C11.5 27 16 27 19 28.5"/>
      <path class="d" d="M31 19l3-3M34 18l3-3M11 42l3-3"/>
    </g>
    <g class="art-hi">
      <path d="M6.5 26C8.5 23 11.5 22 15 23 11.5 24 9 26 7.5 29.5 6.5 28.5 6.2 27 6.5 26Z" fill="var(--art-hi)"/>
    </g>
  </svg>`,

  /* ---- 藤蔓皮肤 galaxy：同一根藤 + 三颗小星 ---- */
  vine_galaxy: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="藤蔓·星河">
    <g class="art-outline">
      <path d="M11.5 43C9 33 21 29 21.5 19 22 12 26 10 28 6L31.5 8C29.5 12 25.5 14 25 19.5 24.5 30 14 34 15.5 43Z"/>
      <path d="M20 31C13 24 5 25 3.5 33 8.5 40 17 39 20 31Z"/>
      <path d="M24.5 21C30 11.5 40 11 45 17.5 40.5 27 30 28 24.5 21Z"/>
      <path d="M36 30l2 4.6 4.6 2-4.6 2-2 4.6-2-4.6-4.6-2 4.6-2z"/>
      <path d="M10 13l1.4 3.5 3.5 1.4-3.5 1.4-1.4 3.5-1.4-3.5-3.5-1.4 3.5-1.4z"/>
      <circle cx="40" cy="10" r="2.2"/>
    </g>
    <g class="art-fill">
      <path d="M11.5 43C9 33 21 29 21.5 19 22 12 26 10 28 6L31.5 8C29.5 12 25.5 14 25 19.5 24.5 30 14 34 15.5 43Z" fill="var(--accent)"/>
      <path d="M20 31C13 24 5 25 3.5 33 8.5 40 17 39 20 31Z" fill="var(--accent-2)"/>
      <path d="M24.5 21C30 11.5 40 11 45 17.5 40.5 27 30 28 24.5 21Z" fill="var(--accent-2)"/>
      <path d="M36 30l2 4.6 4.6 2-4.6 2-2 4.6-2-4.6-4.6-2 4.6-2z" fill="var(--amber)"/>
      <path d="M10 13l1.4 3.5 3.5 1.4-3.5 1.4-1.4 3.5-1.4-3.5-3.5-1.4 3.5-1.4z" fill="var(--amber)"/>
      <circle cx="40" cy="10" r="2.2" fill="var(--sky)"/>
    </g>
    <g class="art-shade">
      <path d="M45 17.5C40.5 27 30 28 24.5 21 31 23 37 21 40.5 16 43 16 45 17.5Z" fill="var(--art-shade)"/>
    </g>
    <g class="art-ink">
      <path class="o" d="M11.5 43C9 33 21 29 21.5 19 22 12 26 10 28 6"/>
      <path class="o-thick" d="M31.5 8C29.5 12 25.5 14 25 19.5 24.5 30 14 34 15.5 43"/>
      <path class="o" d="M20 31C13 24 5 25 3.5 33 8.5 40 17 39 20 31Z"/>
      <path class="o" d="M24.5 21C30 11.5 40 11 45 17.5 40.5 27 30 28 24.5 21Z"/>
      <path class="o-thick" d="M45 17.5C40.5 27 30 28 24.5 21"/>
      <path class="d" d="M36 30l2 4.6 4.6 2-4.6 2-2 4.6-2-4.6-4.6-2 4.6-2z"/>
      <path class="d" d="M10 13l1.4 3.5 3.5 1.4-3.5 1.4-1.4 3.5-1.4-3.5-3.5-1.4 3.5-1.4z"/>
      <circle class="d" cx="40" cy="10" r="2.2"/>
      <path class="s" d="M6 32C11 30.5 16 30.5 19.5 31"/>
      <path class="d" d="M35 21l3-3M38 20l3-3M12 43l3-3"/>
    </g>
    <g class="art-hi">
      <path d="M6 30C8.5 27.5 12 27 15.5 28.5 12 29 9 31 7.5 34.5 6.5 33.5 6 31.5 6 30Z" fill="var(--art-hi)"/>
    </g>
  </svg>`,

  /* ---- 藤蔓皮肤 sakura：同一根藤 + 飘落的花瓣 ---- */
  vine_sakura: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="藤蔓·樱花">
    <g class="art-outline">
      <path d="M11.5 43C9 33 21 29 21.5 19 22 12 26 10 28 6L31.5 8C29.5 12 25.5 14 25 19.5 24.5 30 14 34 15.5 43Z"/>
      <path d="M20 31C13 24 5 25 3.5 33 8.5 40 17 39 20 31Z"/>
      <path d="M24.5 21C30 11.5 40 11 45 17.5 40.5 27 30 28 24.5 21Z"/>
      <path transform="translate(36 32) rotate(18)" d="M0 -5.5C4 -6 6.5 -2 4 2.8 2 6 0 6.5 0 6.5 -1.5 5.5 -3 3 -3.5 0 -4 -3 -3 -5 0 -5.5Z"/>
      <path transform="translate(34 38) rotate(-35)" d="M0 -5.5C4 -6 6.5 -2 4 2.8 2 6 0 6.5 0 6.5 -1.5 5.5 -3 3 -3.5 0 -4 -3 -3 -5 0 -5.5Z"/>
      <path transform="translate(11 13) rotate(40)" d="M0 -5.5C4 -6 6.5 -2 4 2.8 2 6 0 6.5 0 6.5 -1.5 5.5 -3 3 -3.5 0 -4 -3 -3 -5 0 -5.5Z"/>
    </g>
    <g class="art-fill">
      <path d="M11.5 43C9 33 21 29 21.5 19 22 12 26 10 28 6L31.5 8C29.5 12 25.5 14 25 19.5 24.5 30 14 34 15.5 43Z" fill="var(--accent-2)"/>
      <path d="M20 31C13 24 5 25 3.5 33 8.5 40 17 39 20 31Z" fill="var(--accent)"/>
      <path d="M24.5 21C30 11.5 40 11 45 17.5 40.5 27 30 28 24.5 21Z" fill="var(--rose-soft)"/>
      <path transform="translate(36 32) rotate(18)" d="M0 -5.5C4 -6 6.5 -2 4 2.8 2 6 0 6.5 0 6.5 -1.5 5.5 -3 3 -3.5 0 -4 -3 -3 -5 0 -5.5Z" fill="var(--rose)"/>
      <path transform="translate(34 38) rotate(-35)" d="M0 -5.5C4 -6 6.5 -2 4 2.8 2 6 0 6.5 0 6.5 -1.5 5.5 -3 3 -3.5 0 -4 -3 -3 -5 0 -5.5Z" fill="var(--rose)"/>
      <path transform="translate(11 13) rotate(40)" d="M0 -5.5C4 -6 6.5 -2 4 2.8 2 6 0 6.5 0 6.5 -1.5 5.5 -3 3 -3.5 0 -4 -3 -3 -5 0 -5.5Z" fill="var(--rose)"/>
    </g>
    <g class="art-shade">
      <path d="M45 17.5C40.5 27 30 28 24.5 21 31 23 37 21 40.5 16 43 16 45 17.5Z" fill="var(--art-shade)"/>
    </g>
    <g class="art-ink">
      <path class="o" d="M11.5 43C9 33 21 29 21.5 19 22 12 26 10 28 6"/>
      <path class="o-thick" d="M31.5 8C29.5 12 25.5 14 25 19.5 24.5 30 14 34 15.5 43"/>
      <path class="o" d="M20 31C13 24 5 25 3.5 33 8.5 40 17 39 20 31Z"/>
      <path class="o" d="M24.5 21C30 11.5 40 11 45 17.5 40.5 27 30 28 24.5 21Z"/>
      <path class="o-thick" d="M45 17.5C40.5 27 30 28 24.5 21"/>
      <path class="d" d="M0 -5.5C4 -6 6.5 -2 4 2.8 2 6 0 6.5 0 6.5 -1.5 5.5 -3 3 -3.5 0 -4 -3 -3 -5 0 -5.5Z" transform="translate(36 32) rotate(18)"/>
      <path class="d" d="M0 -5.5C4 -6 6.5 -2 4 2.8 2 6 0 6.5 0 6.5 -1.5 5.5 -3 3 -3.5 0 -4 -3 -3 -5 0 -5.5Z" transform="translate(34 38) rotate(-35)"/>
      <path class="d" d="M0 -5.5C4 -6 6.5 -2 4 2.8 2 6 0 6.5 0 6.5 -1.5 5.5 -3 3 -3.5 0 -4 -3 -3 -5 0 -5.5Z" transform="translate(11 13) rotate(40)"/>
      <path class="s" d="M6 32C11 30.5 16 30.5 19.5 31"/>
      <path class="d" d="M35 21l3-3M38 20l3-3M12 43l3-3"/>
    </g>
    <g class="art-hi">
      <path d="M6 30C8.5 27.5 12 27 15.5 28.5 12 29 9 31 7.5 34.5 6.5 33.5 6 31.5 6 30Z" fill="var(--art-hi)"/>
    </g>
  </svg>`,

  /* ---- 道具 fifty：四宫格选项，划掉两个错误项 ---- */
  tool_fifty: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="道具·五五开">
    <g class="art-outline">
      <path d="M7 8.5C7 6.6 8 6 10 6H38C40 6 41 6.6 41 8.5V39.5C41 41.4 40 42 38 42H10C8 42 7 41.4 7 39.5Z"/>
    </g>
    <g class="art-fill">
      <path d="M7 8.5C7 6.6 8 6 10 6H38C40 6 41 6.6 41 8.5V39.5C41 41.4 40 42 38 42H10C8 42 7 41.4 7 39.5Z" fill="var(--art-hi)"/>
      <path d="M10.5 9.5C10.5 8.7 11 8.5 12 8.5H22C23 8.5 23.5 9 23.5 10V20C23.5 21 23 21.5 22 21.5H12C11 21.5 10.5 21 10.5 20Z" fill="var(--accent-2)"/>
      <path d="M24.5 26.5C24.5 25.7 25 25.5 26 25.5H36C37 25.5 37.5 26 37.5 27V37C37.5 38 37 38.5 36 38.5H26C25 38.5 24.5 38 24.5 37Z" fill="var(--accent-2)"/>
    </g>
    <g class="art-shade">
      <path d="M23.5 10C23.5 9 23 8.5 22 8.5H12C11 8.5 10.5 8.7 10.5 9.5V19 15C14 15 19 16 23.5 19Z" fill="var(--art-shade)"/>
    </g>
    <g class="art-ink">
      <path class="o" d="M7 8.5C7 6.6 8 6 10 6H38C40 6 41 6.6 41 8.5V39.5C41 41.4 40 42 38 42H10C8 42 7 41.4 7 39.5Z"/>
      <path class="o-thick" d="M41 26V39.5C41 41.4 40 42 38 42H10C8 42 7 41.4 7 39.5V26"/>
      <path class="s" d="M24 10V21M24 25V38"/>
      <path class="s" d="M8 23.5H40"/>
      <path class="d" d="M27.5 9.5l8 11M35.5 9.5l-8 11"/>
      <path class="d" d="M11.5 27.5l8 11M19.5 27.5l-8 11"/>
      <path class="d" d="M27 41l4-4M32 41l4-4"/>
    </g>
    <g class="art-hi">
      <path d="M12 10.5H19C16 11 13.5 12.5 12 15Z" fill="var(--art-hi)"/>
    </g>
  </svg>`,

  /* ---- 道具 initial：卡片 + 首字母格 + 铅笔 ---- */
  tool_initial: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="道具·首字母提示">
    <g class="art-outline">
      <path d="M6 11C6 8.8 7 8 9 8H35C37 8 38 8.8 38 11V37C38 39.2 37 40 35 40H9C7 40 6 39.2 6 37Z"/>
      <path d="M10 12.5C10 11.7 10.5 11.5 11.5 11.5H17C18 11.5 18.5 12 18.5 13V19C18.5 20 18 20.5 17 20.5H11.5C10.5 20.5 10 20 10 19Z"/>
      <path d="M35.5 39.5L42.5 32.5 44.5 34.5 37.5 41.5 34 42.5Z"/>
    </g>
    <g class="art-fill">
      <path d="M6 11C6 8.8 7 8 9 8H35C37 8 38 8.8 38 11V37C38 39.2 37 40 35 40H9C7 40 6 39.2 6 37Z" fill="var(--art-hi)"/>
      <path d="M10 12.5C10 11.7 10.5 11.5 11.5 11.5H17C18 11.5 18.5 12 18.5 13V19C18.5 20 18 20.5 17 20.5H11.5C10.5 20.5 10 20 10 19Z" fill="var(--amber)"/>
      <path d="M35.5 39.5L42.5 32.5 44.5 34.5 37.5 41.5 34 42.5Z" fill="var(--accent-2)"/>
    </g>
    <g class="art-shade">
      <path d="M37.5 41.5L34 42.5 35.5 39.5 42.5 32.5 44.5 34.5 41 38 40 37 36 41Z" fill="var(--art-shade)"/>
    </g>
    <g class="art-ink">
      <path class="o" d="M6 11C6 8.8 7 8 9 8H35C37 8 38 8.8 38 11V37C38 39.2 37 40 35 40H9C7 40 6 39.2 6 37Z"/>
      <path class="o-thick" d="M38 25V37C38 39.2 37 40 35 40H9C7 40 6 39.2 6 37V25"/>
      <path class="o" d="M10 12.5C10 11.7 10.5 11.5 11.5 11.5H17C18 11.5 18.5 12 18.5 13V19C18.5 20 18 20.5 17 20.5H11.5C10.5 20.5 10 20 10 19Z"/>
      <path class="o" d="M35.5 39.5L42.5 32.5 44.5 34.5 37.5 41.5 34 42.5Z"/>
      <path class="o-thick" d="M44.5 34.5L37.5 41.5 34 42.5"/>
      <path class="s" d="M11 27H30M11 32.5H25"/>
      <path class="s" d="M41 36l3 3"/>
      <path class="d" d="M29 41l3-3M32 41l3-3"/>
    </g>
    <g class="art-hi">
      <path d="M11.5 13H16C13.5 13.5 12 15 11.5 17Z" fill="var(--art-hi)"/>
    </g>
  </svg>`,

  /* ---- 道具 reroll：骰子 + 回旋箭头 ---- */
  tool_reroll: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="道具·重掷">
    <g class="art-outline">
      <path d="M13 12C13 10.3 14 9.5 16 9.5H32C34 9.5 35 10.3 35 12V34C35 35.7 34 36.5 32 36.5H16C14 36.5 13 35.7 13 34Z"/>
      <path d="M8 20C8 12.5 15 6.5 24 6.5 31.5 6.5 37.5 11 39 17.5"/>
      <path d="M39 17.5L35.5 14 38.5 11.5 41.5 16Z"/>
    </g>
    <g class="art-fill">
      <path d="M13 12C13 10.3 14 9.5 16 9.5H32C34 9.5 35 10.3 35 12V34C35 35.7 34 36.5 32 36.5H16C14 36.5 13 35.7 13 34Z" fill="var(--sky)"/>
      <path d="M39 17.5L35.5 14 38.5 11.5 41.5 16Z" fill="var(--amber)"/>
      <circle cx="20" cy="16" r="2.4" fill="var(--art-hi)"/>
      <circle cx="28" cy="23" r="2.4" fill="var(--art-hi)"/>
      <circle cx="20" cy="31" r="2.4" fill="var(--art-hi)"/>
    </g>
    <g class="art-shade">
      <path d="M35 23V34C35 35.7 34 36.5 32 36.5H16C14 36.5 13 35.7 13 34V29 31C19 32 27 30 32 26 34 24.5 35 23.5 35 23Z" fill="var(--art-shade)"/>
    </g>
    <g class="art-ink">
      <path class="o" d="M13 12C13 10.3 14 9.5 16 9.5H32C34 9.5 35 10.3 35 12V34C35 35.7 34 36.5 32 36.5H16C14 36.5 13 35.7 13 34Z"/>
      <path class="o-thick" d="M35 22V34C35 35.7 34 36.5 32 36.5H16C14 36.5 13 35.7 13 34V22"/>
      <path class="o" d="M8 20C8 12.5 15 6.5 24 6.5 31.5 6.5 37.5 11 39 17.5"/>
      <path class="o-thick" d="M39 17.5L35.5 14"/>
      <path class="o" d="M39 17.5L38.5 11.5 41.5 16Z"/>
      <circle class="d" cx="20" cy="16" r="2.4"/>
      <circle class="d" cx="28" cy="23" r="2.4"/>
      <circle class="d" cx="20" cy="31" r="2.4"/>
      <path class="d" d="M30 33l3-3M33 33l3-3"/>
    </g>
    <g class="art-hi">
      <path d="M16 12H25C21 12.5 18 14 16 17Z" fill="var(--art-hi)"/>
    </g>
  </svg>`,

  /* ---- 星星特效 default：一颗实星 + 两点小闪 ---- */
  fx_default: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="星星特效·默认">
    <g class="art-outline">
      <path d="M24 5L29.2 18.2 43.5 19 32.4 28 36.2 42 24 34.2 11.8 42 15.6 28 4.5 19 18.8 18.2Z"/>
      <path d="M40 34l1.2 3 3 1.2-3 1.2-1.2 3-1.2-3-3-1.2 3-1.2z"/>
      <circle cx="8" cy="39" r="1.8"/>
    </g>
    <g class="art-fill">
      <path d="M24 5L29.2 18.2 43.5 19 32.4 28 36.2 42 24 34.2 11.8 42 15.6 28 4.5 19 18.8 18.2Z" fill="var(--amber)"/>
      <path d="M40 34l1.2 3 3 1.2-3 1.2-1.2 3-1.2-3-3-1.2 3-1.2z" fill="var(--sky)"/>
      <circle cx="8" cy="39" r="1.8" fill="var(--rose)"/>
    </g>
    <g class="art-shade">
      <path d="M43.5 19L32.4 28 36.2 42 24 34.2 20 36.4 28 31 30 24 36 20.5 39 19Z" fill="var(--art-shade)"/>
    </g>
    <g class="art-ink">
      <path class="o" d="M24 5L29.2 18.2 43.5 19 32.4 28 36.2 42"/>
      <path class="o-thick" d="M36.2 42L24 34.2 11.8 42 15.6 28 4.5 19 18.8 18.2Z"/>
      <path class="d" d="M40 34l1.2 3 3 1.2-3 1.2-1.2 3-1.2-3-3-1.2 3-1.2z"/>
      <circle class="d" cx="8" cy="39" r="1.8"/>
      <path class="d" d="M32 30l3-3M35 32l3-3M38 34l3-3"/>
      <path class="s" d="M24 12l2 6M17 21l6 1"/>
    </g>
    <g class="art-hi">
      <path d="M24 7.5L27.5 17 22 16Z" fill="var(--art-hi)"/>
    </g>
  </svg>`,

  /* ---- 星星特效 gold：实星 + 四道放射短线 ---- */
  fx_gold: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="星星特效·金色">
    <g class="art-outline">
      <path d="M24 8L28.6 19.4 41 20 31 27.6 34.4 39.5 24 33 13.6 39.5 17 27.6 7 20 19.4 19.4Z"/>
    </g>
    <g class="art-fill">
      <path d="M24 8L28.6 19.4 41 20 31 27.6 34.4 39.5 24 33 13.6 39.5 17 27.6 7 20 19.4 19.4Z" fill="var(--amber)"/>
    </g>
    <g class="art-shade">
      <path d="M41 20L31 27.6 34.4 39.5 24 33 20 35.2 27 30.5 29 24 34 20.5 37 20Z" fill="var(--art-shade)"/>
    </g>
    <g class="art-ink">
      <path class="o" d="M24 8L28.6 19.4 41 20 31 27.6"/>
      <path class="o-thick" d="M31 27.6L34.4 39.5 24 33 13.6 39.5 17 27.6 7 20 19.4 19.4Z"/>
      <path class="s" d="M24 2v3.5M24 42v3.5M3 24h3.5M41.5 24H45"/>
      <path class="d" d="M9 8l2.5 2.5M39 8l-2.5 2.5M9 40l2.5-2.5M39 40l-2.5-2.5"/>
      <path class="d" d="M31 29l3-3M33 33l3-3"/>
    </g>
    <g class="art-hi">
      <path d="M24 10.5L27 19 21.5 18Z" fill="var(--art-hi)"/>
    </g>
  </svg>`,

  /* ---- 星星特效 rainbow：星 + 蓝 / 玫红双尾迹 ---- */
  fx_rainbow: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="星星特效·彩虹">
    <g class="art-outline">
      <path d="M5 40C10 31 17 27 25 27"/>
      <path d="M4 33C9 25 16 21 24 21"/>
      <path d="M28 7L32.2 17.2 43 18 34.4 25 37.4 36 28 29.8 18.6 36 21.6 25 13 18 23.8 17.2Z"/>
    </g>
    <g class="art-fill">
      <path d="M5 40C10 31 17 27 25 27L25 33C17 33 11 36 8 41Z" fill="var(--sky)"/>
      <path d="M4 33C9 25 16 21 24 21L24 27C17 27 11 30 8 35Z" fill="var(--rose)"/>
      <path d="M28 7L32.2 17.2 43 18 34.4 25 37.4 36 28 29.8 18.6 36 21.6 25 13 18 23.8 17.2Z" fill="var(--amber)"/>
    </g>
    <g class="art-shade">
      <path d="M43 18L34.4 25 37.4 36 28 29.8 24.5 31.8 31 27.5 33 21 38 17Z" fill="var(--art-shade)"/>
    </g>
    <g class="art-ink">
      <path class="o" d="M5 40C10 31 17 27 25 27"/>
      <path class="o" d="M4 33C9 25 16 21 24 21"/>
      <path class="o-thick" d="M8 41C11 36 17 33 25 33"/>
      <path class="o" d="M28 7L32.2 17.2 43 18 34.4 25 37.4 36"/>
      <path class="o-thick" d="M37.4 36L28 29.8 18.6 36 21.6 25 13 18 23.8 17.2Z"/>
      <path class="d" d="M34 26l3-3M36 30l3-3"/>
      <path class="s" d="M12 36l2-3M10 29l2-3"/>
    </g>
    <g class="art-hi">
      <path d="M28 9.5L30.8 16.5 25.5 16Z" fill="var(--art-hi)"/>
    </g>
  </svg>`,

  /* ---- 音效 default：音符 + 两道声波 ---- */
  sfx_default: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="音效·默认">
    <g class="art-outline">
      <path d="M14.5 36C10.9 36 8 33.2 8 29.8 8 26.4 11.4 23.8 15.8 23.8 20.2 23.8 23.5 26.4 23.5 29.8 23.5 33.2 20.4 36 16.9 36Z"/>
      <path d="M20 29L20 9.5 23 9.5 23 27.5Z"/>
      <path d="M23 9.5C29 11.5 33.5 15.5 32.5 22 30 18 27 15.5 23 15Z"/>
    </g>
    <g class="art-fill">
      <path d="M14.5 36C10.9 36 8 33.2 8 29.8 8 26.4 11.4 23.8 15.8 23.8 20.2 23.8 23.5 26.4 23.5 29.8 23.5 33.2 20.4 36 16.9 36Z" fill="var(--accent-2)"/>
      <path d="M20 29L20 9.5 23 9.5 23 27.5Z" fill="var(--accent-2)"/>
      <path d="M23 9.5C29 11.5 33.5 15.5 32.5 22 30 18 27 15.5 23 15Z" fill="var(--accent)"/>
    </g>
    <g class="art-shade">
      <path d="M32.5 22C30 18 27 15.5 23 15 28 16 31 18.5 32.5 22Z" fill="var(--art-shade)"/>
    </g>
    <g class="art-ink">
      <path class="o" d="M14.5 36C10.9 36 8 33.2 8 29.8 8 26.4 11.4 23.8 15.8 23.8 20.2 23.8 23.5 26.4 23.5 29.8 23.5 33.2 20.4 36 16.9 36Z"/>
      <path class="o-thick" d="M23.5 29.8C23.5 33.2 20.4 36 16.9 36 13 36 10 33.9 8.8 31"/>
      <path class="o" d="M20 29L20 9.5 23 9.5"/>
      <path class="o-thick" d="M23 9.5C29 11.5 33.5 15.5 32.5 22"/>
      <path class="o" d="M23 9.5C29 11.5 33.5 15.5 32.5 22 30 18 27 15.5 23 15Z"/>
      <path class="s" d="M30 27C34 29 36 32 35.5 36"/>
      <path class="s" d="M35 24C39 26 41 29 41 33"/>
      <path class="d" d="M27 31l3-3M30 33l3-3"/>
    </g>
    <g class="art-hi">
      <path d="M10.5 27C11.5 25.5 13.5 25 15.5 25.5 13 26 11.5 27.5 10.5 30Z" fill="var(--art-hi)"/>
    </g>
  </svg>`,

  /* ---- 音效 piano：三白键两黑键 ---- */
  sfx_piano: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="音效·钢琴">
    <g class="art-outline">
      <path d="M6 14C6 11.8 7 11 9 11H39C41 11 42 11.8 42 14V34C42 36.2 41 37 39 37H9C7 37 6 36.2 6 34Z"/>
      <path d="M16 11V23.5H20.5V11"/>
      <path d="M27.5 11V23.5H32V11"/>
    </g>
    <g class="art-fill">
      <path d="M6 14C6 11.8 7 11 9 11H39C41 11 42 11.8 42 14V34C42 36.2 41 37 39 37H9C7 37 6 36.2 6 34Z" fill="var(--art-hi)"/>
      <path d="M16 11V23.5H20.5V11Z" fill="var(--ink-2)"/>
      <path d="M27.5 11V23.5H32V11Z" fill="var(--ink-2)"/>
      <path d="M7 27C7 25.5 8 25 9.5 25H38.5C40 25 41 25.5 41 27V34C41 36.2 40 37 38 37H9C7 37 6 36.2 6 34Z" fill="var(--accent-2)"/>
    </g>
    <g class="art-shade">
      <path d="M41 27V34C41 36.2 40 37 38 37H9C7 37 6 36.2 6 34V31C11 33 20 33 27 31 34 29 38 28 41 27Z" fill="var(--art-shade)"/>
    </g>
    <g class="art-ink">
      <path class="o" d="M6 14C6 11.8 7 11 9 11H39C41 11 42 11.8 42 14V34C42 36.2 41 37 39 37H9C7 37 6 36.2 6 34Z"/>
      <path class="o-thick" d="M42 25V34C42 36.2 41 37 39 37H9C7 37 6 36.2 6 34V25"/>
      <path class="o" d="M16 11V23.5H20.5V11"/>
      <path class="o" d="M27.5 11V23.5H32V11"/>
      <path class="s" d="M6 25H42"/>
      <path class="s" d="M12 25V37M23 25V37M35 25V37"/>
      <path class="d" d="M9 34l3-3M12 34l3-3M36 34l3-3"/>
    </g>
    <g class="art-hi">
      <path d="M10 13.5H15C12 14 10 15.5 10 18Z" fill="var(--art-hi)"/>
    </g>
  </svg>`,

  /* ---- 音效 xylophone：五根长短不一的琴条 + 琴槌 ---- */
  sfx_xylophone: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="音效·木琴">
    <g class="art-outline">
      <path d="M5 24C5 22.6 5.8 22 7 22H10C11.2 22 12 22.6 12 24V38C12 39.4 11.2 40 10 40H7C5.8 40 5 39.4 5 38Z"/>
      <path d="M13 20C13 18.6 13.8 18 15 18H18C19.2 18 20 18.6 20 20V38C20 39.4 19.2 40 18 40H15C13.8 40 13 39.4 13 38Z"/>
      <path d="M21 24C21 22.6 21.8 22 23 22H26C27.2 22 28 22.6 28 24V38C28 39.4 27.2 40 26 40H23C21.8 40 21 39.4 21 38Z"/>
      <path d="M29 17C29 15.6 29.8 15 31 15H34C35.2 15 36 15.6 36 17V38C36 39.4 35.2 40 34 40H31C29.8 40 29 39.4 29 38Z"/>
      <path d="M37 22C37 20.6 37.8 20 39 20H42C43.2 20 44 20.6 44 22V38C44 39.4 43.2 40 42 40H39C37.8 40 37 39.4 37 38Z"/>
      <path d="M33 10L43 5"/>
      <circle cx="32" cy="10.5" r="3.2"/>
    </g>
    <g class="art-fill">
      <path d="M5 24C5 22.6 5.8 22 7 22H10C11.2 22 12 22.6 12 24V38C12 39.4 11.2 40 10 40H7C5.8 40 5 39.4 5 38Z" fill="var(--rose)"/>
      <path d="M13 20C13 18.6 13.8 18 15 18H18C19.2 18 20 18.6 20 20V38C20 39.4 19.2 40 18 40H15C13.8 40 13 39.4 13 38Z" fill="var(--amber)"/>
      <path d="M21 24C21 22.6 21.8 22 23 22H26C27.2 22 28 22.6 28 24V38C28 39.4 27.2 40 26 40H23C21.8 40 21 39.4 21 38Z" fill="var(--accent-2)"/>
      <path d="M29 17C29 15.6 29.8 15 31 15H34C35.2 15 36 15.6 36 17V38C36 39.4 35.2 40 34 40H31C29.8 40 29 39.4 29 38Z" fill="var(--sky)"/>
      <path d="M37 22C37 20.6 37.8 20 39 20H42C43.2 20 44 20.6 44 22V38C44 39.4 43.2 40 42 40H39C37.8 40 37 39.4 37 38Z" fill="var(--accent)"/>
      <path d="M33 10L43 5" fill="none"/>
      <circle cx="32" cy="10.5" r="3.2" fill="var(--ink-2)"/>
    </g>
    <g class="art-shade">
      <path d="M12 35C12 37.4 11.2 38 10 38H30C28.8 38 28 37.4 28 35 25 36.5 17 36.5 12 35Z" fill="var(--art-shade)"/>
    </g>
    <g class="art-ink">
      <path class="o" d="M5 24C5 22.6 5.8 22 7 22H10C11.2 22 12 22.6 12 24V38C12 39.4 11.2 40 10 40H7C5.8 40 5 39.4 5 38Z"/>
      <path class="o" d="M13 20C13 18.6 13.8 18 15 18H18C19.2 18 20 18.6 20 20V38C20 39.4 19.2 40 18 40H15C13.8 40 13 39.4 13 38Z"/>
      <path class="o" d="M21 24C21 22.6 21.8 22 23 22H26C27.2 22 28 22.6 28 24V38C28 39.4 27.2 40 26 40H23C21.8 40 21 39.4 21 38Z"/>
      <path class="o" d="M29 17C29 15.6 29.8 15 31 15H34C35.2 15 36 15.6 36 17V38C36 39.4 35.2 40 34 40H31C29.8 40 29 39.4 29 38Z"/>
      <path class="o" d="M37 22C37 20.6 37.8 20 39 20H42C43.2 20 44 20.6 44 22V38C44 39.4 43.2 40 42 40H39C37.8 40 37 39.4 37 38Z"/>
      <path class="o-thick" d="M44 34V38C44 39.4 43.2 40 42 40H7C5.8 40 5 39.4 5 38V34"/>
      <path class="o" d="M33 10L43 5"/>
      <circle class="o" cx="32" cy="10.5" r="3.2"/>
      <path class="d" d="M8 34l2.5-2.5M16 34l2.5-2.5M24 34l2.5-2.5M32 34l2.5-2.5"/>
    </g>
    <g class="art-hi">
      <path d="M7 24H9.5V30C8.5 29 7.5 27.5 7 26Z" fill="var(--art-hi)"/>
    </g>
  </svg>`,

  /* ---- 音效 cute：气泡里一颗心 ---- */
  sfx_cute: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="音效·萌声">
    <g class="art-outline">
      <path d="M24 7C34.5 7 42 13.5 42 22 42 30 34.5 36 25 36L21.5 42 19.5 35.5C11 34 6 28.5 6 21.5 6 13.5 14 7 24 7Z"/>
      <path d="M24 18C26 14.5 30 16 29.5 19.5 29 22.5 25.5 24.5 24 26 22.5 24.5 19 22.5 18.5 19.5 18 16 22 14.5 24 18Z"/>
      <circle cx="41" cy="8" r="2"/>
      <circle cx="8" cy="40" r="1.6"/>
    </g>
    <g class="art-fill">
      <path d="M24 7C34.5 7 42 13.5 42 22 42 30 34.5 36 25 36L21.5 42 19.5 35.5C11 34 6 28.5 6 21.5 6 13.5 14 7 24 7Z" fill="var(--rose)"/>
      <path d="M24 18C26 14.5 30 16 29.5 19.5 29 22.5 25.5 24.5 24 26 22.5 24.5 19 22.5 18.5 19.5 18 16 22 14.5 24 18Z" fill="var(--art-hi)"/>
      <circle cx="41" cy="8" r="2" fill="var(--amber)"/>
      <circle cx="8" cy="40" r="1.6" fill="var(--amber)"/>
    </g>
    <g class="art-shade">
      <path d="M42 22C42 30 34.5 36 25 36L22.5 40.5 26 35C34 34 39 28 39 21 39 15 35 10.5 29 8 36 9.5 42 15 42 22Z" fill="var(--art-shade)"/>
    </g>
    <g class="art-ink">
      <path class="o" d="M24 7C34.5 7 42 13.5 42 22 42 30 34.5 36 25 36L21.5 42 19.5 35.5C11 34 6 28.5 6 21.5 6 13.5 14 7 24 7Z"/>
      <path class="o-thick" d="M42 18C42 26 35 35 25 36L21.5 42 19.5 35.5"/>
      <path class="o" d="M24 18C26 14.5 30 16 29.5 19.5 29 22.5 25.5 24.5 24 26 22.5 24.5 19 22.5 18.5 19.5 18 16 22 14.5 24 18Z"/>
      <circle class="d" cx="41" cy="8" r="2"/>
      <circle class="d" cx="8" cy="40" r="1.6"/>
      <path class="d" d="M32 31l3-3M35 32l3-3"/>
      <path class="s" d="M12 14C15 11 19 10 22 10"/>
    </g>
    <g class="art-hi">
      <path d="M13 14C16 10.5 20 9 24 9 19 10 15.5 12.5 13.5 17 12.8 16 12.8 15 13 14Z" fill="var(--art-hi)"/>
    </g>
  </svg>`,

  /* ---- 星级徽章：实心 ---- */
  star_on: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="星级·实心">
    <g class="art-outline">
      <path d="M24 6L28.4 18.9 41.6 18.8 31.1 27.3 35.2 40.4 24 32.5 13.4 39.6 16.9 27.3 8.2 20.2 19.6 18.9Z"/>
    </g>
    <g class="art-fill">
      <path d="M24 6L28.4 18.9 41.6 18.8 31.1 27.3 35.2 40.4 24 32.5 13.4 39.6 16.9 27.3 8.2 20.2 19.6 18.9Z" fill="var(--amber)"/>
    </g>
    <g class="art-shade">
      <path d="M41.6 18.8L31.1 27.3 35.2 40.4 24 32.5 20 35 28 29 30 22 36 18.9Z" fill="var(--art-shade)"/>
    </g>
    <g class="art-ink">
      <path class="o" d="M24 6L28.4 18.9 41.6 18.8 31.1 27.3"/>
      <path class="o-thick" d="M31.1 27.3L35.2 40.4 24 32.5 13.4 39.6 16.9 27.3 8.2 20.2 19.6 18.9Z"/>
      <path class="d" d="M31 29l3-3M33.5 32l3-3M36 35l3-3"/>
    </g>
    <g class="art-hi">
      <path d="M24 9L27 18 21 17.5Z" fill="var(--art-hi)"/>
    </g>
  </svg>`,

  /* ---- 星级徽章：空心 ---- */
  star_off: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="星级·空心">
    <g class="art-outline">
      <path d="M24 6L28.4 18.9 41.6 18.8 31.1 27.3 35.2 40.4 24 32.5 13.4 39.6 16.9 27.3 8.2 20.2 19.6 18.9Z"/>
    </g>
    <g class="art-fill">
      <path d="M24 6L28.4 18.9 41.6 18.8 31.1 27.3 35.2 40.4 24 32.5 13.4 39.6 16.9 27.3 8.2 20.2 19.6 18.9Z" fill="var(--art-hi)"/>
    </g>
    <g class="art-shade">
      <path d="M41.6 18.8L31.1 27.3 35.2 40.4 24 32.5 20 35 28 29 30 22 36 18.9Z" fill="var(--art-shade)"/>
    </g>
    <g class="art-ink">
      <path class="o" d="M24 6L28.4 18.9 41.6 18.8 31.1 27.3"/>
      <path class="o-thick" d="M31.1 27.3L35.2 40.4 24 32.5 13.4 39.6 16.9 27.3 8.2 20.2 19.6 18.9Z"/>
      <path class="d" d="M31 29l3-3M33.5 32l3-3M36 35l3-3"/>
    </g>
    <g class="art-hi">
      <path d="M24 9L27 18 21 17.5Z" fill="var(--art-hi)"/>
    </g>
  </svg>`,

  /* ---- 星币 ---- */
  coin: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="星币">
    <g class="art-outline">
      <path d="M24 5C34 4.5 42 12 42 23.5 42 35 34 42.5 24 42 14 42.5 6 35 6 24 6 13 14 5.5 24 5Z"/>
    </g>
    <g class="art-fill">
      <path d="M24 5C34 4.5 42 12 42 23.5 42 35 34 42.5 24 42 14 42.5 6 35 6 24 6 13 14 5.5 24 5Z" fill="var(--amber)"/>
      <path d="M24 13l2.6 6.2 6.8.4-5.2 4.3 1.8 6.6L24 27l-6 3.5 1.8-6.6-5.2-4.3 6.8-.4Z" fill="var(--art-hi)"/>
    </g>
    <g class="art-shade">
      <path d="M42 23.5C42 35 34 42.5 24 42 17 42 11.5 38.5 8.5 33 14 37 20 38 26.5 35.5 33 33 37 27 38 20 39 17 40.8 14.3 42 12Z" fill="var(--art-shade)"/>
    </g>
    <g class="art-ink">
      <path class="o" d="M24 5C34 4.5 42 12 42 23.5 42 35 34 42.5 24 42"/>
      <path class="o-thick" d="M24 42C14 42.5 6 35 6 24 6 13 14 5.5 24 5"/>
      <path class="s" d="M24 13l2.6 6.2 6.8.4-5.2 4.3 1.8 6.6L24 27l-6 3.5 1.8-6.6-5.2-4.3 6.8-.4Z"/>
      <path class="d" d="M33 29l3-3M36 25l3-3M37 20l3-3"/>
    </g>
    <g class="art-hi">
      <path d="M12 15C14.5 10.5 19 8 24 8 19 9.5 15 12 13 17 12 16.5 11.8 15.8 12 15Z" fill="var(--art-hi)"/>
    </g>
  </svg>`
};

/**
 * 原始 id → 规范 key。只有不冲突的 id 才收录：
 * VINES / SFX_PACKS / STAR_FX 三个表都有 id="default"，VINES 与 SPIRITS
 * 都有 id="galaxy"，这类 id 必须用 shopArtKey(kind, id) 显式指定类别。
 */
export const SHOP_ART_ALIAS = {
  ocean: 'vine_ocean',
  sakura: 'vine_sakura',
  piano: 'sfx_piano',
  xylophone: 'sfx_xylophone',
  cute: 'sfx_cute',
  gold: 'fx_gold',
  rainbow: 'fx_rainbow',
  fifty: 'tool_fifty',
  initial: 'tool_initial',
  reroll: 'tool_reroll',
  star_on: 'star_on',
  star_off: 'star_off',
  coin: 'coin'
};

/** 类别 + 原始 id → SHOP_ART 的 key。kind 取 vine / sfx / fx / tool。 */
export function shopArtKey(kind, id) {
  return `${kind}_${id}`;
}

/* ============================================================
   稀有度徽章（common / rare / epic）
   ------------------------------------------------------------
   形状两两不同，不只靠颜色：圆章 / 菱章 / 八角星章。
   ============================================================ */

export const BADGE_ART = {
  /* 普通：圆章 + 1 点 */
  common: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="稀有度·普通">
    <g class="art-outline">
      <path d="M24 6C33 6 41 12.5 41 23.5 41 34 33 41 24 41 15 41 7 34 7 23.5 7 12.5 15 6 24 6Z"/>
    </g>
    <g class="art-fill">
      <path d="M24 6C33 6 41 12.5 41 23.5 41 34 33 41 24 41 15 41 7 34 7 23.5 7 12.5 15 6 24 6Z" fill="var(--muted)"/>
      <circle cx="24" cy="24" r="4.2" fill="var(--art-hi)"/>
    </g>
    <g class="art-shade">
      <path d="M41 23.5C41 34 33 41 24 41 18 41 13 38.5 10 34 16 37 23 36.5 29 33.5 35 31 39 25.5 40 19 40.5 16 41 13 41 10Z" fill="var(--art-shade)"/>
    </g>
    <g class="art-ink">
      <path class="o" d="M24 6C33 6 41 12.5 41 23.5 41 34 33 41 24 41"/>
      <path class="o-thick" d="M24 41C15 41 7 34 7 23.5 7 12.5 15 6 24 6"/>
      <circle class="d" cx="24" cy="24" r="4.2"/>
      <path class="d" d="M32 32l3-3M35 29l3-3"/>
    </g>
    <g class="art-hi">
      <path d="M14 15C16.5 11 20.5 9 24 9 20 10 16.5 12.5 14.5 17 13.8 16.3 13.8 15.6 14 15Z" fill="var(--art-hi)"/>
    </g>
  </svg>`,

  /* 稀有：菱形章 + 2 点 */
  rare: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="稀有度·稀有">
    <g class="art-outline">
      <path d="M24 5L42 22 24 42 6 22Z"/>
    </g>
    <g class="art-fill">
      <path d="M24 5L42 22 24 42 6 22Z" fill="var(--sky)"/>
      <circle cx="18" cy="22" r="3.2" fill="var(--art-hi)"/>
      <circle cx="30" cy="22" r="3.2" fill="var(--art-hi)"/>
    </g>
    <g class="art-shade">
      <path d="M42 22L24 42 6 22 12 22 24 35 36 22Z" fill="var(--art-shade)"/>
    </g>
    <g class="art-ink">
      <path class="o" d="M24 5L42 22 24 42"/>
      <path class="o-thick" d="M24 42L6 22 24 5"/>
      <circle class="d" cx="18" cy="22" r="3.2"/>
      <circle class="d" cx="30" cy="22" r="3.2"/>
      <path class="d" d="M32 31l3-3M35 28l3-3"/>
    </g>
    <g class="art-hi">
      <path d="M24 8L33 17 24 17Z" fill="var(--art-hi)"/>
    </g>
  </svg>`,

  /* 史诗：八角星章 + 3 点 */
  epic: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="稀有度·史诗">
    <g class="art-outline">
      <path d="M24 4L28.5 14.5 39 9 37 20 45 24 37 28 39 39 28.5 33.5 24 44 19.5 33.5 9 39 11 28 3 24 11 20 9 9 19.5 14.5Z"/>
    </g>
    <g class="art-fill">
      <path d="M24 4L28.5 14.5 39 9 37 20 45 24 37 28 39 39 28.5 33.5 24 44 19.5 33.5 9 39 11 28 3 24 11 20 9 9 19.5 14.5Z" fill="var(--amber)"/>
      <circle cx="16.5" cy="23" r="2.7" fill="var(--art-hi)"/>
      <circle cx="24" cy="23" r="2.7" fill="var(--art-hi)"/>
      <circle cx="31.5" cy="23" r="2.7" fill="var(--art-hi)"/>
    </g>
    <g class="art-shade">
      <path d="M45 24L37 28 39 39 28.5 33.5 24 44 21 41 27 35 31 28 39 24 40 18 43 20Z" fill="var(--art-shade)"/>
    </g>
    <g class="art-ink">
      <path class="o" d="M24 4L28.5 14.5 39 9 37 20 45 24 37 28"/>
      <path class="o-thick" d="M37 28L39 39 28.5 33.5 24 44 19.5 33.5 9 39 11 28 3 24 11 20 9 9 19.5 14.5Z"/>
      <circle class="d" cx="16.5" cy="23" r="2.7"/>
      <circle class="d" cx="24" cy="23" r="2.7"/>
      <circle class="d" cx="31.5" cy="23" r="2.7"/>
      <path class="d" d="M33 31l3-3M36 28l3-3"/>
    </g>
    <g class="art-hi">
      <path d="M24 7L27.5 14 21 14Z" fill="var(--art-hi)"/>
    </g>
  </svg>`
};

/** src/data/art.js 里 import 的名字；同时保留 BADGE_ART 给直接调用方。 */
export const RARITY_BADGE = BADGE_ART;

/* ============================================================
   v1.7：商店图标改用 AI 生图位图（已去白底、裁边、烘焙白描边）。
   未列出的 key（音效包、空心星）仍是上面的手写 SVG，逐批替换。
   位图路径与 assets/art/shop/<key>.webp 一一对应。
   ============================================================ */
/* ============================================================
   Gemini Edition · 商店新版矢量标本图标（轨迹色卡 / 新星芒 / 新音色）
   ============================================================ */
function trailSwatchSVG(label, color, glow) {
  return `<svg viewBox="0 0 64 48" fill="none" role="img" aria-label="${label}">
    <path d="M6 12C18 4 30 14 42 8C50 4 56 8 60 12" stroke="var(--line-strong)" stroke-width="0.9" stroke-dasharray="2 3"/>
    <path d="M4 38C18 32 32 44 48 36C54 33 58 34 62 36" stroke="var(--line-strong)" stroke-width="0.9"/>
    <path d="M10 38C18 36 22 22 32 22C42 22 46 10 54 10" stroke="${glow}" stroke-width="11" stroke-linecap="round"/>
    <path d="M10 38C18 36 22 22 32 22C42 22 46 10 54 10" stroke="${color}" stroke-width="3.6" stroke-linecap="round"/>
    <path d="M10 38C18 36 22 22 32 22C42 22 46 10 54 10" stroke="#fff" stroke-opacity="0.7" stroke-width="1.2" stroke-dasharray="3 6" stroke-linecap="round"/>
    <circle cx="10" cy="38" r="4" fill="var(--surface)" stroke="${color}" stroke-width="2.2"/>
    <circle cx="32" cy="22" r="4.8" fill="${color}" stroke="var(--surface)" stroke-width="2"/>
    <circle cx="54" cy="10" r="3.6" fill="var(--surface)" stroke="${color}" stroke-width="2"/>
  </svg>`;
}

const SHOP_ART_IMG = {
  tool_fifty: '<img src="./assets/art/shop/tool-fifty.webp" alt="五五开" width="46" height="46" loading="lazy" decoding="async" draggable="false">',
  tool_initial: '<img src="./assets/art/shop/tool-initial.webp" alt="首字母提示" width="46" height="46" loading="lazy" decoding="async" draggable="false">',
  tool_reroll: '<img src="./assets/art/shop/tool-reroll.webp" alt="临场换题" width="46" height="46" loading="lazy" decoding="async" draggable="false">',
  /* 轨迹皮肤统一用瑞士地形轨预览标本（直接看到上地图后的真实光轨颜色） */
  vine_default: trailSwatchSVG('翡翠山径', 'var(--accent)', 'var(--accent-soft)'),
  vine_ocean: trailSwatchSVG('冰川峡湾', '#2A8CB5', 'rgba(42,140,181,0.22)'),
  vine_galaxy: trailSwatchSVG('紫微星轨', '#8264DC', 'rgba(130,100,220,0.24)'),
  vine_amber_gold: trailSwatchSVG('鎏金御道', '#D49022', 'rgba(212,144,34,0.24)'),
  vine_sakura: trailSwatchSVG('绯樱花径', '#D8637E', 'rgba(216,99,126,0.22)'),
  vine_mint_neon: trailSwatchSVG('极光青碧', '#10B981', 'rgba(16,185,129,0.24)'),
  vine_obsidian_ink: trailSwatchSVG('瑞士墨线', 'var(--ink)', 'var(--line-strong)'),
  vine_sunset_coral: trailSwatchSVG('日落熔金', '#DF643E', 'rgba(223,100,62,0.24)'),
  /* 星星特效（经典 3 款 + 新增 3 款） */
  fx_default: '<img src="./assets/art/shop/fx-default.webp" alt="经典实星" width="46" height="46" loading="lazy" decoding="async" draggable="false">',
  fx_gold: '<img src="./assets/art/shop/fx-gold.webp" alt="鎏金耀斑" width="46" height="46" loading="lazy" decoding="async" draggable="false">',
  fx_rainbow: '<img src="./assets/art/shop/fx-rainbow.webp" alt="棱镜虹光" width="46" height="46" loading="lazy" decoding="async" draggable="false">',
  fx_aurora: `<svg viewBox="0 0 48 48" fill="none" role="img" aria-label="极光脉冲">
    <circle cx="24" cy="24" r="18" stroke="#10B981" stroke-opacity="0.35" stroke-width="2" stroke-dasharray="4 4"/>
    <circle cx="24" cy="24" r="12" fill="#10B981" fill-opacity="0.16"/>
    <path d="M24 8l3.5 9.5L37 21l-9.5 3.5L24 34l-3.5-9.5L11 21l9.5-3.5z" fill="#10B981" stroke="#38BDF8" stroke-width="1.6" stroke-linejoin="round"/>
    <circle cx="37" cy="11" r="2.2" fill="#38BDF8"/>
  </svg>`,
  fx_sakura_fx: `<svg viewBox="0 0 48 48" fill="none" role="img" aria-label="落樱星芒">
    <circle cx="24" cy="24" r="17" fill="#D8637E" fill-opacity="0.12"/>
    <path d="M24 7l3.6 9.2L37 19.5l-7.2 6.2 2 9.8L24 30.5l-7.8 5 2-9.8-7.2-6.2 9.4-3.3z" fill="#E87A94" stroke="#C04A68" stroke-width="1.6" stroke-linejoin="round"/>
    <ellipse cx="11" cy="12" rx="3.4" ry="1.8" transform="rotate(-30 11 12)" fill="#F3A6B8"/>
    <ellipse cx="38" cy="36" rx="3.2" ry="1.7" transform="rotate(28 38 36)" fill="#F3A6B8"/>
  </svg>`,
  fx_supernova: `<svg viewBox="0 0 48 48" fill="none" role="img" aria-label="超新星环">
    <ellipse cx="24" cy="24" rx="19" ry="7.5" transform="rotate(-24 24 24)" stroke="#D49022" stroke-width="1.8" stroke-dasharray="3 2"/>
    <circle cx="24" cy="24" r="11" fill="#F2C35B" fill-opacity="0.22"/>
    <path d="M24 6l3.8 11.2L39 21l-11.2 3.8L24 36l-3.8-11.2L9 21l11.2-3.8z" fill="#E5A22E" stroke="#9D630D" stroke-width="1.5" stroke-linejoin="round"/>
    <circle cx="24" cy="21" r="2.6" fill="#FFF7DF"/>
  </svg>`,
  /* 新增 3 款音效包矢量图标 */
  sfx_kalimba: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="拇指琴">
    <rect x="9" y="8" width="30" height="32" rx="7" fill="var(--amber-soft)" stroke="var(--amber)" stroke-width="2"/>
    <circle cx="24" cy="29" r="5" fill="var(--surface)" stroke="var(--amber)" stroke-width="1.8"/>
    <path d="M16 11v12M20 11v15M24 11v17M28 11v15M32 11v12" stroke="var(--ink)" stroke-width="2.1"/>
  </svg>`,
  sfx_chime: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="京都风铃">
    <path d="M24 6v5" stroke="var(--muted)" stroke-width="1.8"/>
    <path d="M14 23a10 10 0 1 1 20 0c0 3-1 5-2 6H16c-1-1-2-3-2-6z" fill="var(--sky-soft)" stroke="var(--sky)" stroke-width="2"/>
    <path d="M24 29v12" stroke="var(--sky)" stroke-width="1.8"/>
    <rect x="20.5" y="34" width="7" height="9" rx="1.5" fill="var(--rose-soft)" stroke="var(--rose)" stroke-width="1.6"/>
  </svg>`,
  sfx_arcade: `<svg viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="复古街机">
    <rect x="7" y="13" width="34" height="22" rx="6" fill="var(--accent-soft)" stroke="var(--accent)" stroke-width="2"/>
    <path d="M14 24h8M18 20v8" stroke="var(--ink)" stroke-width="2.4"/>
    <circle cx="31" cy="21" r="2.2" fill="var(--rose)"/>
    <circle cx="35" cy="26" r="2.2" fill="var(--amber)"/>
  </svg>`,
  coin: '<img src="./assets/art/shop/coin.webp" alt="星币" width="46" height="46" loading="lazy" decoding="async" draggable="false">',
  star_on: '<img src="./assets/art/shop/star-on.webp" alt="实心星" width="46" height="46" loading="lazy" decoding="async" draggable="false">'
};

export const SHOP_ART = { ...SHOP_ART_SVG, ...SHOP_ART_IMG };

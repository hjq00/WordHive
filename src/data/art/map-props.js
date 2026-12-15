/**
 * 闯关探险地图 · 手绘风矢量生态地景与制图徽章
 *
 * 颜色全部走 `--map-*` 生态变量（定义在 assets/challenge.css），
 * 自动适配浅/深 × 绿/蓝/灰 6 套主题与三生态（grass / snow / lava），零外部图片依赖。
 */

/** 古地图八向星芒罗盘水印 */
export const COMPASS_ROSE_SVG = `<svg viewBox="0 0 96 96" fill="none" aria-hidden="true">
  <circle cx="48" cy="48" r="40" stroke="currentColor" stroke-width="0.9" stroke-dasharray="2 3"/>
  <circle cx="48" cy="48" r="32" stroke="currentColor" stroke-width="0.8"/>
  <circle cx="48" cy="48" r="4.2" stroke="currentColor" stroke-width="1"/>
  <path d="M48 4L53 43L48 48L43 43Z" fill="currentColor" opacity="0.55"/>
  <path d="M48 92L43 53L48 48L53 53Z" stroke="currentColor" stroke-width="0.9"/>
  <path d="M92 48L53 53L48 48L53 43Z" fill="currentColor" opacity="0.35"/>
  <path d="M4 48L43 43L48 48L43 53Z" stroke="currentColor" stroke-width="0.9"/>
  <path d="M77 19L53 46L48 48L50 43Z" fill="currentColor" opacity="0.22"/>
  <path d="M19 77L43 50L48 48L46 53Z" fill="currentColor" opacity="0.22"/>
  <path d="M19 19L46 43L48 48L43 46Z" fill="currentColor" opacity="0.22"/>
  <path d="M77 77L50 53L48 48L53 50Z" fill="currentColor" opacity="0.22"/>
  <text x="48" y="13" text-anchor="middle" font-size="7" font-weight="700" fill="currentColor" opacity="0.7">N</text>
</svg>`;

/** 三大生态手绘矢量地景插画（每生态 4 幅，88×72 画布） */
export const BIOME_PROPS = {
  grass: [
    /* 1. 松林坡地 */
    `<svg viewBox="0 0 88 72" fill="none" aria-hidden="true">
      <ellipse cx="44" cy="61" rx="34" ry="7" fill="var(--map-hill-a)"/>
      <path d="M14 59C22 49 36 47 48 52C58 56 68 54 75 59Z" fill="var(--map-hill-b)"/>
      <g>
        <path d="M29 56V46" stroke="var(--map-trunk)" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M29 22L19 41H39Z" fill="var(--map-tree-a)"/>
        <path d="M29 30L17 48H41Z" fill="var(--map-tree-b)"/>
        <path d="M29 22L29 48H41L29 30Z" fill="var(--map-shade)" opacity="0.28"/>
      </g>
      <g>
        <path d="M51 55V44" stroke="var(--map-trunk)" stroke-width="3" stroke-linecap="round"/>
        <path d="M51 14L38 36H64Z" fill="var(--map-tree-a)"/>
        <path d="M51 24L36 46H66Z" fill="var(--map-tree-b)"/>
        <path d="M51 14V46H66L51 24Z" fill="var(--map-shade)" opacity="0.25"/>
      </g>
      <g>
        <path d="M67 57V50" stroke="var(--map-trunk)" stroke-width="2" stroke-linecap="round"/>
        <path d="M67 34L60 51H74Z" fill="var(--map-tree-a)"/>
      </g>
      <circle cx="22" cy="18" r="2" fill="var(--map-glow)" opacity="0.8"/>
      <circle cx="72" cy="24" r="1.5" fill="var(--map-glow)" opacity="0.65"/>
    </svg>`,

    /* 2. 探险营地帐篷 + 暖灯 */
    `<svg viewBox="0 0 88 72" fill="none" aria-hidden="true">
      <ellipse cx="44" cy="60" rx="33" ry="7" fill="var(--map-hill-a)"/>
      <path d="M22 57L38 28L56 57Z" fill="var(--map-struct-a)" stroke="var(--map-ink)" stroke-width="1.4" stroke-linejoin="round"/>
      <path d="M38 28L56 57H65L46 28Z" fill="var(--map-struct-b)" stroke="var(--map-ink)" stroke-width="1.4" stroke-linejoin="round"/>
      <path d="M38 28L33 57H43Z" fill="var(--map-shade)" opacity="0.55"/>
      <path d="M38 22V28" stroke="var(--map-ink)" stroke-width="1.4" stroke-linecap="round"/>
      <path d="M38 22L46 24.5L38 27Z" fill="var(--map-accent)"/>
      <circle cx="67" cy="53" r="6" fill="var(--map-glow)" opacity="0.26"/>
      <path d="M67 47C69.5 50 70.5 52.5 69.5 55C68.5 56.5 65.5 56.5 64.5 55C63.5 52.5 64.5 50 67 47Z" fill="var(--map-glow)"/>
      <path d="M62 57L72 55M63 55L71 57" stroke="var(--map-trunk)" stroke-width="1.6" stroke-linecap="round"/>
      <circle cx="19" cy="52" r="5" fill="var(--map-tree-b)"/>
      <circle cx="24" cy="54" r="4" fill="var(--map-tree-a)"/>
    </svg>`,

    /* 3. 山丘磨坊风车 + 飞鸟 */
    `<svg viewBox="0 0 88 72" fill="none" aria-hidden="true">
      <ellipse cx="46" cy="61" rx="32" ry="6.5" fill="var(--map-hill-a)"/>
      <path d="M36 59L41 29H53L58 59Z" fill="var(--map-struct-a)" stroke="var(--map-ink)" stroke-width="1.4" stroke-linejoin="round"/>
      <path d="M39 29C39 23 43 20 47 20C51 20 55 23 55 29Z" fill="var(--map-accent)" stroke="var(--map-ink)" stroke-width="1.3"/>
      <rect x="44.5" y="47" width="5" height="12" rx="2.5" fill="var(--map-trunk)"/>
      <g stroke="var(--map-ink)" stroke-width="1.3" stroke-linecap="round">
        <path d="M47 28L31 16M47 28L63 40M47 28L59 12M47 28L35 44"/>
      </g>
      <path d="M33 17.5L37 14L43 23L39 25Z" fill="var(--map-struct-b)" opacity="0.85"/>
      <path d="M61 38.5L57 42L51 33L55 31Z" fill="var(--map-struct-b)" opacity="0.85"/>
      <circle cx="47" cy="28" r="2.6" fill="var(--map-glow)" stroke="var(--map-ink)" stroke-width="1.2"/>
      <path d="M16 24C18 22 20 22 22 24C24 22 26 22 28 24" stroke="var(--map-ink)" stroke-width="1.2" stroke-linecap="round" opacity="0.5"/>
      <path d="M65 18C66.5 16.5 68 16.5 69.5 18C71 16.5 72.5 16.5 74 18" stroke="var(--map-ink)" stroke-width="1.1" stroke-linecap="round" opacity="0.45"/>
    </svg>`,

    /* 4. 溪畔石拱桥 + 苔石 */
    `<svg viewBox="0 0 88 72" fill="none" aria-hidden="true">
      <ellipse cx="44" cy="60" rx="35" ry="7" fill="var(--map-water)" opacity="0.55"/>
      <path d="M14 52C26 42 62 42 74 52V58H62C60 49 28 49 26 58H14Z" fill="var(--map-struct-a)" stroke="var(--map-ink)" stroke-width="1.4" stroke-linejoin="round"/>
      <path d="M16 49C28 39 60 39 72 49" stroke="var(--map-ink)" stroke-width="1.4" stroke-linecap="round"/>
      <path d="M26 44V49M44 41V46M62 44V49" stroke="var(--map-ink)" stroke-width="1.2" stroke-linecap="round"/>
      <path d="M30 61C38 59 50 59 58 61" stroke="var(--map-water-hi)" stroke-width="1.5" stroke-linecap="round"/>
      <circle cx="20" cy="40" r="6" fill="var(--map-tree-a)"/>
      <circle cx="26" cy="42" r="4.5" fill="var(--map-tree-b)"/>
      <circle cx="69" cy="41" r="5" fill="var(--map-tree-b)"/>
    </svg>`
  ],

  snow: [
    /* 1. 双峰冰川雪山 */
    `<svg viewBox="0 0 88 72" fill="none" aria-hidden="true">
      <ellipse cx="44" cy="61" rx="35" ry="6.5" fill="var(--map-hill-a)"/>
      <path d="M10 59L33 20L54 59Z" fill="var(--map-tree-b)"/>
      <path d="M33 20L54 59H33Z" fill="var(--map-shade)" opacity="0.25"/>
      <path d="M26 32L33 20L40 32L36 30L33 34L30 30Z" fill="var(--map-struct-a)"/>
      <path d="M34 59L57 14L79 59Z" fill="var(--map-tree-a)"/>
      <path d="M57 14L79 59H57Z" fill="var(--map-shade)" opacity="0.24"/>
      <path d="M49 30L57 14L65 30L60 28L57 33L53 28Z" fill="var(--map-struct-a)"/>
      <path d="M16 42H32M62 36H76" stroke="var(--map-struct-a)" stroke-width="2" stroke-linecap="round" opacity="0.7"/>
    </svg>`,

    /* 2. 覆雪冷杉林 */
    `<svg viewBox="0 0 88 72" fill="none" aria-hidden="true">
      <ellipse cx="44" cy="60" rx="33" ry="7" fill="var(--map-hill-a)"/>
      <g>
        <path d="M30 56V47" stroke="var(--map-trunk)" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M30 20L19 42H41Z" fill="var(--map-tree-b)"/>
        <path d="M30 29L17 49H43Z" fill="var(--map-tree-a)"/>
        <path d="M30 20L25 30L30 28L35 30Z" fill="var(--map-struct-a)"/>
      </g>
      <g>
        <path d="M56 56V45" stroke="var(--map-trunk)" stroke-width="3" stroke-linecap="round"/>
        <path d="M56 14L44 37H68Z" fill="var(--map-tree-b)"/>
        <path d="M56 24L42 47H70Z" fill="var(--map-tree-a)"/>
        <path d="M56 14L50 26L56 23L62 26Z" fill="var(--map-struct-a)"/>
      </g>
      <circle cx="20" cy="18" r="1.8" fill="var(--map-struct-a)"/>
      <circle cx="72" cy="22" r="2" fill="var(--map-struct-a)"/>
      <circle cx="43" cy="14" r="1.4" fill="var(--map-glow)"/>
    </svg>`,

    /* 3. 冰晶圣坛簇 */
    `<svg viewBox="0 0 88 72" fill="none" aria-hidden="true">
      <ellipse cx="44" cy="60" rx="30" ry="6.5" fill="var(--map-hill-a)"/>
      <path d="M36 58L44 16L52 58Z" fill="var(--map-accent)" stroke="var(--map-ink)" stroke-width="1.2" stroke-linejoin="round"/>
      <path d="M44 16L52 58H44Z" fill="var(--map-struct-a)" opacity="0.45"/>
      <path d="M25 57L31 29L39 58Z" fill="var(--map-tree-a)" stroke="var(--map-ink)" stroke-width="1.2" stroke-linejoin="round"/>
      <path d="M50 58L60 27L65 57Z" fill="var(--map-tree-b)" stroke="var(--map-ink)" stroke-width="1.2" stroke-linejoin="round"/>
      <path d="M44 8L45.6 11.4L49 13L45.6 14.6L44 18L42.4 14.6L39 13L42.4 11.4Z" fill="var(--map-glow)"/>
    </svg>`,

    /* 4. 雪原瞭望灯塔 */
    `<svg viewBox="0 0 88 72" fill="none" aria-hidden="true">
      <ellipse cx="44" cy="61" rx="32" ry="6.5" fill="var(--map-hill-a)"/>
      <path d="M44 21L78 13V29Z" fill="var(--map-glow)" opacity="0.22"/>
      <path d="M36 59L39 27H49L52 59Z" fill="var(--map-struct-a)" stroke="var(--map-ink)" stroke-width="1.4" stroke-linejoin="round"/>
      <path d="M38 37H50M37 47H51" stroke="var(--map-accent)" stroke-width="3.5"/>
      <rect x="39" y="18" width="10" height="9" rx="1.5" fill="var(--map-glow)" stroke="var(--map-ink)" stroke-width="1.3"/>
      <path d="M37 18L44 11L51 18Z" fill="var(--map-accent)" stroke="var(--map-ink)" stroke-width="1.3" stroke-linejoin="round"/>
    </svg>`
  ],

  lava: [
    /* 1. 火山锥与琥珀霞光 */
    `<svg viewBox="0 0 88 72" fill="none" aria-hidden="true">
      <ellipse cx="44" cy="61" rx="35" ry="6.5" fill="var(--map-hill-a)"/>
      <path d="M12 59L36 22H52L76 59Z" fill="var(--map-tree-b)" stroke="var(--map-ink)" stroke-width="1.3" stroke-linejoin="round"/>
      <path d="M44 22H52L76 59H52Z" fill="var(--map-shade)" opacity="0.32"/>
      <path d="M37 22C40 25 48 25 51 22" stroke="var(--map-glow)" stroke-width="3" stroke-linecap="round"/>
      <path d="M42 24C44 33 48 35 45 45" stroke="var(--map-glow)" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M41 16C40 12 44 10 46 7" stroke="var(--map-struct-b)" stroke-width="1.8" stroke-linecap="round" opacity="0.55"/>
      <circle cx="52" cy="14" r="2" fill="var(--map-glow)"/>
    </svg>`,

    /* 2. 黑曜石符文双碑 */
    `<svg viewBox="0 0 88 72" fill="none" aria-hidden="true">
      <ellipse cx="44" cy="60" rx="31" ry="6.5" fill="var(--map-hill-a)"/>
      <path d="M25 58L29 22L36 16L41 23L39 58Z" fill="var(--map-tree-b)" stroke="var(--map-ink)" stroke-width="1.3" stroke-linejoin="round"/>
      <path d="M33 28V47" stroke="var(--map-glow)" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M49 58L52 28L58 23L63 29L61 58Z" fill="var(--map-tree-a)" stroke="var(--map-ink)" stroke-width="1.3" stroke-linejoin="round"/>
      <path d="M56 34V48" stroke="var(--map-glow)" stroke-width="1.6" stroke-linecap="round"/>
      <circle cx="45" cy="18" r="1.8" fill="var(--map-glow)"/>
    </svg>`,

    /* 3. 星火青铜烽火台 */
    `<svg viewBox="0 0 88 72" fill="none" aria-hidden="true">
      <ellipse cx="44" cy="60" rx="30" ry="6.5" fill="var(--map-hill-a)"/>
      <circle cx="44" cy="28" r="15" fill="var(--map-glow)" opacity="0.22"/>
      <path d="M35 58L39 40H49L53 58Z" fill="var(--map-struct-b)" stroke="var(--map-ink)" stroke-width="1.4"/>
      <path d="M31 35H57L53 42H35Z" fill="var(--map-tree-a)" stroke="var(--map-ink)" stroke-width="1.4" stroke-linejoin="round"/>
      <path d="M44 15C49 21 51 26 49 32C47.5 34.5 40.5 34.5 39 32C37 26 39 21 44 15Z" fill="var(--map-accent)"/>
      <path d="M44 21C46.5 25 47 28 46 31.5H42C41 28 41.5 25 44 21Z" fill="var(--map-glow)"/>
    </svg>`,

    /* 4. 熔岩尖塔拱门 */
    `<svg viewBox="0 0 88 72" fill="none" aria-hidden="true">
      <ellipse cx="44" cy="60" rx="33" ry="6.5" fill="var(--map-hill-a)"/>
      <path d="M22 59V34L30 22H58L66 34V59H53V42C53 37 35 37 35 42V59Z" fill="var(--map-tree-b)" stroke="var(--map-ink)" stroke-width="1.4" stroke-linejoin="round"/>
      <circle cx="44" cy="48" r="7" fill="var(--map-glow)" opacity="0.32"/>
      <path d="M44 41L46.5 48L44 55L41.5 48Z" fill="var(--map-glow)"/>
      <path d="M30 22L28 14L35 22M58 22L60 14L53 22" fill="var(--map-accent)"/>
    </svg>`
  ]
};

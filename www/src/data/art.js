/**
 * 美术资源汇总入口（v1.7）。
 *
 * 为什么要有这一层：
 *   图形定义在 `art/spirits.js`（12 只精灵）与 `art/tree.js`（记忆树 5 阶段 +
 *   商店物品 + 稀有度徽章）两个文件里，两个人可以并行画、互不冲突。
 *   业务侧只认这一个文件，不直接 import 那两个。
 *
 * 契约（不要破坏）：
 *   - 所有导出都是**可直接塞进 innerHTML 的 SVG 字符串**，不是 DOM、不是路径。
 *     因此 `rewards.js` 的 `art` 字段和视图里的 `${s.art}` / `${item.art}`
 *     一行都不用改。
 *   - 颜色全部走 CSS 变量，由 `assets/challenge.css` 里的 `--art-*` 与主题色提供。
 *   - 找不到对应条目时返回 `''`（空串），调用方按"没有图"处理，不抛异常。
 */

import { SPIRITS } from '../data/rewards.js';
import { SPIRIT_ART } from './art/spirits.js';
import { TREE_ART, SHOP_ART, SHOP_ART_ALIAS, BADGE_ART, shopArtKey } from './art/tree.js';

/** 取精灵图；没有就返回空串 */
export function spiritArt(id) {
  return SPIRIT_ART[id] || '';
}

/** 取记忆树某阶段图；stage 越界时钳到两端，不返回 undefined */
export function treeArtOf(stage) {
  const n = Math.round(Number(stage) || 0);
  const i = Math.min(TREE_ART.length - 1, Math.max(0, n));
  return TREE_ART[i] || '';
}

/**
 * 取商店物品图。
 *
 * `VINES` / `SFX_PACKS` / `STAR_FX` 三张表都有 `id: 'default'`，
 * `VINES` 与 `SPIRITS` 也都有 `id: 'galaxy'` —— 所以不能直接用 `item.id` 查，
 * 必须先按类别拼 key（`vine_default` / `fx_default` / `sfx_default`），
 * 拼不到再退回别名表与裸 id。
 *
 * @param {string} kind vine | tool | fx | sfx | star
 * @param {string} id 数据表里的原始 id
 */
export function shopArtOf(kind, id) {
  if (!id) return '';
  return (
    SHOP_ART[shopArtKey(kind, id)] ||
    SHOP_ART[SHOP_ART_ALIAS[id]] ||
    SHOP_ART[id] ||
    ''
  );
}

/** 取稀有度徽章图（普通 / 稀有 / 史诗），靠形状区分而不只靠颜色 */
export function rarityBadge(rarity) {
  return BADGE_ART[rarity] || '';
}

/**
 * 给 `rewards.js` 的精灵表补上 `art`。
 *
 * 在数据层做一次性合并，而不是在视图里判断，好处是：
 * 视图、扭蛋池、图鉴、出战选择全都只读 `s.art`，任何一处都不用知道图从哪来。
 * 未命中时保留原有 `art`（老数据兜底），不会让已上线内容变成空白。
 */
export function withSpiritArt(list) {
  return (list || []).map((s) => {
    const art = SPIRIT_ART[s.id];
    return art ? { ...s, art } : s;
  });
}

/** 一次性把 12 只精灵接上图，供 `rewards.js` 导出时使用 */
export const SPIRITS_WITH_ART = withSpiritArt(SPIRITS);

export { SPIRIT_ART, TREE_ART, SHOP_ART, BADGE_ART, shopArtKey };

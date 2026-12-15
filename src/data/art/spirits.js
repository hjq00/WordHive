/**
 * 12 只 Q 版精灵的位图资源映射（v1.7 · 生图方案）。
 *
 * 为什么换成位图：
 *   48×48 画布上手写 path，表现力上限只能做出「几何形 + 一张脸」，
 *   做不出真正的 Q 版角色（这是实测结论，两版手绘都被否掉了）。
 *   现在这 12 张由图像模型按统一风格生成，再经「去白底 → 烘焙 2–3px 白描边 →
 *   裁到内容包围盒 → 缩到 192px」处理，同一套画风、彼此剪影不同。
 *   原手绘版本备份在 `.workbuddy/art-svg-backup/`（已 gitignore），需要时能取回。
 *
 * 契约（不要破坏）：
 *   - 每项都是**可直接塞进 innerHTML 的字符串**（这里是一个 <img>），
 *     所以 `rewards.js` 的 `art` 字段和视图里的 `${s.art}` 一行都不用改。
 *   - 白描边已经烘焙进图片本身，因此深色主题下不会糊；
 *     不要再给容器加 drop-shadow 或外描边，会变成双层边。
 *   - 尺寸交给容器（`.cspirit-art` 是 44×44），图片只写 width/height 100%。
 *   - `loading="lazy"` / `decoding="async"`：图鉴一次渲染 12 张，避免首屏阻塞。
 *   - `alt` 用中文名，图挂了也不会出现空破图。
 *
 * 想换成自己的图：改 `art/custom.js`，不用动这个文件。
 */

import { CUSTOM_SPIRIT_ART } from './custom.js';

const IMG = (id, name) => {
  const src = CUSTOM_SPIRIT_ART[id] || `./assets/art/spirits/${id}.webp`;
  return `<img src="${src}" alt="${name}" width="48" height="48" loading="lazy" decoding="async" draggable="false">`;
};

export const SPIRIT_ART = {
  sprout: IMG('sprout', '词芽'),
  dewdrop: IMG('dewdrop', '露珠'),
  pebble: IMG('pebble', '石灵'),
  sparkle: IMG('sparkle', '微光'),
  leaf: IMG('leaf', '叶灵'),
  owl: IMG('owl', '猫头鹰'),
  dragon: IMG('dragon', '拼读龙'),
  fox: IMG('fox', '灵狐'),
  deer: IMG('deer', '鹿鸣'),
  whale: IMG('whale', '鲸歌'),
  phoenix: IMG('phoenix', '火羽'),
  galaxy: IMG('galaxy', '星屑')
};

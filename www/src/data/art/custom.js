/**
 * 自定义精灵图覆盖表（个人使用）。
 *
 * 用途：把默认的原创 Q 版精灵换成你自己的图片。
 * 用法三步：
 *   1) 把图片放进 `assets/art/spirits/`（建议 PNG，透明底最好）；
 *   2) 在下面这张表里加一行：`精灵id: './assets/art/spirits/你的文件名.png'`；
 *   3) 刷新页面（或重装 APK）即生效。
 *
 * 说明：
 *   - 只有写在这张表里的 id 会被覆盖，其余仍用默认图；
 *   - 留空 = 全部使用默认原创精灵；
 *   - 图片按 `object-fit: contain` 装进 44×44 的容器，非方形图不会被拉伸；
 *   - 如果图片是白底不透明（JPG 常见），深色主题下会看到白方块，
 *     需要先去掉白底——这一步可以用工具处理，不要直接塞进来。
 *
 * 精灵 id 清单（12 个）：
 *   sprout 词芽 / dewdrop 露珠 / pebble 石灵 / sparkle 微光 /
 *   leaf 叶灵 / owl 猫头鹰 / dragon 拼读龙 / fox 灵狐 /
 *   deer 鹿鸣 / whale 鲸歌 / phoenix 火凤 / galaxy 星屑
 */
export const CUSTOM_SPIRIT_ART = {
  // 示例（取消注释并改成你的文件名即可）：
  // sprout: './assets/art/spirits/my-sprout.png',
};

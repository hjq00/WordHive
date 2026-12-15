/**
 * 一次性生成 `src/data/pokedex.js`：把 assets/art/pokemon/ 的图鉴数据落成代码。
 *
 * 数据来源：
 *   - `assets/art/pokemon/_manifest.json`（预处理脚本输出的 id 清单）
 *   - 原始数据集里的属性目录（fire / water / grass …），用来给每只标属性
 *
 * 生成规则：
 *   - id   = 文件名（小写连字符），与图片文件同名
 *   - name = id 首字母大写，连字符转空格（Pikachu / Mr Mime）
 *   - type = 属性目录名（重叠的取第一个命中的）
 *   - rarity = 传说名单 → epic；龙/超能/幽灵/钢/冰/妖精/恶 → rare；其余 common
 *   - perk   = 按属性给实际加成，让收集有功能意义（不同属性加不同的东西）
 *   - desc   = 属性 + 加成的一句话，不写长文案
 *
 * 稳定性：同一份输入永远生成同一份输出，不依赖随机（除了权重，也按 id 哈希固定）。
 */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = 'E:/workbuddy工作区/背单词软件';
const ART = path.join(ROOT, 'assets', 'art', 'pokemon');
const SRC = 'E:/workbuddy工作区/2026-12-05-19-28-52/pokemon-images-dataset-by-type';
const OUT = path.join(ROOT, 'src', 'data', 'pokedex.js');

const ids = JSON.parse(fs.readFileSync(path.join(ART, '_manifest.json'), 'utf8'));

/* 中文名对照表：没收录的保留英文名（脚本里不硬编码，方便单独维护） */
const { ZH_NAME } = await import('file:///' + path.join(ROOT, 'src', 'data', 'pokemon-zh.js').replace(/\\/g, '/'));

/* ---- 属性：扫属性目录，建立 id → type ---- */
const TYPE_DIRS = ['fire', 'water', 'grass', 'electric', 'psychic', 'normal', 'bug', 'rock',
  'ground', 'fighting', 'dark', 'dragon', 'ghost', 'steel', 'ice', 'poison', 'fairy', 'flying'];
const TYPE_ZH = {
  fire: '火', water: '水', grass: '草', electric: '电', psychic: '超能', normal: '一般',
  bug: '虫', rock: '岩石', ground: '地面', fighting: '格斗', dark: '恶', dragon: '龙',
  ghost: '幽灵', steel: '钢', ice: '冰', poison: '毒', fairy: '妖精', flying: '飞行'
};
const idType = new Map();
for (const t of TYPE_DIRS) {
  const dir = path.join(SRC, t);
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir)) {
    const id = f.replace(/\.(png|jpe?g|webp)$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (ids.includes(id) && !idType.has(id)) idType.set(id, t);
  }
}

/* ---- 传说名单：给 epic，控制总量在 30 只以内 ---- */
const LEGEND = new Set([
  'articuno', 'zapdos', 'moltres', 'mewtwo', 'mew', 'lugia', 'ho-oh', 'celebi',
  'regirock', 'regice', 'registeel', 'latias', 'latios', 'kyogre', 'groudon', 'rayquaza',
  'jirachi', 'deoxys', 'uxie', 'mesprit', 'azelf', 'dialga', 'palkia', 'heatran',
  'regigigas', 'giratina', 'cresselia', 'phione', 'manaphy', 'darkrai', 'shaymin', 'arceus',
  'victini', 'cobalion', 'terrakion', 'virizion', 'tornadus', 'thundurus', 'reshiram',
  'zekrom', 'landorus', 'kyurem', 'keldeo', 'meloetta', 'genesect', 'xerneas', 'yveltal',
  'zygarde', 'diancie', 'hoopa', 'volcanion', 'solgaleo', 'lunala', 'necrozma', 'magearna',
  'marshadow', 'zeraora', 'meltan', 'melmetal', 'tapu-koko', 'tapu-lele', 'tapu-bulu', 'tapu-fini',
  'cosmog', 'cosmoem', 'type-null', 'silvally', 'minior', 'kommo-o'
]);
const RARE_TYPES = new Set(['dragon', 'psychic', 'ghost', 'steel', 'ice', 'fairy', 'dark']);

/* ---- 属性 → 加成（让不同属性的收集有不同价值） ---- */
const PERK_BY_TYPE = {
  fire: ['firstClearBonus', 1, '每日首通多 +1 ✦'],
  electric: ['starBonus', 1, '拿到 3 星多 +1 ✦'],
  water: ['slowSpeak', 1, '自动发音稍慢，听得清'],
  psychic: ['flipBonus', 1, '翻牌星币 +1'],
  steel: ['toolDiscount', 1, '道具便宜 1 ✦'],
  rock: ['toolDiscount', 1, '道具便宜 1 ✦'],
  dragon: ['starBonus', 1, '拿到 3 星多 +1 ✦'],
  ghost: ['flipBonus', 1, '翻牌星币 +1'],
  ice: ['slowSpeak', 1, '自动发音稍慢，听得清']
};

const cap = (s) => s.replace(/(^|-)([a-z])/g, (_, p, c) => (p ? ' ' : '') + c.toUpperCase());

/* 稳定哈希：同一 id 永远同一个权重，避免每次生成后抽卡概率漂移 */
const hash = (s) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 1000;
};

const rows = [];
for (const id of ids) {
  const type = idType.get(id) || 'normal';
  const rarity = LEGEND.has(id) ? 'epic' : RARE_TYPES.has(type) ? 'rare' : 'common';
  const perkDef = PERK_BY_TYPE[type];
  const perk = perkDef ? { type: perkDef[0], value: perkDef[1] } : { type: 'none', value: 0 };
  const perkDesc = perkDef ? perkDef[2] : '安静地陪着你背词';
  // 权重：同稀有度内按哈希微调，避免每次都抽到同一批
  const base = rarity === 'epic' ? 2 : rarity === 'rare' ? 8 : 26;
  const weight = base + (hash(id) % 5);
  rows.push({ id, name: cap(id), type, typeZh: TYPE_ZH[type] || '一般', rarity, perk, weight, desc: `${TYPE_ZH[type] || '一般'}属性 · ${perkDesc}` });
}

rows.sort((a, b) => a.id.localeCompare(b.id));

const header = `/**
 * 图鉴数据（自动生成，不要手改）。
 *
 * 生成脚本：scripts/gen-pokedex.mjs
 * 数据源：assets/art/pokemon/_manifest.json + 原始数据集的属性目录
 *
 * 结构：每条 id 与 assets/art/pokemon/<id>.webp 一一对应。
 *   type   属性（英文 key），typeZh 属性中文名，用于图鉴筛选
 *   rarity epic / rare / common（传说 → epic；龙/超能/幽灵/钢/冰/妖精/恶 → rare）
 *   perk   按属性给的加成，让收集有功能意义；没有对应加成的属性用 none
 *   desc   一句话说明，不写长文案
 *
 * 想加中文名：在下面的 CUSTOM_NAME 里补 id → 中文名即可，不用改生成脚本。
 */

const IMG = (id, name) =>
  \`<img src="./assets/art/pokemon/\${id}.webp" alt="\${name}" width="48" height="48" loading="lazy" decoding="async" draggable="false">\`;

/** 想显示中文名就往这里加；没加的用英文名 */
const CUSTOM_NAME = {
  // pikachu: '皮卡丘',
};

export const POKEDEX = [
`;

const body = rows.map((r) => {
  const nm = (ZH_NAME[r.id] || cap(r.id)).replace(/'/g, "\\'");
  return `  { id: '${r.id}', name: '${nm}', type: '${r.type}', typeZh: '${r.typeZh}', rarity: '${r.rarity}', perk: { type: '${r.perk.type}', value: ${r.perk.value} }, weight: ${r.weight}, desc: '${r.desc.replace(/'/g, "\\'")}', art: IMG('${r.id}', '${nm}') }`;
}).join(',\n');

const footer = `
];

/** 属性筛选用：按出现顺序排列，图鉴顶部生成筛选条 */
export const POKEDEX_TYPES = ${JSON.stringify(
  [...new Set(rows.map((r) => r.type))].map((t) => ({ key: t, name: TYPE_ZH[t] || t })),
  null, 0
)};

export const POKEDEX_COUNT = ${rows.length};
`;

fs.writeFileSync(OUT, header + body + footer, 'utf8');
console.log(`生成 ${rows.length} 条 → ${OUT}`);
const stat = { epic: 0, rare: 0, common: 0 };
rows.forEach((r) => stat[r.rarity]++);
console.log('稀有度分布:', stat);
console.log('属性分布:', Object.fromEntries([...new Set(rows.map(r => r.type))].map(t => [t, rows.filter(r => r.type === t).length])));
console.log('文件大小:', Math.round(fs.statSync(OUT).size / 1024) + 'KB');

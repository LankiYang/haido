/**
 * 主动物品（R69 从 `GameWorld` 抽离）。
 *
 * - `ACTIVE_ITEM_IDS`：32 件主动物品的 id 集合，只有这些能走 `useItem`；
 * - `cooldownKeyFor`：`itemEffects.cooldowns` 的键（耀光/三相之力共用 `spellblade`）；
 * - `ITEM_COOLDOWN_SECONDS`：`description` 自述了冷却秒数的 5 件；
 * - `useItem`：门禁 + 写冷却。不做任何效果结算。
 *
 * 只读写宿主给的玩家槽与单位，不依赖 `GameWorld`。
 */
import { newItemEffects } from './hero-template.ts';
import type { SimUnit } from '../world.ts';

/**
 * 32 件**主动物品**的 id 集合 —— 只有这些能走 `useItem`。
 *
 * 来源（两处取并集，交集为 0）：客户端 `k1`（5 个）与 `ws`（显式 27 个）。
 * ⚠ **不是** `tags.includes("Active")` 的那 28 个：集合里 8 件不带 `Active` 标签
 * （6698 除外地逐件核对过），带 `Active` 的 4 件不在集合里。
 * 旧报告 `shop.md` §5 记的「30 个 / 25 个显式」是**错的**。
 */
export const ACTIVE_ITEM_IDS: ReadonlySet<string> = new Set([
  // k1 (5)
  '6698', '2522', '443064', '447122', '4016',
  // ws (27)
  '2003', '2031', '2065', '2138', '2139', '2140', '2420', '3050', '3107', '3109',
  '3139', '3140', '3142', '3143', '3152', '3157', '3190', '3193', '3222', '6029',
  '6035', '6630', '6631', '6656', '6664', '6671', '8001',
]);

/**
 * `itemEffects.cooldowns` 的键。
 *
 * 客户端/服务端的规则：`3057`（耀光）与 `3078`（三相之力）共用 **`"spellblade"`** 这一个键
 * （两者都是咒刃被动），其余物品用**自己的 id 字符串**。
 * 实测佐证：`_probe-room.json` 里 Jax 的 `cooldowns` 同时有 `3153` 与 `spellblade` 两个键。
 */
export function cooldownKeyFor(itemId: string): string {
  return itemId === '3057' || itemId === '3078' ? 'spellblade' : itemId;
}

/**
 * 物品主动效果的**冷却秒数** —— 只收 `data/items.json` 的 `description` 里
 * **自述**冷却秒数的那几件，逐件人工核对后写死（不许跑正则抓，中文数字/单位形态多）。
 *
 * 为什么只有 5 件：32 件主动物品里，其余 27 件的 `description` **一个字都没提冷却秒数**
 * （只有「一次性使用」「持续 3 分钟」这类），按铁律**不许编**，一律不写 `cooldowns` 键。
 * 逐件来源见 `README.md` 的缺口清单。
 */
export const ITEM_COOLDOWN_SECONDS: ReadonlyMap<string, number> = new Map([
  // 「主动邪斩：450范围内造成80%攻击力物理伤害，10秒冷却。」
  ['6698', 10],
  // 「…60秒冷却。」
  ['2522', 60],
  // 「主动每60秒重铸一次，每次提高属性预算。」
  ['443064', 60],
  // 「主动召唤随体型放大的黑洞…30秒冷却；层数死亡清零，黑洞最长10秒。」
  // ⚠ 只取「30秒冷却」，不取「黑洞最长10秒」（那是效果持续，不是冷却）
  ['447122', 30],
  // 「主动选择1250码内的一名队友…15秒更换冷却」
  ['4016', 15],
]);

/** `useItem` 需要的宿主视图：玩家槽位与单位查找，时间与 world 其余状态不暴露 */
export interface ItemActiveHost {
  readonly time: number;
  readonly players: ReadonlyMap<number, { unitId: number; items: readonly (string | null | undefined)[] }>;
  unit(id: number): SimUnit | undefined;
}

/**
 * `{type:'useItem', index, x, y, targetId}` —— `index` 是**装备栏下标**（不是物品 id）。
 *
 * 客户端派发前只做一件事：`No.has(itemId)`（非主动物品**根本不发**），所以服务端
 * **必须自己再校验一遍**，否则改一行客户端就能用任意物品。
 *
 * 门禁（逐条，顺序即优先级）：整数 `0..5` → 该格有物品 → id ∈ 32 件主动物品集合 → 施法者存活。
 *
 * 通过后只写 `itemEffects.cooldowns[key]`（**仅当物品 `description` 自述了冷却秒数**），
 * **不做任何效果结算**：包里 `itemEffects` 只有 2 个读点（`cooldowns[q].d` 与 `bladeUntil`），
 * 32 件主动物品的伤害/减速/护盾/时长全部 0 处出现，样本里主动物品的 `cooldowns` 恒 `{}`。
 *
 * ⛔ **无回执通道**：协议里没有 `useItem` 的应答，被拒绝只能**静默**
 * → 「拒绝」与「成功但没有冷却可写」在客户端表现完全一样（README 记了）。
 *
 * 返回值仅供自测：`true` = 通过门禁（具体有没有写冷却键，看 `ITEM_COOLDOWN_SECONDS`）。
 */
export function useItem(host: ItemActiveHost, peerId: number, index: number): boolean {
  const slot = host.players.get(peerId);
  if (!slot) return false;
  if (!Number.isInteger(index) || index < 0 || index > 5) return false;
  const itemId = slot.items[index];
  if (typeof itemId !== 'string' || !itemId) return false;
  if (!ACTIVE_ITEM_IDS.has(itemId)) return false;
  const u = host.unit(slot.unitId);
  if (!u || !u.alive) return false;
  const cd = ITEM_COOLDOWN_SECONDS.get(itemId);
  if (cd === undefined) return true; // 该物品 description 没自述冷却 → **一个字都不写**（缺口）
  const ie = u.itemEffects ?? (u.itemEffects = newItemEffects());
  ie.cooldowns[cooldownKeyFor(itemId)] = host.time + cd;
  return true;
}

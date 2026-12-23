import {tristanaBonusRange} from '../rules/targeting.ts'
import {nativeToMap} from '../spells.ts'
/**
 * 成长与装备属性（R70 从 `GameWorld` 抽离）。
 *
 * - `syncItemStats`：装备栏变了就把物品属性写回单位（唯一落地路径）；
 * - `upgrade` / `rankCap` / `syncSkillPoints`：玩家加点门禁与未花点数不变量；
 * - `setLevelOf`：等级变化时的数值重算（先装备后还原血量比例）；
 * - `slotOfUnit` / `playerCount`：玩家槽位查询。
 *
 * 只读写宿主给的单位与玩家槽，不依赖 `GameWorld`。
 */
import { statsAtLevel, heroStats } from '../heroes.ts';
import { applyAugmentStats } from '../itemstats.ts';
import type { SimUnit } from '../world.ts';
import type { PlayerSlot } from '../world.ts';

/** 数值基准等级（`heroes.json` 的 base 值就是这一级的值） */
export const HERO_START_LEVEL = 3;

export interface ProgressionHost {
  unit(id: number): SimUnit | undefined;
  readonly players: ReadonlyMap<number, PlayerSlot>;
  autoLevelBotSkills(u: SimUnit): void;
}

/**
 * 装备栏变了就 `syncItemStats()` 一次：物品 `stats` 由此作用到单位数值。
 *
 * `applyAugmentStats` 是 `applyItemStats` 的超集（同一实现 + augment 平加通道），
 * 所以这里只调它一次：装备与强化牌**同一个写者**，不会出现「牌加了、买装备又抹掉」。
 */
export function syncItemStats(host: ProgressionHost, slot: PlayerSlot): void {
  const u = host.unit(slot.unitId);
  if (!u || u.kind !== 'hero') return;
  const items = slot.items.slice();
  u.inventoryItems = items;
  applyAugmentStats(u, items);
}

/** 按**不变量**算出「累计未花的技能点」—— 幂等，不做增量记账。 */
export function syncSkillPoints(u: SimUnit): void {
  const lvl = u.level ?? 1;
  const initialR = u._startingUltimate ?? 1;
  const spent = (u.spellRanks ?? [1, 1, 1, initialR]).reduce((a, b) => a + b, 0) - HERO_START_LEVEL - initialR;
  // 匹配模式悠米自带一级 W。自定义模式已经多送一个大招点。
  const freePoint=u.hero?.$hero==='Yuumi'&&initialR===0?1:0
  u.skillPoints = Math.max(0, lvl - HERO_START_LEVEL - spent + freePoint);
}

/**
 * 客户端 `canUpgrade` 的等级上限表，逐字照抄（bundle 锚点 `Pn.canUpgrade`）。
 */
export function rankCap(u: Pick<SimUnit,'level'|'hero'>, index: number): number {
  const lvl = u.level ?? 1;
  if (index === 3) return lvl >= 16 ? 3 : lvl >= 11 ? 2 : lvl >= 6 ? 1 : 0;
  if(index===0&&u.hero?.$hero==='Yuumi')return Math.min(6,Math.ceil(lvl/2))
  return Math.min(5, Math.ceil(lvl / 2));
}

/**
 * 玩家加点。门禁与客户端的 `canUpgrade` 同款（`rankCap` + `skillPoints > 0`），`index` 只有 0..3。
 * 协议上没有回执：客户端发后不管，成败只能靠自己后续的 `skillPoints` / `spellRanks` 变化判定。
 */
export function upgrade(host: ProgressionHost, peerId: number, index: number): boolean {
  const slot = host.players.get(peerId);
  if (!slot) return false;
  const u = host.unit(slot.unitId);
  if (!u || u.kind !== 'hero') return false;
  if (!Number.isInteger(index) || index < 0 || index > 3) return false;
  if (!((u.skillPoints ?? 0) > 0)) return false;
  const ranks = u.spellRanks ?? [1, 1, 1, u._startingUltimate ?? 1];
  if ((ranks[index] ?? 0) >= rankCap(u, index)) return false;
  ranks[index] = (ranks[index] ?? 0) + 1;
  u.spellRanks = ranks;
  syncSkillPoints(u);
  return true;
}

/**
 * 等级变化：只写 `u.level`，战斗数值统一交给 `syncItemStats`。
 * 顺序很关键：先让它按新等级重算出**含装备**的 `maxHp`，再按比例还原当前血量，
 * 否则带装备升级会把装备给的那部分血量悄悄抹掉。
 */
export function setLevelOf(host: ProgressionHost, slot: PlayerSlot, level: number): void {
  const u = host.unit(slot.unitId);
  if (!u) return;
  const h = heroStats(slot.hero);
  const st = statsAtLevel(h, level);
  const ratio = u.maxHp > 0 ? u.hp / u.maxHp : 1;
  u.level = level;
  if(u._ice)u._ice.range=0;
  u.range = st.range + (slot.hero==='Tristana'?nativeToMap()*tristanaBonusRange({level}):0) + (u._trample?.range??0) + (u._stance?.range??0) + (u._nextHit?.range??0) + (u._rockets?.range ?? 0) + (u._staff?.range ?? 0);
  syncItemStats(host, slot);
  u.hp = u.alive ? Math.min(u.maxHp, Math.max(1,u.maxHp*ratio)) : 0;
  slot.level = level;
  // A temporarily disconnected human keeps control of their skill points.
  if (slot.bot && u._bot) host.autoLevelBotSkills(u);
  // 玩家：**技能等级不动**，升级只是让可花点数变多（真服发的是累计未花点数）
  else syncSkillPoints(u);
}

export function slotOfUnit(host: ProgressionHost, unitId: number): PlayerSlot | undefined {
  for (const s of host.players.values()) if (s.unitId === unitId) return s;
  return undefined;
}

export function playerCount(host: Pick<ProgressionHost, 'players'>): number {
  return host.players.size;
}

import { heroStats } from '../heroes.ts';
import { itemById } from '../items.ts';
import { growthFactor } from '../official-stats.ts';
import type { SimUnit } from '../world-types.ts';

// syncItemStats、药水和秒表都在背包变化时替换数组。只在换装时读取装备表。
type Bonuses = { hp: number; mp: number; flatHp: number; orb: boolean; ring: boolean };
type ExportedBase = { hpRegen: number; hpRegenPerLevel?: number; mpRegen: number; mpRegenPerLevel?: number };
const empty: Bonuses = { hp: 0, mp: 0, flatHp: 0, orb: false, ring: false };
const byInventory = new WeakMap<readonly string[], Bonuses>();

function itemBonuses(ids?: readonly string[]): Bonuses {
  if (!ids?.length) return empty;
  const cached = byInventory.get(ids);
  if (cached) return cached;

  const bonus = { ...empty };
  let harmony = false, dissonance = false;
  for (const id of ids) {
    const item = itemById(id);
    if (!item) continue;
    // items.json 的 FlatHPRegenMod 是每秒固定值（2051 每 5 秒 20 点）。
    const flat = item.stats?.FlatHPRegenMod;
    if (typeof flat === 'number' && Number.isFinite(flat)) bonus.flatHp += flat;
    // 百分比只取基础属性栏，避免把说明里的「每额外 25%」等条件重复计入。
    if (typeof item.statText === 'string') {
      for (const [, value, type] of item.statText.matchAll(/(\d+(?:\.\d+)?)%\s*基础(生命|法力)回复/g)) {
        bonus[type === '生命' ? 'hp' : 'mp'] += Number(value) / 100;
      }
    }
    if (item.id === '3112') bonus.orb = true;
    if (item.id === '1056') bonus.ring = true;
    if (item.id === '3012' || item.id === '3107' || item.id === '3222') harmony = true;
    if (item.id === '6620') dissonance = true;
  }
  // 商店「和谐」每额外 25% 基础法力回复提供 25% 基础生命回复，同名被动只生效一次。
  if (harmony && !dissonance) bonus.hp += Math.floor(bonus.mp / .25) * .25;
  byInventory.set(ids, bonus);
  return bonus;
}

// Riot 25.21 多兰之戒「汲取」，只在伤害结算确认命中敌方英雄时刷新。
export function triggerDoranDrain(u: SimUnit, now: number): void {
  if (u.alive && u.inventoryItems?.includes('1056')) u._doranDrainUntil = now + 5;
}

/** 使用世界实际推进的秒数。英雄基础回复与成长均为每 5 秒的量，装备贡献按每秒下发。 */
export function tickRegeneration(u: SimUnit, now: number, step: number): void {
  if (!u.hero || u._fixedRecovery || !(step > 0)) return;
  const bonus = itemBonuses(u.inventoryItems);
  if (u._doranDrainUntil != null && (!u.alive || !bonus.ring || u._doranDrainUntil <= now - step)) {
    delete u._doranDrainUntil;
  }
  if (!u.alive) {
    u.hpRegenPerSecond = u.mpRegenPerSecond = 0;
    return;
  }
  const stats = heroStats(u.hero.$hero);
  const growth = growthFactor(u.level ?? 1);
  // 自定义房可能选用首发表以外的英雄。原始导出中的数值和成长均已折算为每秒。
  const exported = stats.officialBase as ExportedBase | undefined;
  const hp = stats.hpRegen != null
    ? (stats.hpRegen + (stats.hpRegenGrowth ?? 0) * growth) / 5
    : (exported?.hpRegen ?? 0) + (exported?.hpRegenPerLevel ?? 0) * growth;
  const maxMp = u.maxMp ?? 0;
  const hasResource = !u.noMana && maxMp > 0;
  const mana = hasResource && !u.classicEnergy;
  const mp = stats.mpRegen != null
    ? (stats.mpRegen + (stats.mpRegenGrowth ?? 0) * growth) / 5
    : (exported?.mpRegen ?? 0) + (exported?.mpRegenPerLevel ?? 0) * growth;
  let itemHp = hp * bonus.hp + bonus.flatHp;
  let itemMp = mana ? mp * bonus.mp : 0;

  // 守护者法球「复原力」每 5 秒回 10 法力，无蓝和能量英雄改为回 15 生命。
  if (bonus.orb) {
    if (mana) itemMp += 10 / 5;
    else itemHp += 15 / 5;
  }
  if (bonus.ring) {
    const boosted = Math.min(step, Math.max(0, (u._doranDrainUntil ?? 0) - (now - step)));
    const drain = 1 + boosted / step;
    if (mana && (u.mp ?? 0) < maxMp) itemMp += drain;
    else itemHp += .45 * drain;
  }
  u.itemRegen = itemHp;
  u.itemManaRegen = itemMp;
  u.hpRegenPerSecond = hp + itemHp;
  u.mpRegenPerSecond = hasResource ? mp + itemMp : 0;
  if (u.hp < u.maxHp && u.hpRegenPerSecond > 0) u.hp = Math.min(u.maxHp, u.hp + u.hpRegenPerSecond * step);
  if ((u.mp ?? 0) < maxMp && u.mpRegenPerSecond > 0) {
    u.mp = Math.min(maxMp, (u.mp ?? 0) + u.mpRegenPerSecond * step);
  }
}

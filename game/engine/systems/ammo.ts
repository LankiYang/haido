/**
 * 弹药与技能冷却（R66 从 `GameWorld` 抽离）。
 *
 * - `tickCooldowns`：`skills[]` 剩余秒数递减（6 槽：QWER + D/F）；
 * - `ammoSpec`：按英雄/槽/等级读官方 `mMaxAmmo` / `mAmmoRechargeTime`；
 * - `consumeAmmo` / `tickHeroAmmo`：存量与充能。
 *
 * 只读写单位字段与传入的 `time`，不依赖世界状态。
 */
import { spellSpec } from '../spells.ts';
import type { SimUnit } from '../world.ts';

export function abilityCooldown(u: SimUnit, slot: number, seconds: number): number {
  const haste = (u.abilityHaste ?? 0) + (u._ice?.haste[slot]??0) + (slot === 3 ? u.augmentUltimateHaste ?? 0 : 0);
  return seconds * (100 / (100 + Math.max(0, haste)));
}

export interface AmmoSpec {
  max: number;
  recharge: number;
}

/**
 * 技能冷却倒计时。字段就是 wire 上的 `skills[]`：**6 个槽**
 * （下标 0–3 = Q/W/E/R，4/5 = 第一个/第二个召唤师技能），值是**剩余秒数**，0 = 可用。
 *
 * 依据：真机上连按两次 R 会发**两次** `cast` —— 客户端不做本地冷却拦截，
 * 冷却完全由服务端记账；实测线上快照 `[0,0,0,63.229,0,34.167]`。
 */
export function tickCooldowns(u: SimUnit, dt: number): void {
  const skills = u.skills;
  if (!skills?.length) return;
  for (let i = 0; i < skills.length; i++) {
    const v = skills[i] ?? 0;
    if (v > 0) skills[i] = Math.max(0, v - dt);
  }
}

/**
 * R23-G：读一个槽位的弹药规格。取不到 / 不适用（无弹药、UI 不显示）时返 `null`。
 *
 * ⚠ **rank 索引是 1 基**：官方 `mMaxAmmo` / `mAmmoRechargeTime` 数组的 **index 0 是「未学」占位**，
 * 与抽取器 `byRankIndexed`（`values.length >= 6 ? values.slice(1,6) : …`）同一口径。
 * 直接写 `arr[rank - 1]` 会读到占位：提莫 R 的 `mAmmoRechargeTime = [0,35,30,25,0,0,0]`
 * ⇒ rank1 充能时间取到 **0** ⇒ 打空 3 个蘑菇后**永久卡死**。`slice(1,6)` 之后 rank1/2/3 = 35/30/25。
 */
export function ammoSpec(heroId: string, slot: number, rank: number): AmmoSpec | null {
  const res = spellSpec(heroId, slot)?.resource;
  if (!res) return null;
  // Karthus Q 数据带 `mAmmoCountHiddenInUI: true` —— 客户端不显示，做了没有可见收益 ⇒ 不做。
  if (res.mAmmoCountHiddenInUI === true) return null;
  const pick = (arr: unknown): number => {
    if (!Array.isArray(arr)) return 0;
    const ranked = arr.length >= 6 ? arr.slice(1, 6) : arr;
    const v = ranked[rank - 1];
    return typeof v === 'number' && Number.isFinite(v) ? v : 0;
  };
  const max = pick(res.mMaxAmmo);
  if (!(max > 0)) return null;
  return { max, recharge: pick(res.mAmmoRechargeTime) };
}

/**
 * R23-G：扣一发弹药，并在**第一次扣减**时把充能计时器支起来。
 *
 * 语义取标准的「存量 / 充能」：**只要不满仓就在充**，每 `recharge` 秒回 1 发。
 * 口径说明：这一条只有字段名（`mAmmoUsed` / `mMaxAmmo` / `mAmmoRechargeTime`）可依，
 * 「满仓时走不走表」在现有材料里**没有实机样本** ⇒ 记 GAP，不按猜测加分支。
 */
export function consumeAmmo(u: SimUnit, slot: number, ammo: AmmoSpec, time: number): void {
  const bag = (u._ammo ??= {});
  const st = bag[slot];
  if (!st) bag[slot] = { count: ammo.max - 1, nextAt: time + abilityCooldown(u, slot, ammo.recharge) };
  else if (st.count > 0) {
    if (st.count === ammo.max) st.nextAt = time + abilityCooldown(u, slot, ammo.recharge);
    st.count -= 1;
  }
}

/** R23-G：弹药充能推进（每 tick）。不满仓才走表。 */
export function tickHeroAmmo(u: SimUnit, time: number): void {
  const bag = u._ammo;
  if (!bag) return;
  const heroId = u.hero?.$hero ?? '';
  for (const k of Object.keys(bag)) {
    const slot = Number(k);
    const st = bag[slot];
    if (!st) continue;
    const rank = Math.max(1, u.spellRanks?.[slot] ?? 1);
    const ammo = ammoSpec(heroId, slot, rank);
    // `recharge > 0` 这道判断防的是「每 tick 回满」：充能时间为 0 时 `nextAt` 恒等于当前时刻，
    // 上面的条件会 tick tick 成立。现有数据取不到 0，但一旦命中就是**静默无限弹药**。
    if (!ammo || !(ammo.recharge > 0) || st.count >= ammo.max || time < st.nextAt) continue;
    st.count = Math.min(ammo.max, st.count + 1);
    if (st.count < ammo.max) st.nextAt = time + abilityCooldown(u, slot, ammo.recharge);
  }
}
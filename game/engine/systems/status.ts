/**
 * 状态系统（R47 从 `GameWorld` 抽离）。
 *
 * 边界：**单位身上的计时型状态** —— 控制剩余秒数、护盾到期、不可选中窗口。
 * 不负责伤害/护盾吸收（在 `systems/combat.ts`），也不负责位移（`systems/movement.ts`）。
 *
 * 抽离动机：控制递减在 `tickHeroCommon` 与 `tickMinion` 里各抄了一遍，语义必须永远一致；
 * 护盾到期与不可选中判据也散在 tick 循环与 `targetable()` 里。集中到这里后，
 * 以后加新的控制/状态只需要改一处。
 *
 * 逐字搬移、零行为变化；`test/r43-movement-parity.check.ts` 的 lane/basic/linear/aoe
 * 场景覆盖了受控/护盾/死亡路径。
 */
import type { SimUnit } from '../world.ts';

/**
 * 控制计时递减。英雄与小兵**必须共用同一套口径**（R7 的教训：小兵曾漏掉 `slow`，
 * 被减速后移速永久打折）。
 *
 * `fearUntil` 是绝对时刻、不递减；`airborneTotal` 是 latched 粘性值，递减到 0 时不清
 * （清了抬升弧会在最后一帧闪烁）。
 */
export function tickControlTimers(u: SimUnit, dt: number): void {
  if (u.asheFrost) u.asheFrost = Math.max(0,u.asheFrost-dt);
  if (u.stun > 0) u.stun = Math.max(0, u.stun - dt);
  if (u.grounded && u.grounded > 0) u.grounded = Math.max(0, u.grounded - dt);
  if (u.root > 0) u.root = Math.max(0, u.root - dt);
  if (u.slow > 0) {
    u.slow = Math.max(0, u.slow - dt);
    if (u._slows) {
      for (const [pct, remaining] of u._slows) {
        if (remaining <= dt + 1e-8) u._slows.delete(pct);
        else u._slows.set(pct, remaining - dt);
      }
      u.slowPercent = Math.max(0, ...u._slows.keys());
      if (!u._slows.size) delete u._slows;
    }
    if (!u.slow) u.slowPercent = 0;
  }
  if (u.charm > 0) u.charm = Math.max(0, u.charm - dt);
  if (u.silence > 0) u.silence = Math.max(0, u.silence - dt);
  if (u.airborne > 0) u.airborne = Math.max(0, u.airborne - dt);
  if(!u.airborne&&u.airborneSourceId!=null)u.airborneSourceId=null;
  if (u.hit > 0) u.hit = Math.max(0, u.hit - dt * 4);
  u._atkCd = Math.max(0, u._atkCd - dt);
}

import type { ShieldPart } from './persistent.ts';

// 护盾按过期时间排列，优先消耗最先到期的部分。
export function updateShields(u: SimUnit, time: number, damage = 0): number {
  const parts = (u.supportState as { shieldParts?: ShieldPart[] } | undefined)?.shieldParts;
  if (!parts?.length) {
    if ((u._shieldUntil ?? Infinity) <= time) {
      u.shield = 0;
      u._shieldUntil = undefined;
    }
    const absorbed = Math.min(u.shield, damage);
    u.shield -= absorbed;
    return absorbed;
  }
  let left = damage;
  while (parts.length) {
    const part = parts[0]!;
    if (part.until > time) {
      const amount = Math.min(part.remaining, left);
      part.remaining -= amount;
      left -= amount;
      if (part.remaining > 0) break;
    }
    parts.shift();
  }
  u.shield = parts.reduce((sum, part) => sum + part.remaining, 0);
  u._shieldUntil = parts[0]?.until;
  return damage - left;
}

export function tickShield(world: { readonly time: number }, u: SimUnit): void {
  if (u._shieldUntil !== undefined && world.time >= u._shieldUntil) updateShields(u, world.time);
}

export function movementLocked(u: SimUnit): boolean {
  return (u.root ?? 0) > 0 || (u.grounded ?? 0) > 0;
}

export function cannotAttack(u: SimUnit, time: number): boolean {
  return !!((u._warpLock??0)>time || u.stun || u.airborne || u.charm || u.forcedMove || u._swallowed || (u.fearUntil ?? 0) > time);
}

/** 不可选中窗口（MasterYi Q / Zed R；客户端 `canHit` 读同名字段）。 */
export function isTargetable(world: { readonly time: number }, u: SimUnit): boolean {
  return (u.classicUntargetableUntil ?? 0) <= world.time && (u.yiUntargetableUntil ?? 0) <= world.time;
}
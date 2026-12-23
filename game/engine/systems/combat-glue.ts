/**
 * 战斗胶水层（R74 从 `GameWorld` 抽离）。
 *
 * 把攻击起手、弹道出膛与推进、伤害登记与帧末结算、击杀记账之间的编排集中到一处。
 * 具体的伤害公式、弹道几何、击杀记账仍在各自的系统模块里；这里只负责**顺序**与**回调接线**。
 *
 * 所有副作用经宿主完成，本模块不直接持有世界。
 */
import {skillAmount,areaAmount} from './skill-damage.ts';
import type { SimProjectile } from './projectiles.ts';
import type { DamageType, SimUnit } from '../world.ts';

/** 技能槽位键，与 `world.ts` 的 `SLOT_STATES` 同值（模块不反向依赖世界） */
const SLOT_STATES = ['q', 'w', 'e', 'r'] as const;

export interface CombatGlueHost {
  readonly units: readonly SimUnit[];
  readonly time: number;
  pushCombatEvent(ev: Record<string, unknown>): void;
  pushHitEvent(src: SimUnit, target: SimUnit, state: string, critical?: boolean): void;
  basicHit(src: SimUnit, target: SimUnit, damage: number, type: DamageType, critical: boolean, shot: SimProjectile): void;
  addSpellHitEffect(src: SimUnit, target: SimUnit, hitName: string | null | undefined): void;
  markSkillHitPersistent(src: SimUnit, target: SimUnit, heroId: string, slot: number): void;
  targetable(t: SimUnit): boolean;
  posFrozen(u: { id: number; x: number; y: number }): { x: number; y: number };
  applyDamage(target: SimUnit, amount: number, type: DamageType, src?: SimUnit, basic?: boolean, critical?: boolean, drain?: number): void;
  fireBasic(src: SimUnit, target: SimUnit, damage: number, type: DamageType, spellName: string, speed: number, effectState: string): void;
}

/** 技能槽位键（`effectState`）→ 槽位下标。与 `world.ts` 的 `SLOT_STATES` 同源 */
export function slotIndexOf(effectState: string | undefined): number {
  if (!effectState) return -1;
  return SLOT_STATES.findIndex((k) => k === effectState);
}

/**
 * 法术弹道**命中**的线性版本（技能直线弹道）。
 * 只有伤害 > 0 才会登记技能命中的持久字段，与重构前一致。
 */
export function onLinearHit(host: CombatGlueHost, src: SimUnit, target: SimUnit, p: {
  damage: number;
  damageType: DamageType;
  critical?: boolean;
  castHero?: string;
  effectState?: string;
  hitEffect?: string | null;
  hitIds?: Set<number>;
  onContact?: SimProjectile['onContact'];
}): void {
  const drain=p.hitIds?.size===1?p.onContact?.firstDrain:undefined;
  host.applyDamage(target, skillAmount(target,src,p.damage,p.damageType,p.effectState,p.castHero), p.damageType, src, false, p.critical, drain);
  host.pushHitEvent(src, target, p.effectState ?? '', p.critical);
  host.addSpellHitEffect(src, target, p.hitEffect);
  if (p.damage > 0) {
    const sl = slotIndexOf(p.effectState);
    if (sl >= 0) host.markSkillHitPersistent(src, target, p.castHero ?? src.hero?.$hero ?? '', sl);
  }
}

/**
 * 追踪弹命中。普攻走 `markHitPersistent`，技能走 `markSkillHitPersistent`。
 * `state` 取弹道自己的 `effectState`（普攻 `attack` / 技能槽位键）。
 */
export function onHomingHit(host: CombatGlueHost, src: SimUnit, target: SimUnit, p: SimProjectile): void {
  if (p.basic) {
    host.basicHit(src, target, p.damage, p.damageType, !!p.critical, p);
    return;
  }
  host.applyDamage(target, p.damage, p.damageType, src);
  host.pushHitEvent(src, target, p.effectState ?? '', p.critical);
  host.addSpellHitEffect(src, target, p.hitEffect);
  const sl = slotIndexOf(p.effectState);
  if (sl >= 0) host.markSkillHitPersistent(src, target, p.castHero ?? src.hero?.$hero ?? '', sl);
}

/**
 * 落点 AoE 命中：半径内敌方英雄与小兵各吃一份伤害，按 `units` 数组序（确定性）。
 * `radius <= 0` 或非 AoE 时直接返回，什么都不结算。
 */
export function impact(host: CombatGlueHost, p: SimProjectile, src: SimUnit, onHit?: (t: SimUnit) => void): void {
  const r = p.hitRadius ?? 0;
  if (!p.aoe || r <= 0) return;
  for (const t of host.units) {
    if (!t.alive || t.team === src.team || !host.targetable(t)) continue;
    if (t.kind !== 'hero' && t.kind !== 'minion' && t.kind !== 'clone') continue;
    if (Math.hypot(t.x - (p.toX ?? p.x), t.y - (p.toY ?? p.y)) > r + t.radius) continue;
    host.applyDamage(t, areaAmount(t,src,p.damage,p.damageType), p.damageType, src);
    onHit?.(t);
    host.pushHitEvent(src, t, p.effectState ?? '');
    host.addSpellHitEffect(src, t, p.hitEffect);
    if (p.damage > 0) {
      const sl = slotIndexOf(p.effectState);
      if (sl >= 0) host.markSkillHitPersistent(src, t, p.castHero ?? src.hero?.$hero ?? '', sl);
    }
  }
}

/** 普攻起手的 `attackStart` 表现事件。客户端唯一的来源，不发则普攻没有起手表现。 */
export function attackStartEvent(host: CombatGlueHost, src: SimUnit, tgt: SimUnit): void {
  host.pushCombatEvent({
    source: { $unit: src.id },
    hero: src.hero?.$hero ?? '',
    state: 'attack',
    phase: 'attackStart',
    target: { $unit: tgt.id },
    x: src.x,
    y: src.y,
  });
}

/** 伤害登记（只登记不结算），帧末 `flushDamage` 统一扣血。 */
export function registerDamage(host: CombatGlueHost, target: SimUnit, amount: number, type: DamageType, src?: SimUnit): void {
  host.applyDamage(target, amount, type, src);
}

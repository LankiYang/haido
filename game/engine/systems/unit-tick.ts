import {tickPain} from '../kits/karthus.ts'
import {nativeToMap} from '../spells.ts'
import {chaseReach} from '../../shared/attack-range.ts'
function reach(u:SimUnit,t:SimUnit){
  return (u.range??0)+u.radius+t.radius+(u.yuumiPReady&&t.kind==='hero'?50*nativeToMap():0)
}
/**
 * 单位逐帧决策（R73 从 `GameWorld` 抽离）。
 *
 * - `tickHeroCommon`：英雄共用流程（控制计时 → 注册表 onPreMove → dash/forcedMove → 注册表 onPostMove → 追击/普攻 → 位移）；
 * - `tickMinion`：小兵（仇恨分层选目标 → 普攻或沿兵线推进）；
 * - `tickTower`：防御塔（攻击间隔、兵线加成）；
 * - `resolveTarget` / `targetable` / `nearestEnemyOf`：目标解析与索敌。
 *
 * 所有副作用（攻击、弹道、位移、注册表）都经宿主回调，本模块不直接持有世界。
 */
import { endAttackAnimation } from './attacks.ts';
import { tickRyzeR } from './abilities.ts';
import { cannotAttack, isTargetable, tickControlTimers } from './status.ts';
import { heroTickHandler, type AbilityHost } from './abilities.ts';
import type { SimUnit } from '../world.ts';

export interface UnitTickHost {
  readonly units: readonly SimUnit[];
  readonly time: number;
  unit(id: number): SimUnit | undefined;
  distFrozen(a: { id: number; x: number; y: number }, b: { id: number; x: number; y: number }): number;
  posFrozen(u: { id: number; x: number; y: number }): { x: number; y: number };
  tickDash(u: SimUnit): boolean;
  tickForcedMove(u: SimUnit): boolean;
  stepMovement(u: SimUnit, dt: number): void;
  tryAttack(u: SimUnit, target: SimUnit): void;
  fireProjectile(src: SimUnit, target: SimUnit, dmg: number, type: string, name: string, speed: number): void;
  nextWaypoint(u: SimUnit): { x: number; y: number } | null;
  abilityHost(): AbilityHost;
  /** 机器人决策入口，只在 `tickBot` 调用 */
  botDecide(u: SimUnit): void;
}

export interface UnitTickConstants {
  readonly towerRange: number;
  readonly towerPeriod: number;
  readonly towerDamage: number;
  readonly towerDamageNoMinions: number;
  readonly minionAggroRange: number;
  readonly minionAggroMargin: number;
}

// A 地板优先选择攻击范围内离点击点最近的敌人。锁定后不随光标漂移切换目标。
export function attackMoveTarget(host: UnitTickHost, u: SimUnit): SimUnit | null {
  const aim = u._attackPath!;
  let best: SimUnit | null = null;
  let score = Infinity;
  for (const t of host.units) {
    if (!t.alive || t.team === u.team || t.teemoStealth || !isTargetable(host, t) || t._invulnerable) continue;
    if (!['hero', 'minion', 'clone', 'monster'].includes(t.kind)) continue;
    if (host.distFrozen(u, t) > reach(u,t)) continue;
    const p = host.posFrozen(t);
    const distance = Math.hypot(p.x - aim.x, p.y - aim.y);
    if (distance < score) {
      score = distance;
      best = t;
    }
  }
  return best;
}

/** 英雄共用流程。玩家与机器人共用，差别只在 `u.target` / `u.dest` 由谁写。 */
export function tickHeroCommon(host: UnitTickHost, u: SimUnit, dt: number): void {
  tickControlTimers(u, dt);
  if(u._pain)tickPain(host.time,u,dt)

  const tickHandler = heroTickHandler(u.hero?.$hero ?? '');
  const tickHost = host.abilityHost();
  if (u._ryzeR) tickRyzeR(tickHost, u);
  tickHandler?.onPreMove?.(tickHost, u);

  if (u._meditation) return;
  if (host.tickDash(u)) return;
  if (host.tickForcedMove(u)) return;
  if (tickHandler?.onPostMove?.(tickHost, u)) return;

  if (u._chapter&&!cannotAttack(u,host.time)) {
    if(!u.root) host.stepMovement(u,dt);
    return;
  }
  if (cannotAttack(u, host.time)) {
    if (u.charm || (u.fearUntil ?? 0) > host.time) host.stepMovement(u, dt);
    return;
  }
  // 普攻索敌和走路都会重写朝向，施法前摇期间保留输入，解锁后再执行。
  if ((u.castUntil ?? 0) > host.time) return;
  // 指令层已经处理手动取消。目标自行移出射程时，先完成本次挥击，再恢复追击或 A 地板索敌。
  if (u.attackWindup && (!u._bot || u._lunge)) {
    const target = host.unit(u.attackWindup.targetId);
    if (target) {
      const pos = host.posFrozen(target);
      u.facing = Math.atan2(pos.x - u.x, pos.y - u.y);
      // 挥击期间保留最后的移动、停止或换目标指令，命中后执行。
      return;
    }
  }
  const hadTarget = !!u.target;
  let target = resolveTarget(host, u);
  if (target && !u._bot && !u._attackPath && (u.order === 'attack' || u.order === 'attackMove')) {
    if (host.distFrozen(u, target) > chaseReach(u, target)) {
      u.target = null;
      target = null;
    }
  }
  if (hadTarget && !target && !u._attackPath && !u._bot) {
    u.dest = null;
    u.order = 'idle';
  }
  if (u._attackPath && (!target || host.distFrozen(u, target) > reach(u,target))) {
    target = attackMoveTarget(host, u);
    u.target = target ? { $unit: target.id } : null;
    if (!target) {
      u.order = 'attackMove';
      u.dest = { ...u._attackPath };
    }
  } else if (!target && u.order === 'attack') {
    u.order = 'idle';
  }
  if (target) {
    const dist = host.distFrozen(u, target);
    if (dist <= reach(u,target)) {
      u.order = 'attack';
      u.dest = null;
      host.tryAttack(u, target);
    } else if (u.order !== 'hold') {
      u.dest = host.posFrozen(target);
      u.order = 'attackMove';
    }
  }
  if (u.dest && !u.attackWindup && !u.root) endAttackAnimation(u, host.time);
  host.stepMovement(u, dt);
  if (u.order === 'idle') delete u._attackPath;
}

/** 机器人的一帧：先按节奏决策目标，再走与玩家完全相同的追击/位移。 */
export function tickBot(host: UnitTickHost, u: SimUnit, dt: number, decideInterval: number): void {
  const cd = Math.max(0, (u._botCd ?? 0) - dt);
  if (cd <= 0 && !u._meditation) {
    u._botCd = decideInterval;
    host.botDecide(u);
  } else {
    u._botCd = cd;
  }
  tickHeroCommon(host, u, dt);
}

export { pickMinionTarget, tickMinion } from './minions.ts';

export function tickTower(host: UnitTickHost, u: SimUnit, dt: number, c: UnitTickConstants): void {
  u._atkCd = Math.max(0, u._atkCd - dt);
  if (u.stage === undefined) return;
  const inRange = host.units.filter(t => t.alive && t.team !== u.team && isTargetable(host, t) &&
    host.distFrozen(u, t) <= c.towerRange);
  const focus = inRange.find(t => t.id === u._towerFocus);
  if (!focus) delete u._towerFocus;
  if (!inRange.length) return;
  const target = focus ?? inRange.find((t) => t.kind === 'minion') ?? inRange[0]!;
  if (u._atkCd <= 0) {
    u._atkCd = c.towerPeriod;
    const hasFriendlyMinion = host.units.some(
      (t) => t.alive && t.kind === 'minion' && t.team === u.team && host.distFrozen(u, t) <= c.towerRange,
    );
    const dmg = hasFriendlyMinion ? c.towerDamage : c.towerDamage * c.towerDamageNoMinions;
    host.fireProjectile(u, target, dmg, 'physical', 'TurretShot', 900);
    // 单位朝向 = atan2(dx, dy)（罗盘口径，见 README §4.62）
    u.facing = Math.atan2(target.x - u.x, target.y - u.y);
  }
}

export function resolveTarget(host: Pick<UnitTickHost, 'unit' | 'time'>, u: SimUnit): SimUnit | null {
  const ref = u.target as { $unit: number } | null | undefined;
  if (!ref || typeof ref.$unit !== 'number') return null;
  const t = host.unit(ref.$unit);
  if (!t || !t.alive || t.team === u.team || t.teemoStealth || !targetable(host, t)) {
    u.target = null;
    return null;
  }
  return t;
}

/** R39：不可选中窗口。R47：判据在 `systems/status.ts`。 */
export function targetable(host: { readonly time: number }, t: SimUnit): boolean {
  return isTargetable(host, t);
}

/** `nearestEnemy` 的可带过滤版本（R28 的小兵仇恨分层要用）。 */
export function nearestEnemyOf(
  host: Pick<UnitTickHost, 'units' | 'distFrozen' | 'time'>,
  u: SimUnit,
  range: number,
  pred: (t: SimUnit) => boolean,
): SimUnit | null {
  let best: SimUnit | null = null;
  let bestD = range;
  let bestTie = Infinity;
  for (const t of host.units) {
    if (!t.alive || t.team === u.team || t.teemoStealth || !targetable(host, t)) continue;
    if (!pred(t)) continue;
    const d = host.distFrozen(u, t);
    // R41：距离并列时按「沿兵线方向更靠前」破平。
    const tie = u.team === 0 ? t.x : -t.x;
    if (d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && tie < bestTie)) {
      bestD = d;
      bestTie = tie;
      best = t;
    }
  }
  return best;
}

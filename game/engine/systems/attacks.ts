import {surgicalAD} from '../kits/mundo.ts'
import {breakStealth} from '../kits/stealth.ts'
import {focusAttack} from '../kits/archer.ts'
import {rollCritical,critMultiplier} from '../kits/stats.ts'
import { clearNextHit } from '../kits/attacks.ts';
import { nativeToMap } from '../spells.ts';
import {attackCommitted,lampReady,relentlessSpeed} from '../kits/jax.ts'
import { minionDamage } from './minion-stats.ts';
/**
 * 普攻调度层（R48 从 `GameWorld` 抽离）。
 *
 * 边界：**一次普攻从起手到命中**的调度 —— 攻速检查、动画窗口、起手延迟队列、
 * 近战/远程分派。伤害数值与命中结算仍由世界层通过 `AttackHooks` 执行，
 * 这样暴击/装备/英雄特例不会漏进调度模块。
 *
 * 与前面几刀同一原则：逐字搬移、零行为变化。`test/r43-movement-parity.check.ts` 的
 * basic（远程普攻）与 lane（小兵/塔互殴）场景覆盖此路径。
 */
import { cannotAttack, isTargetable } from './status.ts';
import { classicBag } from '../classic.ts';
import { clipDuration } from '../anim.ts';
import { attackWindup, FRAME_SEC } from '../attack-windup.ts';
import { heroStats } from '../heroes.ts';
import type { SimUnit } from '../world.ts';

/** 近战/远程的射程兜底分界（仅用于没有 hero 记录的非英雄单位）。 */
const MELEE_RANGE_THRESHOLD = 36;

/** 后摇可以被移动切掉，不能借此重置攻击间隔或清掉已经发出的弹道。 */
export function endAttackAnimation(u: SimUnit, time: number): void {
  if (u.animation !== 'attack' || u.animUntil <= time) return;
  u.animUntil = time;
  u.animation = 'idle';
}

/** 一条已锁定、等待起手延迟到期的普攻。 */
export interface PendingAttack {
  at: number;
  sourceId: number;
  targetId: number;
  damage: number;
  ranged: boolean;
  committed?: boolean;
  nextHit?: SimUnit['_nextHit'];
  strike?: SimUnit['_strike'];
  staff?: SimUnit['_staff'];
  empower?: SimUnit['_empower'];
  nasusUntil?: number;
}

export interface AttackWorld {
  readonly time: number;
  readonly units: readonly SimUnit[];
}

export interface AttackStartHooks {
  /** `attackStart` 表现事件（客户端普攻起手的唯一来源）。 */
  onAttackStart(u: SimUnit, target: SimUnit): void;
}

export interface AttackHitHooks {
  /** 近战命中：伤害 + 命中事件 + 特效 + 持久字段。 */
  onMeleeHit(src: SimUnit, target: SimUnit, damage: number, critical: boolean, strike?: SimUnit['_strike'], bonus?:number, siphon?:boolean,mundo?:boolean): void;
  /** 远程命中：由世界层按官方弹速发射追踪弹。 */
  onRangedAttack(src: SimUnit, target: SimUnit, damage: number, speed: number, critical: boolean): void;
}

/**
 * 这次普攻走**弹道**（远程）还是同帧命中（近战）。
 *
 * 判据用**官方弹速**而不是射程阈值：`MELEE_RANGE_THRESHOLD = 36` 会把 175 原生射程的
 * 近战判成远程 —— 它们的逻辑射程是 `175 × 0.211 = 36.9`，只差 0.9 就越界，
 * 于是 MasterYi / Garen / Yasuo / Tryndamere / Darius / Yone / Mordekaiser / Irelia /
 * XinZhao / JarvanIV / Aatrox / MonkeyKing / TahmKench 都会「射」出一颗弹道。
 * 而官方数据里 `attackMissileSpeed`（`mMissileSpec.movementComponent.mSpeed`）> 0 的
 * 18 位**全是远程**、没有一位近战带弹速 ⇒ 它就是近战/远程的权威分界。
 * 非英雄单位没有 hero 记录，仍用射程阈值（远程兵 58 > 36、近战兵 20）。
 */
export function isRangedAttacker(u: SimUnit): boolean {
  if (u.hero) return heroStats(u.hero.$hero).attackMissileSpeed > 0;
  return (u.range ?? 30) > MELEE_RANGE_THRESHOLD;
}

/**
 * 普攻动作的 `animUntil` 窗口（秒）。
 *
 * 原站 7 组抓帧（自定义房、level 18、全量 state）实测 hold：
 *  Ashe 1.01 / Garen 0.99 / Jinx 1.52 / Fiora 1.97 / Zed 0.98 / Alistar 1.18 / Lux 0.99。
 * 与「min(该英雄 `attack` 片段时长, 本次攻击周期)」7 组里 6 组吻合：
 *  Lux 0.968/0.99、Jinx 1.533/1.52、Fiora 1.967/1.97、Ashe 2.1 → 按周期 1.03 截到 1.01、
 *  Zed 1.5 → 1.0 截到 0.98、Alistar 1.9 → 1.1 截到 1.18。
 * Fiora 是唯一例外：她的窗口恒为**片段全长** 1.967 s，不随周期缩短。复核证据（3 个抓帧、
 * 17 次普攻切入）：周期 0.72 / 0.939 / 0.959 时窗口都是 1.966~1.967 ⇒ 与周期无关。
 * 为什么只有她这样还没逆出来（Galio 同样有 attack/attack2 两个 1.967 s 片段，窗口却跟随周期
 * 1.275 / 1.553），所以这里按**实测值**钉一个英雄特例，不推广成通用公式。
 * 影响：客户端每帧算 `animUntil > time ? unit.animation : (移动?run:idle)` —— 窗口短于出手间隔
 * 时，两次挥击之间会有一帧掉回 idle，普攻动作被打断重播（看起来一顿一顿）。
 * ⚠ 窗口**不**影响播放速度：客户端的 timeScale 是 `片段时长 / max(0.15, period)`（`play()`
 * 的第 4 个实参就是 `p.period`），与原站同周期 ⇒ 两边速度本来就一样。
 *
 * 片段时长来自 `data/hero-anim.json`（`tools/extract-anim.ts` 从 GLB 生成）；缺表时退回周期。
 * 旧实现写死 `min(0.35, period*0.6)`，挥砍只播约 0.3 s 就被切回 idle。
 */
export function attackAnimWindow(u: SimUnit, period: number): number {
  const clip = clipDuration(u.hero?.$hero ?? '', 'attack');
  if (u.hero?.$hero === 'Fiora' && clip !== null) return clip;
  return Math.min(clip ?? period, period);
}

/**
 * 发起一次普攻：攻速门禁 → 动画/朝向 → `attackStart` → 起手延迟入队。
 *
 * R38：Nasus Q 的下一击附加伤害在这里消费（施法当帧写 `_nasusQBonus`）。
 * 普攻片段名一律 `attack`；Fiora 的 `attack2` 选择规则未逆出，见文件上方注释。
 */
export function tryAttack(
  world: AttackWorld,
  u: SimUnit,
  target: SimUnit,
  pending: PendingAttack[],
  hooks: AttackStartHooks,
): void {
  if (u.spin || u._meditation || u._atkCd > 0 || cannotAttack(u, world.time) || target.teemoStealth || !isTargetable(world, target) ||
      pending.some(p => p.sourceId === u.id)) return;
  if(u.hero?.$hero==='Teemo'||u._hiddenUntil)breakStealth(u,world.time)
  if(u.luxIllumination&&(u.luxIllumination[target.id]??0)>world.time)
    u.luxIllumination[target.id]=Math.max(u.luxIllumination[target.id]!,world.time+.25)
  const period = u.period || 1 / (u.baseAttackSpeed || 0.625);
  u._atkCd = period;
  let dmg = minionDamage(u, target, (u.damage ?? 50)+surgicalAD(u)) * (u.asheQ ? u._focusDamage ?? 1 : 1);
  if (u._staff) {
    if (world.time < u._staff.until) dmg += u._staff.bonus;
  }
  if (u._empower && world.time < u._empower.until) {
    dmg += u._empower.damage + (target.kind === 'hero' ? target.maxHp * u._empower.ratio : 0);
  }
  // R38：Nasus Q 的下一次普攻附加伤害（施法当帧写 `_nasusQBonus`）
  if (u.hero?.$hero === 'Nasus' && (u.nasusQUntil ?? 0) > world.time && (u._nasusQBonus ?? 0) > 0) {
    dmg += u._nasusQBonus!;
  }
  // 普攻片段名一律 `attack`。Fiora 在原站还有 `attack2`（等长 1.967s），
  // 但两个片段的选择规则没逆出来（68 次里相邻同名 31 / 换名 30，与随机一致），
  // 见文件上方常量区的说明与 GAP-INDEX。
  const strike = u._strike && u._strike.until > world.time + 1e-8 ? u._strike : undefined;
  u.animation = strike ? 'q' : 'attack';
  u.animationSerial = (u.animationSerial ?? 0) + 1;
  u.animUntil = world.time + attackAnimWindow(u, period);
  // 朝向口径：客户端把 facing 当作 (sin f, cos f) 方向（bundle @4524409），即 atan2(dx, dy)；
  // 与真服抓包核对一致（_recon2/_probe-room.json 等 7 例，罗盘口径平均误差 0.66 rad）。见 README §4.62。
  u.facing = Math.atan2(target.x - u.x, target.y - u.y);
  // 旧数据中少数英雄的出手时间为 0。给英雄留出可读、可取消的起手，攻速加成仍缩短前摇。
  const base = u.hero ? Math.max(4 * FRAME_SEC, attackWindup(u.hero.$hero)) : 0;
  const haste = Math.max(0, (u.itemAttackSpeed ?? 0) + (u.augmentAttackSpeed ?? 0) + (u._haste?.bonus ?? 0) + relentlessSpeed(u));
  const windup = strike?.skill.windup ? strike.skill.windup / 1000 : base;
  const at = world.time + Math.min(period, u._attackWindup ?? windup / (1 + haste));
  if (strike) {
    u._lunge = { remaining: (strike.skill.lunge ?? 0) * nativeToMap() };
    u.animUntil = Math.min(world.time + period, at + 0.16);
  }
  if (u.kind === 'hero') u.attackWindup = { targetId: target.id, start: world.time, until: at };
  hooks.onAttackStart(u, target);
  pending.push({
    at,
    sourceId: u.id,
    targetId: target.id,
    damage: dmg,
    ranged: isRangedAttacker(u)&&!(u.yuumiPReady&&target.kind==='hero'),
    strike,
    committed:!!(u.yuumiPReady&&target.kind==='hero')||((u.hero?.$hero==='Vayne'||u.hero?.$hero==='Malphite'||u.hero?.$hero==='DrMundo')&&!!u._nextHit)||!!u._xinQ||(u.hero?.$hero==='Nasus'&&!!u._nextHit)||u.hero?.$hero==='Jax' && (!!u._nextHit||lampReady(u,world.time)),
    nextHit:u._nextHit,
    staff: u._staff,
    empower: u._empower && world.time < u._empower.until ? u._empower : undefined,
    nasusUntil: u.nasusQUntil,
  });
}

/**
 * 结算**到期的普攻**（`attackStart` 之后过了起手延迟的那些）。
 *
 * 放在单位 tick 之后、`tickProjectiles` 之前：本帧出膛的弹道当帧就能走一步，
 * 与「本来就在 tick 里出膛」的时序一致。
 *
 * 起手期间自己或目标死亡的，这次普攻**作废**（原站目标阵亡时不再发 hit）。
 * 射程不复查：攻击在 `attackStart` 那一刻已经锁定，跟端游一致。
 *
 * 弹速取该英雄官方普攻 spell 的 `mMissileSpec.movementComponent.mSpeed`（地图单位/秒，
 * R23-A3-fix）。抽不到（28 位近战无 `mMissileSpec` / 5 位无普攻条目 / 非英雄单位如远程兵）
 * ⇒ 保留 1200 兜底。取不到不等于 0 要发：`0` 会让弹道永远不前进。
 *
 * 返回尚未到期的条目（调用方直接替换原数组）。
 */
export function resolvePendingAttacks(
  world: AttackWorld,
  pending: PendingAttack[],
  hooks: AttackHitHooks,
): PendingAttack[] {
  if (!pending.length) return pending;
  const due: PendingAttack[] = [];
  const rest = pending.filter((p) => {
    // 1e-6 容差：`at` 与 `time` 都是 1/30 s 的累加，浮点误差不能让一帧之差变成两帧
    if (p.at > world.time + 1e-6) return true;
    due.push(p);
    return false;
  });
  for (const p of due) {
    const src = world.units.find((x) => x.id === p.sourceId);
    const target = world.units.find((x) => x.id === p.targetId);
    if (src?.attackWindup) src.attackWindup = null;
    if (src && p.strike) delete src._lunge;
    if (!src?.alive) continue;
    if (!target?.alive || target._swallowed || (!p.strike && ((!p.committed && (cannotAttack(src, world.time)||target.teemoStealth)) || !isTargetable(world, target)))) {
      src._atkCd = 0;
      endAttackAnimation(src, world.time);
      continue;
    }
    // 出手成功才消耗强化效果。过程中刷新过的强化属于下一次攻击。
    if(src.hero?.$hero==='Jax')attackCommitted(src,world.time)
    if (p.nextHit && p.nextHit===src._nextHit)clearNextHit(src);
    if (p.staff && p.staff === src._staff) {
      src.range = (src.range ?? 0) - p.staff.range;
      delete src._staff;
      if (src._clone) src.cloneQUntil = 0;
      else classicBag(src).qUntil = 0;
    }
    if (p.empower && p.empower === src._empower && --p.empower.count <= 0) delete src._empower;
    if (p.nasusUntil && p.nasusUntil === src.nasusQUntil) {
      src.nasusQUntil = 0;
      src._nasusQBonus = 0;
    }
    // 每单位独立累计暴击概率，取消前摇不推进，建筑不触发。
    let critical = false;
    if (src.kind === 'hero' && (src.crit ?? 0) > 0 && ['hero','minion','clone','monster'].includes(target.kind)) {
      critical=rollCritical(src)
    }
    const critBonus=p.nasusUntil&&src.hero?.$hero==='Nasus'?p.damage:(src.damage??0)+surgicalAD(src)
    const frostShot=src.hero?.$hero==='Ashe'
    if(frostShot)focusAttack(world.time,src,target)
    const chance=Math.max(0,Math.min(1,src.crit??0))
    const extra=frostShot
      ? (['hero','minion','clone','monster'].includes(target.kind)?p.damage*chance*(1+Math.max(0,critMultiplier(src)-1.75)):0)
      : critical ? critBonus * (critMultiplier(src) - 1) : 0
    const damage = p.damage + (p.nextHit?.type==='physical'?p.nextHit.damage:0) + extra;
    if (p.ranged) {
      const baSpeed = src.hero ? heroStats(src.hero.$hero).attackMissileSpeed : 0;
      hooks.onRangedAttack(src, target, damage, src._attackProjectileSpeed ?? (baSpeed > 0 ? baSpeed : 1200), critical);
    } else {
      hooks.onMeleeHit(src, target, damage, critical, p.strike,p.nextHit?.type==='magic'?p.nextHit.damage:0,!!p.nasusUntil,!!p.empower&&src.hero?.$hero==='DrMundo');
    }
  }
  return rest;
}
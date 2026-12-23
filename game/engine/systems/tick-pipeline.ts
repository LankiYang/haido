/**
 * tick 相位顺序（R63 从 `GameWorld` 抽离）。
 *
 * 只规定**顺序**，每个相位的实现仍由 `TickHost` 注入。顺序本身是行为的一部分：
 * 动画 → zone age → 被动金币 → 波次 → 冻坐标 → 单位 tick → 分离 → 普攻 → 弹道 →
 * 伤害结算 → 复活 → 遗物 → 炮台 → 强化牌 → 帧尾回收 → 事件表裁剪。
 */
import type { SimUnit } from '../world.ts';

export interface TickHost {
  readonly units: readonly SimUnit[];
  tickAnimationPhases(): void;
  reapZones(step: number): void;
  addPassiveGold(step: number): void;
  tickWaves(): void;
  freezePositions(): void;
  tickUnit(u: SimUnit, step: number): void;
  resolveLandings(): void;
  separateUnits(step: number): void;
  resolvePendingAttacks(): void;
  tickProjectiles(step: number): void;
  flushDamage(): void;
  tickRespawns(step: number): void;
  tickRelics(): void;
  tickCannon(): void;
  tickAugments(): void;
  reapDead(): void;
  reapEffects(): void;
  reapSignals(): void;
  reapFloaters(step: number): void;
  clampEventArrays(): void;
}

export function runTickPhases(host: TickHost, step: number): void {
  // 多相位施法动画：到期相位覆盖当前动画
  host.tickAnimationPhases();

  // R23-B：地面区域的 `age` 在**本帧开头**推进并摘除过期的。
  // 放这里（而不是和帧尾的 `reapDead` 一批）是为了让本帧的移动判定读到**本帧的** age。
  host.reapZones(step);

  // 被动金币：源站实测**唯一**被观测到的收入来源（入场置 `START_GOLD`，此后连续累加）。
  host.addPassiveGold(step);

  host.tickWaves();
  host.freezePositions();
  for (const u of host.units) host.tickUnit(u, step);

  // R28：全场单位体积分离。放在移动循环之后、伤害结算之前 —— 它只改坐标，
  // 不影响本帧已冻结的索敌（`freezePositions` 在帧首）。
  host.resolveLandings();
  host.separateUnits(step);
  host.resolvePendingAttacks();
  host.tickProjectiles(step);
  host.flushDamage();
  host.tickRespawns(step);
  host.tickRelics();
  host.tickCannon();
  host.tickAugments();
  host.reapDead();
  host.reapEffects();
  host.reapSignals();
  host.reapFloaters(step);
  host.clampEventArrays();
}
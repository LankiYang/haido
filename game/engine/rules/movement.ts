/**
 * movement —— 位移积分（走路）
 *
 * 来源：`game-20261017.js`（单行 minified）
 *
 * | 本文件导出                | 原函数 | 原偏移  |
 * |---------------------------|--------|---------|
 * | `walkStep`                | `U5`   | 3797739 |
 * | `movementSpeedDelta`      | `G1`   | 2542604 |
 * | `supportMoveMultiplier`   | `L1`   | 2306381 |
 * | `applyWallSlowFactor`     | `Z1`   | 2560257 |
 * | `wallSlowFactor`          | `_g`   | 2559845 |
 * | `slowResistMultiplier`    | `Nu`   | 2554480 |
 * | `polymorphSlow`           | `z1`   | 2543360 |
 * | `isPolymorphed`           | `br`   | 2543310 |
 * | `heroExtraMoveSpeed`      | `Jh`   | 3262921 |
 * | `hasAugment`              | `q9`/`rg`/`Fs` | 2306120 / 2554409 / 2542216 |
 * | `augmentValue`            | `pi`/`z9` | 2542253 / 2306157 |
 * | `augmentValueRaw`         | `cg`   | 2554444 |
 *
 * 这是**唯一一块客户端真在用的战斗规则代码**（本地玩家位移预测，见 `j5` @3851567）。
 * 原包里 `U5` 只被 `As#walk` 调用一次，`As#walk` 又被 `j5` 调用一次，参数是
 * `(game, unit, predictedMove, Math.min(dt, 0.05))` —— 所以 `speedMult` 就是**这一帧的 dt**。
 */
import type { RulesDeps, RulesGame, RulesUnit, Vec } from './deps.ts';
import { clamp, dist, resolveWallCollision, scaleToMeters, scaleToUnits } from './geometry.ts';
import { bonusAttackSpeed, classic, dataValue, evalSpellCalculation, effectAmount, passiveDataValue, supportState } from './formula.ts';
import { enemyCombatUnits, isAlive, nearbyEnemyHeroes } from './targeting.ts';

/* ------------------------------------------------------------------ *
 * augment / 表查询
 * ------------------------------------------------------------------ */

/** 原 `q9`/`rg`/`Fs`（三个完全相同的 lambda）：`!!i?.augments?.includes(e)` */
export function hasAugment(unit: RulesUnit | null | undefined, id: string): boolean {
  return Boolean((unit?.augments as string[] | undefined)?.includes(id));
}

/**
 * 原 `pi=(i,e,t=0)=>Number(ag.get(i)?.values?.[e]??t)`
 * 与 `z9=(i,e,t=0)=>Number(K9.get(i)?.values?.[e]??t)` —— 完全等价（`ag`/`K9` 同源）。
 */
export function augmentValue(id: string, key: string, deps: RulesDeps, fallback = 0): number {
  return Number(deps.augments?.[id]?.values?.[key] ?? fallback);
}

/** 原 `cg=(i,e)=>Number(og.get(i)?.[e]||0)` —— 注意是 `||0` 不是 `??0` */
export function augmentValueRaw(id: string, key: string, deps: RulesDeps): number {
  return Number(deps.augments?.[id]?.values?.[key] || 0);
}

/* ------------------------------------------------------------------ *
 * U5 —— 位移积分
 * ------------------------------------------------------------------ */

/**
 * 原 `U5(i,e,t,a,n=!1)` @3797739 —— 完整位移积分。
 *
 * @param game       读 `time` / `units` / `zones` / `mapConfig` / `navigation`
 * @param unit       被推进的单位（**原地修改** `x` / `y`）
 * @param target     目标点 `{x,y}`（客户端传入的是 `predictedMove`，含 `age`/`confirmed` 等额外字段）
 * @param speedMult  原 `a` —— **这一帧的 dt**（秒），让 `speed`（单位/秒）变成这一帧的位移量
 * @param ignoreDisables 原 `n` —— `true` 时无视定身/眩晕/沙漏（客户端预测用）
 *
 * 流程（逐字保留）：
 *  0. 提前返回：`root>0`、`classicRootUntil`、`itemStasisUntil` 未过期（`ignoreDisables` 时跳过本步）；
 *     目标距离 `< 5` 时也直接返回（**注意是 5 个游戏单位，不是 0**）。
 *  1. 速度 = `clamp(base - polymorphSlow + flat + mfMoveSpeed + jhinMoveSpeed + heroExtra)
 *     × killSecuredMult × supportMult × wallSlow × 英雄/召唤师/装备乘区 × speedMult`
 *     其中 `Math.max(0, ...)` 只包住**加法部分**，后面的乘区可以为负（原样保留）。
 *  2. 位移上限 `Math.min(o, l)` —— **不会越过目标点**。
 *  3. `resolveWallCollision`（JarvanIV 墙 + Morde 死域）。
 *  4. 导航：有 `game.navigation` 时按"全走 / 只走 x / 只走 y / 沿 waypoint 竖直绕行"四档降级，
 *     最后夹到 `x∈[5,3195] y∈[-400,400]`；无导航时夹到 `x∈[65,3135] y∈[-212,212]`。
 *
 * 返回 `void`（与原来一致 —— 位置是原地改的，没有返回值）。
 */
export function walkStep(
  game: RulesGame,
  unit: RulesUnit,
  target: Vec,
  speedMult: number,
  deps: RulesDeps,
  ignoreDisables = false,
): void {
  if (
    !ignoreDisables &&
    ((unit.root as number) > 0 ||
      (unit.classicRootUntil as number) > game.time ||
      ((unit.itemStasisUntil as number) || 0) > game.time)
  )
    return;
  const l = Math.hypot(unit.x - target.x, unit.y - target.y);
  if (l < 5) return;
  const s = movementSpeedDelta(game, unit, target, deps);
  const o =
    Math.max(
      0,
      (unit.speed as number) -
        polymorphSlow(game, unit) +
        s.flat +
        ((unit.mfMoveSpeed as number) || 0) +
        ((unit.jhinMoveSpeed as number) || 0) +
        heroExtraMoveSpeed(game, unit, target, deps),
    ) *
    s.m *
    supportMoveMultiplier(game, unit, target, deps) *
    applyWallSlowFactor(
      unit,
      game.time,
      (unit.slow as number) > 0 ? 1 - ((unit.slowPercent as number) || 0.45) * slowResistMultiplier(unit, deps) : 1,
      slowResistMultiplier(unit, deps),
    ) *
    ((unit.garenSpeed as number) > 0 ? 1.35 : (unit.ahriSpeed as number) > 0 ? 1.4 : 1) *
    ((unit.summonerSpeed as number) > 0 ? 1.3 : 1) *
    ((unit.settSpeedUntil as number) > game.time ? 1.3 : 1) *
    ((unit.augmentMoveMultiplier as number) || 1) *
    ((unit.ryzeMoveMultiplier as number) || 1) *
    ((unit.mundoMoveMultiplier as number) || 1) *
    ((unit.malphiteMoveMultiplier as number) || 1) *
    (1 + (((unit.itemMoveUntil as number) > game.time && Number(unit.itemMoveBonus)) || 0)) *
    speedMult;
  let r = unit.x + ((target.x - unit.x) / l) * Math.min(o, l);
  let c = unit.y + ((target.y - unit.y) / l) * Math.min(o, l);
  const m = resolveWallCollision(game, unit, unit, { x: r, y: c });
  r = m.x;
  c = m.y;

  if (game.navigation) {
    if (game.navigation.canWalk(r, c)) {
      unit.x = r;
      unit.y = c;
    } else if (game.navigation.canWalk(r, unit.y)) {
      unit.x = r;
    } else if (game.navigation.canWalk(unit.x, c)) {
      unit.y = c;
    } else {
      // 沿最近 waypoint 的 y 方向竖直绕行（原样保留：只比 x，不看 y）
      const p = (game.mapConfig!.waypoints as { x: number; y: number }[]).reduce((d, _) =>
        Math.abs(_.x - unit.x) < Math.abs(d.x - unit.x) ? _ : d,
      );
      const u = unit.y + Math.sign(p.y - unit.y) * o;
      if (game.navigation.canWalk(unit.x, u)) unit.y = u;
    }
    unit.x = clamp(unit.x, 5, 3195);
    unit.y = clamp(unit.y, -400, 400);
  } else {
    unit.x = clamp(r, 65, 3135);
    unit.y = clamp(c, -212, 212);
  }
}

/* ------------------------------------------------------------------ *
 * G1 —— 加减速（augment 来源）
 * ------------------------------------------------------------------ */

/**
 * 原 `G1(i,e,t)` @2542604 —— 返回 `{flat, m}`：
 *  - `flat`：加到基础速度上的**绝对值**（游戏单位/秒）；
 *  - `m`：整体乘区。
 *
 * 三个来源：
 *  1. `augmentCore.shadowUntil` 生效 → `+ARAM_ShadowRunner.MSAmount`（换算成游戏单位）；
 *  2. `augmentCore.iceUntil` 生效 → `-ARAM_IceCold.ExtraSlowAmount`；
 *  3. 带 `KillSecured` augment 时：找**血线以下、且在前进方向上、夹角余弦 > 0.8** 的敌人
 *     （或就是当前 `unit.target`），命中的话 `m += KillSecured.MovementSpeed`。
 *
 * ⚠ `if(a?.shadowUntil>i.time&&(n+=...), a?.iceUntil>i.time&&(n-=...), Fs(e,"KillSecured"))`
 * 是**逗号表达式**：前两项作为副作用总会求值，条件值才是第三项。原样保留。
 */
export function movementSpeedDelta(game: RulesGame, unit: RulesUnit, target: Vec, deps: RulesDeps): { flat: number; m: number } {
  const a = unit.augmentCore as Record<string, number> | undefined;
  let n = 0;
  let l = 1;
  if (
    (a?.shadowUntil as number) > game.time && (n += augmentValue('ARAM_ShadowRunner', 'MSAmount', deps) / scaleToUnits(game)),
    (a?.iceUntil as number) > game.time && (n -= augmentValue('ARAM_IceCold', 'ExtraSlowAmount', deps) / scaleToUnits(game)),
    hasAugment(unit, 'KillSecured')
  ) {
    const s = target.x - unit.x;
    const o = target.y - unit.y;
    nearbyEnemyHeroes(game, unit).find(
      (c) =>
        (c.hp as number) / (c.maxHp as number) < augmentValue('KillSecured', 'HealthThreshold', deps) &&
        (c.x - unit.x) * s + (c.y - unit.y) * o > 0 &&
        (unit.target === c ||
          (Math.hypot(s, o) > 0 &&
            ((c.x - unit.x) * s + (c.y - unit.y) * o) / (Math.hypot(s, o) * Math.max(0.01, dist(unit, c))) > 0.8)),
    ) && (l += augmentValue('KillSecured', 'MovementSpeed', deps));
  }
  return { flat: n, m: l };
}

/* ------------------------------------------------------------------ *
 * L1 —— 支援类移速（ambulance buff）
 * ------------------------------------------------------------------ */

/**
 * 原 `L1(i,e,t)` @2306381 —— 移速乘区。
 *
 * 带 `ARAM_WeeWooWeeWoo` 时：若**前方 2000 单位内**（换算成 native：`>= 2e3`）有
 * 同队、`hp/maxHp < 0.5`、且夹角余弦 > 0.8 的英雄，就刷新 `supportState.ambulanceUntil`
 * 为 `time + ARAM_WeeWooWeeWoo.MS_Linger_Duration`；只要 `ambulanceUntil` 还在，乘区 `+0.5`。
 * 最后再叠加 `supportState.buffs[*].move`（未过期的 buff）。
 *
 * ⚠ `for(let l of Object.values(n.buffs))` 这一循环在 `if(q9(...))` **之外**，原样保留。
 */
export function supportMoveMultiplier(game: RulesGame, unit: RulesUnit, target: Vec, deps: RulesDeps): number {
  let a = 1;
  const n = supportState(unit) as { buffs: Record<string, { until: number; move?: number }>; ambulanceUntil?: number };
  if (hasAugment(unit, 'ARAM_WeeWooWeeWoo')) {
    const l = target.x - unit.x;
    const s = target.y - unit.y;
    const o = Math.hypot(l, s);
    // 原式是一条逗号表达式语句：前半刷新 ambulanceUntil，后半叠加乘区。
    o > 0 &&
      game.units.some(
        (r) =>
          r !== unit &&
          r.kind === 'hero' &&
          isAlive(r) &&
          r.team === unit.team &&
          (r.hp as number) / (r.maxHp as number) < 0.5 &&
          dist(r, unit) * scaleToUnits(game) <= 2e3 &&
          ((r.x - unit.x) * l + (r.y - unit.y) * s) / (Math.max(0.001, dist(r, unit)) * o) > 0.8,
      ) &&
      (n.ambulanceUntil = game.time + augmentValue('ARAM_WeeWooWeeWoo', 'MS_Linger_Duration', deps)),
      (n.ambulanceUntil as number) > game.time && (a += 0.5);
  }
  for (const l of Object.values(n.buffs)) if (l.until > game.time) a += l.move || 0;
  return a;
}

/* ------------------------------------------------------------------ *
 * 减速 / 定身
 * ------------------------------------------------------------------ */

/** 原 `br=(i,e)=>!!e?.alive&&e.polymorphUntil>i.time` @2543310（变羊） */
export function isPolymorphed(game: RulesGame, unit: RulesUnit | null | undefined): boolean {
  return Boolean(unit?.alive && (unit.polymorphUntil as number) > game.time);
}

/** 原 `z1=(i,e)=>br(i,e)&&!(e.yiRUntil>i.time)?60/(i.mapConfig?.scale||2):0` @2543360（变羊固定减 60 native） */
export function polymorphSlow(game: RulesGame, unit: RulesUnit): number {
  return isPolymorphed(game, unit) && !((unit.yiRUntil as number) > game.time) ? 60 / scaleToUnits(game) : 0;
}

/** 原 `_g(i,e)` @2559845 —— Karthus 墙的减速系数（按持续时间线性衰减到 0） */
export function wallSlowFactor(unit: RulesUnit, time: number): number {
  const t = (unit.karthusWallSlowUntil as number) || 0;
  const a = (unit.karthusWallSlowStart as number) || 0;
  return t > time && t > a && !((unit.yiRUntil as number) > time)
    ? ((unit.karthusWallSlow as number) || 0) * Math.max(0, Math.min(1, (t - time) / (t - a)))
    : 0;
}

/** 原 `Z1(i,e,t,a){let n=_g(i,e);return n>0?Math.min(t,1-n*a):t}` @2560257 */
export function applyWallSlowFactor(unit: RulesUnit, time: number, mult: number, slowResist: number): number {
  const n = wallSlowFactor(unit, time);
  return n > 0 ? Math.min(mult, 1 - n * slowResist) : mult;
}

/** 原 `Nu(i){return rg(i,"ARAM_LegDay")?1-cg("ARAM_LegDay","SlowResist"):1}` @2554480（减速抗性乘区） */
export function slowResistMultiplier(unit: RulesUnit, deps: RulesDeps): number {
  return hasAugment(unit, 'ARAM_LegDay') ? 1 - augmentValueRaw('ARAM_LegDay', 'SlowResist', deps) : 1;
}

/* ------------------------------------------------------------------ *
 * Jh —— 英雄专属移速加成
 * ------------------------------------------------------------------ */

/**
 * 原 `Jh(i,e,t)` @3262921 —— 按英雄 id 派发到专属实现，返回值**直接加在基础速度上**
 * （单位：native，与 `unit.baseMoveSpeed` 同量纲）。
 *
 * 移植版把 9 个英雄实现全部搬过来了（MonkeyKing / Akali / Mordekaiser / Yone / Ekko /
 * Aatrox / Galio / Kaisa / Vayne）；未列出的英雄返回 `0`。
 */
export function heroExtraMoveSpeed(game: RulesGame, unit: RulesUnit, target: Vec, deps: RulesDeps): number {
  return unit.hero?.id === 'MonkeyKing'
    ? monkeyKingMoveSpeed(game, unit, deps)
    : unit.hero?.id === 'Akali'
      ? akaliMoveSpeed(game, unit, target, deps)
      : unit.hero?.id === 'Mordekaiser'
        ? mordekaiserMoveSpeed(game, unit, deps)
        : unit.hero?.id === 'Yone'
          ? yoneMoveSpeed(game, unit, deps)
          : unit.hero?.id === 'Ekko'
            ? ekkoMoveSpeed(game, unit, deps)
            : unit.hero?.id === 'Aatrox'
              ? aatroxMoveSpeed(game, unit, deps)
              : unit.hero?.id === 'Galio'
                ? galioMoveSpeed(game, unit, deps)
                : unit.hero?.id === 'Kaisa'
                  ? kaisaMoveSpeed(game, unit, deps)
                  : unit.hero?.id === 'Vayne'
                    ? vayneMoveSpeed(game, unit, target, deps)
                    : 0;
}

/** 原 `Fh=(i,e)=>Ne(e).spin?.until>i.time?e.baseMoveSpeed*st(e,3,"MoveSpeed",.2):0`（MonkeyKing 被动） */
const monkeyKingMoveSpeed = (game: RulesGame, unit: RulesUnit, deps: RulesDeps): number =>
  ((classic(unit).spin as { until?: number } | undefined)?.until as number) > game.time
    ? (unit.baseMoveSpeed as number) * dataValue(unit, 3, 'MoveSpeed', deps, 0.2)
    : 0;

/**
 * 原 `wh(i,e,t)`（Akali）：
 *  - `pRing`（W 烟幕）内 + 朝目标方向 → 取被动移速；
 *  - `pEmpoweredUntil` 且朝向有敌方英雄 → 同样取被动移速；
 *  - `wMoveUntil` → `E 的 MovementSpeed / 100` 作为下限；
 *  - 取两者的 `Math.max`。
 */
function akaliMoveSpeed(game: RulesGame, unit: RulesUnit, target: Vec, deps: RulesDeps): number {
  const a = classic(unit) as {
    pRing?: { x: number; y: number; until: number };
    pEmpoweredUntil?: number;
    wMoveUntil?: number;
  };
  const n = a.pRing;
  const l = (target?.x ?? unit.x) - unit.x;
  const s = (target?.y ?? unit.y) - unit.y;
  const o = Boolean(n && n.until > game.time && (unit.x - n.x) * l + (unit.y - n.y) * s > 0);
  const r =
    (a.pEmpoweredUntil as number) > game.time &&
    enemyCombatUnits(game, unit).some((m) => m.kind === 'hero' && (m.x - unit.x) * l + (m.y - unit.y) * s > 0);
  const c = (a.wMoveUntil as number) > game.time ? dataValue(unit, 1, 'MovementSpeed', deps, 30) / 100 : 0;
  return (
    (unit.baseMoveSpeed as number) *
    Math.max(
      c,
      o || r
        ? passiveDataValue(unit, 'Level1MS', deps, 0.3) +
            Math.floor(Math.max(0, (unit.level as number) - 1) / 5) * passiveDataValue(unit, 'MSAdditionalBonusAtThreshold', deps, 0.1)
        : 0,
    )
  );
}

/** 原 `Hh(i,e)`（Mordekaiser）：3 层被动 + `pUntil` 生效 → 被动 `PassiveMovementSpeed` 公式 */
const mordekaiserMoveSpeed = (game: RulesGame, unit: RulesUnit, deps: RulesDeps): number =>
  (classic(unit).pStacks as number) >= 3 && (classic(unit).pUntil as number) > game.time
    ? (unit.baseMoveSpeed as number) * evalSpellCalculation(unit, -1, 'PassiveMovementSpeed', deps)
    : 0;

/** 原 `Nh(i,e)`（Yone）：E 灵魂未返回 → `StartingMS` 在 5 秒内线性插值到 `MovementSpeed` */
function yoneMoveSpeed(game: RulesGame, unit: RulesUnit, deps: RulesDeps): number {
  const t = classic(unit).soul as { returning?: boolean; start: number } | undefined;
  return t && !t.returning
    ? (unit.baseMoveSpeed as number) *
        (dataValue(unit, 2, 'StartingMS', deps, 0.1) +
          (dataValue(unit, 2, 'MovementSpeed', deps, 0.3) - dataValue(unit, 2, 'StartingMS', deps, 0.1)) *
            clamp((game.time - t.start) / 5, 0, 1))
    : 0;
}

/** 原 `Oh(i,e)`（Ekko）：`speedUntil` 生效 → 被动 `BonusMS` 公式 */
const ekkoMoveSpeed = (game: RulesGame, unit: RulesUnit, deps: RulesDeps): number =>
  (classic(unit).speedUntil as number) > game.time
    ? (unit.baseMoveSpeed as number) * evalSpellCalculation(unit, -1, 'BonusMS', deps)
    : 0;

/** 原 `Gh(i,e)`（Aatrox）：R 期间 `RMovementSpeedBonus`，按 `RSpeedMinDuration` 线性衰减 */
function aatroxMoveSpeed(game: RulesGame, unit: RulesUnit, deps: RulesDeps): number {
  const t = classic(unit) as { rUntil?: number; rSpeedAt?: number };
  return (t.rUntil as number) > game.time
    ? (unit.baseMoveSpeed as number) *
        dataValue(unit, 3, 'RMovementSpeedBonus', deps) *
        clamp(1 - (game.time - (t.rSpeedAt as number)) / dataValue(unit, 3, 'RSpeedMinDuration', deps, 3), 0, 1)
    : 0;
}

/** 原 `Kh(i,e)`（Galio）：W 蓄力时**自我减速**（返回负值），默认 15% */
const galioMoveSpeed = (_game: RulesGame, unit: RulesUnit, deps: RulesDeps): number =>
  classic(unit).w ? (-(unit.baseMoveSpeed as number) * dataValue(unit, 1, 'SelfSlowPercent', deps, 15)) / 100 : 0;

/** 原 `kh(i,e)`（Kaisa）：E 蓄力 → `mEffectAmount[0]` × `min(2, 1+攻速加成)` */
const kaisaMoveSpeed = (game: RulesGame, unit: RulesUnit, deps: RulesDeps): number =>
  (classic(unit).eChargeUntil as number) > game.time
    ? (unit.baseMoveSpeed as number) * effectAmount(unit, 2, 1, deps, 0.55) * Math.min(2, 1 + bonusAttackSpeed(unit))
    : 0;

/**
 * 原 `qh(i,e,t)`（Vayne）：
 * 朝向 2000 范围内的敌方英雄（夹角余弦 > 0.75），按 R 是否生效取 `st(3,"MovementSpeed",90)`
 * 或被动 `Jt("MovementSpeed",30)`，再乘 `oa(game)`（native → 游戏单位）。
 * ⚠ 与其它英雄不同，这里的返回值**已经乘过 `oa`**，而 `Jh` 的调用点又把它当成 native 直接相加。
 */
function vayneMoveSpeed(game: RulesGame, unit: RulesUnit, target: Vec, deps: RulesDeps): number {
  const a = classic(unit);
  const n = target.x - unit.x;
  const l = target.y - unit.y;
  const s = Math.hypot(n, l);
  return s < 1
    ? 0
    : game.units.some(
          (r) =>
            r.kind === 'hero' &&
            r.alive &&
            r.team !== unit.team &&
            !r.teemoStealth &&
            dist(unit, r) <= passiveDataValue(unit, 'Range', deps, 2e3) * scaleToMeters(game) &&
            ((r.x - unit.x) * n + (r.y - unit.y) * l) / (Math.max(1, dist(unit, r)) * s) > 0.75,
        )
      ? (((a.rUntil as number) > game.time
          ? dataValue(unit, 3, 'MovementSpeed', deps, 90)
          : passiveDataValue(unit, 'MovementSpeed', deps, 30)) as number) * scaleToMeters(game)
      : 0;
}
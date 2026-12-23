import {growthFactor} from '../official-stats.ts'
/**
 * formula —— 数据驱动的技能公式求值器
 *
 * 来源：`game-20261017.js`（单行 minified）
 *
 * | 本文件导出               | 原函数 | 原偏移  |
 * |--------------------------|--------|---------|
 * | `evalSpellCalculation`   | `Pa`   | 3245575 |
 * | `charLevelPart`          | `TA`   | 3244737 |
 * | `nativeStat`             | `lf`   | 3245131 |
 * | `dataValue`              | `st`   | 3243933 |
 * | `passiveDataValue`       | `Jt`   | 3244057 |
 * | `spellData`              | `Ai`   | 3243828 |
 * | `spellRank`              | `zm`   | 3243902（`ys` @3264775 / `cf` @3263292 同体） |
 * | `spellCooldown`          | `ml`   | 3244171 |
 * | `spellManaCost`          | `Lh`   | 3244244 |
 * | `effectAmount`           | `Ko`   | 3244448 |
 * | `bonusAttackSpeed`       | `gA`   | 3244514（`vA` @3247819 同体） |
 * | `bonusDamageAboveBaseline` | `Go` | 3244294 |
 * | `classic`                | `Ne`   | 3243807 |
 * | `supportState`           | `Q9`   | 2306271 |
 * | （本文件未导出）`Ma`     | `Ma`   | 3244359 → 落在 `targeting.ts` |
 *
 * 原包里 `Ka`（英雄技能资源表）是模块作用域常量，全部改为 `deps.heroes` 注入。
 * 表达式本身逐字保留（含 fallback 的先后顺序与 `??` / `||` 的混用）。
 */
import type { FormulaPart, HeroSpellTable, RulesDeps, RulesUnit, SpellResource } from './deps.ts';
import { clamp } from './geometry.ts';

/* ------------------------------------------------------------------ *
 * per-unit 草稿袋
 * ------------------------------------------------------------------ */

/**
 * 原 `Ne=i=>i.classic??={}` @3243807 —— 惰性初始化并返回 `unit.classic`。
 * 原包用它挂英雄临时状态（`pRing` / `wUntil` / `soul` / `markUntil` …）。
 */
export function classic(unit: RulesUnit): Record<string, unknown> {
  return (unit.classic ??= {});
}

/**
 * 原 `Q9=i=>i.supportState??={buffs:{},timers:{},crits:{},near:[],shieldParts:[]}` @2306271
 */
export function supportState(unit: RulesUnit): Record<string, unknown> {
  return (unit.supportState ??= { buffs: {}, timers: {}, crits: {}, near: [], shieldParts: [] });
}

/* ------------------------------------------------------------------ *
 * 技能资源查找
 * ------------------------------------------------------------------ */

/** 原 `Ai=(i,e)=>Ka[i.hero.id]?.spells[Ka[i.hero.id]?.abilityNames[e]]?.data||{}` */
export function spellData(unit: RulesUnit, index: number, deps: RulesDeps): SpellResource {
  const t = deps.heroes?.[unit.hero!.id] as HeroSpellTable | undefined;
  return t?.spells[t.abilityNames[index] ?? '']?.data || ({} as SpellResource);
}

/** 原 `zm=(i,e)=>i.spellRanks?.[e]||1`（`ys`/`cf` 是同一个 lambda） */
export function spellRank(unit: RulesUnit, index: number): number {
  return unit.spellRanks?.[index] || 1;
}

/**
 * 原 `st(i,e,t,a=0)` —— 命名 DataValue 查询（**大小写不敏感**）。
 * 取 `values[spellRank(index)]`。
 */
export function dataValue(unit: RulesUnit, index: number, name: string, deps: RulesDeps, fallback = 0): number {
  return (
    spellData(unit, index, deps)
      .DataValues?.find((n) => n.name.toLowerCase() === name.toLowerCase())
      ?.values?.[spellRank(unit, index)] ?? fallback
  );
}

/**
 * 原 `Jt=(i,e,t=0)=>Ka[i.hero.id]?.passive?.DataValues?...values?.[1]??t`
 * 注意被动固定取 `values[1]`（不按技能等级）。
 */
export function passiveDataValue(unit: RulesUnit, name: string, deps: RulesDeps, fallback = 0): number {
  return (
    (deps.heroes?.[unit.hero!.id] as HeroSpellTable | undefined)?.passive?.DataValues?.find(
      (a) => a.name.toLowerCase() === name.toLowerCase(),
    )?.values?.[1] ?? fallback
  );
}

/** 原 `ml=(i,e)=>(Ai(i,e).Cooldown?.values||Ai(i,e).cooldownTime)?.[zm(i,e)]??0` */
export function spellCooldown(unit: RulesUnit, index: number, deps: RulesDeps): number {
  const d = spellData(unit, index, deps);
  return (d.Cooldown?.values || d.cooldownTime)?.[spellRank(unit, index)] ?? 0;
}

/** 原 `Lh=(i,e)=>i.noMana?0:Ai(i,e).mana?.[zm(i,e)-1]??0`（法力表按 **rank-1** 索引） */
export function spellManaCost(unit: RulesUnit, index: number, deps: RulesDeps): number {
  return unit.noMana ? 0 : spellData(unit, index, deps).mana?.[spellRank(unit, index) - 1] ?? 0;
}

/** 原 `Ko=(i,e,t,a=0)=>Ai(i,e).mEffectAmount?.[t-1]?.value?.[zm(i,e)]??a` */
export function effectAmount(unit: RulesUnit, index: number, effectIndex: number, deps: RulesDeps, fallback = 0): number {
  return spellData(unit, index, deps).mEffectAmount?.[effectIndex - 1]?.value?.[spellRank(unit, index)] ?? fallback;
}

/* ------------------------------------------------------------------ *
 * 属性
 * ------------------------------------------------------------------ */

/** 原 `gA(i)` / `vA(i)`（两个完全相同的 lambda） */
export function bonusAttackSpeed(unit: RulesUnit): number {
  return (
    ((unit.itemAttackSpeed as number) || 0) +
    ((unit.augmentAttackSpeed as number) || 0) +
    (((unit.attackSpeedGrowth as number) || 0) * (unit.hero?.scaled?growthFactor(unit.level??1):Math.max(0, (unit.level as number) - 1))) / 100
  );
}

/** 原 `Go=i=>Math.max(0,i.damage-i.hero.damage-Math.max(0,i.level-3)*4)`（额外 AD） */
export function bonusDamageAboveBaseline(unit: RulesUnit): number {
  return Math.max(
    0,
    (unit.damage as number) - (unit.hero?.natural?.damage ?? ((unit.hero!.damage as number) + Math.max(0, (unit.level as number) - 3) * 4)),
  );
}

/**
 * 原 `lf(i,e=0,t=0)` —— native 属性表。
 *
 * `statId`：`0=AP, 1=护甲, 2=AD, 4=攻速加成, 6=MR, 8=暴击率, 9=暴击伤害, 12=最大生命`
 * `statFormula`：`2` = 「相对基线」变体（额外 AD / 额外 MR / 额外生命）
 *
 * 未知 `statId` **抛错**（原样保留 `throw new Error("Unsupported native stat "+e)`）。
 * 生命基线 `i.hero.hp + Math.max(0, level-3)*70` 用的是**英雄目录里的 hp**，不是 `unit.maxHp`。
 *
 * ⚠ **`statId 1`（护甲）是移植版补进表里的**：原包 17 个 native 英雄的 `Ka` 数据里没有
 * 任何 `mStat:1`，所以客户端的 `lf` 表里没这一项、遇到就抛 `Unsupported native stat 1`。
 * 全 roster（51 英雄）里 `mStat:1` 只有 **3 处**，全部在 `Malphite` 的 W/E 上，且**都不带
 * `mStatFormula`**（= 0，即「总护甲」）。证据与交叉验证见 `tmp-deploy/R7-formula-evidence.md`：
 * item 443058「熔石之盾」文本「普攻格挡几率为5%+**每点护甲**0.02%」↔ 计算
 * `0.05 + 0.0002 × mStat:1`（bundle @2184364），孪生的 443059「星夜斗篷」文本
 * 「非普攻伤害降低5%+**每点魔抗**0.02%」↔ 同样的形状但 `mStat:6`（@2184746）——
 * 而 `lf` 自己就写着 `6: i.mr`，一对双胞胎把 1 / 6 同时钉死。
 * `statFormula=2` 的护甲分支**不实现**：`lf` 的公式 2 只特判 `2/6/12`，数据里也没有
 * `mStat:1 + mStatFormula:2`，凭空补一个基线属于发明（见报告「无证据清单」）。
 */
export function nativeStat(unit: RulesUnit, statId = 0, statFormula = 0): number {
  const baseline = unit.hero?.natural?.maxHp ?? ((unit.hero!.hp as number) + Math.max(0, (unit.level as number) - 3) * 70);
  const n: Record<number, number> = {
    0: (unit.ap as number) || 0,
    1: (unit.armor as number) || 0,
    2: (unit.damage as number) || 0,
    4: bonusAttackSpeed(unit),
    6: (unit.mr as number) || 0,
    8: (unit.crit as number) || 0,
    9: (unit.critDamageMultiplier as number) || 1.75,
    12: (unit.maxHp as number) || 0,
  };
  if (!(statId in n)) throw new Error('Unsupported native stat ' + statId);
  if (statFormula === 2) {
    if (statId === 2) return bonusDamageAboveBaseline(unit);
    if (statId === 6) return Math.max(0, ((unit.mr as number) || 0) - (unit.hero?.natural?.mr??30));
    if (statId === 12) return Math.max(0, (unit.maxHp as number) - baseline);
  }
  return n[statId]!;
}

/**
 * `AbilityResourceByCoefficientCalculationPart` —— 「按资源池取系数」。
 *
 * 原包的 `Pa` **没有这个分支**（两个客户端包逐字一致，遇到就抛
 * `Unsupported native formula AbilityResourceByCoefficientCalculationPart`）——
 * 也就是说这条语义**在客户端里不存在**，移植版的实现只能从数据与邻近语义推，分档见下：
 *
 * **有证据**
 *  - `mAbilityResource` 就是 `primaryAbilityResource.arType` 枚举（缺省 0 = 法力）：
 *    全包唯一带该字段的实例是 `Tryndamere/Q` 的 `mAbilityResource:4`，与
 *    `primaryAbilityResource:{arType:4}` 同值；arType 0 = 法理由客户端代码直接证明
 *    （`arType!==0` ⇒ `noMana:true, maxMp:0`）。
 *  - `mStatFormula === 2` = 「额外（相对基线）」：`lf` 自己的公式 2 分支就是
 *    额外 AD（`Go()`）/ 额外 MR（`mr-30`）/ 额外生命（`maxHp - baseline`）；
 *    两处物品文本直接把它写成「额外」：item 2526「耳语头环」文案
 *    「**额外法力**提高治疗护盾强度」↔ 计算 `0.005 × 资源(formula 2)`（bundle @2171466）；
 *    item 2522「实现器」文案「技能伤害…提高15%+每点**额外法力**0.005%」↔
 *    `0.01 × (15 + 0.005 × 资源(formula 2))`（@2169383）。
 *  - 池取**最大值**：`lf` 通篇只读静态池（`ap` / `mr` / `maxHp` / `damage`），
 *    没有任何一处读「当前值」；且这是 tooltip 公式，数值不该随当前法力浮动。
 * 先扣除该英雄当前等级的裸装资源上限，旧格式保留原来的基线。
 */
function abilityResource(unit: RulesUnit, arType = 0, statFormula = 0): number {
  if (arType !== 0) return 0;
  const pool = (unit.maxMp as number) || 0;
  if (statFormula !== 2) return pool;
  const hero = unit.hero as { mp?: number; mpGrowth?: number } | undefined;
  if (typeof hero?.mp !== 'number') return 0;
  const baseline = unit.hero?.natural?.maxMp ?? (hero.mp + (hero.mpGrowth || 0) * Math.max(0, (unit.level as number) - 3));
  return Math.max(0, pool - baseline);
}

/* ------------------------------------------------------------------ *
 * ByCharLevel*
 * ------------------------------------------------------------------ */

/**
 * 原 `TA(i,e)` —— `ByCharLevelInterpolationCalculationPart` /
 * `ByCharLevelBreakpointsCalculationPart`。
 *
 * - 插值型：`start + (end-start) * clamp((level-1)/17, 0, 1)`（1→18 级线性）
 * - 断点型：从 2 级起逐级累加；每级先按断点更新 `perLevel`（`mBonusPerLevelAtAndAfter`
 *   是**粘性**的，一旦设置就一直生效），再加一次性 `mAdditionalBonusAtThisLevel`，最后加 `perLevel`。
 */
export function charLevelPart(part: FormulaPart, level: number): number {
  if (part.__type === 'ByCharLevelInterpolationCalculationPart') {
    return (part.mStartValue || 0) + ((part.mEndValue || 0) - (part.mStartValue || 0)) * clamp((level - 1) / 17, 0, 1);
  }
  let t = part.mLevel1Value || 0;
  let a = part.mInitialBonusPerLevel || 0;
  for (let n = 2; n <= level; n++) {
    for (const l of part.mBreakpoints || []) {
      if (l.mLevel === n) {
        if (l.mBonusPerLevelAtAndAfter !== undefined) a = l.mBonusPerLevelAtAndAfter;
        t += l.mAdditionalBonusAtThisLevel || 0;
      }
    }
    t += a;
  }
  return t;
}

/* ------------------------------------------------------------------ *
 * Pa —— 主求值器
 * ------------------------------------------------------------------ */

/**
 * 原 `Pa(i,e,t)` —— **数据驱动的技能公式求值器**。
 *
 * @param unit       单位（读 `hero.id` / `level` / `spellRanks` / `ap` / `damage` / `mr` / `maxHp` / `haste` / `abilityHaste` …）
 * @param spellIndex 技能下标 `0..3`；**`< 0` 表示走被动**（原 `e<0`）
 * @param calcKey    `mSpellCalculations` 里的键名
 *
 * 走盘逻辑（与原来完全一致）：
 *  - `s()` 求单个 `FormulaPart`；`o()` 求命名计算（`mSpellCalculations[key]`）。
 *  - `FormulaPart.mSpellCalculationKey` 的优先级**高于** `__type`。
 *  - 两边共用 30 层深度上限：`c>30` 抛 `Native calculation cycle`（**环检测**）。
 *  - 未知 `__type` 抛 `Unsupported native formula <type>`。
 *  - 命名计算缺失抛 `Missing native calculation <heroId>:<key>`。
 */
export function evalSpellCalculation(unit: RulesUnit, spellIndex: number, calcKey: string, deps: RulesDeps): number {
  const a =
    spellIndex < 0
      ? (deps.heroes?.[unit.hero!.id] as HeroSpellTable | undefined)!.passive!
      : spellData(unit, spellIndex, deps);
  const n = a.mSpellCalculations || {};
  const l = (r: string): number => (spellIndex < 0 ? passiveDataValue(unit, r, deps) : dataValue(unit, spellIndex, r, deps));

  const s = (r: FormulaPart | null | undefined, c = 0): number => {
    if (c > 30) throw new Error('Native calculation cycle');
    if (r == null) return 0;
    const m = (u: FormulaPart | null | undefined): number => s(u, c + 1);
    const p = r.__type;
    if (r.mSpellCalculationKey) return o(r.mSpellCalculationKey, c + 1);
    if (p === 'CooldownMultiplierCalculationPart')
      return (unit.haste as number) ?? 100 / (100 + ((unit.abilityHaste as number) || 0));
    if (p === '{b22609db}') return l(r['{91d404a5}']!) + l(r['{b2cd0eb0}']!) * Math.max(0, ((unit.level as number) || 1) - 1);
    if (p === 'NumberCalculationPart') return r.mNumber || 0;
    if (p === 'NamedDataValueCalculationPart') return l(r.mDataValue!);
    if (p === 'EffectValueCalculationPart') return effectAmount(unit, spellIndex, r.mEffectIndex!, deps);
    if (p?.startsWith('ByCharLevel')) return charLevelPart(r, (unit.level as number) || 1);
    if (p === 'StatByCoefficientCalculationPart')
      return nativeStat(unit, r.mStat, r.mStatFormula) * (r.mCoefficient || 0);
    // 移植版补的分支（原包 15 个分支里没有它，见 abilityResource 的注释与压测报告）
    if (p === 'AbilityResourceByCoefficientCalculationPart')
      return (
        abilityResource(
          unit,
          (r.mAbilityResource as number | undefined) ?? 0,
          r.mStatFormula ?? 0,
        ) * (r.mCoefficient || 0)
      );
    if (p === 'StatByNamedDataValueCalculationPart')
      return nativeStat(unit, r.mStat, r.mStatFormula) * l(r.mDataValue!);
    if (p === 'StatBySubPartCalculationPart') return nativeStat(unit, r.mStat, r.mStatFormula) * m(r.mSubpart);
    if (p === 'SumOfSubPartsCalculationPart') return (r.mSubparts || []).reduce<number>((u, d) => u + m(d), 0);
    if (p === 'ProductOfSubPartsCalculationPart') return m(r.mPart1) * m(r.mPart2);
    if (p === 'ClampSubPartsCalculationPart')
      return clamp(
        (r.mSubparts || []).reduce<number>((u, d) => u + m(d), 0),
        r.mFloor ?? -Infinity,
        r.mCeiling ?? Infinity,
      );
    throw new Error('Unsupported native formula ' + p);
  };

  const o = (r: string, c = 0): number => {
    if (c > 30) throw new Error('Native calculation cycle');
    const m = n[r];
    if (!m) throw new Error('Missing native calculation ' + unit.hero!.id + ':' + r);
    let p = m.mModifiedGameCalculation
      ? o(m.mModifiedGameCalculation, c + 1)
      : (m.mFormulaParts || []).reduce<number>((u, d) => u + s(d, c + 1), 0);
    return m.mMultiplier && (p *= s(m.mMultiplier, c + 1)), p;
  };

  return o(calcKey);
}
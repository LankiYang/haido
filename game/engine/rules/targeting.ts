/**
 * targeting —— 可选中判定 与 施法射程
 *
 * 来源：`game-20261017.js`（单行 minified）
 *
 * | 本文件导出            | 原函数 | 原偏移  |
 * |-----------------------|--------|---------|
 * | `canHit`              | `As#canHit` | 3799756（`As` 类 @3798889 体内） |
 * | `enemies`             | `As#enemies` | 3800221（同上） |
 * | `enemyCombatUnits`    | `Ma`   | 3244359 |
 * | `nearbyEnemyHeroes`   | `ig`   | 2542371 |
 * | `isAlive`             | `j9`   | 2306351 |
 * | `castRange`           | `ny`   | 2563794 |
 * | `castRangeBase`       | `pl`   | 3264924 |
 * | `heroOverrideCastRange` | `Qh` | 3260294 |
 * | `tristanaBonusRange`  | `rf`   | 3259946 |
 * | `SELF_RADIUS_SPELLS`  | `hg`   | 2563634 |
 * | `NATIVE_HEROES`       | `Qi`   | 3252540 |
 * | `TEEMO_LIKE_HEROES`   | `Qm`   | 3263228 |
 * | （内部）`$h`          | `$h`   | 3263390 |
 * | （内部）`ry`          | `ry`   | 2566370 |
 * | （内部）`Yo`          | `Yo`   | 3259983 |
 * | （内部）`Qo`/`a5`/`bg`/`vg`/`ju`/`sy` | — | 3264205 / 3264259 / 2566267 / 2566184 / 2566134 / 2566080 |
 * | （内部）`ji`/`mf`/`jm`/`ys` | — | 3264727 / 3264806 / 3264890 / 3264775 |
 *
 * 注意 `canHit` 在原包里是 `As` 的**方法**，读 `this.time` / `this.units` / `this.mapConfig`；
 * 移植版改为 `(game, unit)`，其余表达式逐字保留。
 */
import type { HeroSpellTable, RulesDeps, RulesGame, RulesUnit, Vec, MapConfig } from './deps.ts';
import { clamp, realmId, scaleToUnits, dist } from './geometry.ts';
import { classic, dataValue, spellData, spellRank } from './formula.ts';

/* ------------------------------------------------------------------ *
 * 可选中判定
 * ------------------------------------------------------------------ */

/**
 * 原 `As#canHit(e)` —— 判断 `unit` 能否被选中（能否成为技能/普攻目标）。
 *
 * 规则（分支顺序即优先级）：
 *  1. **不可选中**：`classicUntargetableUntil` / `yiUntargetableUntil` / `itemStasisUntil` 未过期，
 *     或 `fountain`（泉水内 100% 免伤免选中）。
 *  2. **建筑类**（`mapConfig` 存在且单位带 `stage`）：只有 `alive` 且**同队伍里没有更靠前的
 *     `stage`** 才可选中 —— 这就是「防御塔前置」：外塔(stage 0) → 内塔(1) → 水晶(2) →
 *     门牙塔(3) → 枢纽(4)。`order` 字段**不参与**这条分支。
 *  3. **非建筑（英雄/小兵/…）**：`alive`，且
 *     - 若是 `nexus`：同队必须有塔活着才能打（`nexus` 无塔保护时不可打）；
 *     - 若是 `order===0` 的塔：同队不能还有 `order===1` 的塔活着。
 *
 * 已知行为（照搬，未修）：`unit` 为假值（`null`/`undefined`）时整个表达式短路成 `false`
 * 并返回 `false` —— 即 **`canHit(null) === false`**，不是 `true`。
 * （`!e ? !1 : ...`，三元第一个分支是 `!1`。）
 */
export function canHit(game: RulesGame, unit: RulesUnit | null | undefined): boolean {
  return !unit ||
    (unit.classicUntargetableUntil as number) > game.time ||
    (unit.yiUntargetableUntil as number) > game.time ||
    (unit.fountain as boolean) ||
    (unit.itemStasisUntil as number) > game.time
    ? false
    : game.mapConfig && unit.stage !== undefined
      ? Boolean(
          unit.alive &&
            !game.units.some(
              (t) => t.alive && t.team === unit.team && t.stage !== undefined && (t.stage as number) < (unit.stage as number),
            ),
        )
      : Boolean(
          unit.alive &&
            (unit.kind !== 'nexus' ||
              !game.units.some((t) => t.team === unit.team && t.kind === 'tower' && t.alive)) &&
            (!(unit.kind === 'tower' && unit.order === 0) ||
              !game.units.some((t) => t.team === unit.team && t.kind === 'tower' && t.order === 1 && t.alive)),
        );
}

/** 原 `As#enemies(e)`：异队 + 可选中 + 同分域 */
export function enemies(game: RulesGame, unit: RulesUnit): RulesUnit[] {
  return game.units.filter((t) => t.team !== unit.team && canHit(game, t) && sameRealmLocal(unit, t));
}

/** 原 `_0`：同分域（避免 targeting → geometry 之外再多一层导入名冲突） */
function sameRealmLocal(a: RulesUnit, b: RulesUnit): boolean {
  return realmId(a) === realmId(b);
}

/**
 * 原 `Ma=(i,e,t=!1)=>i.enemies(e).filter(a=>t||["hero","minion","clone"].includes(a.kind))`
 * `anyKind=true` 时不过滤兵种。
 */
export function enemyCombatUnits(game: RulesGame, unit: RulesUnit, anyKind = false): RulesUnit[] {
  return enemies(game, unit).filter((a) => anyKind || ['hero', 'minion', 'clone'].includes(a.kind as string));
}

/**
 * 原 `ig=(i,e,t=e,a=1/0)=>i.units.filter(n=>n.alive&&n.kind==="hero"&&n.team!==e.team&&!e.farmOnly
 *   &&i.canHit(n)&&O1(n,t)*vr(i)<=a+n.radius*vr(i))`  @2542371
 *
 * 注意射程比较把两边都乘了 `vr(game)`（= scale），故 `range` 参数单位是**游戏单位**。
 */
export function nearbyEnemyHeroes(game: RulesGame, unit: RulesUnit, origin: Vec = unit, range = Infinity): RulesUnit[] {
  const k = scaleToUnits(game);
  return game.units.filter(
    (n) =>
      n.alive &&
      n.kind === 'hero' &&
      n.team !== unit.team &&
      !unit.farmOnly &&
      canHit(game, n) &&
      dist(n, origin) * k <= range + (n.radius || 0) * k,
  );
}

/** 原 `j9=i=>i&&i.alive!==!1&&i.hp>0` @2306351 */
export function isAlive(unit: RulesUnit | null | undefined): boolean {
  return Boolean(unit && unit.alive !== false && (unit.hp as number) > 0);
}

/* ------------------------------------------------------------------ *
 * 施法射程
 * ------------------------------------------------------------------ */

/**
 * 原 `hg` @2563634 —— 这些英雄的指定技能会**额外加上施法者自身半径**
 * （近战判定体：技能命中以施法者碰撞体为基准外扩）。
 */
export const SELF_RADIUS_SPELLS: Record<string, number[]> = {
  Yuumi: [1],
  TahmKench: [3],
  Irelia: [0],
  XinZhao: [2],
  Vayne: [2],
  MonkeyKing: [2],
  Tristana: [2, 3],
  Diana: [2],
  Mordekaiser: [3],
  Zed: [3],
  Akali: [3],
  JarvanIV: [3],
  LeeSin: [3],
};

/**
 * 原 `Qi=new Set(zo.map(i=>i.id))` @3252540 —— 有本地实现（"native"）的英雄集合。
 * 来源是 `bA` 的 17 项；`Yo(i)=Qi.has(i?.hero?.id)`。
 */
export const NATIVE_HEROES = new Set([
  'Kaisa',
  'Mordekaiser',
  'LeeSin',
  'Yone',
  'Vayne',
  'Tristana',
  'Galio',
  'Ekko',
  'Riven',
  'Irelia',
  'Akali',
  'Diana',
  'Zed',
  'XinZhao',
  'JarvanIV',
  'Aatrox',
  'MonkeyKing',
]);

/** 原 `Qm=new Set(["Teemo","MasterYi","Chogath","Sylas","Veigar"])` */
export const TEEMO_LIKE_HEROES = new Set(['Teemo', 'MasterYi', 'Chogath', 'Sylas', 'Veigar']);

/** 原 `rf=i=>150*Ja((i.level-1)/17,0,1)`（Tristana 被动加射程） */
export function tristanaBonusRange(unit: Pick<RulesUnit,'level'>): number {
  return 150 * clamp((Number(unit.level??1) - 1) / 17, 0, 1);
}

/** 原 `sy=1400`（Yasuo R 的射程兜底） */
const YASUO_R_RANGE = 1400;

/** 原 `ys`/`cf`：`i.spellRanks?.[e]||1`（与 formula.spellRank 同一个 lambda） */
const rank = spellRank;

/** 原 `jm=(i,e=1,t=0)=>i?.[e]??i?.[0]??t` */
function pick(values: number[] | undefined, index = 1, fallback = 0): number {
  return values?.[index] ?? values?.[0] ?? fallback;
}

/** 原 `mf=(i,e,t,a=0)=>ji(i,e)?.data.DataValues?.find(n=>n.name===t)?.values?.[ys(i,e)]??a`
 *  —— 与 `st` 不同，这里是**大小写敏感**的精确匹配。 */
function spellDataValueExact(unit: RulesUnit, index: number, name: string, deps: RulesDeps, fallback = 0): number {
  return spellData(unit, index, deps).DataValues?.find((n) => n.name === name)?.values?.[rank(unit, index)] ?? fallback;
}

/** 原 `vg(i,e)=Xe[i.hero.id]?.spells[t.abilityNames[e]]?.data||{}` */
function heroSpellData(unit: RulesUnit, index: number, deps: RulesDeps): ReturnType<typeof spellData> {
  const t = deps.heroes?.[unit.hero!.id] as HeroSpellTable | undefined;
  return t?.spells[t.abilityNames[index] ?? '']?.data || ({} as ReturnType<typeof spellData>);
}

/** 原 `bg(i,e,t,a)=vg(i,e).DataValues?.find(l=>l.name===t)?.values?.[i.spellRanks?.[e]||1]??a` */
function heroSpellDataValue(unit: RulesUnit, index: number, name: string, fallback: number, deps: RulesDeps): number {
  return heroSpellData(unit, index, deps).DataValues?.find((l) => l.name === name)?.values?.[rank(unit, index)] ?? fallback;
}

/**
 * 原 `ny(i,e,t,a,n,l)` @2563794 —— 最终施法射程。
 *
 * @param game          读 `game.time`（XinZhao 印记判定）
 * @param unit          施法者
 * @param index         技能下标 `0..3`
 * @param target        目标单位（读 `radius`；XinZhao 特例按目标 id 查施法者的印记表）
 * @param baseRange     `castRangeBase(unit, index, deps)` 的结果（原 `pl`）
 * @param rangeMult     原 `pf(game)` = `1 / (mapConfig.scale || 2)`，即 `scaleToMeters(game)`
 *
 * 特例（逐字保留）：
 *  - **Sylas 偷 R**：`index===3 && unit.sylasStolenHero` 时用被偷英雄的 id 参与判定。
 *  - **XinZhao 的 E（index 2）**：目标带印记（`classicXinMarked[target.id] > game.time`）射程
 *    **改写成 1100**（无视传入的 `baseRange`），否则改写成 650。
 *    ⚠ 原式是 `(n = cond ? 1100 : 650)`，即**对形参赋值**再参与后续运算；移植版写成等价的
 *    提前赋值（先改写 `baseRange`），没有改变语义。
 *  - **Galio R（index 3）**：`baseRange * rangeMult`（**不加**双方半径）。
 *  - 其余：`baseRange * rangeMult + target.radius + (SELF_RADIUS_SPELLS 命中时再加自己 radius)`。
 */
export function castRange(
  game: RulesGame,
  unit: RulesUnit,
  index: number,
  target: RulesUnit,
  baseRange: number,
  rangeMult: number,
): number {
  const heroId =
    unit.hero?.id === 'Sylas' && index === 3 && unit.sylasStolenHero
      ? (unit.sylasStolenHero as { id: string }).id
      : unit.hero?.id;
  if (heroId === 'XinZhao' && index === 2) {
    baseRange = ((unit.classicXinMarked as Record<number, number> | undefined)?.[target.id] as number) > game.time ? 1100 : 650;
  }
  return heroId === 'Galio' && index === 3
    ? baseRange * rangeMult
    : baseRange * rangeMult +
        (target.radius || 0) +
        ((SELF_RADIUS_SPELLS[heroId as string]?.includes(index) && unit.radius) || 0);
}

/* ------------------------------------------------------------------ *
 * 基础施法距离表（原 pl + Qh + $h + ry）
 * ------------------------------------------------------------------ */

/** 原 `Qo=i=>["Malphite","RiftHerald"].includes(i?.hero?.id)` */
const isMalphiteLike = (unit: RulesUnit): boolean => ['Malphite', 'RiftHerald'].includes(unit.hero?.id as string);
/** 原 `ju=i=>i?.hero?.id==="Yasuo"||i?.hero?.id==="Sett"` */
const isYasuoOrSett = (unit: RulesUnit): boolean => unit.hero?.id === 'Yasuo' || unit.hero?.id === 'Sett';

/** 原 `a5=(i,e)=>i.hero.id==="Malphite"?[625,0,400,1e3][e]:[475,375,0,1100][e]` */
function malphiteLikeRange(unit: RulesUnit, index: number): number {
  return unit.hero!.id === 'Malphite' ? [625, 0, 400, 1e3][index] ?? 0 : [475, 375, 0, 1100][index] ?? 0;
}

/** 原 `ry(i,e)` —— Yasuo / Sett 的特例表 */
function yasuoOrSettRange(unit: RulesUnit, index: number, deps: RulesDeps): number | null {
  return unit.hero!.id === 'Yasuo'
    ? index === 0
      ? heroSpellDataValue(
          unit,
          0,
          (unit.yasuoStacks as number) >= 2 ? 'TornadoRange' : 'StabRange',
          (unit.yasuoStacks as number) >= 2 ? 1100 : 450,
          deps,
        )
      : index === 1
        ? 400
        : index === 2
          ? 475
          : YASUO_R_RANGE
    : unit.hero!.id === 'Sett'
      ? [0, 805, 490, 400][index] ?? 0
      : null;
}

/** 原 `$h(i,e)` —— Teemo / MasterYi / Chogath / Veigar / Sylas 的特例表 */
function teemoLikeRange(unit: RulesUnit, index: number): number {
  return unit.hero!.id === 'Teemo'
    ? [680, 0, 0, [400, 650, 900][Math.min(2, rank(unit, 3) - 1)] ?? 0][index] ?? 0
    : unit.hero!.id === 'MasterYi'
      ? [600, 0, 0, 0][index] ?? 0
      : unit.hero!.id === 'Chogath'
        ? [950, 650, 0, 175 + Math.min(25, ((unit.feastStacks as number) || 0) * 2.5)][index] ?? 0
        : unit.hero!.id === 'Veigar'
          ? [1050, 950, 725, 650][index] ?? 0
          : [775, 400, (unit.sylasEUntil as number) > 0 ? 800 : 400, 950][index] ?? 0;
}

/**
 * 原 `Qh(i,e)` @3260294 —— 17 个 native 英雄的施法距离特例表。
 * 数据驱动路径落到 `(castRangeDisplayOverride || castRange)[rank] || 0`。
 */
export function heroOverrideCastRange(unit: RulesUnit, index: number, deps: RulesDeps): number {
  const id = unit.hero!.id;
  const c = classic(unit);
  const t = (unit.augmentCurrentTime as number) || 0;
  if (id === 'MonkeyKing') return [0, 300, 650, 315][index] ?? 0;
  if (id === 'Akali') return [550, 0, c.eMark ? 1e4 : 825, (c.rUntil as number) > t ? 715 : 675][index] ?? 0;
  if (id === 'Mordekaiser') return [675, 0, 700, 650][index] ?? 0;
  if (id === 'Yone') return [(c.qStacks as number) >= 2 ? 1e3 : 475, 600, 300, 1e3][index] ?? 0;
  if (id === 'Ekko') return [1075, 1600, 350, 0][index] ?? 0;
  if (id === 'LeeSin') return [(c.qUntil as number) > t ? 1300 : 1100, 700, 450, 375][index] ?? 0;
  if (id === 'Irelia') return [600, 825, 850, 950][index] ?? 0;
  if (id === 'Aatrox') return [c.qStep ? 500 : 625, 825, 300, 0][index] ?? 0;
  if (id === 'Galio') return [825, 475, 650, [4e3, 4e3, 4750, 5500][unit.spellRanks?.[3] || 1]][index] ?? 0;
  if (id === 'Diana') return [900, 200, 825, 475][index] ?? 0;
  if (id === 'XinZhao') return [0, 1e3, 650, 500][index] ?? 0;
  if (id === 'JarvanIV') return [770, 625, 860, 650][index] ?? 0;
  if (id === 'Riven') return [275, 260, 250, 1100][index] ?? 0;
  if (id === 'Kaisa') return [600, 3e3, 0, dataValue(unit, 3, 'RRange', deps)][index] ?? 0;
  if (id === 'Vayne') return [300, 0, 550, 0][index] ?? 0;
  if (id === 'Tristana') return [0, 900, 550 + tristanaBonusRange(unit), 550 + tristanaBonusRange(unit)][index] ?? 0;
  const spell = spellData(unit, index, deps);
  return (spell.castRangeDisplayOverride || spell.castRange)?.[unit.spellRanks?.[index] || 1] || 0;
}

/**
 * 原 `pl(i,e)` @3264924 —— 基础施法距离（单位：**native 单位**）。
 *
 * Sylas 的 R（index 3）若偷到英雄，则**递归**用被偷英雄的 id 再算一次 index 3。
 * 递归时的对象是 `{...unit, hero: sylasStolenHero || sylasBorrowedR}`（浅拷贝，逐字保留）。
 */
export function castRangeBase(unit: RulesUnit, index: number, deps: RulesDeps): number {
  const id = unit.hero!.id;
  if (id === 'Mel') return [950, 0, 1e3, 0][index] ?? 0;
  if (id === 'Yuumi') return [unit.yuumiAttachedTo != null ? 1972.5 : 850, 700, 0, 1100][index] ?? 0;
  if (id === 'Renekton') return [400, 0, 450, 0][index] ?? 0;
  if (id === 'Nasus') return [0, 700, 650, 0][index] ?? 0;
  if (id === 'Camille') return [0, 650, 800, 475][index] ?? 0;
  if (id === 'Fiora') return [400, 750, 0, 500][index] ?? 0;
  if (id === 'Singed') return [0, 1e3, 125, 0][index] ?? 0;
  if (id === 'TahmKench') {
    const a = heroSpellData(unit, index, deps);
    const n = rank(unit, index);
    return index === 0
      ? a?.castRangeDisplayOverride?.[n] ?? 900
      : index === 1
        ? a?.castRange?.[n] ?? 1e3
        : index === 2
          ? 0
          : 300;
  }
  if (id === 'Alistar')
    return index === 0
      ? spellDataValueExact(unit, 0, 'AoERadius', deps, 375)
      : index === 2
        ? spellDataValueExact(unit, 2, 'Radius', deps, 350)
        : index === 3
          ? 0
          : 650;
  if (NATIVE_HEROES.has(id)) return heroOverrideCastRange(unit, index, deps);
  if (id === 'Jax') return [700, 0, 300, 375][index] ?? 0;
  const t = heroSpellData(unit, index, deps);
  return id === 'Sylas' &&
    index === 3 &&
    (unit.sylasStolenHero ||
      (unit.sylasBorrowedR &&
        (unit.jhinChannel || (unit.ahriCharges as number) > 0 || (unit.dariusRRecastUntil as number) > ((unit.augmentCurrentTime as number) || 0))))
    ? castRangeBase({ ...unit, hero: (unit.sylasStolenHero || unit.sylasBorrowedR) as RulesUnit['hero'] }, 3, deps)
    : TEEMO_LIKE_HEROES.has(id)
      ? teemoLikeRange(unit, index)
      : id === 'Jhin'
        ? [550, 2500, 750, 3500][index] ?? 0
        : id === 'Tryndamere'
          ? [0, 850, 650, 0][index] ?? 0
          : id === 'MissFortune'
            ? [550, 0, 1e3, 1400][index] ?? 0
            : isMalphiteLike(unit)
              ? malphiteLikeRange(unit, index)
              : t
                ? id === 'Darius'
                  ? [425, 0, 535, 475][index] ?? 0
                  : isYasuoOrSett(unit)
                    ? (yasuoOrSettRange(unit, index, deps) as number)
                    : id === 'Garen' && index === 3
                      ? 400
                      : id === 'Ahri' && index === 3
                        ? spellDataValueExact(unit, index, 'RDashDistance', deps, 500)
                        : pick(t.castRangeDisplayOverride, rank(unit, index), pick(t.castRange, rank(unit, index)))
                : 0;
}

/** 原 `pf=i=>1/(i.mapConfig?.scale||2)`（与 `geometry.scaleToMeters` 同一 lambda，此处再导出一次方便调用方） */
export { scaleToMeters as rangeMultiplier } from './geometry.ts';

/** 原 `Ji`/`Ju` 之类"能否以此技能指定该目标"的判定不在本次移植范围（见 README） */
export type { MapConfig };
/**
 * 技能规格（SpellSpec）—— 把官方 spell 元数据整理成可编程的规格
 *
 * ## 数据来源（唯一真源）
 * `data/heroes.json`（`tools/server/tools/extract-heroes.ts` 从镜像客户端主包
 * `_recon2/game-20261017.js` 提取）。本模块**不读客户端包**、不引入任何外部数值。
 * 51 个英雄 × 4 个技能 = 204 条 `skills[i]`，另有 `passive`。
 * 压缩名反查所需的词表也因此**只取自 heroes.json 自己**（见下节）。
 *
 * ## `{hex}` 压缩名（FNV-1a 32 位）的还原
 * 官方 `SpellDataResource` 有一部分字段是以 **32 位哈希**落盘的，导出成 JS 后是
 * `mDataValue: "{03da00f9}"`、`mSpellCalculations: { "{bcc89a20}": … }` 这种形态。
 * 哈希算法经站内数据逐字节对拍确认：**FNV-1a 32 位，输入为名字的小写 UTF-8 字节**
 * （对拍表见 `spell-hash.ts` 的文件头）。
 *
 * 本模块在归一化资源时做**一件事**：把 `mDataValue` 的压缩名换成**本技能自己的
 * `DataValues[].name`**（词表就是本资源，所以换出来的名字必定能查到值）。实测
 * **206/206 处全部还原，0 处残留**。改前 Lux Q 的
 * `evalSpellCalculation(Lux, 0, '{bcc89a20}', spellDeps())` 返回 0，改后返回 117.5
 * （公式本体没动：rank1 `BaseDamage=80` + `APRatio=0.75` × AP 50）。
 *
 * **没有还原**的两类，理由写清楚，避免后来者误当成漏做：
 *   - `mSpellCalculations` 的**压缩键名**（154 个里只有 57 个能反查出可读名，其余 97 处 /
 *     92 个哈希的名字在 heroes.json 的 2583 个字符串/键名里从未以可读形式出现过；另有 16 个
 *     哈希对应多个仅大小写不同的同值名、按算法本就等价）。**不还原**的原因：`cast.ts` 的选键与
 *     `evalSpellCalculation` 的查表都是按原始键名取值，改名等于改契约，且
 *     `test/cast.check.ts` 明确断言 Ashe W 的 `calcKeys` 就是 1 个压缩名。
 *     改不了的部分用 `calcKeyNames`（只读报告）与 `gaps` 暴露。
 *   - `mSpellCalculationKey` / `mModifiedGameCalculation` / `mConditionalGameCalculation` /
 *     `mDefaultGameCalculation`（共 37 处，指向的也是**计算键**）同理原样保留；
 *     实测这 37 处**全部命中本技能自己的 `mSpellCalculations` 键**，结构上本来就自洽。
 *   - `__type`（461 处压缩类型名）与 `mBuffName` / `mUnit` 等不属于技能伤害链路，未处理。
 *     `__type` 实测无法用同名哈希还原（`{0a0eddc9}` ≠ `fnv1a32("SpellDataValueVector")`），
 *     **未确定**它属于哪个名字空间。
 *
 * ## 单位口径
 * 逻辑地图单位 = native 值 × `meta.units.nativeUnitsMultiplier`
 * （`0.21084547573158785`，与 `meta.units.formulas.mapValue` 的 `1 / mapScale` 同值；
 *  `mapScale = 4.742809854137102`）。**一律从 meta 读，不写死系数**。
 * 换算只用于 `missileSpeed` / `castRadius` / `mLineWidth` / `castConeDistance` / 以及
 * 少数 fallback 的 `castRange` —— 这四项只有 native 口径。
 *
 * ## `castRangeByRank` 的口径选择
 * 数据里有两种口径，且**并不是同一个量**：
 *   - `skills[i].castRangeByRank`：就是 `data.castRange` 的 rank1..5 切片（152/152 逐项相等），
 *     native 单位，**覆盖前**的原始值，大量技能带 `25000`/`10000` 这类「无限射程」哨兵。
 *   - `skills[i].castRangeClientMap`：客户端 `pl()`（见 `rules/targeting.ts` 的 `castRangeBase`）
 *     的输出换算成地图单位（152/152 满足 `castRangeClientMap = castRangeClientNative × 系数`）。
 *     它把 `pl()` 里那些逐英雄硬编码表（17 个 native 英雄、Teemo 类、MissFortune/Jhin/…）
 *     也算进去了 —— **这才是对局里真正执行的射程**。
 * 两者在 152 个技能里有 85 个不一致（多为 25000 哨兵 vs 硬编码实数）。
 * 本模块**取客户端口径**，理由：服务端是权威端，要复现的是客户端实际执行的射程；
 * 原始值只是「覆盖前」的素材。每处不一致都记进 `gaps`，原始值仍原样保留在 `resource` 里。
 * ⚠ 若下游直接调 `rules.castRangeBase()` / `rules.castRange()`，那份表才是权威口径；
 *   本字段是给「不接规则层」的快速路径用的等价表。
 *
 * ## DataValues → values 的口径
 * `heroes.json` 的 `DataValues[i]` 形状是 `{name, raw[7], byRank[5]}`（**没有 `values`**）。
 * 实测 `byRank[i] === raw[i+1]`（940/940，无例外），即 `raw` 是 **1 基**数组：
 * `raw[rank]` 就是 rank 级的取值。`rules/formula.ts` 的 `dataValue()` 读的是
 * `values[spellRank]`（同样是 1 基），所以本模块直接把 `values = raw` —— 与原包同口径，
 * 不做任何重排。`byRank` 也原样保留。只有 `raw` 缺失时才用 `[0, ...byRank]` 重建
 * （`values[0]` 无依据，填 0，并在 `gaps` 里记一笔）。
 * `mEffectAmount[].value`（1 基、7 项）、`Cooldown.values`（1 基、7 项）、`cooldownTime`（1 基）
 * 原样透传；`mana` 是 **0 基**（`rules.spellManaCost` 读 `mana[rank-1]`），也原样透传。
 *
 * ## 推不出来的字段（见每个 SpellSpec 的 `gaps`）
 * - 原始表没有可靠的伤害类型枚举，主伤害类型由本地规则提供。回程和混合伤害另行处理。
 * - **没有一槽缺 `data`**（R23-F 复算：全 204 槽 `dataSource` 都是 `official`、`resource = null` 的 **0 槽**；
 *   本文档早先写的「40 个技能没有 data（10 个 client-only 英雄 × 4）」与实测不符，已作废）。
 *   仍为真的是 **`calcKeys` 为空 34 槽 / 24 个英雄**（R23-D 独立复算：Garen, Yasuo, Darius, ElderDragon,
 *   Ryze, DrMundo, RiftHerald, BaronNashor, Tryndamere, Teemo, MasterYi, Veigar, Mordekaiser, Vayne,
 *   Tristana, Zed, Aatrox, MonkeyKing, Karthus, Alistar, Fiora, Singed, Nasus, Camille）—— 这些槽选不出伤害键。
 * - **`maxRank` 自 R23-F 起不再由冷却表推**：全 204 槽都有值（51 个 R 槽 = 3，153 个 Q/W/E 槽 = 5）。
 *   口径是**源站的加点上限按槽位给**：客户端 `canUpgrade`（bundle @3676734）里没有任何按英雄/技能查表的项
 *   ⇒ Q/W/E 上限 5、R 上限 3；真机快照 `_recon2/reports/state-schema.json` 的 Jax `spellRanks:[5,5,5,3]` 印证。
 *   旧实现按「冷却表尾部去重」削减长度，凡**冷却逐级不变**的技能都被削到 1（55 槽），其中 Teemo R 的射程因此被
 *   压平成 1 级值 —— 这是 R23-F 修掉的唯一运行时可复现后果。`maxRank = null` 的槽现在为 **0**
 *   （旧口径的 5 槽是 Lux Q / RiftHerald E、R / MasterYi W / Yuumi E，成因是官方记录同时缺 `Cooldown` 与
 *   `cooldownTime` 两个键，不是缺 `data`）。下面的兜底分支保留，以防 heroes.json 换版本。
 * - **`castTime` / `totalTime`**：原字段缺失时按 0 处理并在 gaps 记一笔（`spellCastTime` 缺 79 个）。
 *
 * ## 与规则层的接缝
 * `heroSpellTable()` 产出的就是 `rules/deps.ts` 的 `HeroSpellTable`：
 * `abilityNames[0..3]` = Q/W/E/R 在 `spells` 里的键名；`spells[name] = { data }`（**包一层**）；
 * `passive` **直接是资源对象**（`heroes.json` 的 `passive.data` 才是本体）。
 * 40 个没有 `data` 的技能仍然占一个键，值是 `{ data: {} }` —— 与客户端 `?.data || {}` 的兜底同行为。
 * 它们的 `abilityNames` 用**合成键名**（`<HeroId>_<Q|W|E|R>`），因为 `skills[i].spellId` 是 null。
 */

import {gameData} from './data-source.ts'
import type { AugmentEntry, DataValue, HeroSpellTable, RulesDeps, SpellResource } from './rules/index.ts';
import { heroIds as playableHeroIds } from './heroes.ts';
import { AUGMENTS } from './augments.ts';
import { buildHashNameIndex, readableCalcKeys, resolveDataValueRefs, isHashedRef } from './spell-hash.ts';
import type { HashNameIndex } from './spell-hash.ts';

const DATA_FILE = 'heroes.json';

/* ------------------------------------------------------------------ *
 * 契约类型
 * ------------------------------------------------------------------ */

/** 归一化后的施法形状 */
export type SpellShape = 'self' | 'unit' | 'location' | 'direction' | 'cone' | 'area' | 'selfAoe';

export interface SpellSpec {
  heroId: string;
  slot: number; // 0..3
  key: 'Q' | 'W' | 'E' | 'R';
  spellId: string;
  name: string; // cnName
  desc: string; // cnDesc
  shape: SpellShape;
  /** 超出射程是否夹到最大距离（LocationClamped / AreaClamped 为 true） */
  clamped: boolean;
  maxRank: number;
  cdByRank: number[]; // 秒，按 1..5 级
  manaByRank: (number | null)[];
  castRangeByRank: (number | null)[]; // 逻辑（地图）单位
  radiusByRank: number[] | null; // 逻辑单位
  coneAngle: number | null; // 度
  coneDistance: number | null; // 逻辑单位
  lineWidth: number | null; // 逻辑单位
  /**
   * R35：导弹自身的碰撞宽度（`mMissileSpec.mMissileWidth`，逻辑单位）。
   * Direction 形状的**飞行导弹**用它做途中碰撞半径（半宽 = `missileWidth/2`）；
   * 与 `lineWidth`（技能线宽，仅线段判定用）不是同一个字段。
   */
  missileWidth: number | null;
  /**
   * R36：`mMissileSpec.behaviors[].__type` 原样（如 `CastOnHit` / `DestroyOnHit` /
   * `DestroyOnMovementComplete`）。投递描述符用它决定「命中后是否继续飞（穿透）」。
   * 没有 `mMissileSpec` 时为空数组（≠「没有行为」，而是数据未声明）。
   */
  missileBehaviors: string[];
  missileSpeed: number | null; // 逻辑单位/秒
  castTime: number; // 秒
  totalTime: number; // 秒
  tags: string[]; // spellTags 原样
  /** 从 data（SpellDataResource）或标签推导；推不出来就是 null，**不猜** */
  damageType: 'physical' | 'magic' | 'true' | null;
  /** data.mSpellCalculations 的键名列表（**原样，含 `{hex}` 压缩键**） */
  calcKeys: string[];
  /**
   * 与 `calcKeys` 逐位对应的可读名：非压缩键就是键名本身，压缩键能反查出名字时给名字，
   * 反查不到给 `null`（**只读报告，不参与求值**；见 `spell-hash.ts` 的 `readableCalcKeys`）。
   * 实测 154 个压缩键里 57 个有可读名、97 处（92 个哈希）查不到（名字在站内数据里从未以可读形式出现）。
   */
  calcKeyNames: (string | null)[];
  /** 喂给 rules.evalSpellCalculation 用的原始资源（归一化过 DataValues.values 与 `{hex}` 压缩名） */
  resource: SpellResource | null;
  /** 这个技能拿不到/没法确定的东西，逐条写清楚 */
  gaps: string[];
}

/* ------------------------------------------------------------------ *
 * heroes.json 的原始形状（只声明本模块读到的字段）
 * ------------------------------------------------------------------ */

interface RawRankPair {
  rank1: number;
  rank5: number;
}

interface RawSkill {
  slot: number;
  key: 'Q' | 'W' | 'E' | 'R';
  cnName?: string;
  cnDesc?: string;
  cdPt?: number | null;
  manaPt?: number | null;
  spellId?: string | null;
  cdByRank?: number[] | null;
  maxRank?: number | null;
  manaByRank?: (number | null)[] | null;
  castRangeByRank?: number[] | null;
  castRangeClientNative?: RawRankPair | null;
  castRangeClientMap?: RawRankPair | null;
  targetType?: string;
  missileSpeed?: number | null;
  spellCastTime?: number | null;
  spellTotalTime?: number | null;
  castConeAngle?: number | null;
  castConeDistance?: number | null;
  castRadius?: number[] | null;
  mLineWidth?: number | null;
  spellTags?: string[] | null;
  unknowns?: string[] | null;
  data?: Record<string, unknown> | null;
}

interface RawPassive {
  spellId?: string | null;
  data?: Record<string, unknown> | null;
}

interface RawHero {
  id: string;
  base?: Record<string, unknown>;
  skills: RawSkill[];
  passive?: RawPassive | null;
}

interface HeroesFile {
  meta: {
    units?: {
      mapScale?: number;
      nativeUnitsMultiplier?: number;
      formulas?: Record<string, string>;
    };
  };
  heroes: Record<string, RawHero>;
}

let fileCache: HeroesFile | null = null;

function heroesFile(): HeroesFile {
  if (fileCache) return fileCache;
  const raw = JSON.parse(gameData(DATA_FILE)) as HeroesFile;
  if (!raw?.heroes || typeof raw.heroes !== 'object') {
    throw new Error(`[spells] ${DATA_FILE} 缺少 heroes 表，无法构建技能规格`);
  }
  fileCache = raw;
  return raw;
}

let hashIndexCache: HashNameIndex | null = null;

/**
 * 名字词表（`{hex}` 压缩名 → 可读名），由 **heroes.json 自己**的全部字符串值与键名建成。
 * 只读、进程内缓存；**不读客户端主包**（与文件头「唯一真源」一致）。
 */
export function hashNameIndex(): HashNameIndex {
  if (!hashIndexCache) hashIndexCache = buildHashNameIndex(heroesFile().heroes);
  return hashIndexCache;
}

/* ------------------------------------------------------------------ *
 * 单位换算（系数一律取自 meta）
 * ------------------------------------------------------------------ */

let multCache: number | null = null;

/**
 * native → 逻辑地图单位的系数。
 * 取 `meta.units.nativeUnitsMultiplier`；若该字段缺失，退而用同表的 `1 / meta.units.mapScale`
 * （meta.units.formulas.mapValue 写明的就是这条公式）。两者都没有则**报错**，绝不写死系数。
 */
export function nativeToMap(): number {
  if (multCache !== null) return multCache;
  const u = heroesFile().meta?.units;
  const direct = u?.nativeUnitsMultiplier;
  if (typeof direct === 'number' && direct > 0) return (multCache = direct);
  const scale = u?.mapScale;
  if (typeof scale === 'number' && scale > 0) return (multCache = 1 / scale);
  throw new Error('[spells] heroes.json 的 meta.units 既没有 nativeUnitsMultiplier 也没有 mapScale，无法换算单位');
}

/** 逻辑地图单位 → native（自测里用来核对口径） */
export function mapToNative(value: number): number {
  return value / nativeToMap();
}

const toMap = (native: number): number => native * nativeToMap();

/* ------------------------------------------------------------------ *
 * 资源归一化（给规则层用）
 * ------------------------------------------------------------------ */

const normalizedCache = new WeakMap<object, SpellResource>();

/**
 * 把 `data`（SpellDataResource）归一化成规则层能直接吃的形状：
 *   1. 给每个 `DataValues[i]` 补上 `values`（rules 读的是 `values[rank]`，1 基）；
 *   2. 把 `mDataValue` 的 `{hex}` 压缩名还原成可读名（见 `spell-hash.ts`）。
 *
 * 第 2 步的必要性：官方 data 里公式树引用的是 `{03da00f9}` 这种压缩名，而 `DataValues[]` 条目
 * 叫 `BaseDamage`；规则层 `dataValue()` 是按名字字符串查的，名字对不上就静默取 0
 * （Lux Q：`evalSpellCalculation(Lux, 0, '{bcc89a20}', spellDeps())` 在还原前返回 0）。
 * 还原只做「压缩名 → 本技能 `DataValues[].name`」这一件事，**不动公式、不动数值**；
 * 词表就是本资源自己的 DataValues 名，所以换出来的名字必定能在同一个技能里查到值。
 * 实测 206/206 处 `mDataValue` 引用都能这样还原，未还原 0 处。
 *
 * `raw` / `byRank` 原样保留，其余字段逐字透传（规则层的 `castRange` / `Cooldown.values` /
 * `cooldownTime` / `mana` / `mEffectAmount[].value` 都还在原处）。
 */
function normalizeResource(data: Record<string, unknown>): SpellResource {
  const hit = normalizedCache.get(data);
  if (hit) return hit;
  const out: Record<string, unknown> = { ...data };
  const dvs = data.DataValues;
  if (Array.isArray(dvs)) {
    out.DataValues = dvs.map((item) => {
      const dv = item as DataValue & { raw?: unknown; byRank?: unknown };
      const copy: Record<string, unknown> = { ...dv };
      if (Array.isArray(dv.raw)) copy.values = dv.raw; // raw[rank] 即 rank 级取值（1 基）
      else if (Array.isArray(dv.byRank)) copy.values = [0, ...(dv.byRank as number[])]; // 仅 byRank 时重建，values[0] 无依据
      return copy;
    });
  }
  // 压缩名还原放在补 values 之后：词表只认 `DataValues[].name`，与 values 无关
  const { value } = resolveDataValueRefs(out);
  const res = value as SpellResource;
  normalizedCache.set(data, res);
  return res;
}

/* ------------------------------------------------------------------ *
 * gaps 分类前缀（自测按前缀汇总）
 * ------------------------------------------------------------------ */

const GAP_MISSING = '[数据缺失]';
const GAP_MEASURE = '[口径]';
const GAP_FORMULA = '[公式]';
const GAP_UNKNOWN = '[未确定]';
const GAP_SOURCE = '[源数据]';

/**
 * 官方 `missileSpeed` 的「无弹道」占位阈值。
 * 依据：heroes.json 204 个槽位里 `missileSpeed ≤ 20` 的 63 槽 **100% 没有 `mMissileSpec`**，
 * 而有 `mMissileSpec` 的 26 槽最小值为 1200（零反例）；20 native/秒 = 4.217 地图单位/秒，
 * 比英雄移速（`meta.units.measured.GalioL3.baseMoveSpeed = 71.687`）慢 17 倍。
 * 复现见 tmp-deploy/R23C-quant.mjs 与 tmp-deploy/R23C-逐槽对照表.md。
 */
const MISSILE_SPEED_SENTINEL_MAX = 20;

/**
 * 官方 `castRadius` 的「无半径 / 全图」占位阈值。
 * 依据：204 槽里 `castRadius[1]` 的合法上界是 1000 native（4 槽），25000 是其 25 倍；
 * 客户端只把它当圈选 UI 半径（唯一的 2 个消费点都是 `a.castRadius?.[1] || 100`）。
 */
const CAST_RADIUS_SENTINEL_MIN = 25000;

/* ------------------------------------------------------------------ *
 * 形状映射
 * ------------------------------------------------------------------ */

/** `targetType` → 归一化形状。实测 204 个技能全覆盖这 9 个取值。 */
const SHAPE_BY_TARGET_TYPE: Record<string, SpellShape> = {
  Self: 'self',
  SelfAoe: 'selfAoe',
  Unit: 'unit',
  Location: 'location',
  LocationClamped: 'location',
  Direction: 'direction',
  Cone: 'cone',
  Area: 'area',
  AreaClamped: 'area',
};

/* ------------------------------------------------------------------ *
 * 公式可求值性静态扫描
 *
 * `rules/formula.ts` 的 `evalSpellCalculation` 只实现了一部分部件；遇到没实现的会抛错
 * （`Unsupported native formula <type>` / `Unsupported native stat <id>`）。
 * 这里静态扫一遍把「会抛」的能力标出来，写进 gaps —— 于是下游拿到某个技能时不必先试错。
 * ------------------------------------------------------------------ */

/** `evalSpellCalculation` 的 `s()` 里真正实现了的部件类型（`ByCharLevel*` 前缀也是实现的） */
const SUPPORTED_PART_TYPES = new Set([
  'CooldownMultiplierCalculationPart',
  '{b22609db}',
  'NumberCalculationPart',
  'NamedDataValueCalculationPart',
  'EffectValueCalculationPart',
  'StatByCoefficientCalculationPart',
  'StatByNamedDataValueCalculationPart',
  'StatBySubPartCalculationPart',
  'SumOfSubPartsCalculationPart',
  'ProductOfSubPartsCalculationPart',
  'ClampSubPartsCalculationPart',
  // R7 新增（Ryze Q/W/E 需要）。原包的 `Pa` **没有**这个分支，是移植版按证据补的扩展：
  // 实现在 `rules/formula.ts` 的 `abilityResource()`（部件分支在 `s()` 里）；
  // 取证见 `tmp-deploy/R7-formula-evidence.md` §2（6 个使用点 / §2.3 公式 2 = 额外 / §2.4 池 = 法力）。
  'AbilityResourceByCoefficientCalculationPart',
]);

/** `rules/formula.ts` 的 `nativeStat()` 映射表里有的 statId（其余会抛 Unsupported native stat） */
const SUPPORTED_NATIVE_STATS = new Set([
  0, 2, 4, 6, 8, 9, 12,
  // R7 新增：1 = 护甲（Malphite W/E 的 3 处 mStat:1）。实现在 `rules/formula.ts` 的 `nativeStat()`
  // 映射表（`1: unit.armor`）；取证见 `R7-formula-evidence.md` §3.2（443058/443059 双胞胎物品）。
  1,
]);

function scanFormulaGaps(res: SpellResource, gaps: string[]): void {
  const calcs = res.mSpellCalculations;
  if (!calcs) return;

  const badParts = new Set<string>();
  const badStats = new Set<number>();
  const missingRefs = new Set<string>();
  const calcKeys = new Set(Object.keys(calcs));

  const walk = (o: unknown): void => {
    if (Array.isArray(o)) {
      for (const v of o) walk(v);
      return;
    }
    if (!o || typeof o !== 'object') return;
    const r = o as Record<string, unknown>;
    const t = r.__type;
    // 只把「公式部件」当作部件看：SpellEffectAmount / GameCalculation / Breakpoint 等是别的层
    if (typeof t === 'string' && (t.endsWith('CalculationPart') || t === '{b22609db}')) {
      if (!SUPPORTED_PART_TYPES.has(t) && !t.startsWith('ByCharLevel')) badParts.add(t);
    }
    if (typeof r.mStat === 'number' && !SUPPORTED_NATIVE_STATS.has(r.mStat)) badStats.add(r.mStat);
    for (const key of ['mSpellCalculationKey', 'mModifiedGameCalculation'] as const) {
      const ref = r[key];
      if (typeof ref === 'string' && !calcKeys.has(ref)) missingRefs.add(ref);
    }
    for (const v of Object.values(r)) walk(v);
  };
  walk(calcs);

  if (badParts.size) {
    gaps.push(`${GAP_FORMULA} mSpellCalculations 含规则层未实现的公式部件 [${[...badParts].join(', ')}]，evalSpellCalculation 遇到会抛 Unsupported native formula`);
  }
  if (badStats.size) {
    gaps.push(`${GAP_FORMULA} mSpellCalculations 含规则层未支持的属性 id [${[...badStats].join(', ')}]，nativeStat 会抛 Unsupported native stat`);
  }
  if (missingRefs.size) {
    gaps.push(`${GAP_FORMULA} mSpellCalculations 引用了不存在的命名计算 [${[...missingRefs].join(', ')}]，evalSpellCalculation 会抛 Missing native calculation`);
  }
}

/* ------------------------------------------------------------------ *
 * 施法距离
 * ------------------------------------------------------------------ */

/** raw 里 >= 10000 的射程值在本包里是「无限/全球」哨兵（25000 / 10000 各若干），不是真实距离 */
function isSentinelRange(native: number): boolean {
  return native >= 10000;
}

/**
 * 逐级施法距离（逻辑地图单位）。口径见文件头：取客户端 `pl()` 的产物 `castRangeClientMap`。
 * @param maxRank 已定好的最大技能等级（用来判断 rank5 锚点落在第几级）
 */
function castRangeByRank(s: RawSkill, maxRank: number, gaps: string[]): (number | null)[] | null {
  const cm = s.castRangeClientMap;
  const raw = s.castRangeByRank;

  // 口径冲突时逐条记录（只记 rank1 一处，避免同一技能刷 5 条）
  if (raw && cm) {
    const rawMap = raw[0] == null ? null : toMap(raw[0]);
    if (rawMap !== null && Math.abs(rawMap - cm.rank1) > Math.max(0.01, Math.abs(cm.rank1) * 0.01)) {
      gaps.push(
        `${GAP_MEASURE} 施法距离口径不一致：raw data.castRange rank1=${raw[0]}（native，换算 ${rawMap.toFixed(2)} 地图单位）` +
          ` vs 客户端 pl() rank1=${cm.rank1}（地图单位）；已取客户端值（raw 多为覆盖前哨兵或硬编码表的输入）`,
      );
    }
  }

  if (!cm) {
    if (!raw) {
      gaps.push(`${GAP_MISSING} castRangeClientMap / castRangeByRank 都缺失，施法距离未知`);
      return null;
    }
    return raw.map((v) => (v == null ? null : toMap(v)));
  }

  if (cm.rank1 === cm.rank5) {
    const v = cm.rank1;
    return [v, v, v, v, v];
  }

  // rank1 ≠ rank5 的槽（口径：全 204 槽里 4 个 —— Kaisa.R / Galio.R / TahmKench.W / Teemo.R）。
  // 若 raw 是真实值（非哨兵）**且其 rank1 与客户端 pl() 的 rank1 对得上**，它给的就是逐级形状 → 直接用；
  // 否则按两个锚点线性插值。
  // 「rank1 要对得上」这道闸不可省：raw 与 pl() 是**两套口径**，rank1 不符时整条 raw 的基线就是错的
  // （Teemo.R：data.castRange rank1=600 native vs pl rank1=400 native），照抄 raw 会把客户端真值覆盖掉。
  const rawUsable = !!(raw && raw.some((v) => v != null && v > 0 && !isSentinelRange(v)));
  if (
    rawUsable &&
    raw![0] != null &&
    Math.abs(toMap(raw![0]) - cm.rank1) <= Math.max(0.01, Math.abs(cm.rank1) * 0.01)
  ) {
    return raw!.map((v) => (v == null ? null : toMap(v)));
  }
  const last = Math.max(1, Math.min(5, maxRank));
  const out: number[] = [];
  for (let rank = 1; rank <= 5; rank++) {
    const at = Math.min(rank, last);
    out.push(cm.rank1 + ((cm.rank5 - cm.rank1) * (at - 1)) / Math.max(1, last - 1));
  }
  gaps.push(
    rawUsable
      ? `${GAP_MEASURE} 客户端 pl() 给了 rank1=${cm.rank1} / rank${last}=${cm.rank5} 两个锚点；` +
          `data.castRange 另有逐级值（rank1=${raw![0]} native）但与 pl() 的 rank1 不符 ⇒ 已弃用 raw，rank2..${last} 由线性插值补出`
      : `${GAP_MEASURE} 客户端只给了 castRangeClientMap 的 rank1=${cm.rank1} / rank${last}=${cm.rank5} 两个锚点，` +
          `rank2..${last} 由线性插值补出（data.castRange 是哨兵，无逐级依据）`,
  );
  return out;
}

/* ------------------------------------------------------------------ *
 * 单个技能 → SpellSpec
 * ------------------------------------------------------------------ */

/**
 * 施法/动画窗口的时长口径。
 *
 * 原站实测（R25，自定义房全量 state，取 `animUntil - time`；采样误差 ≤ 一帧）：
 *   · Jinx Q/W/E 实测 0.216、R 实测 0.566；heroes.json 的 `spellCastTime` 是
 *     0.485 / 0.25 / 0.375 / 0.25（只有 W 对得上），而资源里的 `mCastTime` 是
 *     0.25 / 0.25 / 0.25 / 0.6 —— 四槽全对，`castUntil` 实测 0.566 也一致。
 *     ⇒ 说明驱动施法锁定与施法动画的是 `mCastTime`，不是 `spellCastTime`。
 *   · 没有 `mCastTime` 的技能（Alistar W 0.472 / `spellCastTime` 0.5056、Lux R 1.342 / 1.375、
 *     Ashe 四槽 0.217 / 0.25）用 `spellCastTime` 逐一对得上 ⇒ 退回它。
 *   · Fiora W 的 `mCastTime` 是 0.01（≈0）但实测窗口 0.3、`spellCastTime` 0.25 ⇒
 *     0.01 是「瞬发」标记而不是时长，低于 0.1 一律当没有（已记进 GAP-INDEX）。
 *
 * 仍有对不上的样本（Galio E 实测 0.5 / spellCastTime 0.4、Garen Q 实测 0.217 / 0.52、
 * 电脑英雄一律约 0.5），成因未逆出 ⇒ GAP-INDEX 记账，不在这里硬凑。
 */
function pickCastTime(spellCastTime: number | null, resource: SpellResource | null): number {
  const m = (resource as { mCastTime?: unknown } | null)?.mCastTime;
  if (typeof m === 'number' && Number.isFinite(m) && m >= 0.1) return m;
  return spellCastTime ?? 0;
}

// 主段伤害，按本项目的技能表分类。强化普攻、回程弹和独立持续阶段保留各自的计算规则。
const physicalSlots: Readonly<Record<string, string>> = {
  Ashe:'QW', Ezreal:'Q', Garen:'QE', Jinx:'QWR', Yasuo:'QR', Sett:'QWER',
  Darius:'QW', DrMundo:'E', RiftHerald:'QWR', MissFortune:'QR', Tryndamere:'E',
  Jhin:'QWR', MasterYi:'Q', Jax:'Q', Kaisa:'Q', LeeSin:'QR', Yone:'QWR',
  Vayne:'QE', Tristana:'E', Riven:'QWER', Irelia:'QW', Zed:'QER', XinZhao:'QWR',
  JarvanIV:'QR', Aatrox:'QW', MonkeyKing:'QR', Fiora:'QE', Renekton:'QWE',
  Nasus:'Q', Camille:'QWE',
};
const trueSlots = new Set(['Garen.R','Darius.R','Chogath.R','MasterYi.E','Vayne.W','Yone.E']);

function mainDamageType(hero: string, key: string): NonNullable<SpellSpec['damageType']> {
  if (trueSlots.has(hero + '.' + key)) return 'true';
  return physicalSlots[hero]?.includes(key) ? 'physical' : 'magic';
}

const specCache = new Map<string, SpellSpec>();

function buildSpec(heroId: string, s: RawSkill): SpellSpec {
  const gaps: string[] = [];
  const targetType = s.targetType ?? '';
  const shape = SHAPE_BY_TARGET_TYPE[targetType];
  if (!shape) {
    // targetType 实测全覆盖；出现新取值说明 heroes.json 换了版本，宁可炸也别静默错配形状
    throw new Error(`[spells] ${heroId} slot ${s.slot} 的 targetType "${targetType}" 没有对应的 SpellShape`);
  }

  const data = s.data ?? null;
  const resource = data ? normalizeResource(data) : null;

  // maxRank：源站上限按槽位给（Q/W/E=5、R=3，见文件头）；下面的兜底只在 heroes.json 换版本时才可能触发
  let maxRank = s.maxRank ?? null;
  if (maxRank == null) {
    maxRank = 5;
    gaps.push(`${GAP_MISSING} heroes.json 未给出 maxRank（自 R23-F 起本应恒有值），暂按 5 级处理：**无依据**，下游可覆盖`);
  }

  // 冷却：缺失时只保留「1 级值」这一条已知信息（长度 1 的数组），不补齐 2..5
  let cdByRank: number[];
  if (Array.isArray(s.cdByRank)) {
    cdByRank = [...s.cdByRank];
  } else if (typeof s.cdPt === 'number') {
    cdByRank = [s.cdPt];
    gaps.push(`${GAP_MISSING} heroes.json 未给出逐级冷却表（cdByRank=null），cdByRank 只含 1 级值 cdPt=${s.cdPt}`);
  } else {
    cdByRank = [];
    gaps.push(`${GAP_MISSING} 冷却完全未知（cdByRank 与 cdPt 都缺失）`);
  }

  // 消耗：同冷却
  let manaByRank: (number | null)[] | null;
  if (Array.isArray(s.manaByRank)) {
    manaByRank = [...s.manaByRank];
  } else if (typeof s.manaPt === 'number') {
    manaByRank = [s.manaPt];
    gaps.push(`${GAP_MISSING} heroes.json 未给出逐级消耗表（manaByRank=null），manaByRank 只含 1 级值 manaPt=${s.manaPt}`);
  } else {
    manaByRank = null;
    gaps.push(`${GAP_MISSING} 消耗完全未知（manaByRank 与 manaPt 都缺失）`);
  }

  // 缺 data 的技能：所有 data 派生字段都无从谈起
  if (!data) {
    gaps.push(`${GAP_MISSING} 客户端数据里没有该技能的 SpellDataResource（heroes.json 的 skills[i].data 为 null）；冷却/消耗/射程等只剩 Pt 模板的 1 级值`);
  }

  // abilityName：40 个 client-only 技能没有 spellId
  let spellId = s.spellId ?? null;
  if (!spellId) {
    spellId = `${heroId}_${s.key}`;
    gaps.push(`${GAP_MISSING} heroes.json 没有该技能的官方 abilityName（spellId=null），heroSpellTable 用合成键名 "${spellId}"`);
  }

  if (resource) {
    scanFormulaGaps(resource, gaps);
    const dvs = (data?.DataValues as { name?: string; raw?: unknown; byRank?: unknown }[] | undefined) ?? [];
    const emptyDv = dvs.filter((dv) => !Array.isArray(dv.raw) && !Array.isArray(dv.byRank));
    if (emptyDv.length) {
      gaps.push(
        `${GAP_MISSING} DataValues 有 ${emptyDv.length} 项既无 raw 也无 byRank（${emptyDv.map((dv) => dv.name).join(', ')}），` +
          `规则层的 values 查不到值（会落 fallback 0）`,
      );
    }
  }

  const castRange = castRangeByRank(s, maxRank, gaps);

  // castRadius 在本包里恒为 7 项常数组（128/128 逐项相同），所以逐级就是同一个值
  const radiusNativeRaw = Array.isArray(s.castRadius) ? (s.castRadius[1] ?? s.castRadius[0]) : null;
  const radiusSentinel = typeof radiusNativeRaw === 'number' && radiusNativeRaw >= CAST_RADIUS_SENTINEL_MIN;
  if (radiusSentinel) {
    gaps.push(
      `${GAP_SOURCE} 官方 castRadius[1]=${radiusNativeRaw}（native）≥ ${CAST_RADIUS_SENTINEL_MIN}，判为「无半径 / 全图」占位而非真实半径` +
        `（204 槽里合法上界为 1000 native）；radiusByRank 置 null，半径改由 targeterGeometry 的 TargeterDefinitionAoe.overrideRadius 兜底`,
    );
  }
  const radiusNative = radiusSentinel ? null : radiusNativeRaw;
  // 两个落地技的 castRadius 是旧指示器半径，改为落地判定与客户端共用实际值。
  const impactRadius=heroId==='Malphite'&&s.slot===3?325:heroId==='Tristana'&&s.slot===1?350:radiusNative
  const radiusByRank = typeof impactRadius === 'number' ? Array<number>(5).fill(toMap(impactRadius)) : null;

  if (s.spellCastTime == null) gaps.push(`${GAP_MISSING} heroes.json 未给出 spellCastTime，castTime 按 0 处理`);
  if (s.spellTotalTime == null) gaps.push(`${GAP_MISSING} heroes.json 未给出 spellTotalTime，totalTime 按 0 处理`);

  const desc = s.cnDesc ?? '';
  const damageType = mainDamageType(heroId, s.key);
  gaps.push(`${GAP_UNKNOWN} 伤害类型未能从数据确定，主段采用本地规则 ${damageType}`);

  for (const u of s.unknowns ?? []) gaps.push(`${GAP_SOURCE} ${u}`);

  // 计算键：原样保留（含压缩名），另配一份只读可读名；查不到的逐条记 gap
  const calcKeys = resource?.mSpellCalculations ? Object.keys(resource.mSpellCalculations) : [];
  const calcKeyNames = readableCalcKeys(calcKeys, hashNameIndex());
  const unnamedKeys = calcKeys.filter((k, i) => isHashedRef(k) && calcKeyNames[i] === null);
  if (unnamedKeys.length) {
    gaps.push(
      `${GAP_UNKNOWN} mSpellCalculations 有 ${unnamedKeys.length}/${calcKeys.length} 个压缩键名（${unnamedKeys.join(', ')}）` +
        `在站内数据里查不到可读名（名字从未以可读形式出现在 heroes.json 的 2583 个字符串/键名里），calcKeyNames 对应位置为 null；` +
        `键名与公式数值都原样保留，不影响求值 —— 选键靠 cast.ts 按公式引用的 DataValue 名兜底`,
    );
  }

  if (typeof s.missileSpeed === 'number' && s.missileSpeed <= MISSILE_SPEED_SENTINEL_MAX) {
    gaps.push(
      `${GAP_SOURCE} 官方弹速（平铺 missileSpeed）=${s.missileSpeed}（native）≤ ${MISSILE_SPEED_SENTINEL_MAX}，判为「无弹道」占位而非速度` +
        `（该槽没有 mMissileSpec；本槽 mMissileSpec 缺失 ⇒ 融合后的 native 值即该平铺值；${s.missileSpeed} native/秒 = ${(s.missileSpeed * nativeToMap()).toFixed(3)} 地图单位/秒，比英雄移速慢一个量级以上）；伤害改在施法瞬间按 hits 结算`,
    );
  }

  // R23-H：技能弹速优先取官方 `mMissileSpec.movementComponent.mSpeed`
  //（源站实机弹道就是拿这个组件驱动的 —— tmp-deploy/R23-A3-speed-evidence.md §1.4）；
  // 该槽没有 `mMissileSpec` 时退回平铺 `missileSpeed`。
  // ⚠ 属**推断**（只有 Lux 普攻一例可验，且两者同值）—— 记账见 GAP-INDEX。
  const mSpeedRaw = (s.data?.mMissileSpec as { movementComponent?: { mSpeed?: unknown } } | null | undefined)
    ?.movementComponent?.mSpeed;
  const missileSpeedNative = typeof mSpeedRaw === 'number' ? mSpeedRaw : s.missileSpeed;
  if (typeof mSpeedRaw === 'number' && mSpeedRaw !== s.missileSpeed) {
    gaps.push(
      `${GAP_SOURCE} R23-H 弹速口径：平铺 missileSpeed=${s.missileSpeed ?? 'null'} 与 `
      + `mMissileSpec.movementComponent.mSpeed=${mSpeedRaw} 不等，已取 mSpeed`
      + `（推断，依据见 tmp-deploy/R23-A3-speed-evidence.md §1.4；一次技能弹道的实机样本即可钉死）`,
    );
  }

  // R35：导弹碰撞宽度（native）。数据里只有 `mMissileSpec` 带它；缺失 ⇒ null（不编）。
  const missileWidthRaw = (s.data?.mMissileSpec as { mMissileWidth?: unknown } | null | undefined)?.mMissileWidth;
  const missileWidth =
    typeof missileWidthRaw === 'number' && Number.isFinite(missileWidthRaw) && missileWidthRaw > 0
      ? toMap(missileWidthRaw)
      : null;
  // R36：导弹行为表（原样保留 `__type`；缺失 ⇒ []）
  const behaviorRaw = (s.data?.mMissileSpec as { behaviors?: Array<{ __type?: unknown }> } | null | undefined)?.behaviors;
  const missileBehaviors = Array.isArray(behaviorRaw)
    ? behaviorRaw.map((b) => (typeof b?.__type === 'string' ? b.__type : '')).filter(Boolean)
    : [];

  return {
    heroId,
    slot: s.slot,
    key: s.key,
    spellId,
    name: s.cnName ?? '',
    desc,
    shape,
    // 后缀语义源侧未证实（客户端 16 种写法全 0 命中、无真实 cast 报文）——勿随 shape 的静态源一起翻，理由见 README §4.14.7
    clamped: targetType.endsWith('Clamped'),
    maxRank: heroId==='Yuumi'&&s.slot===0?6:maxRank,
    cdByRank: heroId==='Yuumi'&&s.slot===0?Array(6).fill(6.5):cdByRank,
    manaByRank: heroId==='Yuumi'&&s.slot===0?[50,55,60,65,70,75]:manaByRank ?? [],
    castRangeByRank: heroId==='Yuumi'&&s.slot===0?Array(6).fill(toMap(850)):castRange ?? [],
    radiusByRank,
    coneAngle: s.castConeAngle ?? null,
    coneDistance: s.castConeDistance == null ? null : toMap(s.castConeDistance),
    lineWidth: s.mLineWidth == null ? null : toMap(s.mLineWidth),
    missileWidth,
    missileBehaviors,
    missileSpeed:
      missileSpeedNative == null || missileSpeedNative <= MISSILE_SPEED_SENTINEL_MAX
        ? null
        : toMap(missileSpeedNative),
    castTime: heroId==='Lux'&&s.slot===3?1:pickCastTime(s.spellCastTime ?? null, resource),
    totalTime: s.spellTotalTime ?? 0,
    tags: [...(s.spellTags ?? [])],
    damageType,
    calcKeys,
    calcKeyNames,
    resource,
    gaps,
  };
}

/* ------------------------------------------------------------------ *
 * 对外接口
 * ------------------------------------------------------------------ */

/** 某个英雄某个槽位的技能规格；英雄或槽位不存在返回 null */
export function spellSpec(heroId: string, slot: number): SpellSpec | null {
  const hero = heroesFile().heroes[heroId];
  if (!hero) return null;
  const skill = hero.skills.find((s) => s.slot === slot);
  if (!skill) return null;
  const key = `${heroId}#${slot}`;
  const hit = specCache.get(key);
  if (hit) return hit;
  const spec = buildSpec(heroId, skill);
  specCache.set(key, spec);
  return spec;
}

const tableCache = new Map<string, HeroSpellTable>();

/** 喂给 `RulesDeps.heroes` 的表（形状见 `rules/deps.ts` 的 `HeroSpellTable`） */
export function heroSpellTable(heroId: string): HeroSpellTable | null {
  const hero = heroesFile().heroes[heroId];
  if (!hero) return null;
  const hit = tableCache.get(heroId);
  if (hit) return hit;

  const abilityNames: string[] = [];
  const spells: Record<string, { data: SpellResource }> = {};
  for (const s of hero.skills) {
    const name = s.spellId ?? `${heroId}_${s.key}`;
    abilityNames[s.slot] = name;
    // 没有 data 的技能也占一个键：与客户端 `?.spells[..]?.data || {}` 的兜底同行为
    spells[name] = { data: s.data ? normalizeResource(s.data) : ({} as SpellResource) };
  }

  const table: HeroSpellTable = {
    abilityNames,
    spells,
    // 被动：**直接是资源对象**（heroes.json 里 passive.data 才是本体）
    passive: hero.passive?.data ? normalizeResource(hero.passive.data) : undefined,
  };
  tableCache.set(heroId, table);
  return table;
}

let depsCache: RulesDeps | null = null;

/**
 * `{ heroes: {…}, augments: {…} }`，进程内缓存。英雄含全部 51 个（野怪彩蛋也在内）。
 *
 * `augments` 是 `Da`（客户端 `@2196194` 的目录字面量）的等价物：原包里
 * `og = new Map(Da.map(i=>[i.id,i.values]))`、`K9`/`ag = new Map(Da.map(i=>[i.id,i]))`，
 * 三个表同源，`pi` / `z9` / `cg` 都只用到 `values` 这一层 —— 所以这里塞 `{values}` 即可。
 *
 * ⚠ 少了这一项时 `augmentValue()` 恒走 fallback（`deps.augments?.[id]` 为 undefined），
 * 已移植的 `G1`/`L1`/`Nu`/`KillSecured` 全部静默失效 —— 这正是 R12-L3 报告 §3.4 记的断点。
 */
export function spellDeps(): RulesDeps {
  if (depsCache) return depsCache;
  const heroes: Record<string, HeroSpellTable> = {};
  for (const id of Object.keys(heroesFile().heroes)) {
    const t = heroSpellTable(id);
    if (t) heroes[id] = t;
  }
  const augments: Record<string, AugmentEntry> = {};
  for (const [id, def] of AUGMENTS()) augments[id] = { id, values: def.values };
  depsCache = { heroes, augments };
  return depsCache;
}

/** 全部英雄 id（已过滤掉非英雄彩蛋，与 src/sim/heroes.ts 保持一致） */
export function heroIds(): string[] {
  return playableHeroIds();
}

/** heroes.json 里全部英雄 id（**含野怪彩蛋**；`heroIds()` 是过滤后的），自测用 */
export function allHeroIds(): string[] {
  return Object.keys(heroesFile().heroes);
}
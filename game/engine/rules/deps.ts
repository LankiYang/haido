/**
 * 规则层依赖契约（移植版新增文件）
 *
 * 原包（`game-20261017.js`）里这些表都是**模块作用域内的全局常量**，被 `U5` / `Pa` /
 * `canHit` / `ny` 等函数闭包捕获：
 *
 *   `Ka`  @33696            英雄技能资源（SpellDataResource，按 `AbilityName` 索引）
 *   `Xe`  @1080769          同一份技能资源的另一份视图（`Xe[hero].spells[abilityName].data`）
 *   `Da`  @2196194          海克斯（augment）目录 `[{id, values:{...}}]`
 *   `og`  @2554370          `new Map(Da.map(i=>[i.id,i.values]))`
 *   `K9`  @2306088          `new Map(Da.map(i=>[i.id,i]))`
 *   `ag`  @2542184          `new Map(Da.map(i=>[i.id,i]))`   ← 与 K9 内容完全相同
 *   `Ce`  @2543433          嚎哭深渊地图配置（scale / direction / origin / waypoints / structures）
 *   `uf`  @3270826          navgrid 导航（`canWalk(x,y)`）
 *
 * 移植版不再保留任何隐式全局：上述内容一律通过 `RulesDeps` 显式注入。
 * `Ce` / `uf` 因为本来就挂在 game 实例上（`As.useOriginalMap(mapConfig, navigation)`），
 * 保持从 `game` 上读取，未塞进 `deps` —— 见各函数的 `game.mapConfig` / `game.navigation`。
 *
 * 本文件导出的全部接口就是**与调用方的契约**。
 */

/** 带命名的 DataValue（技能资源的 `DataValues[]` 元素为 `{name, values[]}`） */
export interface DataValue {
  name: string;
  /** 按技能等级索引；原包里取值点是 `values[rank]`、`values[rank-1]`、`values[1]` 不等 */
  values?: number[];
  [k: string]: unknown;
}

/** `mSpellCalculations[key]` 元素（`Pa` 的输入） */
export interface SpellCalculation {
  /** 被 `o()` 递归求值的前置计算（原 `mModifiedGameCalculation`） */
  mModifiedGameCalculation?: string;
  /** 逐项相加的公式部件（原 `mFormulaParts`） */
  mFormulaParts?: FormulaPart[];
  /** 整体乘区（原 `mMultiplier`，本身也是一个公式部件） */
  mMultiplier?: FormulaPart | null;
  [k: string]: unknown;
}

/**
 * 单个公式部件。
 * 原包里是 `mFormulaParts` 数组元素，`__type` 决定求值分支；
 * `{b22609db}` 是被压缩成占位符的"按等级线性"部件（原 `Pa` 里那条 `p==="{b22609db}"`）。
 */
export interface FormulaPart {
  __type?: string;
  /** 有该字段则直接跳到命名的 mSpellCalculations 条目（优先级高于 `__type`） */
  mSpellCalculationKey?: string;
  /* NamedDataValueCalculationPart */
  mDataValue?: string;
  /* NumberCalculationPart */
  mNumber?: number;
  /* EffectValueCalculationPart */
  mEffectIndex?: number;
  /* Stat*CalculationPart */
  mStat?: number;
  mStatFormula?: number;
  mCoefficient?: number;
  /* 各种 SubParts */
  mSubpart?: FormulaPart;
  mSubparts?: FormulaPart[];
  mPart1?: FormulaPart;
  mPart2?: FormulaPart;
  mFloor?: number;
  mCeiling?: number;
  /* ByCharLevelInterpolationCalculationPart */
  mStartValue?: number;
  mEndValue?: number;
  /* ByCharLevelBreakpointsCalculationPart */
  mLevel1Value?: number;
  mInitialBonusPerLevel?: number;
  mBreakpoints?: { mLevel: number; mBonusPerLevelAtAndAfter?: number; mAdditionalBonusAtThisLevel?: number }[];
  /* 原 `{b22609db}` 部件的两个槽位 */
  '{91d404a5}'?: string;
  '{b2cd0eb0}'?: string;
  [k: string]: unknown;
}

/** 英雄技能资源 `SpellDataResource`（只列出规则层真正读到的字段，其余透传） */
export interface SpellResource {
  DataValues?: DataValue[];
  Cooldown?: { values?: number[] };
  cooldownTime?: number[];
  mana?: number[];
  /** 原 `Ko` 读的是 `mEffectAmount[i-1].value[rank]` */
  mEffectAmount?: { value?: number[] }[];
  mSpellCalculations?: Record<string, SpellCalculation>;
  castRange?: number[];
  castRangeDisplayOverride?: number[];
  mTargetingTypeData?: { __type?: string };
  [k: string]: unknown;
}

/** `Ka[heroId]` / `Xe[heroId]` */
export interface HeroSpellTable {
  /** `abilityNames[0..3]` = Q/W/E/R 在 `spells` 里的键名（不是 "Q"/"W"/"E"/"R"） */
  abilityNames: string[];
  spells: Record<string, { data: SpellResource }>;
  /** 被动：**直接就是资源对象**，不是 `{data}`（原 `Ka[hero.id].passive`） */
  passive?: SpellResource;
  /** 原 `Ka[hero].character`（基础数值），规则层未用到，透传保留 */
  character?: Record<string, unknown>;
  [k: string]: unknown;
}

/** `Da` 目录元素 */
export interface AugmentEntry {
  id: string;
  /** `og` 用的就是这一层 */
  values?: Record<string, number>;
  [k: string]: unknown;
}

/**
 * 规则层全部外部依赖。
 *
 * 契约要点：
 * - 所有字段都可缺省 —— 缺省时行为与"原包里该表查不到"一致（返回 fallback / 0 / null）。
 * - `heroes` 键是**英雄 id**（`"Ashe"` / `"Yasuo"` …），不是中文名。
 * - `augments` 键是 augment id（`"ARAM_LegDay"` / `"KillSecured"` …），值是目录元素本身；
 *   `values` 里的键是 DataValue 名（`"SlowResist"` / `"MSAmount"` …）。
 */
export interface RulesDeps {
  heroes?: Record<string, HeroSpellTable>;
  augments?: Record<string, AugmentEntry>;
}

/** 空依赖：查不到任何英雄/augment 数据时的行为基线（自测用得到） */
export const EMPTY_DEPS: RulesDeps = Object.freeze({ heroes: {}, augments: {} });

/* ------------------------------------------------------------------ *
 * game / unit 的最小结构
 *
 * 这些不是"依赖"，是**被操作的对象**，原样从 `As`（客户端状态容器）与单位对象上读取。
 * 为了让"逐字搬运"不被 TS 挡住，未声明的字段一律允许（索引签名）。
 * ------------------------------------------------------------------ */

export interface Vec {
  x: number;
  y: number;
}

/** 原 `uf`（navgrid）：`canWalk` 把游戏坐标换算成世界坐标后查 flags 位 1 */
export interface Navigation {
  canWalk(x: number, y: number): boolean;
  height?(x: number, y: number): number;
  [k: string]: unknown;
}

/** 原 `Ce`（地图配置）。`scale` 是 native→游戏单位的换算系数（4.7428 ≈ 1/0.211） */
export interface MapConfig {
  scale?: number;
  direction?: number[];
  origin?: number[];
  waypoints?: { index?: number; x: number; y: number }[];
  structures?: unknown[];
  relics?: unknown[];
  [k: string]: unknown;
}

/** 原 `As` 实例：规则层只读 `time` / `units` / `zones` / `mapConfig` / `navigation` */
export interface RulesGame {
  time: number;
  units: RulesUnit[];
  zones?: RulesZone[];
  mapConfig?: MapConfig | null;
  navigation?: Navigation | null;
  [k: string]: unknown;
}

/** 原 `l.kind==="jarvanWall"` / `"mordeRealm"` 两种 zone 被几何/碰撞层用到 */
export interface RulesZone {
  kind?: string;
  id?: number | string;
  x: number;
  y: number;
  r: number;
  age?: number;
  duration?: number;
  /**
   * `karthusWall` 是**线段**不是圆：客户端读 `ax/ay/bx/by`（线段两端）与 `activeAt`。
   * 这三个键在本层无读者（`geometry.ts` 只按圆处理 `jarvanWall`/`mordeRealm`），
   * 声明出来是为了让 `world.ts` 往 `game.zones` 里塞的 `SimZone` 能原样透传。
   */
  ax?: number;
  ay?: number;
  bx?: number;
  by?: number;
  activeAt?: number;
  [k: string]: unknown;
}

/**
 * 单位对象。字段名与原包 `As` 里的单位字段一一对应（实测快照见
 * `_recon2/live-state-snapshot.json`）。这里只声明规则层真正读到的那些，
 * 其余通过索引签名透传。
 */
export interface RulesUnit {
  id: number;
  kind?: string;
  team?: number;
  x: number;
  y: number;
  radius?: number;
  alive?: boolean;
  hp?: number;
  maxHp?: number;
  speed?: number;
  baseMoveSpeed?: number;
  level?: number;
  hero?: { id: string; hp?: number; damage?: number; scaled?:boolean; natural?:{maxHp:number;maxMp:number;damage:number;mr:number}; [k: string]: unknown };
  spellRanks?: number[];
  /** 原 `Ne(unit)`：一个懒初始化的 per-unit 草稿袋（`classic`） */
  classic?: Record<string, unknown>;
  /** 原 `Q9(unit)`：支援状态草稿袋（`supportState`） */
  supportState?: Record<string, unknown>;
  [k: string]: unknown;
}
/**
 * 施法管线契约 —— `world.ts`（执行方）与 `cast.ts`（结算方）之间的接缝
 *
 * 分工（有意为之）：
 *   - `world.ts`：**执行**。校验意图、扣蓝/上冷却、把伤害交给帧末 `flushDamage()` 聚合、
 *     生成 `SimProjectile`、分配特效 id、维护 `castUntil`。这些都与「对称性」强相关，
 *     必须留在 world 里（见 `world.ts` 的 `freezePositions` / `flushDamage` 注释）。
 *   - `cast.ts`：**纯结算**。给定施法者、技能规格、落点、全场单位，算出：夹取后的落点、
 *     命中谁、每人多少伤害、要不要产生弹道、播哪些特效。**不修改任何单位、不碰 world 状态**，
 *     因此可以脱离 `world.ts` 单独自测（`test/cast.check.ts`）。
 *
 * 特效名与技能规格都不由本模块决定：`effectNames` 由调用方从 `vfx.ts` 查表传入，
 * `spec` 来自 `spells.ts` —— 于是 `cast.ts` 对这两个模块都只依赖**类型**，不依赖运行时。
 */

import type { RulesDeps, RulesZone } from './rules/index.ts';
// 取值域的**定义处**在 `cast.ts`（7 种的反推依据/客户端读点表都在那儿），这里是纯类型引用。
// `import type` 会被 node 的类型擦除整个抹掉 ⇒ 不会形成 `cast-api ↔ cast` 的运行时循环。
import type { CastControlKind } from './cast.ts';

export type CastDamageType = 'physical' | 'magic' | 'true';

/** 归一化后的施法形状（与 `spells.ts` 的 `SpellShape` 同一套取值） */
export type SpellShape = 'self' | 'unit' | 'location' | 'direction' | 'cone' | 'area' | 'selfAoe';

/** 结算期的只读单位视图（`world.ts` 传入的对象就是 `SimUnit`，这里是结构化声明） */
export interface CastUnitView {
  id: number;
  kind: string;
  team: number;
  x: number;
  y: number;
  radius: number;
  alive: boolean;
  hp?: number;
  maxHp?: number;
  level?: number;
  damage?: number;
  ap?: number;
  armor?: number;
  mr?: number;
  crit?: number;
  abilityHaste?: number;
  attackSpeedGrowth?: number;
  itemAttackSpeed?: number;
  noMana?: boolean;
  spellRanks?: number[];
  hero?: { $hero?: string } | null;
  /** 规则层 `sameRealm` 用（贾克斯/莫德凯撒的异空间）；缺省视为同一空间 */
  classic?: Record<string, unknown>;
  supportState?: Record<string, unknown>;
  [k: string]: unknown;
}

/** 立即命中（`world.ts` 会转成 `applyDamage()` 入账；治疗直接加血） */
export interface CastHit {
  /** 由出手帧确定，伤害结算和飘字使用同一个结果。 */
  critical?: boolean;
  /** 正常生命偷取在本次伤害上的生效比例。 */
  drain?: number;
  /** 同一段位移附带的独立强化命中，例如贾克斯 W 接 Q。 */
  hitEffect?: string;
  id: number;
  damage?: number;
  damageType?: CastDamageType;
  heal?: number;
  /**
   * 控制效果；只有能从技能数据里读出确切时长时才给（见 `cast.ts` 的 gaps 说明）。
   *
   * R7：union 由 3 种扩到 7 种，与 `cast.ts` 的 `CastControlKind` 对齐。7 种的**消费语义**
   * 全部由客户端读点定死（对照表在 `cast.ts` 顶部）：
   *   | kind | 客户端单位字段 | 语义 | 读点 |
   *   |------|----------------|------|------|
   *   | stun | `stun` | 剩余秒数 | 移动/施法/按钮 |
   *   | root | `root` | 剩余秒数 | 客户端位移积分 `U5` @3798234 早退 |
   *   | slow | `slow` | 剩余秒数 | 同上，`1-(slowPercent\|\|.45)` |
   *   | charm | `charm` | 剩余秒数 | 按钮 disabled ×5 + 预测位移 @3851384/@3852134 |
   *   | silence | `silence` | 剩余秒数 | 只在按钮 disabled（11 处）⇒ 只禁施法 |
   *   | airborne | `airborne` | 剩余秒数 | 抬升弧 @2567783（分母 `airborneTotal`） |
   *   | fear | `fearUntil` | **绝对时刻** | ⚠ **0 处读取** ⇒ 纯 parity |
   */
  control?: {
    kind: CastControlKind;
    duration: number;
    /** R38：减速比例（0..1，客户端 `slowPercent`）；仅 `kind==='slow'` 时有效 */
    percent?: number;
  };
}

/** 弹道（`world.ts` 决定怎么生成 `SimProjectile`；这里只描述意图） */
export interface CastProjectile {
  critical?: boolean;
  guided?:{age:number;empoweredDamage:number;boosted?:boolean};
  acceleration?: {rate:number; cap:number};
  field?: {duration:number;slow:number;linger:number};
  launchAt?: number;
  /** 只在服务器碰撞时读取，不进入客户端快照。 */
  onContact?: {
    maxHits: number;
    /** 穿透弹仅限第一个接触的目标。 */
    firstDrain?: number;
    /** 同次狐火实际命中的目标，跨三枚追踪弹共享。 */
    foxHits?: Set<number>;
    /** 瑞兹 E 的次级扩散只携带印记，不再触发新一圈。 */
    fluxDuration?: number;
    charge?:number;
    heroesOnly?: boolean;
    control?: CastHit['control'];
    healthRatio?: number;
    knockback?: CastForcedMove;
    shared?: Set<number>;
    recall?: { damage: number; type: CastDamageType };
    shield?: { amount: number; duration: number };
    splash?: { radius: number; multiplier: number; maxDamage: number; missing: number };
  };
  fromX: number;
  fromY: number;
  /** 直线弹道的终点（到点即消失）；追踪弹道看 `targetId` */
  toX: number;
  toY: number;
  targetId: number | null;
  speed: number;
  radius: number;
  damage: number;
  damageType: CastDamageType;
  /** 命中后是否继续飞（穿透）；缺省 false */
  pierce?: boolean;
  /**
   * R35：Direction + missileSpeed 的**直线导弹**。世界层每步用「本步扫过的线段」与
   * 敌方英雄/小兵做胶囊碰撞，命中**最近的一个**立即结算并消失；到终点未命中则空过。
   * 与「到点 AoE」（`radius`）互斥：此时 `radius` 不参与结算。
   */
  collideEnemies?: boolean;
  /** 直线导弹的碰撞半径（逻辑单位）；缺省 0（只按目标半径判定） */
  collisionRadius?: number;
}

/** R39：目标强制位移（击退/拉拽/携带）。由 world 写成 `unit.forcedMove`。 */
export interface CastForcedMove {
  targetId: number;
  from: { x: number; y: number };
  to: { x: number; y: number };
  /** 绝对世界时刻 */
  start: number;
  /** 秒 */
  duration: number;
  /** 语义：击退 / 拉向 / 携带 / 击飞位移 */
  kind: 'knockback' | 'pull' | 'carry' | 'knockup';
  /** 施动者 id（客户端 `forcedMove.holder`） */
  holderId: number;
  reason: string;
}

/** 位移（R37）：`world.ts` 负责真正搬人；这里只描述意图与到达时的伤害。 */
export interface CastMovement {
  /** `dash` 逐帧移动；`blink` 施法当帧瞬移 */
  mode: 'dash' | 'blink';
  from: { x: number; y: number };
  to: { x: number; y: number };
  /** 绝对世界时刻（与 `unit.dash.start` 同口径） */
  start: number;
  /** 秒；blink 为 0 */
  duration: number;
  /** 地图单位/秒；blink 为 0 */
  speed: number;
  /** 追踪目标 id（单位位移）；点位移为 null */
  trackTarget: number | null;
  /** 客户端认得的 dash kind（`yasuoE` / `settR`），否则 null */
  clientKind: string | null;
  /** 落地范围技能只保存几何与效果，实际受击者在到达帧筛选。 */
  impact?: { radius: number; damage: number; damageType: CastDamageType; control?: CastHit['control']; pull?: boolean };
  hits: CastHit[];
  /** 审计用 */
  reason: string;
}

/** 一个特效请求。字段含义与 wire 契约一一对应（见 `_recon2` 的 effects 实测） */
export interface CastEffect {
  nativeName: string;
  x: number;
  y: number;
  /** 朝向（弧度）；缺省由 world 用施法方向补 */
  facing?: number;
  /**
   * 跟随某个单位。**必须是单位引用对象 `{"$unit": id}`**，不是数字 ——
   * 客户端的 `position()` 直接读 `follow.x / follow.y`（`a=e.follow||e; Oe(a.x,a.y)`），
   * 收到数字会算出 `NaN` 坐标，整条特效静默不可见（R28）。
   * 源站抓包原文也就是这个形态：`"follow":{"$unit":8}`（见 `world.ts` 文件头注释）。
   */
  follow?: { $unit: number };
  /** 播放时长（秒）；缺省交给 world 用 0.65 / vfx 默认值 */
  nativeDuration?: number;
  nativeGround?: boolean;
  nativeHeight?: number;
  nativeBone?: string;
  nativeBeamEnd?: { x: number; y: number };
  replaceKey?: string;
}

/** 结算结果。`ok === false` 时 world 什么都不做（不扣蓝、不上冷却） */
export interface CastPlan {
  ok: boolean;
  /** 失败原因（只用于日志/自测，不上 wire） */
  reason?: string;
  /** 夹取后的实际落点（location/cone/direction/area 用） */
  aim: { x: number; y: number };
  shape: SpellShape;
  hits: CastHit[];
  projectiles: CastProjectile[];
  effects: CastEffect[];
  /** R37：施法者本人的位移（dash/blink）；无位移时省略 */
  movement?: CastMovement;
  /** R39：目标强制位移（击退/拉拽/携带）；无则省略 */
  forcedMoves?: CastForcedMove[];
  /** 读不出来但影响手感的东西，逐条记；不许用猜测值填 */
  gaps: string[];
}

/** 特效名（来自 `vfx.ts` 的manifest 查表） */
export interface CastEffectNames {
  cast: string | null;
  missile: string | null;
  hit: string | null;
  /**
   * 每个名字的来源（`vfx.ts` 的 `spellVfx().source`）。**可选**：手写测试装置常常只给
   * 三个名字，这时按「客户端也解析不到」处理（照发 `effects[]`，行为与 R32 之前一致）。
   *
   * 为什么需要它：客户端 `cast` 相位自己会读 `mapping[英雄][槽位][0]` 播放，
   * 名字来自官方映射时再发一遍 `effects[]` 就是同一发特效叠两层（R32）。
   */
  source?: {
    cast: 'mapping' | 'pattern' | null;
    missile: 'mapping' | 'pattern' | null;
    hit: 'mapping' | 'pattern' | null;
  };
}

/** `spells.ts` 的 `SpellSpec` 里本模块用到的字段（结构化声明，避免运行时依赖） */
export interface CastSpellSpec {
  heroId: string;
  slot: number;
  key: string;
  name: string;
  shape: SpellShape;
  clamped: boolean;
  maxRank: number;
  castRangeByRank: (number | null)[];
  radiusByRank: number[] | null;
  coneAngle: number | null;
  coneDistance: number | null;
  lineWidth: number | null;
  /** R35/R36：`mMissileSpec.mMissileWidth`（地图单位）；缺失缺省 null */
  missileWidth?: number | null;
  /** R36：`mMissileSpec.behaviors[].__type` 原样；缺失缺省 [] */
  missileBehaviors?: string[];
  missileSpeed: number | null;
  castTime: number;
  totalTime: number;
  tags: string[];
  damageType: CastDamageType | null;
  calcKeys: string[];
  gaps: string[];
}

export interface CastInput {
  time: number;
  caster: CastUnitView;
  spec: CastSpellSpec;
  /** 当前技能等级（`spellRanks[slot]`，至少 1） */
  rank: number;
  /** 客户端报的落点；`self`/`unit` 形状可能缺省，world 已归一化为施法者位置 */
  aim: { x: number; y: number };
  targetId?: number;
  /** 全场单位（含死亡单位；命中判定自己过滤 alive/team） */
  units: readonly CastUnitView[];
  /**
   * 地面区域（R23-B）。
   *
   * ⚠ **当前是防御性接线**：`planCast` 全程不调 `rules/geometry.ts`（`qm`/`an` 都不在施法
   * 路径上），所以今天**零读者**，加它不改变任何行为。加的目的是消除「`world.rulesGameOf()`
   * 喂了 `zones`、这里没喂」两处构造不一致的隐患 —— 日后若施法路径引入位移/几何判定，
   * 它会自动变成 load-bearing 而不需要有人想起来补。
   */
  zones?: readonly RulesZone[];
  deps: RulesDeps;
  effectNames: CastEffectNames;
}
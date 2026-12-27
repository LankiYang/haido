/**
 * 《随时随地海斗》镜像服务端 —— 协议与状态类型契约
 *
 * 全部依据实测（见 _recon2/reports/protocol.json、lobby.json、state-schema.json）。
 * 注意：本文件必须只用「可擦除」TS 语法（无 enum / namespace / 参数属性），
 *      因为运行时由 node 24 直接剥离类型执行，不做代码生成。
 */

// ─────────────────────────────────────────────── 基础

/** 客户端接受的房间号：4~8 位 [0-9A-Z]；实测服务端发 6 位大写十六进制 */
export type RoomId = string;

/** hello 中上报的能力位。联机房间仅对支持 stateAck 的连接启用确认窗口。 */
export interface ClientHello {
  type: 'hello';
  customMode?: number;
  visitorId?: string | null;
  visitorScope?: string;
  protocol?: number;
  deltaState?: number;
  roomDelta?: number;
  loadingIdleGuard?: number;
  stateAck?: number;
  name?: string;
  token?: string;
}

// ─────────────────────────────────────────────── 房间

export type RoomPhase = 'waiting' | 'playing' | 'ended';
export type Team = 0 | 1;

/** 房间摘要 —— HTTP /api/rooms 与 WS lobby/room 同形 */
export interface RoomSummary {
  id: RoomId;
  name: string;
  customPool: boolean;
  hostId: number;
  count: number;
  botCount: number;
  removableBotCount: number;
  nextQuickBotTeam: Team;
  removableBotCounts: [number, number];
  roomBotsBlocked: boolean;
  connectedCount: number;
  phase: RoomPhase;
  maxPlayers: number;
  createdAt: number;
  fountainDefense: boolean;
  continuous: boolean;
  matchmaking: boolean;
  round: number;
  /** 仅 random 模式出现；缺省即手选 */
  heroSelection?: 'random';
  /** 仅 WS room 消息出现（HTTP 摘要里没有） */
  custom?: boolean;
}

export interface CustomLoadout {
  items: string[];
  augments: unknown[];
  stats: Record<string, unknown>;
  summoners?: string[];
}

export interface PlayerPresence {
  state: 'selecting' | 'loading' | 'playing';
  loadId?: string;
  percent?: number | null;
}

export interface Player {
  bot: boolean;
  id: number;
  name: string;
  team: Team;
  /** 必须是英雄 id 字符串（客户端硬校验 typeof === "string"），否则该玩家视为无英雄 */
  hero: string;
  ready: boolean;
  inGame: boolean;
  connected: boolean;
  kills: number;
  deaths: number;
  assists: number;
  presence: PlayerPresence;
  entryMode?: 'random' | 'custom';
  summoners: [string, string];
  heroRerollsRemaining?: number;
  customLoadout?: CustomLoadout;
}

export interface Room extends RoomSummary {
  players: Player[];
  winner: number | null;
}

export interface BotPolicy {
  allowed: boolean;
  reason?: string;
  humans?: number;
  bots?: number;
  maxPerRoom?: number;
}

// ─────────────────────────────────────────────── 战斗状态

/** 引用编码：wire 上一律 `{$unit:id}` / `{$hero:"Ashe"}` / `{$zone:id}` / `{$set:[...]}` */
export type Ref<T extends string, V> = { [K in T]: V };

export interface UnitRef { $unit: number }
export interface ZoneRef { $zone: number }
export interface ProjectileRef { $projectile: number }
export interface HeroRef { $hero: string }
export interface SetRef { $set: unknown[] }

export type UnitKind = 'hero' | 'clone' | 'minion' | 'tower' | 'inhibitor' | 'nexus' | 'monster';

/**
 * 单位记录 —— 客户端「必读」字段是硬要求，其余为服务端 sim 内部状态的透传。
 * 用开放索引签名承载「按需出现」的约 200 个英雄/装备专有键。
 */
export interface Unit {
  id: number;
  kind: UnitKind | string;
  team: Team;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  radius: number;
  speed: number;
  period: number;
  shield: number;
  slow: number;
  stun: number;
  /**
   * 禁锢剩余秒数 —— 实测快照里有这个键（`_recon2/reports/state-schema.json` 的 `fullState.units.schema.root`）。
   * 客户端读它：`castUntil` 的禁用条件里就有 `root > 0`；服务端侧它禁止移动（不禁施法）。
   */
  root?: number;
  /**
   * 恒发槽位 · **全单位档**（R5）—— 真服**每单位每帧都发**（`_unit-keys-union.json` 里
   * `n=26997` / 覆盖 93.76% = 除本地玩家单位 + 2 座泉水塔外的每个单位每帧），无状态时发 `0`。
   * ⚠ 这里原先的注释写「同族还有 silence/airborne，但当前没有技能会产出它们，故未上线」——
   *   该**理由不成立**：真服与「有没有技能产出」无关，一律发 `0`；客户端也确实会读
   *   （`silence` 11 处、`charm` 8 处、`airborne` 1 处），读不到就是 `undefined`。
   *   证据：`tmp-deploy/r5-evidence/a-cc.md`（15 个字段在 bundle 里**赋值点全为 0**）。
   * ⛔ 本轮只初始化默认值：**谁去写它们（CC 的产生与计时）属另一轮**，README 记缺口。
   */
  airborne?: number;
  silence?: number;
  charm?: number;
  /**
   * 击飞弧的**总时长**（不是倒计时）—— `_unit-keys-union.json` 实测 `types:["number"]` / n=4445
   * （**英雄档**，与 `charmSource` 同档；非英雄单位上未观测到此键）。
   * 客户端唯一读点 @2567832：`i.airborne>0 ? Math.sin(Math.PI*oy(1-i.airborne/(i.airborneTotal||1),0,1))*85 : 0`
   * ⇒ 它是抬升弧的**分母**，必须恒 ≥ `airborne`，否则 `1-airborne/airborneTotal` 为负被 clamp 到 0、弧高恒 0。
   * `||1` 兜底使「初始化成 0」与「不发此键」在客户端等价 ⇒ 不必全单位初始化，只在施加击飞时写。
   */
  airborneTotal?: number;
  /** 霜冻槽位 —— **不是 Ashe 专属**，是通用 per-unit 数值槽；客户端 **0 处读取** ⇒ 纯 parity */
  asheFrost?: number;
  /**
   * 恒发槽位 · **英雄档**（R5）—— 真服英雄单位每帧都发（`grounded n=8887`，其余 `n=8001`）。
   * - `grounded` 与 `root` 并列：8 处突进/换位 recast 的 `disabled = … || root>0 || grounded>0`；
   * - `slowPercent` 是减速**比例**（不是秒），客户端**仅在 `slow>0` 时**读它
   *   （`@3798208`：`1 - (slowPercent || .45) * Nu(e)`）⇒ 我们发 `0` 不可观测；
   *   ⚠ 「无减速时真服发什么」**无实测样本**（抓包观测值只有 0.9/0.4/0.8/0.2/0.45/0.25）⇒ 推断；
   * - `polymorphUntil` / `slowPercent` 的**读取逻辑我们已抄好**（`src/sim/rules/movement.ts:111/238`），
   *   缺的是**生产者** ⇒ 典型接线缝，另轮；
   * - `dash` / `forcedMove` 客户端用 `!!e.dash` 判空法，`null` ⇒ `false`，语义正确；
   * - `fearUntil` / `fearSourceId` / `airborneAbility` / `airborneSourceId` 客户端 **0 处读取** ⇒ 纯 parity。
   */
  grounded?: number;
  slowPercent?: number;
  fearUntil?: number;
  fearSourceId?: number | null;
  polymorphUntil?: number;
  /** 位移段；实测形状 `{kind, from, to, trackTarget, start, duration}`（本轮恒 `null`，不产生） */
  dash?: unknown;
  airborneAbility?: string | null;
  airborneSourceId?: number | null;
  /** 亚索当前可用 R 的敌方英雄列表，包含仍处于击退途中的目标。 */
  windTargets?: number[];
  /** 强制位移段；实测形状 `{from, to, start, duration}`，另有 `holder` 指向施动者（本轮恒 `null`） */
  forcedMove?: unknown;
  /**
   * **小兵专属**分流键（`n=7442`）：远程兵 `true`，近战兵 `false`。
   * 客户端据此派生分流名（bundle：`Af()` @3812131 → `(i.team?"Red":"Blue")+(i.caster?"Caster":"Melee")`；
   * `vu()` @4473822 → 取 `units.RedCaster` / `units.BlueCaster`）。
   * ⚠ 实测抓包里 **100% 是近战兵**，`caster:true` 无样本；**炮车算不算 caster 无证据**
   *   ⇒ 取 `cannon → false`（与 `Af()` 只有 Caster/Melee 两分支一致）—— **推断**，README 记档。
   */
  caster?: boolean;
  hit: number;
  animation: string;
  animationSerial: number;
  attackWindup?: { targetId: number; start: number; until: number } | null;
  animUntil: number;
  facing: number;
  /**
   * **内部字段，不上 wire** —— 实测真服的单位键并集（`_recon2/_unit-keys-union.json`，**288** 键）
   * 里**没有** `netX`/`netY`，两份实机 state 也没有。
   * 客户端自己把服务端的 `x/y` 抄进 `netX`/`netY`：
   *   - `Ef`（组装净位置处）：`Number.isFinite(m.x) && (d.netX = m.x, d.netY = m.y)`；
   *   - `Rr(i,e)`：`i.hasAuthoritativeSnapshot && Number.isFinite(e.netX) ? {x:e.netX,y:e.netY} : {x:e.x,y:e.y}`
   *     → 非有限值就走 `x/y` 分支。
   * `wireUnit` 会显式剥掉这两个键（保留 `netPositionTime`——真服确实发它，`n=7422`）。
   */
  netX: number;
  netY: number;
  order?: string | number;
  castUntil?: number;
  netPositionTime?: number;

  // 建筑
  model?: string;
  label?: string;
  worldY?: number;
  stage?: number;
  nativeTransform?: number[][];

  // 英雄
  hero?: HeroRef;
  playerName?: string;
  netPeerId?: number;
  level?: number;
  damage?: number;
  ap?: number;
  armor?: number;
  mr?: number;
  crit?: number;
  lifesteal?: number;
  range?: number;
  baseMoveSpeed?: number;
  haste?: number;
  abilityHaste?: number;
  baseAttackSpeed?: number;
  attackSpeedGrowth?: number;
  spellRanks?: number[];
  skills?: number[];
  maxMp?: number;
  mp?: number;
  noMana?: boolean;
  power?: number;
  dest?: { x: number; y: number } | null;
  target?: UnitRef | null;
  autoAttack?: boolean;
  respawn?: number;
  player?: boolean;
  slot?: number;
  /**
   * 单位击杀记分（R5）—— 真服英雄单位每帧都发（`n=8001`）。
   * ⚠ 服务端的**权威在 `PlayerSlot`**：`wireUnit` 对英雄单位按 slot 投影这 6 个键，
   *   不在单位对象上另存一份（免两处漂移，也免掉「条件赋值 ⇒ 时有时无」）。
   * ⛔ 缺口：`multiKills` / `multiVictims` / `multiVictimLives` 都依赖**多杀窗口长度**，
   *   而客户端从不构造 killEvents（`killer:`/`victim:`/`multi:` 作对象键在 bundle 里各 0 处）
   *   ⇒ 整条击杀链只在服务端结算、**bundle 里取不到任何窗口常数** ⇒ 本轮不发。
   */
  kills?: number;
  deaths?: number;
  /** ⚠ 我们**没有助攻判定**（恒 0，如实发）—— README 记缺口 */
  assists?: number;
  /** 当前连杀数（= 该击杀者最后一个 killEvent 的 `streak`）；**死亡即归零** */
  killStreak?: number;
  /** 最后一次击杀的**绝对** `game.time`（秒）；从未击杀过 ⇒ `0`（推断，无零杀样本） */
  lastKillAt?: number;
  /** 「第几条命」令牌 = `deaths - (alive ? 0 : 1)`（实测 9/9：存活 ⇒ `deaths`，死亡中 ⇒ `deaths-1`） */
  lifeSerial?: number;
  creepScore?: number;
  summoners?: string[];
  inventoryItems?: string[];
  /** 已选中的强化牌 id（按选择顺序）。⚠ 实测 `[]`×22，**从未观测到非空** → 缺口 */
  augments?: string[];
  /** 当前轮次的 3 张候选牌，确认一张后整轮替换或清空。 */
  augmentOffers?: string[];
  /** 已到达档位但尚未确认的强化次数，含眼前这一轮。 */
  augmentPending?: number;
  /** 轮次。客户端【0 处引用】，实测恒 `0` → 本轮也恒 0 */
  augmentRound?: number;
  /** 剩余重抽次数。冰桥每轮为 1 或 0，旧房间还会发送 -1。 */
  augmentRerolls?: number;
  /**
   * 需求绑定的牌 → 绑定的技能槽（`0..3`）。
   * **不需要绑定的牌不写这个键**（不是写 `undefined`，是整个键不存在）。
   * ⚠ 实测只观测到 `{}`（×2）→ 缺口。
   */
  augmentBindings?: Record<string, number>;
  /**
   * 当前是否允许选牌。普通房按泉水坐标判断，冰桥由服务端根据开局、
   * 阵亡、复活后是否离泉及剩余次数判断。每个模拟步更新。
   */
  augmentSpawnWindow?: boolean;
  /**
   * 客户端 `Wu()` 的前置开关：为 `true` 时**任何**牌都可选（跳过 `Dr()` 的禁用判定）。
   * 实测 `true`×4 → 本轮恒 `true`（R4a 写对了）。
   */
  unrestrictedAugments?: boolean;
  /** 模型放大倍率（augment 效果造成；实测 `1`×21 / `1.06`×1）→ 本轮恒 `1` */
  augmentSize?: number;
  /** `augmentSize` 的基准值（同上）→ 本轮恒 `1` */
  augmentCoreBaseSize?: number;
  /** 强化牌状态容器（形状见 `AugmentCore`）。必须**每单位一份新对象** */
  augmentCore?: AugmentCore;
  /** 最大生命倍率（实测 `1`×20）→ 本轮恒 `1`（效果未实现） */
  augmentHealthMultiplier?: number;
  /** 5 个 0：eureka 急速 / 终极技能急速 / 雪球急速 / 百分比穿透 / 全能吸血 */
  augmentEurekaHaste?: number;
  augmentUltimateHaste?: number;
  augmentSnowballHaste?: number;
  augmentPercentPen?: number;
  augmentOmnivamp?: number;
  augmentHealShieldPower?: number;
  augmentRangeBonus?: number;
  augmentHasteMoveNative?: number;
  /** 移速 stat 倍率（实测 `1`×20）→ 本轮恒 `1` */
  augmentMoveStatMultiplier?: number;
  /** 攻速加成（实测恒 `0`） */
  augmentAttackSpeed?: number;
  /** 灼烧记录（实测 `{}`×18；元素形状不可观测） */
  augmentBurns?: Record<string, unknown>;
  /** 4 个时间戳（实测 720–846 秒量级，**有真实语义**）→ 本轮只发 `0` 并记缺口 */
  augmentCombatUntil?: number;
  augmentCurrentTime?: number;
  augmentLastCombat?: number;
  augmentLastDamaged?: number;
  /** 暴击层数 / 层数到期（实测恒 `0`） */
  augmentCriticalStacks?: number;
  augmentCriticalUntil?: number;
  /** 黎明回血（实测恒 `0`） */
  augmentDawnHealPerSecond?: number;
  augmentDawnRemaining?: number;
  /** 腐蚀层数 / 层数到期（实测恒 `0`） */
  augmentErosionStacks?: number;
  augmentErosionUntil?: number;
  /** 兴奋到期（实测恒 `0`） */
  augmentExcitedUntil?: number;
  /** 移速倍率（实测 `1`）→ 本轮恒 `1` */
  augmentMoveMultiplier?: number;
  /**
   * 击杀计数（实测真实累计：`6`×6 / `1`×4 / `5`×2 / `15`×1 …）。
   * 本轮**只在已有的击杀结算点 +1**（`kill()` 里 `killerSlot.kills++` 旁边）——
   * 「takedown」严格说含助攻，但服务端没有助攻判定 ⇒ 只数击杀，记缺口。
   */
  augmentTakedowns?: number;
  /** 技能附加强化（实测 `{"snap":{},"quests":{}}`×18）；两个子表都是 id → 记录 */
  spellAugments?: { snap: Record<string, unknown>; quests: Record<string, unknown> };
  /**
   * 经典模式容器。实测 `{"initialized":true}`×2（**只有这一个键**）。
   *
   * ⚠ 客户端的**进化读点是 `unit.classic.evolved / .evolutionEligible / .evolution`**
   * （bundle 偏移 2576278，进化按钮 `update()`）：
   * ```js
   * let t = e.player, a = t?.classic || {};
   * l.hidden   = !!a.evolved?.[o] || !a.evolutionEligible?.[o];
   * l.disabled = !t?.alive || !!a.evolution || t.stun>0 || …;
   * ```
   * ⚠ 但真服那条 `classic` 样本是 Camille 的 `{"initialized":true}` —— 里面**既没有 `evolved`
   * 也没有 `evolutionEligible`**；`_recon2/_unit-keys-union.json`（**288** 个顶层单位键并集）里
   * 顶层 `evolved`/`evolutionEligible`/`evolution` 也**一个都不在**。
   * → 本项目**顶层不发、`classic` 里也不塞**（塞了就是编）：客户端两条路径都是 `a` 为 `{}`
   * → 三键 `undefined` → 按钮 `hidden`，`world.ts` 的 `evolve()` 恒返 `false`。
   */
  classic?: { initialized: boolean };
  /** 单位级「物品效果」容器，真服每个英雄都带（实测形状见 `ItemEffects`） */
  itemEffects?: ItemEffects;
  /** 炮台状态：`null` = 不在炮台上；`aim` = 瞄准中；`flight` = 飞行中 */
  cannonState?: CannonState | null;
  /** 模型抬高（客户端 `(p.cannonLift || 0) * 1.8`），实测恒 0 */
  cannonLift?: number;
  fountain?: boolean;
  killer?: null;

  [key: string]: unknown;
}

export interface Projectile {
  id: number;
  source: UnitRef;
  x: number;
  y: number;
  fromX: number;
  fromY: number;
  vx: number;
  vy: number;
  speed: number;
  r: number;
  life: number;
  damage: number;
  damageType: string;
  target: UnitRef | null;
  pierce: boolean;
  color?: unknown;
  hit?: SetRef;
  spellName?: string;
  critical?: boolean;
  basic?: boolean;
  [key: string]: unknown;
}

export interface Zone {
  id: number;
  source: UnitRef;
  age: number;
  kind: string;
  x: number;
  y: number;
  r: number;
  duration: number;
  damage: number;
  [key: string]: unknown;
}

export interface CombatEvent {
  id: number;
  time: number;
  source: UnitRef;
  state: string;
  phase: string;
  x: number;
  y: number;
  /**
   * ⚠ **字符串**，不是 `{$hero:…}` —— 与**单位**上的 `hero` 字段形状不同（那处见 `Unit.hero: HeroRef`）。
   * 依据：`_recon2/_probe-long.json` 的 `schemas`：`combatEvents[].hero` 的 `types` 只有 `string`
   * （n=14718，样例 `"DrMundo"`）；两边形状混淆过，故在此钉住。
   */
  hero?: string;
  spellName?: string;
  target?: UnitRef;
  [key: string]: unknown;
}

export interface KillEvent {
  id: number;
  time: number;
  killer: { id: number; hero?: string; name?: string; team?: Team } | null;
  victim: { id: number; hero?: string; name?: string; team?: Team };
  /** 实测与 `killer` **恒等**（两套抓包逐条相同），且无区分证据 ⇒ 本轮照抄同一个对象 */
  source?: { id: number; hero?: string; name?: string; team?: Team } | null;
  /** 十秒内对受害者造成伤害的其他敌方玩家。 */
  assists?: { id: number; hero?: string; name?: string; team?: Team }[];
  firstBlood?: boolean;
  /** ⛔ 触发条件**无证据**（两套抓包 48 条 killEvent 恒 `false`）⇒ 本轮恒 `false` */
  execution?: boolean;
  /** ⛔ 多杀窗口长度**无证据** ⇒ 本轮恒 `1`（「本窗口内首杀」） */
  multi?: number;
  /** ⚠ 是**连杀数**，不是累计击杀数；客户端阈值 `>=3` 起播 `OnKillingSpreeSet1..6` */
  streak?: number;
  /** ⛔ `shutdown` 的判据是**受害者**的连杀，阈值实测只在 {2,3} 之间、无定论 ⇒ 本轮恒 `false` */
  shutdown?: boolean;
  [key: string]: unknown;
}

export interface ScoreRow {
  id: number;
  unitId: number | null;
  name: string;
  hero: string;
  team: Team;
  connected: boolean;
  inGame: boolean;
  level: number;
  alive: boolean;
  kills: number;
  deaths: number;
  assists: number;
  items: string[];
  itemStacks: Record<string, unknown>;
  itemProgress: Record<string, string>;
  augments: unknown[];
}

/** per-connection 个性化块 —— unitId 必须命中 units 里的 id，否则客户端操作错单位 */
export interface LocalState {
  peerId: number;
  unitId: number;
  gold: number;
  items: string[];
  itemStacks: Record<string, unknown>;
  shopHistory: unknown[];
  kills: number;
  deaths: number;
  assists: number;
  spectator: boolean;
}

export interface Relic { x: number; y: number; ready: number; worldY: number }

/**
 * 特效记录（客户端 `case "state"` 里 `effects` 的元素）。
 *
 * 实测契约（`_recon2/_schema-dump.txt`）：
 * - 只有 `type:"native"` 会被渲染；`type:"move"` 是客户端本地特效，服务端发了也会被忽略。
 * - `id` **必须严格递增** —— 客户端拿它当去重游标（只在开局 reset 时归零）。
 *   发重复或回退的 id → 该特效被丢掉；一次发错还可能把游标顶高，把后续特效全吞了。
 * - `nativeName` 若不在客户端的特效名表里 → **静默忽略，不报错**。
 * - 客户端**不读** `color` / `r` / `life` / `max` / `itemId` / `itemPhase`（发了没用）。
 */
export interface Effect {
  id: number;
  type: 'native';
  x: number;
  y: number;
  nativeName: string;
  nativeDuration?: number;
  facing?: number;
  /**
   * 跟随的单位引用。**必须是 `{"$unit": id}` 对象**，不能是裸数字：
   * 客户端 `position()` 读的是 `follow.x` / `follow.y`，数字会算出 NaN 坐标 ⇒ 特效不显示（R28）。
   */
  follow?: { $unit: number };
  nativeGround?: boolean;
  nativeHeight?: number;
  nativeBone?: string;
  nativeBeamEnd?: { x: number; y: number };
  nativeTeam?: number;
  replaceKey?: string;
  classicRealmId?: number;
}

/**
 * 单位级「物品效果」容器（实测：`_recon2/_probe-room.json` 的 10 个英雄里 9 个带，Karthus 没有）。
 *
 * 初值恒为 `{ cooldowns: {}, castTokens: {}, refunds: {}, bladeUntil: 0, borkHits: {} }`
 * —— 这 5 个键在全部样本里一个不缺（`_probe-long` 累积 7983 个英雄单位帧）。
 */
export interface ItemEffects {
  /**
   * 键 → **下次可用的绝对游戏时间戳**（不是上次使用时刻）。
   * 实测：帧 B Jax `cooldowns["3153"] = 868.633`，同帧 `game.time = 846.1667`（值晚于当前 22.466s）；
   * 客户端只做 `d = max(0, cooldowns[key] - time)`，`d > 0` 才显示冷却圈，缺失键兜底 0。
   * ⚠ 这张表**不限主动物品**：`3153`（破败）、`6655`（卢登）等被动冷却也在里面。
   */
  cooldowns: Record<string, number>;
  castTokens: Record<string, number>;
  refunds: Record<string, number>;
  bladeUntil: number;
  borkHits: Record<string, { hits: number; until: number }>;
}

/**
 * 单位上的 `augmentCore` 容器。
 *
 * 实测**两种形态并存**（`_recon2` 三包）：
 * - **全量形态 ×18**（下面这些键一个不缺）= 本轮发的默认值；
 * - 精简形态 ×2 = `{timers:{}, shields:[], stacks:{}}`（R4a 当时发的就是它）。
 * 两种形态都**没有**任何非空内容 ⇒ 各键语义全部无证据（README 记缺口）。
 */
export interface AugmentCore {
  timers: Record<string, number>;
  /** ⚠ 20/20 全样本都是**空数组** ⇒ 元素形状无从取证，故只能写 `unknown[]` */
  shields: unknown[];
  /** 实测全量形态里 4 键恒 0；精简形态是空对象 */
  stacks: Record<string, number>;
  lastDashStart?: null | number;
  finalUntil?: number;
  escapeUntil?: number;
  shadowUntil?: number;
  gritUntil?: number;
  adamantUntil?: number;
  /** 含义无证据（实测 `true`×18） */
  brainPending?: boolean;
}

/** 炮台状态 —— 客户端 6 处读点只出现 `"aim"` / `"flight"` 两个字面量（原报告写的 `"fly"` 是错的） */
export interface CannonState {
  phase: 'aim' | 'flight';
  x: number;
  y: number;
}

/**
 * 飞行中的炮弹。
 *
 * ⚠ `id` **必须是 string**：客户端 `yy(i,e)` 的校验是
 * `typeof i.id === "string" && Number.isFinite(i.x) && Number.isFinite(i.y) &&
 *  Number.isFinite(i.until) && i.until > e && (i.team === 0 || i.team === 1)`，
 * 非字符串会被**整条丢弃**。
 */
export interface CannonFlight {
  id: string;
  x: number;
  y: number;
  until: number;
  team: Team;
  enhanced?: true;
}

/**
 * 落地记录。
 *
 * ⚠ 客户端只在 `Number.isFinite(at) && at <= time && time - at <= 1` 时才播落地特效；
 * 超过 1 秒才送到 = **永久丢失**（不是延迟播放），所以服务端必须在 `at` 之后继续保留一段时间。
 */
export interface CannonLanding {
  id: string;
  x: number;
  y: number;
  at: number;
  enhanced?: true;
}

/**
 * 信号（小地图 ping / 成就徽章）。
 *
 * 客户端消费字段（`Z_` 过滤器 @3209389 与渲染循环 @3217062，逐条核对过）：
 * - `id`：**必须 > 上次渲染的 id**（渲染器 `this.lastId = 0` 且 `if (s.id <= this.lastId) continue`）
 *   → 必须从 1 起严格单调递增，`id: 0` 永远不渲染；
 * - `until`：`Z_` 过滤 `t.until > time`，同时当特效时长 `max(.1, until - time)`；
 * - `kind === 'ping'` 时 `Z_` 按 `t.team === player.team` 过滤，其余按
 *   `units.some(a => a.id === t.sourceId && a.alive && a.visible !== false)` 过滤；
 * - `time`：0.8s 节流（`time - s.time > .8` 就跳过）；
 * - `peerId`：静音判定 `isMuted(s.peerId)`；
 * - ping 还要 `type`（→ `Oo[s.type]` 取 fx/sound/label；**字段名不是 `ping`**）、
 *   `name`（文字行 `` `${s.name}：${p.label}` ``）、可选 `targetId`（小地图定位）。
 */
export interface Signal {
  id: number;
  kind: string;
  sourceId: number;
  x: number;
  y: number;
  until: number;
  time: number;
  peerId?: number;
  team?: Team;
  /** ping 的类型（13 个合法值见 `PING_KINDS`）；`Oo[s.type]` 的键 */
  type?: string;
  /** 发送者玩家名（ping 文字行用） */
  name?: string;
  targetId?: number;
}

/** 全量快照 —— 实测 23 个顶层键 */
export interface GameSnapshot {
  time: number;
  score: [number, number];
  wave: number;
  nextWave: number;
  /** null 为对局中，-1 为时间耗尽且双方战绩相同。 */
  winner: Team | -1 | null;
  units: Unit[];
  projectiles: Projectile[];
  combatEvents: CombatEvent[];
  zones: Zone[];
  cannonFlights: CannonFlight[];
  cannonLandings: CannonLanding[];
  crueltyComets: unknown[];
  augmentZones: unknown[];
  killEvents: KillEvent[];
  events: { text: string; time: number }[];
  relics: Relic[];
  scoreboard: ScoreRow[];
  signals: Signal[];
  local: LocalState;
  announce: string;
  announceUntil: number;
  floaters: unknown[];
  effects: Effect[];
}

// ─────────────────────────────────────────────── 增量补丁（stateDelta）

/**
 * 补丁的单条单位变更。语义（逐字取自客户端 `z5`，bundle @3828989–3829318）：
 * `{...客户端上一帧的该单位, ...set}` 浅合并后再逐个 `delete remove[]`。
 * ⚠ 字段**上一帧在、这一帧不在**（`wireUnit` 会跳过 `undefined`）必须靠 `remove` 删，
 *   否则客户端永久留着陈旧值 —— 全量协议掩盖了这个缺陷。
 */
export interface UnitChange {
  id: number;
  /** 要写入/覆盖的字段；新 id 必须在此带**齐全部字段**（`z5` 对新 id 没有可合并的基线） */
  set?: Record<string, unknown>;
  /** 要 `delete` 的字段名。**必须存在**（`z5` 直接 `for … of s.remove`，缺了会抛） */
  remove?: string[];
}

export interface RecordsPatch {
  /** 重建后数组的**完整、有序** id 列表；未出现在 `changes` 里的 id = 沿用客户端上一帧的值 */
  ids: number[];
  changes: UnitChange[];
}

export interface DeltaPatch {
  /** 顶层键整体替换（浅覆盖，`{...fullState, ...set}`）。没进 `set` 的键 = 沿用客户端上一帧 */
  set?: Record<string, unknown>;
  /** 按有序 id 逐条合并单位、战斗事件、特效、弹道和区域 */
  records?: Record<string, RecordsPatch>;
}

// ─────────────────────────────────────────────── 下行帧

export type ServerMessage =
  | {
      type: 'welcome';
      id: number;
      name: string;
      token: string;
      resumed: boolean;
      protocol: number;
      roomPresenceVersion: number;
      customStatsVersion: number;
      analyticsVersion: number;
      customMode: number;
    }
  | { type: 'name'; name: string }
  | { type: 'lobby'; rooms: RoomSummary[]; botPolicy: BotPolicy }
  | { type: 'room'; room: Room | null }
  | { type: 'state'; room: Room; seq: number; game: GameSnapshot }
  /**
   * 增量帧。`base` = 本补丁所基于的那一帧的 `seq`（客户端 `e.base !== this.stateSequence`
   * ⇒ 整帧丢弃 + `stateResync`，bundle @3838452）。`room` 只在房态变了才带
   * （客户端 `e.room ?? this.room`）。**永不带 `winner`** —— 局末那一帧一律走全量 `state`。
   */
  | { type: 'stateDelta'; seq: number; base: number; room?: Room; patch: DeltaPatch }
  | { type: 'pong'; at: number }
  | { type: 'chat'; roomId: RoomId; message: ChatMessage }
  | { type: 'chatHistory'; roomId: RoomId; messages: ChatMessage[] }
  | { type: 'chatError'; roomId: RoomId; message: string }
  | { type: 'error'; message: string };

export interface ChatMessage {
  id: number;
  roomId: RoomId;
  peerId: number;
  name: string;
  team: Team;
  channel: 'team' | 'all';
  text: string;
  time: number;
}

// ─────────────────────────────────────────────── 上行帧

export type ClientMessage =
  | ClientHello
  | { type: 'ping'; at: number }
  | { type: 'stateAck'; seq: number }
  | { type: 'stateResync' }
  | { type: 'rename'; name: string }
  | { type: 'match'; summoners: [string, string] }
  | { type: 'create'; mode: string; name: string; maxPlayers: number; fountainDefense: boolean; hero: string; summoners: [string, string] }
  | { type: 'join'; id: RoomId; hero: string; summoners: [string, string] }
  | { type: 'leave' }
  | { type: 'team'; team: Team }
  | { type: 'ready'; hero: string; summoners: [string, string] }
  | { type: 'start' }
  | { type: 'enter'; hero: string; summoners: [string, string] }
  | { type: 'battleReady'; roomId: RoomId; round: number }
  | { type: 'addBot'; team: Team }
  | { type: 'removeBot'; team: Team; id?:number }
  | { type: 'quickAddBot' }
  | { type: 'entryMode'; mode: 'custom' | 'random'; hero: string; summoners: [string, string] }
  | { type: 'entryMetrics'; stage: string; reason?: string; roomId: RoomId; round: number }
  | { type: 'rerollHero'; roomId: RoomId; round: number; expectedRemaining: number }
  | { type: 'customLoadout'; targetId?: number; hero: string; summoners: string[]; items: string[]; augments: unknown[]; stats: Record<string, unknown> }
  | { type: 'chat'; channel: 'team' | 'all'; text: string }
  | { type: 'steer'; x: number; y: number }
  | { type: 'move'; x: number; y: number }
  | { type: 'stop'; hold: boolean }
  | { type: 'attack'; targetId: number }
  | { type: 'attackMove'; x: number; y: number }
  | { type: 'cast'; index: number; x?: number; y?: number; targetId?: number }
  | { type: 'mapPing'; ping: string; x: number; y: number; targetId?: number }
  | { type: 'mastery' }
  | { type: 'buy'; id: string }
  | { type: 'sell'; index: number }
  | { type: 'undo' }
  | { type: 'useItem'; index: number; x?: number; y?: number; targetId?: number }
  | { type: 'upgrade'; index: number }
  | { type: 'augment'; id: string; binding?: number | string }
  | { type: 'augmentReroll'; index: number }
  | { type: 'evolve'; index: number }
  | { type: 'cannonEnter'; team: number }
  | { type: 'cannonCancel' }
  | { type: 'cannonLaunch'; x: number; y: number };

/** 13 个合法 ping 值（`Oo` @3208217） */
export const PING_KINDS = [
  'basic', 'caution', 'retreat', 'push', 'omw', 'allin', 'assist',
  'needvision', 'missing', 'vision', 'clearvision', 'attack', 'defend',
] as const;
export type PingKind = (typeof PING_KINDS)[number];

// ─────────────────────────────────────────────── 常量

/**
 * `world.tick()` 的 dt **上界**（防事件循环停顿把世界一次推进一大跳），**不是推送节奏**：
 * 推送/仿真步长在 `store.ts` 的 `tickMs`/`stepSec`（= 1/30 s，源自源站实测 29.5 Hz）。
 * ⚠ 不能改小 —— 30 Hz 的 1/30 会被夹成 0.033，破坏步长精确性。
 */
export const SERVER_TICK_MS = 100;
/** 客户端 watchdog：距上次包 >= 350ms 发 stateResync */
export const CLIENT_STATE_WATCHDOG_MS = 350;
/** hello 未在此时限内到达 → close(1008, "Hello required") */
export const HELLO_DEADLINE_MS = 10_000;
export const MAX_BOTS = 30;
export const MAX_PLAYERS_OPTIONS = [2, 4, 6, 8, 10, 12, 16, 20, 25, 50] as const;

export const CLOSE_DUPLICATE_SESSION = 4001;
export const CLOSE_VERSION_UPDATED = 4002;
export const CLOSE_HELLO_REQUIRED = 1008;

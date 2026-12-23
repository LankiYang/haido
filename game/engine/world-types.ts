/**
 * 世界状态的数据结构（R76 从 `world.ts` 抽离）。
 *
 * 只含类型与接口，不含逻辑。`world.ts` 重新导出，外部导入路径不变。
 */
import type { CannonFlight, CannonLanding, Effect, Signal, Team, Unit } from '../shared/network.ts';
import type { SimDashPlan } from './systems/movement.ts';
export type DamageType = 'physical' | 'magic' | 'true';

/**
 * 槽位下标 0..3 → 客户端特效决策表的 `state` 键（`combatEvents[].state` 与
 * `projectiles[].effectState` 都用它查 `mapping[heroId]`，`world.ts` 的弹道注释）。
 *
 * 出处：`src/sim/vfx.ts:54` 的 `SLOT_KEYS = ['q','w','e','r']` —— 那个常量**未导出**，
 * 故此处就地复制同源同序的映射（`vfx.ts` 用它查 `mapping[heroId]`，两处必须同序）。
 */
export const SLOT_STATES = ['q', 'w', 'e', 'r'] as const;

/** 特效的内部记录：wire 字段 + `_until`（过期时刻，不上 wire） */
export interface SimEffect extends Effect {
  _until: number;
  /**
   * 这条特效**由哪个英雄的技能产生**（R23-G 新增，指名英雄 id，如 `"Jax"`）。
   *
   * 为什么单开在这里而不是加进 `types.ts` 的 `Effect`：本批次加锁只许改
   * `world.ts` / `cast.ts`，`types.ts` 不在范围内。`wireEffect` 走的是对象展开，
   * 这个键会原样进快照，wire 行为不受影响。
   *
   * 证据（`_recon2/_probe-room.json` 同一包内去重后的 5 条 effect，逐条比对）：
   *   带 `hero` —— `{"type":"native","nativeName":"Jax_base_W_buf","hero":"Jax","follow":{"$unit":8}}`（英雄技能）
   *   不带     —— `{"type":"native","nativeName":"ItemFX_3078_ready","itemId":"3078","itemOwner":{…}}`（物品）
   * ⇒ **判别式是「这条特效是不是技能产生的」**，物品特效用 `itemId`/`itemOwner` 那一族，不发 `hero`。
   * 全局出现率 259/1251 ≈ 20.7% 是**分母里含大量物品特效**造成的；我方 `effects[]` 只发技能特效
   * （唯一生产者是 `cast()` → `planCast` 的 `plan.effects`，见 `addEffect` 的调用点），所以这里恒带。
   */
  hero?: string;
}

/** 信号的内部记录：wire 字段 + `_until`（过期时刻，不上 wire） */
export interface SimSignal extends Signal {
  _until: number;
}

/**
 * 飘字的内部记录。字段逐个对应官方客户端 `Gp.draw()` 的读点（**客户端才是 schema 权威**）：
 *   - `text`：`String(l.text)` 直接画 —— 文本来自服务端，不是风格表里的固定串；
 *   - `age`：`T6()` 用它算位移与 alpha（`age ≥ decayDelay + decay` 后完全透明）；
 *   - `side`：`n = i.side || 1`，**参与乘法**（`minXVelocity * n`）⇒ 必须是数字 ±1，
 *     写成 `'ally'` 之类的字符串会得到 NaN 坐标，飘字永远画不出来；
 *   - `x/y/z`：世界坐标，`z` 由客户端 `l.z || 35` 兜底；
 *   - `damageType`：`h6 = {physical,magic,true}`（小写）→ 选 `Bf.types` 里的风格，
 *     缺省时回落 `PhysicalDamage`。本模拟只发治疗飘字，没有对应风格，故**不发**
 *     `damageType`，让客户端走它自己的回落值（不自己编一个不存在的风格名）。
 */
export interface SimFloater {
  id: number;
  x: number;
  y: number;
  z: number;
  text: string;
  side: number;
  age: number;
}

/** 飞行炮弹的内部记录：wire 字段 + 拥有者单位 id（落地时要清他的 `cannonState`，不上 wire） */
export interface SimCannonFlight extends CannonFlight {
  _unitId: number;
  /** 起飞时刻（世界秒）。飞行中要按 `(time - _startAt) / (until - _startAt)` 逐帧插值搬人 */
  _startAt: number;
  /** 起飞坐标 = 发射瞬间的英雄坐标 */
  _fromX: number;
  _fromY: number;
}

/** 落地记录的内部记录：wire 字段 + `_until`（不上 wire） */
export interface SimCannonLanding extends CannonLanding {
  _until: number;
}

/**
 * R37：dash 的内部执行计划（`_` 前缀字段，不上 wire）。
 * wire 上的 `unit.dash` 只带客户端会读的 `{kind, from, to, trackTarget, start, duration}`；
 * 到达时结算的伤害与命中特效名放在这里。
 */
/** dash 到达时要结算的命中计划（R43 已随移动系统搬到 `systems/movement.ts`，此处仅重新导出类型）。 */

/** 单位内部表示：字段即 wire 字段，另加 `_` 前缀的内部状态 */
export interface SimUnit extends Unit {
  attackSpeedRatio?:number;
  _fixedRecovery?:boolean;
  _poisons?:Map<string,{source:number;next:number;left:number;damage:number}>;
  _blindUntil?:number;
  _stance?:import('./kits/stance.ts').Stance;
  _relentless?:{count:number;until:number};
  _swingAt?:number;
  _lamp?:{until:number;count:number};
  _warpLock?:number;
  _ryzeCast?:{slot:1|2;target:number;at:number;range:number;cost:number;damage:number};
  _evil?:number;
  _baleful?:{by:number;at:number};
  _runes?:{until:number;count:number};
  _pin?:{source:number;damage:number;duration:number};
  _allySpeed?:{until:number;bonus:number};
  _allyHaste?:{until:number;bonus:number};
  _flux?:Map<number,number>;
  _requiem?:{at:number;damage:number};
  _fox?:{start:number;radius:number;at:number;until:number;hits:Set<number>;left:number;mask:number};
  _nextHit?:{until:number;damage:number;range:number;type:'physical'|'magic'};
  _wither?:{source:number;start:number;until:number;stage:number;base:number;step:number;ratio:number};
  mundoRUntil?:number;
  mundoWUntil?:number;
  mundoWStored?:number;
  _mundoRegenAt?:number;
  _resistReady?:number;
  _resisted?:{at:number;source:number};
  _canister?:{source:number;from:{x:number;y:number};x:number;y:number;land:number;until:number;thrown?:boolean};
  _zap?:{start:number};
  _trauma?:{by:number;at:number};
  _traumaShots?:{start:{x:number;y:number};end:{x:number;y:number};at:number;flight:number;damage:number;hit:Set<number>}[];
  _graniteReady?:number;
  _stoneSlap?:{at:number;radius:number};
  _clapUntil?:number;
  _cripple?:{until:number;amount:number};
  _charge?:{target:number;at:number;stacks:number;damage:number;waitForPush?:boolean};
  _shotBy?:{by:number;at:number};
  _trample?:{next:number;end:number;ready?:number;range?:number};
  _pulverize?:{at:number;queued:boolean};
  _triumph?:number;
  _roarAt?:number;
  _chapter?:{next:number;left:number;dx:number;dy:number;end:number;steer:boolean;hits:Map<number,number>};
  _nasusStacks?:number;
  _siphon?:{target:number;at:number};
  xp?: number;
  xpToNext?: number;
  _shred?: {until:number;amount:number};
  _tenacity?: {until:number;amount:number};
  _persevereAt?:number;
  _sustainAt?:number;
  _courage?:number;
  _spinCrit?:number;
  _execute?: {at:number;range:number;target:number;base:number;ratio:number};
  _spinHits?: Map<number,number>;
  _thrust?: {from:{x:number;y:number};to:{x:number;y:number};radius:number;damage:number;critical:boolean;at:number;spin:number;knock:number;window:number};
  _stormUntil?: number;
  _sweepLocks?: Map<number,number>;
  yasuoStacks?: number;
  yasuoFlow?: number;
  _flowPoint?:{x:number;y:number};
  _flowFraction?:number;
  _windShield?:number;
  _lastBreath?:{x:number;y:number;at:number;radius:number;ids:Set<number>;damage:number};
  _ignoreArmorUntil?:number;
  _sweepBuff?:{count:number;until:number};
  asheFocus?: number;
  spin?: number;
  asheQ?: number;
  asheFrost?: number;
  _focusUntil?: number;
  _focusDamage?: number;
  garenDR?: number;
  garenQ?: number;
  garenSpeed?: number;
  /** 仅在强化普攻前摇期间存在，剩余前移距离采用地图单位。 */
  _lunge?: { remaining: number };
  yiEUntil?: number;
  _wuju?: number;
  yiMeditateUntil?: number;
  _doubleStrike?:{count:number;until:number}
  _secondSwing?:{at:number;target:number}
  _meditateLinger?:{until:number;reduction:number;tower:number}
  _meditation?: {stackAt:number;next:number;interval:number;heal:number;reduction:number;tower:number;early:number;earlyUntil:number;drain:number};
  _alpha?: import('./kits/alpha.ts').Alpha;
  _lightFlying?:{until:number;armed:boolean};
  luxIllumination?: Record<number,number>;
  luxZone?: {id:number;x:number;y:number;r:number;until:number}|null;
  airborne: number;
  silence: number;
  charm: number;
  nativeUnitsMultiplier?: number;
  skillPoints?: number;
  itemAttackSpeed?: number;
  nasusQUntil?: number;
  tryndRUntil?: number;
  classicUntargetableUntil?: number;
  yiUntargetableUntil?: number;
  yiRUntil?: number;
  teemoWUntil?: number;
  teemoStealth?:boolean;
  _hiddenUntil?:number;
  _idleSince?:number;
  _still?:{x:number;y:number};
  _scoutReady?:number;
  _lastHunt?:{id:number;until:number};
  _huntUntil?:number;
  _contributors?: Map<number, number>;
  _towerFocus?: number;
  _critProgress?: number;
  critDamageMultiplier?: number;
  magicPen?: number;
  lethality?: number;
  percentArmorPen?: number;
  percentMagicPen?: number;
  augmentPercentPen?: number;
  augmentUltimateHaste?: number;
  _attackPath?: { x: number; y: number };
  _charmSource?: number;
  _fearSource?: number;
  _slows?: Map<number, number>;
  _staff?: { range: number; until: number; bonus: number };
  classicClone?: boolean;
  cloneSpin?: { until: number };
  cloneQUntil?: number;
  _clone?: { owner: number; until: number; factor: number };
  /** R38：纳什 Q 下一次普攻的额外伤害（内部字段） */
  _nasusQBonus?: number;
  /** R38：通用移速增益窗口/乘区（Teemo W 等；内部字段） */
  _speedBuffUntil?: number;
  _speedBuffMult?: number;
  /** R38：辛吉德 Q 的伤害/带毒节奏（内部字段） */
  _singedDps?: number;
  _singedTickAt?: number;
  /** R41：绕障时保持的侧向（+1 右 / -1 左），避免在建筑拐角来回抖 */
  _avoidSide?: 1 | -1;
  _detour?: import('./systems/local-route.ts').Detour;
  _deflected?: { x:number; y:number };
  /** R41：卡死时是否已经换过一侧（换过仍卡才放弃指令） */
  _avoidRetry?: boolean;
  /** R40：辛吉德 R 的属性加成（到期要逐项减回） */
  _singedRBonus?: { ap: number; armor: number; mr: number; until: number } | null;
  /** R38：辛吉德 Q/W 的客户端字段（惰性写） */
  singedPoisonOn?: boolean;
  singedClouds?: { x: number; y: number; until: number }[];
  singedGlue?: { x: number; y: number; ready: number; until: number } | null;
  /** R39：艾克 R 的历史位置环（每 0.2s 一点，保留 4.2s） */
  _rewind?:{start:number;end:number;from:{x:number;y:number};to:{x:number;y:number};radius:number;heal:number;damage:number;healed:boolean}
  _healthLost?:{time:number;amount:number}[]
  _ekkoHistory?: { t: number; x: number; y: number }[];
  _ekkoHistAt?: number;
  classicEcho?: { x: number; y: number } | null;
  /** R39：瑞兹 R 的延迟传送计划 */
  _ryzeR?: import('../shared/skill-motion.ts').RealmWarp | null;
  /** R40：卡蜜尔 E 的钩索点（客户端 `camilleHook`） */
  camilleHook?: { x: number; y: number; until: number } | null;
  /** R39：悠米 W 附身（wire 字段，客户端 `yuumiAttachedTo` / `yuumiRider`） */
  yuumiAttachedTo?: number | null;
  yuumiRider?: number | null;
  yuumiDash?: boolean;
  _yuumiDashUntil?: number;
  _attachPlan?:{id:number;start:number;duration:number;from:{x:number;y:number}};
  _swapAt?:number;
  _friendship?:Map<number,number>;
  _shareHeal?:{amount:number;until:number};
  _bookHit?:{amount:number;until:number};
  _guide?:{until:number;x:number;y:number};
  _cursor?:{x:number;y:number};
  _bookWaves?:{x:number;y:number;dx:number;dy:number;start:number;time:number;end:number;hits:Map<number,number>;touched:Set<number>}[];
  /** R38：护盾到期绝对时刻（内部字段，不上 wire） */
  _shieldUntil?: number;
  /** R37：dash 的到达结算计划（`dash` 本身是 wire 字段，见 `types.ts`） */
  snowballMark?: { target: { $unit: number }; until: number };
  _shortMove?: boolean;
  _healSpeedUntil?: number;
  _dashPlan?: SimDashPlan;
  /** 攻击冷却计时（秒） */
  _atkCd: number;
  /** 建筑是否免疫伤害（泉水防御塔等） */
  _invulnerable?: boolean;
  _ice?: import('./toy/draft.ts').DraftState;
  _pinnedBy?: {id:number;at:number};
  /** 小兵的推进目标（敌方枢纽）。打完架后要靠它继续沿走廊推进，否则会原地站死 */
  _goal?: { x: number; y: number } | null;
  /** 最小索敌中心距，实际攻击范围始终可见。 */
  _aggro?: number;
  /** 小兵沿路径行进时保留出生时的横向间隔。 */
  _laneOffset?: number;
  /** 行军时只跟随本波前排，不能被上一波的残兵拖住。 */
  _waveNo?: number;
  /** 自定义房的宽兵线需要在塔前分成两列。 */
  _splitLane?: boolean;
  /** 对普通小兵和敌方炮车的普攻伤害，不参与英雄或建筑伤害。 */
  _laneDamage?: number;
  _siegeDamage?: number;
  /** 拥堵时保持上一步的移动方向，防止逐帧折返。 */
  _laneStep?: { x: number; y: number };
  _attackProjectileSpeed?: number;
  _attackWindup?: number;
  /** 兵线路径点的游标（下标）；走到最后一个点之后转为 `_goal` */
  _wp?: number;
  /**
   * 禁锢剩余秒数（wire 字段，实测快照里有 `root` 且客户端 `castUntil` 的禁用条件读它）。
   * `cast.ts` 的 `control.kind` 会出 `root`，缺了它禁锢技能会**静默失效**。
   */
  root: number;
  destroyedAt?: number;
  /**
   * 这个英雄单位由**服务端机器人**驱动（不是真人连接）。
   * 只在服务端内部用：`wireUnit` 会剥掉所有 `_` 开头的字段，它不上 wire。
   * （wire 上区分人机的键是 `player`，由 `store.ts` 写；这里另开一个内部标记是为了
   * 让 `tick()` 不必去猜 `player === false` 的语义。）
   */
  _bot?: boolean;
  /** 自定义预学 R。匹配使用等级对应的技能点总数。 */
  _startingUltimate?: 0|1;
  /** 机器人下次重新决策的倒计时（秒）；到 0 才重选目标与技能 */
  _botCd?: number;
  /** Keep falling back from a failed siege while the defender pursues. */
  _botRetreatUntil?: number;
  /**
   * 连续「想走但一帧都没挪动」的帧数（R30）。到 `STUCK_GIVE_UP_FRAMES` 就放弃当前 `dest`。
   * 不放弃的话，目标点落在栅格不可走处、而 `resolveStep` 四档降级又全部原样返回时，
   * 单位会带着 `dest` 永久站住（实测英雄在地图右边界卡死 161 帧 / 5.5 s）。
   */
  _stuck?: number;
  /**
   * 上一次 tick 算出的「在发牌窗口内」（**服务端内部**，`_` 前缀 ⇒ 不上 wire）。
   * `undefined` = 单位刚创建 ⇒ 第一次 tick 必被视为**上升沿**（开局在泉水要发一批牌）。
   */
  _augPrev?: boolean;
  /**
   * 分域 id（**wire 字段**）。`0` = 主世界；非 0 = 被莫德凯撒大招放逐到的死域
   * （值 = 那条 `mordeRealm` zone 的 `id`）。
   *
   * 客户端按 `unit.classicRealmId !== player.classicRealmId` 过滤渲染（`bundle@4428569`）；
   * 规则层 `realmId()`（`rules/geometry.ts:114`）读同一个键，`sameRealm` 据此**改变选目标**
   * （`rules/targeting.ts:79`）⇒ 写错值是真实的行为变更，不是纯显示问题。
   *
   * ⚠ 缺省是 `undefined` 而不是 `0`：出域时要**还原**成放逐前的值，而「从未被放逐」
   *   与「刚从域里出来」必须可区分（写 `0` 会把两者混成同一个状态）。
   *   `realmId()` 自带的 `?? 0` 已经把 wire 语义补齐，所以不上 wire 的空值不影响规则层。
   */
  classicRealmId?: number;
  /**
   * R33：客户端会读、但此前**从不写**的持久状态（`tmp-deploy/R33-persistent-data.md` §1）。
   *
   * 一律**惰性写**（只有对应技能真的施放过/命中过才有键），⛔ 绝不往 `baseHeroUnit`
   * 模板加默认键 —— 那会让 48 个英雄人人都背一堆 0 上 wire。
   *
   * 层级有两套，写错客户端读不到：
   *  - `jaxEUntil` / `alistar*` / `yiRUntil` / `classicXinMarked` / `classicEkkoMarks`
   *    是**单位顶层**（后两个名字里带 classic，但**不是** `classic` 的子键）；
   *  - 其余（`rUntil` / `wUntil` / `pStacks` / `soul` / `qStacks` / `markUntil` …）
   *    写在**每个单位各自的** `classic` 对象里（见 `classicBag()`）。
   */
  jaxEUntil?: number;
  /** ⚠ 无 DataValue：取 `time + 1`（LoL 口径约 1s）。见 `R33-G1` */
  jaxERecastAt?: number;
  alistarRUntil?: number;
  alistarEUntil?: number;
  alistarEChargedUntil?:number;
  /** 只有初值 0，不加层（加层时机无证据）。见 `R33-G2` */
  alistarEStacks?: number;
  /** 目标 id → 到期**绝对时刻**（客户端 `classicXinMarked?.[e.id] > time`） */
  classicXinMarked?: Record<number, number>;
  /** 目标 id → `{stacks, until}`（客户端 `Object.entries(...)` 读 `stacks` / `until`） */
  classicEkkoMarks?: Record<number, { stacks: number; until: number }>;
  /**
   * 弹药存量（R23-G）。槽位 → `{ count, nextAt }`（`nextAt` = 下一发充能完成的**绝对**世界时刻）。
   *
   * `_` 前缀 ⇒ 不上 wire；上 wire 的是 `AMMO_WIRE_KEY` 里那两个键，值取这里的 `count`
   * （从未施过法时取当级上限，见 `wireUnit`）。
   *
   * **惰性初始化**：不是单位创建时建表 —— 上限随 `spellRanks` 变，创建时算会锁死成一级的上限。
   * 第一次施法才写第一笔，其余时刻「表里没有这个槽」= 满仓。
   */
  _ammo?: Record<number, { count: number; nextAt: number }>;
  /* ------------------------------------------------------------------ *
   * R34：第二批「客户端会读、此前从不写」的被动字段（见 `tmp-deploy/R34-passives-verify.md`）
   *
   * 与 R33 同一口径：**惰性写**（只有真的施法/命中过才有键），不进 `baseHeroUnit` 模板；
   * 一律顶层键（`classic` 子键走 `classicBag()`）。类型由客户端读点原句定：
   *  - `karthusDefile`：@2559555 `e.karthusDefile?"已开启":""`、@4428456 `s.karthusDefile&&n(...)`
   *    ⇒ 真值判定，源站是 E 的开关；
   *  - `tahmTasteStacks`：@2562001 `Math.min(3,Math.floor(s.tahmTasteStacks||0))` ⇒ 0..3 数字；
   *  - `yuumiPReady`：@2034 `s.yuumiPReady&&n(":pbuf","Yuumi_Base_P_buf",...)` ⇒ 真值判定。
   * ------------------------------------------------------------------ */
  karthusDefile?: boolean;
  karthusSpiritUntil?:number;
  _pain?:{source:number;until:number;duration:number;slow:number;reduction:number};
  tahmTasteStacks?: number;
  tahmTasteTeam?: number;
  jinxRockets?: boolean;
  _rockets?: { range: number; radius: number; multiplier: number; penalty: number };
  sylasStolenHero?: { $hero: string } | null;
  _borrow?: { until: number; ready: number };
  _stealLocks?: Record<number, number>;
  fioraRUntil?: number;
  fioraRHits?: number;
  _challenge?: { id: number; heal: number; sides: Set<number> };
  _healingField?: { x: number; y: number; next: number; left: number; heal: number };
  melOverwhelmStacks?: number;
  melOverwhelmUntil?: number;
  melOverwhelmTeam?: number;
  _reflectUntil?: number;
  _detonate?: { at: number; base: number; perStack: number };
  _blast?: { hero: string; at: number; slot: number; damage: number; targetId?: number; center?: {x:number;y:number} };
  _burn?: { source: number; next: number; left: number; damage: number };
  _empower?: { until: number; count: number; damage: number; ratio: number };
  _greyHealth?: number;
  _haste?: { until: number; bonus: number };
  /** 装备对每秒回复的贡献，能量不使用法力回复加成。 */
  itemRegen?: number;
  itemManaRegen?: number;
  hpRegenPerSecond?: number;
  mpRegenPerSecond?: number;
  _doranDrainUntil?: number;
  _regen?: { until: number; perSecond: number;ratio?:number };
  _rush?: { until:number; left:number; ready:number;next:number };
  _essence?:number;
  _essenceAt?:number;
  _focusFox?:{id:number;until:number};
  _counter?: { reduction:number; dodged:number; radius:number; base:number; percent:number; bonus:number; limit:number; stun:number };
  _grit?: { amount:number; until:number };
  _punch?: { at:number; dx:number; dy:number; range:number; damage:number };
  _resistBuff?: { until:number; reduction:number };
  _silver?: { id:number; stacks:number; until:number };
  _pulse?: {
    manaPerTick?: number;
    hero: string;
    next: number; interval: number; left: number; radius: number; damage: number; slot: number;
    healthRatio?: number; knockup?: number; knocked: Set<number>; finalBonus?: number;
  };
  xinW?: {range:number; width:number; inner?:number; halfAngle?:number; speed?:number; windup?:number}[];
  _strike?: { until:number; skill:import('../combat/melee.ts').Strike };
  _xinQ?: { left:number; until:number; bonus:number; knockup:number };
  _determination?:number;
  _xinW?: { slices:number; delay:number; x:number; y:number; dx:number; dy:number; at:number; end:number; stage:number;
    slash:number; thrust:number; minion:number; slow:number; mark:number;
    swept?:boolean; reach?:number; hits:Set<number>; farthest?:number };
  _xinDuel?: { id:number; until:number };
  _xinR?: { at:number; range:number; base:number; percent:number; shield:number; until:number; fired:boolean };
  _beam?: { from: { x: number; y: number }; to: { x: number; y: number }; at: number; damage: number; radius: number };
  _landing?: { at: number; x: number; y: number; damage: number; radius: number; duration: number };
  tahmDevouredBy?: number;
  _swallowed?: { source: number; until: number; damage: number; shield: number; shieldDuration: number };
  yuumiPReady?: boolean;
  /** Fiora 破绽加速到期时刻（客户端 `l.fioraSpeedUntil>e.time`，`l` 是**单位本身**、不是 `classic`） */
  fioraSpeedUntil?: number;
  /** 内部：Tahm 叠层下一次 `-1` 的时刻（`_` 前缀 ⇒ `wireUnit` 剥掉，不上 wire） */
  _tahmTasteDecayAt?: number;
  /** 内部：Tahm 叠层每次衰减的间隔秒数（`PerStackDecayTimer`，应用叠层时快照下来） */
  _tahmTasteDecayStep?: number;
  /** 内部：Yuumi 被动下次就绪时刻（`_` 前缀 ⇒ 不上 wire） */
  _yuumiPReadyAt?: number;
}

/** 弹道类型已随实现搬到 `systems/projectiles.ts`，此处只保留类型引用。 */

/**
 * 地面区域（`zones`）的内部记录。
 *
 * ⚠ 这个类型的每一个 wire 键都是**有读点**的，不是照抄一份 schema 摆着看：
 *   - `kind`：客户端按它分支画法（`bundle@4429072` 起，10 种已实现的 kind 都有专属分支）；
 *   - `x/y/r`：圈形区域的位置与半径（**地图单位**，口径见 `ZONE_BY_SLOT` 的注释）；
 *   - `duration` / `age`：`age < duration` 是**有效性判据**，规则层与客户端都在用
 *     （`age` 由本模拟每帧推进；源站 `zones` schema 里 `age` 是 100% 键）；
 *   - `classicRealmId`：死域用（客户端**读**它，我们目前发的恒 `0` —— 死域的「域 id」是记在
 *     **单位**身上的 `classicRealmId`，见 `SimUnit.classicRealmId`）；
 *   - `source`：`{$unit}` 指向施法者。
 * R33 新增（都绑定在具体 kind 上，不是恒发键）：
 *   - `start` / `until`：**绝对游戏时刻**（秒），只给 `mfRain`。客户端
 *     `bundle@4470870` 的判据是 `if(l.kind!=="mfRain"||a<l.start||a>=l.until)continue;`，
 *     其中 `a=e.time`（同段 `Su.update(e){let t=this.vfx,a=e.time;...}`，@4470635）
 *     ⇒ 两个字段与 `game.time` 同一时钟，不是相对 `age` 的偏移。
 *   - `explodeAt`：只给 `jhinTrap`，客户端 `Nf()`（`bundle@4424015`）与 @4425228
 *     （`n.explodeAt>0?"detonate":...`）判「已炸」并改播 `detonate`。我们只做
 *     「已放置、未炸」⇒ 恒 0。
 * `_realm` / `_state` 是**内部**字段（`_` 前缀 ⇒ `wireZone()` 会剥掉），只为回收时用。
 */
/** 区域类型已随生命周期搬到 `systems/zones.ts`，此处只保留类型引用。 */



export interface PlayerSlot {
  summoners?: string[];
  peerId: number;
  name: string;
  hero: string;
  team: Team;
  bot: boolean;
  level: number;
  unitId: number;
  gold: number;
  items: string[];
  /** 客户端 `local.itemStacks`：叠瓶数，目前只有 2003（生命药水）用得上；缺项即 1 */
  itemStacks: Record<string, number>;
  /** 可撤销交易栈；客户端只读它的 `.length`（`_recon2/reports/shop.md` §4） */
  shopHistory: ShopRecord[];
  kills: number;
  deaths: number;
  assists: number;
  /**
   * R5：当前**连杀数** —— 击杀 +1、**死亡归零**。它同时是 `unit.killStreak` 与
   * killEvent 的 `streak` 的唯一来源（真服实测：`killStreak` = 该击杀者最后一个 killEvent 的 `streak`）。
   * ⚠ 与 `kills`（累计击杀，只增不减）是**两个**计数器，早先 `killEvents.push` 把 `streak`
   *   误写成 `kills`，导致三杀/五杀播报按累计数乱播（真服阈值是 `>=3`，见 `kill()`）。
   */
  killStreak: number;
  /** R5：最后一次击杀的**绝对** `game.time`（秒）。从未击杀过 ⇒ `0`（推断值，无零杀实测样本） */
  lastKillAt: number;
}

/**
 * 一笔可撤销的商店交易。
 *
 * 元素形状**在客户端不可观测**（`shopHistory` 只被读 `.length`，见 shop.md §4），
 * 所以这里存的是**交易前的整份状态快照**：撤销即精确回滚，
 * 买合成品时被吃掉的组件也能一并还原（shop.md §6 推断 ①②）。
 */
export interface ShopRecord {
  kind: 'buy' | 'sell';
  /** 该笔交易涉及的物品 id（仅供人看，回滚不依赖它） */
  id: string;
  goldBefore: number;
  itemsBefore: string[];
  itemStacksBefore: Record<string, number>;
}

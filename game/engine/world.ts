import {bookImpact} from './kits/yuumi-missile.ts'
import {earnFriendship,riderHit,lockAttachment} from './kits/friendship.ts'
import {headbutt,nearbyDeath} from './kits/alistar.ts'
import {launchTrauma,resistControl} from './kits/mundo.ts'
import {busterShot,killExplosion} from './kits/attacks.ts'
import {extendFinalHour} from './kits/stealth.ts'
import {tickStance} from './kits/stance.ts'
import {clearNextHit} from './kits/attacks.ts'
import {markFlux,overload} from './kits/mages.ts'
import {stat} from './kits/context.ts'
import {tickGround,tickPoison} from './kits/fields.ts'
import {resolveThrust} from './kits/yasuo.ts'
import { tickSpear,challenge } from './kits/xinzhao.ts';
import { practice,reward,type Economy } from './economy.ts';
import { kit } from './kits/index.ts';
import { empoweredHit } from './kits/fighters.ts';
import { tickExecute, stackCourage } from './kits/garen.ts';
import { stopMeditation } from './kits/yi.ts';
import { arrow } from './kits/archer.ts';
import { openField, tickField } from './kits/lux.ts';
import { applyControl } from './systems/control.ts';
import { matchRandom } from './random.ts';
/**
 * 权威对战世界 —— 服务端唯一真值
 *
 * 设计要点（全部有实测依据）：
 * - 客户端是薄客户端：只渲染 + 朝 `x/y` 插值 + 上报意图。所有结算在此处。
 * - 每帧广播**全量** `state`（不做补丁），客户端 `case "state"` 直接整体应用。
 * - 逻辑单位 = native 单位 × 0.211；移速/射程都以逻辑单位/秒、逻辑单位计。
 * - `local.unitId` 必须命中 `units` 里的 id，否则客户端会操作错单位（`Ef` 的兜底是 units[0]）。
 */
import { IdPool } from './id-pool.ts';
import { loadLayout, TOWER_RANGE, TOWER_PERIOD, TOWER_DAMAGE, type Layout } from './layout.ts';
import { loadNavigation, clampTargetToWalkable, type Navigation } from './navgrid.ts';
import {
  beginForcedMove,
  beginSelfDash,
  landingPoint,
  nextWaypoint as nextMovementWaypoint,
  standableAt,
  stepMovement as stepUnitMovement,
  tickForcedMove as tickUnitForcedMove,
  tickSelfDash,
  type MovementWorld,
  type SimDashPlan,
  type WalkWorld,
} from './systems/movement.ts';
import {
  fireBasicProjectile,
  spawnSpellProjectile as spawnSpellProjectileFromSystem,
  tickProjectiles as tickProjectilesFromSystem,
  wireProjectile as wireProjectileFromSystem,
  type ProjectileContext,
  type SimProjectile,
} from './systems/projectiles.ts';
import {
  type DamageInstance,
  type AttackImpact,
  flushDamage as flushDamageFromSystem,
  isInvulnerable as isInvulnerableInSystem,
} from './systems/combat.ts';
import {
  resolvePendingAttacks as resolvePendingAttacksFromSystem,
  tryAttack as tryAttackFromSystem,
  type PendingAttack,
  endAttackAnimation,
} from './systems/attacks.ts';
import {
  cannotAttack,
  tickControlTimers,
  tickShield,
} from './systems/status.ts';
import {
  abilityHandler,
  singedRemoveR,
  yuumiDetach,
  type AbilityHost,
} from './systems/abilities.ts';
import { tickMonster } from './systems/monster-skills.ts';
import { tickRegeneration, triggerDoranDrain } from './systems/regen.ts';
import { tickSkillPhase } from './systems/skill-phases.ts';
import { pushShieldPart } from './systems/persistent.ts';
import {
  markHitPersistent as markHitPersistentFromSystem,
  markSkillHitPersistent as markSkillHitPersistentFromSystem,
  tickPassiveStates as tickPassiveStatesFromSystem,
} from './systems/passives.ts';
import {
  reapZones as reapZonesFromSystem,
  spawnZone as spawnZoneFromSystem,
  type SimZone,
} from './systems/zones.ts';
import { type ZoneCastHost } from './systems/zone-cast.ts';
import { baseHeroUnit as baseHeroUnitFromSystem } from './systems/hero-template.ts';
import {
  tickWaves as tickWavesFromSystem,
  spawnMinion as spawnMinionFromSystem,
  FIRST_WAVE_AT,
  CONT_FIRST_WAVE_AT,
  type MinionKind,
} from './systems/waves.ts';

export { contMinionDamage } from './systems/waves.ts';
export { cooldownKeyFor } from './systems/item-active.ts';
import {
  BOT,
  botDecide as botDecideFromSystem,
  autoLevelBotSkills as autoLevelBotSkillsFromSystem,
  type BotHost,
} from './systems/bots.ts';
import {
  snapshotShared as snapshotSharedFromSystem,
  localFor as localForFromSystem,
  snapshot as snapshotFromSystem,
  type WireHost,
  type SnapshotState,
} from './systems/wire.ts';
import { castSummoner as castSummonerFromSystem } from './systems/summoners.ts';
import {
  killUnit as killUnitFromSystem,
  tickRespawns as tickRespawnsFromSystem,
  reapDead as reapDeadFromSystem,
  type KillContext,
} from './systems/lifecycle.ts';
import {
  buy as buyFromSystem,
  sell as sellFromSystem,
  undo as undoFromSystem,
  type ShopHost,
} from './systems/shop.ts';
import { castFlow as castFlowFromSystem, type CastHost } from './systems/cast-flow.ts';
import { separateUnits as separateUnitsFromSystem } from './systems/separation.ts';
import {
  chooseAugment as chooseAugmentFromSystem,
  augmentChoiceError as augmentChoiceErrorFromSystem,
  rerollAugment as rerollAugmentFromSystem,
  tickAugments as tickAugmentsFromSystem,
  type AugmentHost,
} from './systems/augment-flow.ts';
import { runTickPhases as runTickPhasesFromSystem, type TickHost } from './systems/tick-pipeline.ts';
import { tickRelics as tickRelicsFromSystem, type RelicHost } from './systems/relics.ts';
import {
  cannonEnter as cannonEnterFromSystem,
  cannonCancel as cannonCancelFromSystem,
  cannonLaunch as cannonLaunchFromSystem,
  tickCannon as tickCannonFromSystem,
  type CannonHost,
} from './systems/cannon.ts';
import {
  ammoSpec as ammoSpecFromSystem,
  consumeAmmo as consumeAmmoFromSystem,
  tickHeroAmmo as tickHeroAmmoFromSystem,
  tickCooldowns,
} from './systems/ammo.ts';
import {wither} from './kits/attacks.ts';
import {spiritCanCast,deathDefied,expireSpirit,wallOfPain,tickPain} from './kits/karthus.ts'
import {addEvil} from './kits/evil.ts'
import {essence,spiritBolts,foxImpact} from './kits/ahri.ts'
import {chargeHaste} from './kits/xinzhao.ts';
import {skillAmount} from './systems/skill-damage.ts';
import { attackPeriod } from './attack-period.ts';
import { spellSpec, nativeToMap } from './spells.ts';
import { INPUT_BUFFER } from '../shared/attack-range.ts';
import {alphaDirection} from '../shared/skill-motion.ts'
import {
  addAttackHitEffect as addAttackHitEffectFromSystem,
  addEffect as addEffectFromSystem,
  mastery as masteryFromSystem,
  pushCombatEvent as pushCombatEventFromSystem,
  pushHitEvent as pushHitEventFromSystem,
  pushSignal as pushSignalFromSystem,
  reapEffects as reapEffectsFromSystem,
  reapFloaters as reapFloatersFromSystem,
  reapSignals as reapSignalsFromSystem,
  type PresentationHost,
  type SignalSpec,
} from './systems/presentation.ts';
import {
  applyCastAnimation as applyCastAnimationFromSystem,
  tickAnimationPhases as tickAnimationPhasesFromSystem,
  type AnimationHost,
  type AnimPhase,
} from './systems/animation.ts';
import {
  useItem as useItemFromSystem,
  type ItemActiveHost,
} from './systems/item-active.ts';
import {
  HERO_START_LEVEL,
  playerCount as playerCountFromSystem,
  setLevelOf as setLevelOfFromSystem,
  slotOfUnit as slotOfUnitFromSystem,
  syncItemStats as syncItemStatsFromSystem,
  syncSkillPoints as syncSkillPointsFromSystem,
  upgrade as upgradeFromSystem,
  type ProgressionHost,
} from './systems/progression.ts';
import {
  addPlayer as spawnPlayer,
  removePlayer as removePlayerFromSystem,
  spawnBuildings as spawnBuildingsFromSystem,
  type SpawnHost,
} from './systems/spawn.ts';
import {
  clampSeparatedWalls as clampSeparatedWallsFromSystem,
  distFrozen as distFrozenFromSystem,
  freezePositions as freezePositionsFromSystem,
  posFrozen as posFrozenFromSystem,
  type SpatialHost,
} from './systems/spatial.ts';
import {
  attackMoveTarget,
  tickHeroCommon as tickHeroCommonFromSystem,
  tickBot as tickBotFromSystem,
  tickMinion as tickMinionFromSystem,
  tickTower as tickTowerFromSystem,
  targetable as targetableFromSystem,
  nearestEnemyOf as nearestEnemyOfFromSystem,
  type UnitTickConstants,
  type UnitTickHost,
} from './systems/unit-tick.ts';
import {
  impact as impactFromSystem,
  onLinearHit as onLinearHitFromSystem,
  onHomingHit as onHomingHitFromSystem,
  type CombatGlueHost,
} from './systems/combat-glue.ts';
import {
  resolveWallCollision,
} from './rules/index.ts';
import { rulesUnit } from './rules-view.ts';
import type { GameSnapshot, LocalState, Team } from '../shared/network.ts';
import { SERVER_TICK_MS } from '../shared/network.ts';
import type {
  DamageType,
  PlayerSlot,
  SimCannonFlight,
  SimCannonLanding,
  SimEffect,
  SimFloater,
  SimSignal,
  SimUnit,
} from './world-types.ts';

export type {
  DamageType,
  PlayerSlot,
  ShopRecord,
  SimCannonFlight,
  SimCannonLanding,
  SimEffect,
  SimFloater,
  SimSignal,
  SimUnit,
} from './world-types.ts';
import type { CastEffect, CastForcedMove, CastHit, CastMovement, CastProjectile } from './cast-api.ts';


/**
 * **自定义房间**的入场等级。
 *
 * 原站实测（R25）：5 个独立会话（Ashe / Garen / Jinx / Fiora 各一次抓帧 + 一次「一个 bot
 * 都不加」的探针）在 `entryMode: custom` 入场后的**首帧**全部是
 * `level 18 / spellRanks [1,1,1,1] / skillPoints 15`，且 `entryMatchedBotLevel` 恒为 18；
 * 不加 bot 时也是 18 ⇒ 这是自定义房本身的固定起点，不是「跟房间里已有的 bot 对齐」。
 * （`test/skills.check.ts` 里早先记录过的实机样本 unit 15090「18 级 / skillPoints 15」与此一致。）
 *
 * `HERO_START_LEVEL`（3）仍是**数值基准等级**：`data/heroes.json` 的 base 值就是 3 级值，
 * `syncSkillPoints()` 的 `level − 3 − 已花` 也依赖它 —— 两者不要合并成一个常量。
 */
export const CUSTOM_ROOM_START_LEVEL = 18;
/**
 * 可撤销交易栈的深度上限 —— **推断 ⑤，本实现自选，包里无证据**（bundle 里
 * `shopHistory` 只被读 `.length`，没有任何长度约束）。见 `recordShop()`。
 */
/**
 * 塔在射程内没有任何己方小兵时的伤害倍率。
 * 来源：客户端帮助弹窗原文「防御塔优先攻击小兵；没有兵线时伤害更高」。
 * 原版具体倍数未实测，暂用 LoL 端游「无兵线时塔伤上调」的量级。
 */
const TOWER_DAMAGE_NO_MINIONS = 1.4;
/**
 * `events` 的上限。官方客户端自己维护同名列表时用的就是 6
 * （`event(e){ this.events.push(...); this.events.length>6 && this.events.shift() }`），
 * 而 wire 上的 `events` 是**整体替换**进客户端状态的 ⇒ 服务端一旦不裁，客户端那份就无界。
 */
const EVENT_MAX = 6;
/**
 * 小兵仇恨半径 = 自身射程 + 这个余量（上限 MINION_AGGRO_RANGE）。
 * 早期用固定 120，比远程兵射程（58）大一倍多，会让远程兵一路追进敌方阵型深处；
 * 结果是两侧的推进距离随阵型误差正反馈放大，兵线会稳定倒向一方。
 */
const MINION_AGGRO_MARGIN = 14;
const MINION_AGGRO_RANGE = 120;

// ─────────────────────────────────────────────── 信号（小地图 ping / 成就徽章）

/** 地图 ping 信号的保留时长。沿用移植早期既有值（`until: w.time + 4`），本轮只改字段名 */
export const PING_SIGNAL_SECONDS = 4;

// ─────────────────────────────────────────────── 炮台

import { rulesGameOf } from './rules-game.ts';

/*
 * Fiora 的普攻有 `attack` / `attack2` 两个片段（时长都是 1.967s），原站服务端二选一，
 * 但选择规则**没有逆出来**：68 次普攻里相邻同名 31 次、换名 30 次，与 50/50 随机一致。
 * 按「没证据不编」的原则，我方一律发 `attack`，差异记在 GAP-INDEX。
 */

export class GameWorld {
  readonly roomId: string;
  /**
   * `true` = 连续/公共房（`room.custom === false`，快速匹配落的那种）：另一套小兵数值与波次节奏。
   * 默认 `false`（自定义房口径），见文件头 `CONT_*` 常量块。
   */
  readonly continuous: boolean;
  layout: Layout;
  /** 导航栅格（游戏自己的 navigation.bin）；`grid === false` 时退回合成边界 */
  nav: Navigation;
  ids = new IdPool(1);

  time = 0;
  seq = 0;
  wave = 0;
  /**
   * 下一波兵的**序号**，不是时间戳。
   * 实测真机首帧是 `wave: 0, nextWave: 1` —— time=0 时显然不可能是时间戳。
   * 客户端直接把它当「第几波」展示。
   */
  nextWave = 1;
  /** 下一波的**时间点**（内部用，不上 wire） */
  nextWaveAt = FIRST_WAVE_AT;
  winner: GameSnapshot['winner'] = null;
  score: [number, number] = [0, 0];
  announce = '欢迎来到嚎哭深渊';
  announceUntil = 5;
  endedAt: number | null = null;

  units: SimUnit[] = [];
  /** tick 开头的全场坐标快照，见 freezePositions() */
  private snapPos = new Map<number, { x: number; y: number }>();
  /** 本帧待结算的伤害，见 applyDamage() / flushDamage() */
  /** 每个单位待播的多相位施法动画（绝对时刻 `at`），见 `systems/animation.ts` */
  private phaseQueue = new Map<number, AnimPhase[]>();
  private pending: DamageInstance[] = [];
  /**
   * R27：普攻**起手延迟**队列，见 `attack-windup.ts`。
   *
   * 原站 `attackStart` 之后要等一个按英雄固定的起手（近战 0.133–0.5 s，远程是弹道出膛），
   * 伤害/出膛都在那一刻才发生。此前 `tryAttack()` 在 `attackStart` 同一 tick 就结算，
   * 表现是「手还没抬起来人已经掉血 / 弹道已经飞出去」。
   */
  private pendingAttacks: PendingAttack[] = [];
  projectiles: SimProjectile[] = [];
  combatEvents: unknown[] = [];
  /**
   * `combatEvents` 的**单调 id 游标**（R7 召唤师技能落地时首次写入这张表）。
   *
   * 客户端两处都依赖它：**去重**
   * （`for(let l of e.combatEvents||[]){ if(l.id<=this.combatId)continue; this.combatId=l.id }` @4501118）
   * 与**游标初始化**（`Math.max(0,...e.combatEvents.map(t=>t.id))` @4145402）。
   * ⇒ `id` 缺失或回退，整套 combatEvent 的特效与音效都**不会放**（静默失效，不是降级）。
   */
  private combatId = 0;
  /**
   * 地面区域（R23-B 接线①）。
   *
   * ⚠ 修复前这里的类型是 `unknown[]` 且**全仓没有一处往它写** —— 加上从没接线进
   *   `rulesGameOf()`、以及规则函数的唯一调用者 `walkStep` 在生产路径 0 调用点，
   *   构成「三层同时死」：任何一层单测都能在另两层还是死的状态下变绿。
   */
  zones: SimZone[] = [];
  killEvents: unknown[] = [];
  /**
   * R5：首杀**一次性**标志。原来的判据是 `this.killEvents.length === 0`，但 `killEvents`
   * 是**滚动窗口**（`:1487` 截到 32 条）—— 窗口滚满后 `length` 永远 > 0，判据本身没问题，
   * 可一旦将来有人清空这张表，首杀会被重置。改用独立标志，与表长解耦。
   * 注：客户端显示首杀读的是 `game.score`（`@4361654`），**不读** killEvent 这个标志
   * ⇒ 此修复是 **parity 向**。
   */
  private firstBloodTaken = false;
  events: { text: string; time: number }[] = [];
  /** 飘字。**必须每 tick 推进 `age` 并剔除过期项**，否则每帧报文随对局时长线性膨胀 */
  floaters: SimFloater[] = [];
  /** 待广播的原生特效。客户端按 `id` 严格递增去重，见 `addEffect()` */
  effects: SimEffect[] = [];
  /** 待广播的信号（小地图 ping / 成就徽章）。一律经 `pushSignal()` 产生，`id` 由 world 分配 */
  signals: SimSignal[] = [];
  /** 飞行中的炮弹（客户端 `yy()` 校验通过才会渲染） */
  cannonFlights: SimCannonFlight[] = [];
  /** 落地记录 —— 必须在 `at` 之后继续保留一段时间，否则落地特效永久丢失 */
  cannonLandings: SimCannonLanding[] = [];
  /** 炮弹 id 序号。**必须产生 string id**（客户端 `yy()` 硬校验 `typeof id === "string"`） */
  private cannonSerial = 0;
  relics: { x: number; y: number; worldY: number; ready: number }[] = [];

  players = new Map<number, PlayerSlot>();

  private readonly economy: Economy;
  private readonly compactWaves: boolean;
  private readonly rewards: {target:SimUnit; src?:SimUnit; event?:GameSnapshot['killEvents'][number]}[]=[];
  protected readonly random: () => number;
  constructor(roomId: string, layout?: Layout, continuous = false, seed = 1, economy: Economy = practice, compactWaves = continuous) {
    this.economy=economy;
    this.compactWaves=compactWaves;
    this.random = matchRandom(seed);
    this.roomId = roomId;
    this.continuous = continuous;
    this.layout = layout ?? loadLayout();
    this.nav = loadNavigation();
    if (compactWaves) this.nextWaveAt = CONT_FIRST_WAVE_AT;
    spawnBuildingsFromSystem(this.spawnHost());
    this.relics = this.layout.relics.map((r) => ({ ...r, ready: 0 }));
  }

  // ───────────────────────────────────────── 构造


  /** 出生宿主：`units` / `players` 为实时引用，`ids` 与自动加点、技能点、装备同步回到世界层 */
  private spawnHost(): SpawnHost {
    return {
      economy: this.economy,
      layout: this.layout,
      units: this.units,
      players: this.players,
      allocId: () => this.ids.alloc(),
      autoLevelBotSkills: (u) => autoLevelBotSkillsFromSystem(this.botHost(), u),
      syncSkillPoints: (u) => syncSkillPointsFromSystem(u),
      syncItemStats: (slot) => syncItemStatsFromSystem(this.progressionHost(), slot),
    };
  }

  addPlayer(slot: Omit<PlayerSlot, 'unitId' | 'gold' | 'items' | 'itemStacks' | 'shopHistory' | 'kills' | 'deaths' | 'assists' | 'killStreak' | 'lastKillAt' | 'level'>, level = HERO_START_LEVEL): PlayerSlot {
    const player=spawnPlayer(this.spawnHost(),slot,level);
    if(this.economy.rewards){
      const u=this.heroOf(slot.peerId)!;
      u.xp=0;
      u.xpToNext=level<this.economy.rewards.cap?this.economy.rewards.next(level):0;
    }
    return player;
  }


  /** 玩家离场，见 `systems/spawn.ts` 的 `removePlayer` */
  removePlayer(peerId: number): void {
    this.castBuffer.delete(peerId);
    this.attackBuffer.delete(peerId);
    const actor=this.heroOf(peerId);
    if(!actor) return;
    // 常驻房不会随最后一名玩家离开而重建，下一名玩家可能立即请求全量快照。
    const leaving=new Set([actor.id,...this.units.filter(u=>u._clone?.owner===actor.id).map(u=>u.id)]);
    for(const id of leaving) {
      this.phaseQueue.delete(id);
      this.snapPos.delete(id);
    }
    for(const u of this.units) {
      if(u.target && leaving.has(u.target.$unit)) {
        u.target=null;
        u.dest=null;
        u.order='idle';
      }
      if(u.attackWindup && leaving.has(u.attackWindup.targetId)) this.cancelWindup(u,true);
      if(u.snowballMark && leaving.has(u.snowballMark.target.$unit)) delete u.snowballMark;
    }
    for(const z of this.zones) if(leaving.has(z.source.$unit) || z._realm?.some(r=>leaving.has(r.id))) {
      z.age=z.duration;
      delete z._light;
    }
    this.zones=reapZonesFromSystem({zones:this.zones,unit:id=>this.unit(id)},0,{onZoneEnd:()=>{}});
    this.pendingAttacks=this.pendingAttacks.filter(p=>!leaving.has(p.sourceId)&&!leaving.has(p.targetId));
    this.pending=this.pending.filter(p=>!leaving.has(p.target.id)&&(!p.src||!leaving.has(p.src.id)));
    this.projectiles=this.projectiles.filter(p=>!leaving.has(p.sourceId)&&(p.targetId==null||!leaving.has(p.targetId)));
    this.effects=this.effects.filter(e=>!e.follow||!leaving.has(e.follow.$unit));
    this.cannonFlights=this.cannonFlights.filter(c=>!leaving.has(c._unitId));
    this.combatEvents=this.combatEvents.filter(event=>{
      const e=event as {source?:{$unit:number};target?:{$unit:number}};
      return (!e.source||!leaving.has(e.source.$unit))&&(!e.target||!leaving.has(e.target.$unit));
    });
    removePlayerFromSystem(this.spawnHost(), peerId);
    if(leaving.size>1) this.units=this.units.filter(u=>!leaving.has(u.id));
  }

  /** 等级变化，见 `systems/progression.ts` 的 `setLevelOf` */
  setLevel(peerId: number, level: number): void {
    const slot = this.players.get(peerId);
    if (!slot) return;
    setLevelOfFromSystem(this.progressionHost(), slot, level);
  }

  /** 成长宿主：现取一份，`players` 与单位查找都是实时引用（见 `systems/progression.ts`） */
  private progressionHost(): ProgressionHost {
    return {
      unit: (id) => this.unit(id),
      players: this.players,
      autoLevelBotSkills: (u) => autoLevelBotSkillsFromSystem(this.botHost(), u),
    };
  }

  unit(id: number): SimUnit | undefined {
    return this.units.find((u) => u.id === id);
  }

  // ───────────────────────────────────────── 指令入口

  private cancelChannel(u:SimUnit){
    if(u._requiem){
      delete u._requiem
      u.castUntil=this.time
    }
    stopMeditation(u,this.time)
  }

  private cancelWindup(u: SimUnit, force = false): void {
    if (u._lunge && !force) return;
    delete u._lunge;
    const i = this.pendingAttacks.findIndex(p => p.sourceId === u.id);
    if (i >= 0) {
      if(!force && this.pendingAttacks[i]?.committed)return;
      this.pendingAttacks.splice(i, 1);
      u._atkCd = 0;
      if (u.attackWindup) u.attackWindup = null;
    }
    endAttackAnimation(u, this.time);
  }

  moveTo(peerId: number, x: number, y: number): void {
    const u = this.heroOf(peerId);
    if (!u || !u.alive) return;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if(u._alpha){
      const t=this.unit(u._alpha.ids[0]!)
      if(t)u._alpha.exit=alphaDirection(t,{x,y})??u._alpha.exit
      return
    }
    this.cancelChannel(u);
    this.cancelWindup(u);
    this.attackBuffer.delete(peerId);
    delete u._attackPath;
    // 落点在地图边界外 / 不可走处时，夹到这条直线上最近的可走点（R30，见 navgrid 里的说明）。
    // 一个可走点都没有的话保留原目标 —— `resolveStep` 的贴墙滑行仍可能把它带过去。
    const t = clampTargetToWalkable(this.nav, u, { x, y }, (px, py) => this.standable(u, px, py));
    u.dest = t.reachable ? { x: t.x, y: t.y } : { x, y };
    u.target = null;
    u._shortMove = Math.hypot(u.dest.x - u.x, u.dest.y - u.y) <= Math.max(2, u.radius * .5);
    u.order = 'move';
  }

  stop(peerId: number, hold: boolean): void {
    this.castBuffer.delete(peerId);
    this.attackBuffer.delete(peerId);
    const u = this.heroOf(peerId);
    if (!u) return;
    this.cancelChannel(u);
    this.cancelWindup(u);
    delete u._attackPath;
    u.target = null;
    u.dest = null;
    if(u._alpha)u._alpha.resume=false
    u.order = hold ? 'hold' : 'idle';
  }

  attackTarget(peerId: number, targetId: number): void {
    const u = this.heroOf(peerId);
    if (!u || !u.alive) return;
    const t = this.unit(targetId);
    if (!t || !t.alive || t.team === u.team || t.teemoStealth || !this.targetable(t)) return;
    this.cancelChannel(u);
    if (u.target?.$unit !== t.id) this.cancelWindup(u);
    delete u._attackPath;
    u.target = { $unit: targetId };
    u.dest = null;
    u.order = 'attack';
    const remain = Math.max(u._atkCd ?? 0, u.attackWindup ? u.attackWindup.until - this.time : 0);
    if (remain > 0 && remain <= INPUT_BUFFER && !this.players.get(peerId)?.bot) {
      this.attackBuffer.set(peerId, { targetId, expires: this.time + INPUT_BUFFER });
    } else this.attackBuffer.delete(peerId);
  }

  attackMove(peerId: number, x: number, y: number): void {
    const u = this.heroOf(peerId);
    if (!u || !u.alive || !Number.isFinite(x) || !Number.isFinite(y)) return;
    this.attackBuffer.delete(peerId);
    const t = clampTargetToWalkable(this.nav, u, { x, y }, (px, py) => this.standable(u, px, py));
    u.dest = t.reachable ? { x: t.x, y: t.y } : { x, y };
    this.cancelChannel(u);
    u._attackPath = { ...u.dest };
    const target = attackMoveTarget(this.unitTickHost(), u);
    if (!target || target.id !== u.target?.$unit) this.cancelWindup(u);
    u.target = target ? { $unit: target.id } : null;
    u.order = 'attackMove';
  }

  // ───────────────────────────────────────── 商店（买 / 卖 / 撤销）

  /**
   * 购买。返回是否真的改了状态（不抛）。
   *
   * 校验与报价全在 `quoteItem`（客户端 `N1` 的移植）；这里只落地原文给的结果：
   * `items := remaining ++ [新 id]`、扣 `cost`、药水叠数 +1。
   * 装备栏变了就 `syncItemStats()` 一次：物品 `stats` 由此作用到单位数值
   * （映射表与证据见 `src/sim/itemstats.ts`）。
   */
  buy(peerId: number, id: string): boolean {
    const slot = this.players.get(peerId);
    if (!slot) return false;
    return buyFromSystem(this.shopHost(), slot, id);
  }

  sell(peerId: number, index: number): boolean {
    const slot = this.players.get(peerId);
    if (!slot) return false;
    return sellFromSystem(this.shopHost(), slot, index);
  }

  undo(peerId: number): boolean {
    const slot = this.players.get(peerId);
    if (!slot) return false;
    return undoFromSystem(this.shopHost(), slot);
  }


  /** 玩家加点，见 `systems/progression.ts` 的 `upgrade` */
  upgrade(peerId: number, index: number): boolean {
    return upgradeFromSystem(this.progressionHost(), peerId, index);
  }

  /**
   * 施法意图入口（客户端按 QWERDF → `{type:'cast', index:0..5, x, y, targetId}`）。
   *
   * 分工：**校验 / 记账 / 执行** 在 world（这里），**命中判定与伤害数值**在 `cast.ts`（纯函数）。
   * 服务端独占冷却与蓝耗 —— 实测客户端不做本地冷却拦截（连按两次 R 会发两次 cast）。
   *
   * 会话内**不做**的事（都在 README 的缺口清单里，不许用猜测值补）：
   *   - `spellCastTime` 的蓄力延迟：伤害当帧结算，只把 `castUntil` 推后（客户端据此禁用按钮）；
   *   - 打断/沉默/位移类技能的交互。
   *
   * 槽位 4/5（召唤师技能 D/F）：本方法原先在这里写「数值在包与 `heroes.json` 里都查不到，
   * 先不实现」—— **该结论已被推翻**（客户端 `Dn` 表 @3268598 给全了冷却与射程，
   * 见 `SUMMONER_SPELLS`）。治疗量采用线性成长，见 `castSummoner`。
   */
  cast(peerId: number, index: number, x?: number, y?: number, targetId?: number): void {
    const unit = this.heroOf(peerId);
    if (!unit || (!unit.alive&&!spiritCanCast(unit,this.time,index)) || !Number.isInteger(index) || index < 0 || index > 5) return;
    // 目标型技能同时带有 targetId 和鼠标坐标时，以目标当前坐标为准。
    // 鼠标坐标可能来自上一帧，继续使用它会让服务端朝向和命中特效偏离目标。
    const shape = index < 4 ? spellSpec(unit.hero?.$hero ?? '', index)?.shape : undefined;
    // 狂风绝息斩按鼠标位置选择腾空英雄，保留原始坐标到实际出手帧。
    const windAim=unit.hero?.$hero==='Yasuo'&&index===3;
    if (!windAim && typeof targetId === 'number' && (shape === 'unit' || x == null || y == null)) {
      const target = this.unit(targetId);
      if (target?.alive) {
        x = target.x;
        y = target.y;
      }
    }
    if ((unit.fearUntil ?? 0) > this.time && !(unit.hero?.$hero==='Alistar'&&index===3)) return;
    const remaining = unit._alpha&&(index===2||index===3)?0:unit.hero?.$hero==='Yasuo' && index===0 && unit.dash ? 0 : (unit.castUntil ?? 0) - this.time;
    const cooldown = unit.skills?.[index] ?? 0;
    // W、E 出手时才会刷新 Q。按下过早也要先记住方向，等目标复核完再决定能否释放。
    if(index===0&&unit._ryzeCast&&!this.players.get(peerId)?.bot){
      this.castBuffer.set(peerId,{index,x,y,targetId,facing:unit.facing,expires:unit._ryzeCast.at+.14})
      return
    }
    if (index < 4 && cooldown > 0 && cooldown <= INPUT_BUFFER && remaining <= INPUT_BUFFER &&
        !this.players.get(peerId)?.bot && !unit.dash && !cannotAttack(unit, this.time) && !unit.silence &&
        !abilityHandler(unit.hero?.$hero ?? '', index)?.onRecast) {
      this.castBuffer.set(peerId, { index, x, y, targetId, facing: unit.facing, expires: this.time + 0.38 });
      return;
    }
    // 只缓存玩家在前摇结束前按下的最后一个可用技能。重放时仍需通过完整施法校验。
    if (remaining > 0) {
      if (remaining <= INPUT_BUFFER && !this.players.get(peerId)?.bot && !unit.dash && !unit.forcedMove &&
          !unit.stun && !unit.silence && !unit.charm && !unit.airborne && !(unit.skills?.[index]! > 0)) {
        this.castBuffer.set(peerId, { index, x, y, targetId, facing: unit.facing, expires: this.time + 0.34 });
      }
      return;
    }
    this.castBuffer.delete(peerId);
    const serial = unit.animationSerial;
    castFlowFromSystem(this.castHost(), peerId, index, x, y, targetId);
    if (index < 4 && unit.animationSerial !== serial && !(unit.hero?.$hero==='Garen'&&index===1)) this.cancelWindup(unit);
  }

  /** R64：遗物宿主。 */
  private relicHost(): RelicHost {
    return {
      time: this.time,
      units: this.units,
      relics: this.relics,
      allocId: () => this.ids.alloc(),
      pushFloater: (f) => {
        this.floaters.push(f);
      },
    };
  }

  /** R65：炮台宿主。 */
  private cannonHost(): CannonHost {
    return {
      time: this.time,
      nav: this.nav,
      cannonFlights: this.cannonFlights,
      cannonLandings: this.cannonLandings,
      heroOf: (peerId) => this.heroOf(peerId),
      unit: (id) => this.unit(id),
      nextCannonId: () => `c${++this.cannonSerial}`,
    };
  }

  /** R62：强化牌流程宿主。 */
  private augmentHost(): AugmentHost {
    return {
      random: this.random,
      winner: this.winner,
      heroOf: (peerId) => this.heroOf(peerId),
      syncItemStats: (peerId) => {
        const slot = this.players.get(peerId);
        if (slot) syncItemStatsFromSystem(this.progressionHost(), slot);
      },
    };
  }

  /** R60：施法编排宿主。 */
  private castHost(): CastHost {
    return {
      time: this.time,
      units: this.units,
      zones: this.zones,
      heroOf: (peerId) => this.heroOf(peerId),
      abilityHost: () => this.abilityHost(),
      zoneCastHost: () => this.zoneCastHost(),
      castSummoner: (u, slot, x, y) => this.castSummoner(u, slot, x, y),
      ammoSpec: (heroId, slot, rank) => ammoSpecFromSystem(heroId, slot, rank),
      consumeAmmo: (u, slot, ammo) => consumeAmmoFromSystem(u, slot, ammo, this.time),
      applyPlannedHits: (u, hits, state, heroId, slot, hitEffect) =>
        this.applyPlannedHits(u, hits, state, heroId, slot, hitEffect),
      spawnSpellProjectile: (u, p, spellName, effectState, missileEffect, hitEffect) =>
        this.spawnSpellProjectile(u, p, spellName, effectState, missileEffect, hitEffect),
      addEffect: (e, heroId) => {
        this.addEffect(e, heroId);
      },
      pushCombatEvent: (ev) => this.pushCombatEvent(ev),
      startMovement: (u, m, state, heroId, slot, hitEffect) =>
        this.startMovement(u, m, state, heroId, slot, hitEffect),
      startForcedMove: (fm) => this.startForcedMove(fm),
      applyCastAnimation: (u, heroId, slot, state, castTime) =>
        applyCastAnimationFromSystem(this.animationHost(), u, heroId, slot, state, castTime),
    };
  }

  /** 动画宿主：现取一份，`time` 与队列引用都是调用时刻的值（见 `systems/animation.ts`） */
  private animationHost(): AnimationHost {
    return {
      time: this.time,
      phaseQueue: this.phaseQueue,
      unit: (id) => this.unit(id),
    };
  }


  /** R59：商店宿主。 */
  private shopHost(): ShopHost {
    return {
      winner: this.winner,
      unit: (id) => this.unit(id),
      syncItemStats: (slot) => syncItemStatsFromSystem(this.progressionHost(), slot),
    };
  }

  /** R58：死亡记账宿主。 */
  private killContext(): KillContext {
    return {
      unit: id => this.unit(id),
      time: this.time,
      slotOfUnit: (unitId) => slotOfUnitFromSystem(this.progressionHost(), unitId),
      allocId: () => this.ids.alloc(),
      isFirstBlood: () => !this.firstBloodTaken,
      markFirstBlood: () => {
        this.firstBloodTaken = true;
      },
    };
  }

  /** R56：快照/wire 宿主。 */
  private wireHost(): WireHost {
    return {
      players: this.players,
      time: this.time,
      unit: (id) => this.unit(id),
      slotOfUnit: (unitId) => slotOfUnitFromSystem(this.progressionHost(), unitId),
      ammoSpec: (heroId, slot, rank) => ammoSpecFromSystem(heroId, slot, rank),
    };
  }

  private snapshotState(): SnapshotState {
    return {
      time: this.time,
      score: this.score,
      wave: this.wave,
      nextWave: this.nextWave,
      winner: this.winner,
      units: this.units,
      projectiles: this.projectiles,
      combatEvents: this.combatEvents,
      zones: this.zones,
      cannonFlights: this.cannonFlights,
      cannonLandings: this.cannonLandings,
      killEvents: this.killEvents,
      events: this.events,
      relics: this.relics,
      signals: this.signals,
      announce: this.announce,
      announceUntil: this.announceUntil,
      floaters: this.floaters,
      effects: this.effects,
    };
  }

  /** 冰桥开局选牌期间为 true，机器人留在泉水。普通房保持 false。 */
  protected openingDraft = false;

  /** R55：机器人决策宿主。 */
  private botHost(): BotHost {
    return {
      time: this.time,
      units: this.units,
      distFrozen: (a, b) => this.distFrozen(a, b),
      posFrozen: (u) => this.posFrozen(u),
      targetable: (u) => this.targetable(u),
      nearestEnemy: (u, range) => this.nearestEnemy(u, range),
      nextWaypoint: (u) => this.nextWaypoint(u),
      cast: (peerId, slot, x, y, targetId) => this.cast(peerId, slot, x, y, targetId),
      syncSkillPoints: (u) => syncSkillPointsFromSystem(u),
      openingDraft: this.openingDraft,
    };
  }

  /** R52：区域施法宿主的只读视图。 */
  private zoneCastHost(): ZoneCastHost {
    return {
      time: this.time,
      unit: (id) => this.unit(id),
      spawnZone: (kind, caster, at, r, duration, extra) =>
        this.spawnZone(kind, caster, at, r, duration, extra),
      pushCombatEvent: (ev) => this.pushCombatEvent(ev),
    };
  }

  /**
   * R49：`hero:slot` 注册表的能力视图。
   *
   * 只暴露 handler 需要的最小操作；世界状态（`units`/`zones`/`time`）按引用传入，
   * 因此 `reapZones` 之类的重赋值会通过下一次 `abilityHost()` 重新取到当前数组。
   */
  private abilityHost(): AbilityHost {
    return {
      time: this.time,
      units: this.units,
      zones: this.zones,
      unit: (id) => this.unit(id),
      startForcedMove: (m) => this.startForcedMove(m),
      startMovement: (u, m, state, heroId, slot, hitEffect) =>
        this.startMovement(u, m, state, heroId, slot, hitEffect),
      applyDamage: (target, amount, type, src, periodic) => this.applyDamage(target, amount, type, src,false,undefined,0,false,periodic),
      applyPlannedHits: (u, hits, state, heroId, slot, hitEffect) =>
        this.applyPlannedHits(u, hits, state, heroId, slot, hitEffect),
      spawnSpellProjectile: (u, p, spellName, effectState, missileEffect, hitEffect) =>
        this.spawnSpellProjectile(u, p, spellName, effectState, missileEffect, hitEffect),
      addEffect: (e, heroId) => {
        this.addEffect(e, heroId);
      },
      spawnZone: (kind, caster, at, r, duration, extra) =>
        this.spawnZone(kind, caster, at, r, duration, extra),
      removeZone: (id) => {
        const i = this.zones.findIndex((z) => z.id === id);
        if (i >= 0) this.zones.splice(i, 1);
      },
      pushCombatEvent: (ev) => this.pushCombatEvent(ev),
      landing: (u, x, y, range) => landingPoint(this.walkWorld(), u, x, y, range),
      teleport: (u, x, y) => {
        u.x = x;
        u.y = y;
        u.netX = x;
        u.netY = y;
        u.netPositionTime = this.time;
      },
      playAnimation: (u, name, duration) => {
        u.animation = name;
        u.animationSerial = (u.animationSerial ?? 0) + 1;
        u.animUntil = this.time + duration;
      },
      cancelDash: (u) => {
        u.dash = null;
        u._dashPlan = undefined;
      },
      spawnClone: (owner, x, y, duration, factor) => this.spawnClone(owner, x, y, duration, factor),
    };
  }

  /**
   * R37：把一份 `CastHit[]` 落到单位上（伤害 / 治疗 / 控制）。
   *
   * 瞬发命中和位移到达命中共用同一条实现 —— 否则「落地打人」和「飞到人身上打人」
   * 迟早会在某一种控制/治疗上分叉。`hitEffect` 只有延迟命中才传：
   * 瞬发命中的特效由 `cast.ts` 的 `plan.effects` 发，重复发会叠两层。
   */
  private applyPlannedHits(
    src: SimUnit,
    hits: readonly CastHit[],
    state: string,
    heroId: string,
    slot: number,
    hitEffect?: string | null,
  ): void {
    for (const h of hits) {
      const t = this.unit(h.id);
      if (!t || !t.alive || t._swallowed || (t.team!==src.team && !this.targetable(t))) continue;
      if (h.damage && h.damage > 0) {
        if (heroId === 'Yone' && (slot === 1 || slot === 3)) {
          this.applyDamage(t,h.damage/2,'physical',src);
          this.applyDamage(t,h.damage/2,'magic',src);
        } else this.applyDamage(t, skillAmount(t,src,h.damage,h.damageType??'magic',state,heroId), h.damageType ?? 'magic', src,false,undefined,h.drain??0,h.critical);
        pushHitEventFromSystem(this.presentationHost(), src, t, state,h.critical);
        // R33：瞬发命中型（Morde 被动 / Ekko 印记）
        this.skillHit(src,t,heroId,slot);
        if (h.hitEffect || hitEffect) this.addSpellHitEffect(src, t, h.hitEffect ?? hitEffect);
      }
      if (h.heal && h.heal > 0) t.hp = Math.min(t.maxHp, t.hp + h.heal);
      if (h.control) applyControl(this.time,src.id,t,h.control);
    }
  }

  /**
   * R37：开始一次位移。
   *
   * wire 形状照 `types.ts` 的实测注释：`{kind, from, to, trackTarget, start, duration}`。
   * 客户端只对 `yasuoE` / `settR` 有专属分支，其它 kind 作为「位移中」的布尔标记使用；
   * 真正的坐标由服务端每帧写 `x/y`，客户端照常插值。
   */
  private startMovement(
    u: SimUnit,
    m: CastMovement,
    state: string,
    heroId: string,
    slot: number,
    hitEffect: string | null | undefined,
  ): void {
    // R43：几何/落点夹取/dash 字段写入都在 `systems/movement.ts`；这里只负责把命中计划
    // 交给移动层，并在 blink 已经落定位置时立刻结算。
    const plan: SimDashPlan = {
      targetId: m.trackTarget,
      impact: m.impact,
      hits: [...m.hits],
      state,
      heroId,
      slot,
      hitEffect: hitEffect ?? null,
    };
    const res = beginSelfDash(this.walkWorld(), this.time, u, m, plan);
    if (res.blink) this.land(u, plan);
  }

  private readonly landings: { u: SimUnit; plan: SimDashPlan }[] = [];

  private land(u: SimUnit, plan: SimDashPlan): void {
    if (!u.alive) return;
    const { impact, state, heroId, slot, hitEffect } = plan;
    if(heroId==='Alistar'&&slot===1){headbutt(this.abilityHost(),u,plan.targetId??-1);return}
    const hits = plan.hits.filter(h => {
      const t = this.unit(h.id);
      return t?.alive && this.targetable(t);
    });
    if (impact) {
      for (const t of this.units) {
        if (t.team === u.team || !t.alive || !this.targetable(t) || t._swallowed ||
            !['hero','minion','clone'].includes(t.kind) ||
            Math.hypot(t.x - u.x, t.y - u.y) > impact.radius + t.radius) continue;
        hits.push({ id: t.id, damage: impact.damage, damageType: impact.damageType, control: impact.control });
        if (impact.pull) this.startForcedMove({
          targetId: t.id, holderId: u.id, kind: 'knockup', start: this.time, duration: .3,
          from: {x:t.x,y:t.y}, to: {x:u.x,y:u.y}, reason: '落地牵引',
        });
      }
    }
    if(heroId==='Ahri'&&slot===3)spiritBolts(this.abilityHost(),u)
    if(heroId==='Jax'&&slot===0){
      const t=this.unit(plan.targetId??-1)
      if(!t?.alive||t.team===u.team||!this.targetable(t)||Math.hypot(t.x-u.x,t.y-u.y)>u.radius+t.radius+75)return
      if(u._nextHit&&u._nextHit.until>this.time){
        this.applyDamage(t,u._nextHit.damage,'magic',u)
        this.addSpellHitEffect(u,t,'Jax_base_W_tar')
        clearNextHit(u)
      }
      if(!u.dest){
        u.target={$unit:t.id}
        u.order='attack'
      }
    }
    if(heroId==='Malphite'&&slot===3)
      this.pushCombatEvent({phase:'crash',hero:heroId,state,source:{$unit:u.id},x:u.x,y:u.y,radius:impact?.radius})
    if(heroId==='Tristana'&&slot===1)this.addEffect({nativeName:'Tristana_Base_W_land',x:u.x,y:u.y,nativeGround:true},heroId)
    if (heroId === 'XinZhao' && slot === 2) {
      chargeHaste(this.time,u)
      const primary = this.unit(plan.targetId ?? -1);
      if(u.spellRanks?.[3]){
        const candidates=hits.map(hit=>this.unit(hit.id)).filter((t):t is SimUnit=>t?.kind==='hero')
        const marked=primary&&candidates.includes(primary)?primary:candidates.sort((a,b)=>
          Math.hypot(b.x-u.x,b.y-u.y)-Math.hypot(a.x-u.x,a.y-u.y))[0]
        if(marked)challenge(this.abilityHost(),u,marked)
      }
    }
    this.applyPlannedHits(u, hits, state, heroId, slot, hitEffect);
    if(heroId==='Yasuo'&&slot===2&&u._thrust?.spin)resolveThrust(this.abilityHost(),u);
  }

  /**
   * R39：开始一次目标强制位移（击退/拉拽/携带）。
   *
   * wire 形状照 `types.ts` 的实测注释：`{from,to,start,duration,holder}`。
   * `holder` 用 `{$unit:id}`，客户端 `er()` 会解析成单位对象；Sett R 的弧线读
   * `forcedMove.holder.dash`，所以施法者同时带 `dash`。
   * R43：实现见 `systems/movement.ts` 的 `beginForcedMove`。
   */
  private startForcedMove(m: CastForcedMove): void {
    const t = this.unit(m.targetId);
    if (!t || !t.alive) return;
    if(t.dash&&t.hero?.$hero==='Malphite'&&t._dashPlan?.slot===3)return
    if(resistControl(this.time,m.holderId,t))return
    lockAttachment(t)
    beginForcedMove(this.walkWorld(), this.time, t, m);
  }

  /**
   * R39：推进 `forcedMove`。返回 true = 本帧由它接管位置（跳过索敌/走路）。
   * 控制计时仍由调用方在更早处递减。R43：实现见 `systems/movement.ts`。
   */
  private tickForcedMove(u: SimUnit): boolean {
    const moving=tickUnitForcedMove(this.moveWorld(),u)
    if(!moving&&u._pin){
      const pin=u._pin
      delete u._pin
      const src=this.unit(pin.source)
      if(src){
        this.applyDamage(u,pin.damage,'physical',src)
        applyControl(this.time,src.id,u,{kind:'stun',duration:pin.duration})
      }
    }
    return moving;
  }

  /**
   * R37：推进 dash。返回 true = 本帧被位移占用，跳过索敌/走路/普攻。
   *
   * 位置只在服务端算（权威），客户端用 `dash` 锁预测、用 `x/y` 插值。
   * 完成时把到达伤害交给 `applyPlannedHits()`，然后清掉 `dash`（delta 会自动发 `remove`）。
   * R43：插值在 `systems/movement.ts`，命中结算仍留在世界层。
   */
  private tickDash(u: SimUnit): boolean {
    const res = tickSelfDash(this.moveWorld(), u);
    if (res.plan) this.landings.push({ u, plan: res.plan });
    return res.occupied || !!res.plan;
  }

  /* ------------------------------------------------------------------ *
   * R33：持久状态接线（客户端会读、此前从不写的字段）
   *
   * 依据 `tmp-deploy/R33-persistent-data.md`（每个键的客户端读点偏移）与
   * `tmp-deploy/R33-wire-plan.md`（写哪、值从哪来）。三条硬规矩：
   *  1. **一律惰性写**，绝不往 `baseHeroUnit` 模板加默认键（48 个英雄人人背 0 上 wire）；
   *  2. 施法型字段只在 `plan.ok` 之后写；命中型字段挂在**所有**伤害命中结算点
   *     （瞬发 hits / 追踪弹 / 落点 AoE / 近战普攻），漏一个就是「有的技能加层有的不加」；
   *  3. 命中型字段写在**施法者**身上、键用**目标 id**。
   * `wireUnit()` 全量转发自有键、`delta.ts` 按 `JSON.stringify` 整对象比较 ⇒ 无需改上线通道。
   * ------------------------------------------------------------------ */


  /**
   * 任意**伤害命中**触发的持久状态。R51：实现在 `systems/passives.ts`。
   */

  private spawnZone(
    kind: string,
    caster: SimUnit,
    at: { x: number; y: number },
    r: number,
    duration: number,
    extra?: Partial<SimZone>,
  ): SimZone {
    // R45：区域创建在 `systems/zones.ts`，世界层只提供 id 分配器。
    return spawnZoneFromSystem(this.zones, () => this.ids.alloc(), kind, caster, at, r, duration, extra);
  }

  /**
   * 推进 `age` 并摘除过期区域。
   *
   * ⚠ 调用点必须在 `tick()` **开头**（`this.time += step` 之后、任何移动之前），不能和
   * `reapDead` 一起放帧尾：规则层与客户端判有效性都用 `age < duration`，放帧尾会让墙/死域
   * **多活整整一帧**（本帧的移动判定会读到上一帧的 `age`）。
   */
  private reapZones(step: number): void {
    // R45：age 推进、过期摘除、放逐还原在 `systems/zones.ts`；
    // 侦察鹰抵达后再启动落点常驻特效，避免飞行时抢先暴露落点。
    for(const z of this.zones){
      if(z.kind!=='vision'||z.age>=0||z.age+step<0)continue
      this.addEffect({nativeName:'Ashe_Base_E_tar_explode',x:z.x,y:z.y,nativeGround:true},'Ashe')
      this.pushCombatEvent({source:z.source,hero:'Ashe',state:'e',phase:'zoneStart',
        zone:{id:z.id,kind:z.kind,duration:z.duration,x:z.x,y:z.y},x:z.x,y:z.y})
    }
    for(const z of this.zones){
      if(z._ground)tickGround(this.abilityHost(),z,step)
      if(z.kind==='karthusWall')wallOfPain(this.abilityHost(),z)
    }
    for(const z of this.zones) if(z._light) tickField(this.abilityHost(),z,z.age+step>=z.duration);
    this.zones = reapZonesFromSystem({ zones: this.zones, unit: (id) => this.unit(id) }, step, {
      onZoneEnd: (z, caster) => {
        const zoneHero = caster?.hero?.$hero ?? '';
        // R32：客户端的 `zoneEnd` 分支**不读 `zone.kind`**，只按事件里的英雄名三选一：
        // `Lux`→`Lux_Base_E_tar_nova` / `Jinx`→`Jinx_Base_E_Mine_Explosion` / **其余一律**
        // `Ashe_Base_E_tar_explode`（bundle@4503513）。所以给 JarvanIV R / Karthus W /
        // Mordekaiser R 这些区域发 `zoneEnd`，会在墙/死域结束的位置凭空炸一下艾希的 E。
        // 艾希仅在抵达时爆发，视野结束随快照消失。
        if (zoneHero !== 'Lux' && zoneHero !== 'Jinx') return;
        this.pushCombatEvent({
          source: { $unit: z.source.$unit },
          hero: caster?.hero?.$hero ?? '',
          state: z._state ?? '',
          phase: 'zoneEnd',
          zone: { id: z.id, kind: z.kind, duration: z.duration, x: z.x, y: z.y },
          x: z.x,
          y: z.y,
        });
      },
    });
  }

  /**
   * 召唤师技能（D/F 槽位）结算。数值全部来自 `SUMMONER_SPELLS`（出处见该常量）。
   *
   * ⚠ **客户端不做本地结算**：它只按 `skills[4]/[5]` 画冷却、按 `combatEvents` 放特效
   * （`ln()` @2559276 只判存活，键盘路径不查按钮 disabled）⇒ 冷却与位移**必须服务端自守**。
   *
   * 实机佐证：真机快照出现过 `skills: [0,0,0,63.229,0,34.167]`（R 剩 63.2s、**F 剩 34.2s**）
   * ⇒ 原站确实给召唤师技能记冷却，记的就是这个 `skills[]` 字段。
   */
  /** R57：召唤师技能在 `systems/summoners.ts`。 */
  private castSummoner(u: SimUnit, slot: number, x?: number, y?: number): void {
    castSummonerFromSystem(this.abilityHost(), u, slot, x, y);
  }

  /** 表现层宿主：每次现取，`time` 与数组引用都是调用时刻的值（见 `systems/presentation.ts`） */
  private presentationHost(): PresentationHost {
    return {
      time: this.time,
      combatEvents: this.combatEvents,
      effects: this.effects,
      signals: this.signals,
      nextCombatId: () => ++this.combatId,
      allocId: () => this.ids.alloc(),
      heroOf: (peerId) => this.heroOf(peerId),
    };
  }

  /** 写一条 `combatEvents` 元素，`id` / `time` / `classicRealmId` 的口径见 `systems/presentation.ts` */
  private pushCombatEvent(ev: Record<string, unknown>): void {
    pushCombatEventFromSystem(this.presentationHost(), ev);
  }

  /**
   * 法术弹道：追踪弹（`targetId`）or 点到点 AoE（`toX/toY` + `hitRadius`）。
   *
   * `effectState` / `missileEffect` / `hitEffect` 是给客户端挑弹道特效名用的（见 `SimProjectile`
   * 的字段注释）。**故意不复用 `spellName` 充当 `missileEffect`**：`spellName` 在解析不出
   * 特效名时会退成 `spec.spellId`（`GalioQ` 这种**不是特效名**的串），把它当 `missileEffect`
   * 发出去客户端查不到、静默不播 —— 拿不到就发 `null`。
   */
  private spawnSpellProjectile(
    src: SimUnit,
    p: CastProjectile,
    spellName: string,
    effectState: string,
    missileEffect: string | null,
    hitEffect: string | null,
  ): SimProjectile {
    // R44：弹道构造在 `systems/projectiles.ts`，世界层只补 launch 事件。
    const proj = spawnSpellProjectileFromSystem(
      this.projCtx(),
      src,
      p,
      spellName,
      effectState,
      missileEffect,
      hitEffect,
    );
    if (proj.launchAt === undefined) this.emitLaunch(src, proj);
    return proj;
  }

  private emitLaunch(src: SimUnit, proj: SimProjectile): void {
    this.pushCombatEvent({
      source: { $unit: src.id },
      hero: proj.castHero ?? src.hero?.$hero ?? '',
      state: proj.effectState,
      phase: 'launch',
      x: proj.fromX,
      y: proj.fromY,
      from: { x: proj.fromX, y: proj.fromY },
      missile: wireProjectileFromSystem(proj),
    });
  }

  heroOf(peerId: number): SimUnit | undefined {
    const slot = this.players.get(peerId);
    return slot ? this.unit(slot.unitId) : undefined;
  }

  // ───────────────────────────────────────── 信号（小地图 ping / 成就徽章）

  /** 登记一条信号（`id` / `time` / `_until` 由 world 分配），见 `systems/presentation.ts` */
  pushSignal(s: SignalSpec): SimSignal {
    return pushSignalFromSystem(this.presentationHost(), s);
  }


  /** Ctrl + 6 成就徽章亮标，门禁与 CD 缺口说明见 `systems/presentation.ts` 的 `mastery` */
  mastery(peerId: number): boolean {
    return masteryFromSystem(this.presentationHost(), peerId);
  }

  // ───────────────────────────────────────── 主动物品 / 强化 / 进化

  /** 主动物品门禁与冷却写入，见 `systems/item-active.ts` 的 `useItem` */
  useItem(peerId: number, index: number, _x?: number, _y?: number, _targetId?: number): boolean {
    return useItemFromSystem(this.itemActiveHost(), peerId, index);
  }

  /** 主动物品宿主：现取一份，`time` 是调用时刻的值 */
  private itemActiveHost(): ItemActiveHost {
    return {
      time: this.time,
      players: this.players,
      unit: (id) => this.unit(id),
    };
  }

  /**
   * `{type:'augment', id, binding}` —— 选一张强化牌。
   *
   * ⚠ 字段名是 **`id`**；`binding` 允许缺（`JSON.stringify` 会把 `undefined` 整个丢掉，
   * 无绑定牌发出来是 `{"type":"augment","id":"…"}`）。
   *
   * 门禁（顺序即拒绝优先级，**服务器自校验，不许信客户端**）：
   * 1. `id` 是 string 且非空 → 2. `AUGMENTS.has(id)`（客户端是 `Tl(e)`＝`Ou.get(id)`）
   * → 3. `id` 在 `unit.augmentOffers` 里 → 4. `cardRejectReason(unit,id) === ""`
   * （＝客户端的 `Wu(player,id)`：目录里有 ⇒ `unrestrictedAugments ? "" : Dr(...)`；非空 = 拒绝，
   * 并把 `reason + " 请刷新此卡。"` 回给客户端；文案逐字照抄客户端 `choose()`：
   * `banner(t+" 请刷新此卡。")`，t 就是 `Wu(player,id)`）
   * → 5. 若 `needsBinding(id)`：`binding` 必须是**整数**且 ∈ `legalBindingSlots(unit,id)`。
   *
   * ⛔ 第 5 条**非法就整条拒绝**，绝不替客户端挑一个槽（原版是玩家点 UI 选的；
   * 替它选等于伪造一个玩家意图）。
   *
   * 通过后四件事一起做（缺一不可）：`id` 进 `augments[]`、`needsBinding` 时
   * `augmentBindings[id] = binding`（**不需要绑定就不写这个键**）、把 `augmentOffers`
   * **清空**（不是只移掉选中项）、`augmentRerolls = 0`
   * （本轮口径：选完即耗尽，见 `augments.ts` 的 `REROLL_EXHAUSTS`）。
   *
   * ⭐ 「清空」而不是「移掉一项」是**客户端语义**，两个独立路径都指向它：
   *  - local 路径 `choose()`：`!this.isOnline() && n ? (this.dialog.close(), ...)` —— **选一张就关对话框**；
   *  - online 路径 `sync()`：`this.dialog.open && (!a || !s) ? (this.dialog.close(), ...)`，
   *    其中 `a = (player.augmentOffers||[]).join(",")` ⇒ **`augmentOffers` 变空是客户端关闭遮罩的唯一条件**。
   *    而 online 的 `choose()` 选完后只是把 dialog 内全部 button `disabled = true`，**自己不关**。
   * 若只移掉一项，客户端会一直显示剩下的牌、玩家被冻在遮罩里，直到把 `CARDS_PER_DEAL` 张全点完。
   *
   * ⚠ 客户端的 `choose()` **还多一道** `Ns(game)`（= 仍在发牌窗口内）。服务端**不加**这道门：
   * 它会让「走出泉水后再点牌」被拒，而这条只能由玩家用 UI 触发、无独立证据。
   */
  chooseAugment(peerId: number, id: unknown, binding?: unknown): boolean {
    return chooseAugmentFromSystem(this.augmentHost(), peerId, id, binding);
  }

  /**
   * `chooseAugment` 的**判定部分**：可接受返回 `""`，否则返回要回给客户端的文案。
   *
   * 拆出来是为了让 `store.ts` 能把文案回成 `{type:'error'}`（客户端会弹横幅），
   * 而 `chooseAugment` 仍然是一个纯 boolean 门禁 —— 两份判定**共用同一段代码**，不会漂移。
   */
  augmentChoiceError(peerId: number, id: unknown, binding?: unknown): string {
    return augmentChoiceErrorFromSystem(this.augmentHost(), peerId, id, binding);
  }

  /**
   * `{type:'augmentReroll', index}` —— `index` 是 **`augmentOffers` 的数组下标**（不是 id）。
   *
   * 门禁（顺序照抄客户端 `reroll()`）：`0 <= index < offers.length` → `augmentRerolls !== 0`
   * （客户端在 `=== 0` 时把按钮置灰；`-1` 能点）→ `Ns()` 的等价条件（见 `inAugmentWindow`）。
   *
   * 通过后：从 `dealPool(unit)` 里**抽 1 张新牌替换 `offers[index]`**（单卡重抽，位置不变 ——
   * 客户端每张卡各有一个「刷新此卡」按钮），`augmentRerolls = 0`。
   * ⛔ 「重抽后额度怎么递减」**无证据**（只观测到 `-1` 与 `0` 两个值）⇒ 一次即耗尽。
   */
  rerollAugment(peerId: number, index: number): boolean {
    return rerollAugmentFromSystem(this.augmentHost(), peerId, index);
  }

  /**
   * `{type:'evolve', index}` —— `index` ↔ `"qwe"[index]`，UI 只在 `hero.id === "Kaisa"` 出现。
   *
   * 客户端**没有**越界校验（`l.hidden/disabled` 只按资格与状态算），所以服务端必须自己挡 `0..2`。
   *
   * ⛔ **门槛数值无证据** → 本方法**恒返回 `false`**，且**不读任何字段**。
   * 证据：全站只有 1 处读、没有阈值表/字符串/base64/字符码表；真服唯一一条 `classic` 样本
   * 是 Camille 的 `{"initialized":true}`（里面既没有 `evolved` 也没有 `evolutionEligible`）。
   * 因此**连写路径都不写**：进化时长（`evolution.until` 该加多少秒）同样无证据，编一个就等于造假。
   */
  evolve(peerId: number, index: number): boolean {
    const u = this.heroOf(peerId);
    if (!u) return false;
    if (!Number.isInteger(index) || index < 0 || index > 2) return false;
    // ⚠ 客户端读的是 `u.classic.evolutionEligible`（顶层那两键它读不到，所以服务端顶层也不发）。
    //   真服 `classic` 样本里同样没有这两个键 ⇒ 没有「资格为真」的任何证据 ⇒ 恒拒、不读字段。
    //   将来若真拿到门槛证据，**这里和 `baseHeroUnit()` 必须一起改**。
    return false;
  }

  // ───────────────────────────────────────── 炮台

  /**
   * `{type:'cannonEnter', team}` —— 点炮台入口（客户端在地图点击且距入口 > `_s.useRange - 10`
   * 时**先走过去**、到了才发这条）。
   *
   * 入口坐标按客户端 `km()` 原文 `{x: team ? 3010 : 190, y: 100}`；
   * 客户端拿到后会过 `navigation.snap(x,y)`，我方 `navgrid.ts` **没有** `snap` 等价函数
   * → 直接用入口坐标，**不自己编吸附逻辑**（README 记为缺口）。
   *
   * ⛔ 进入炮台后的服务端语义（是否锁移动 / 隐身 / 可否被选中、是否要求存活）**无证据**
   * （客户端 0 处消费回执）→ 不实现，也不加规格没写的门禁。
   */
  cannonEnter(peerId: number, team: number): boolean {
    return cannonEnterFromSystem(this.cannonHost(), peerId, team);
  }

  /**
   * `{type:'cannonCancel'}` —— 取消瞄准。
   *
   * 客户端有**两个不自洽**的门禁：`#cannonCancel` 按钮**无** phase 校验，
   * Escape keydown **要求** `phase === "aim"`。
   * 服务端两侧都接住：只要 `cannonState` 非空就清成 `null`。
   */
  cannonCancel(peerId: number): boolean {
    return cannonCancelFromSystem(this.cannonHost(), peerId);
  }

  /**
   * `{type:'cannonLaunch', x, y}` —— 发射（客户端仅在 `cannonState.phase === 'aim'` 时会发）。
   *
   * 门禁：`cannonState?.phase === 'aim'`，否则**拒绝**（不报错、不改状态）。
   *
   * 射程判定逐字对齐客户端的瞄准指示器（@3121501，`_s.range` 的两个消费点之一）：
   * ```js
   * let o = Math.hypot(a.x - t.x, a.y - t.y) <= n;   // a = 落点，t = source = M.player
   * ```
   * → **从施法者单位当前坐标量**，不是从炮台入口量；超过 `1500` = 非法落点。
   *
   * ⛔ 非法落点**不回静默丢弃**：回一条 `{type:'error', message}`，
   * 客户端在 `cannonState` 非空时会弹横幅（`M.type==="error" && M.game().player.cannonState`）。
   * 文案「落点超出射程」取自客户端自己的提示语（@3173275
   * 「落点超出射程，请选择射程圈内位置」）；**真服发什么文案无证据**。
   *
   * 返回 `null` = 已发射；返回字符串 = 错误文案（由 `store.ts` 回给该连接）。
   */
  cannonLaunch(peerId: number, x: number, y: number): string | null {
    return cannonLaunchFromSystem(this.cannonHost(), peerId, x, y);
  }

  /**
   * 炮弹推进：飞行中把人沿弹道搬过去，到 `until` 落地并清拥有者的 `cannonState`。
   * 落地记录保留到 `at + CANNON_LANDING_LINGER`（**必须 > 1s**，见 `CannonLanding` 的注释）。
   *
   * 为什么要服务端搬人：客户端对 `cannonLandings` 的**两个**消费点都只做表现
   * （bundle @2579239 播落地特效、@2580338 播落地音效），**没有任何位移**；而飞行阶段
   * 镜头跟的是英雄本体（`Lr.update` 的 `cam:{x:l.x,y:l.y}`，@2577038），落地后才改用
   * `destination`。即源站是「英雄本体沿弹道飞过去」，所以我们逐帧插值 + 落地落位。
   */
  private tickCannon(): void {
    const r = tickCannonFromSystem(this.cannonHost());
    this.cannonFlights = r.flights;
    this.cannonLandings = r.landings;
  }

  // ───────────────────────────────────────── 强化牌发牌

  /**
   * 每 tick 维护 `augmentSpawnWindow`，并在**进入泉水的上升沿**给真人玩家发一批牌。
   *
   * **有证据的部分**：
   * - `augmentSpawnWindow` 每 tick = `inAugmentWindow(u)`（= `mg()` 的 `mapConfig` 分支，22/22 吻合）；
   * - 只给**真人**发（实测：真人 `offers` 非空且 `rerolls=-1`，AI 恒 `offers=[]`/`rerolls=0`/`augments=[]`）；
   * - 每批 **3 张**（实测两次发牌都是 3 张）。
   *
   * ⛔ **推测的部分**（无任何证据，bundle 里查不到服务端发牌规则）：
   * - **触发时机**＝「`augmentSpawnWindow` 从 `false`（或单位刚创建）变 `true` 的那一帧」。
   *   好处：开局在泉水必发一次；出泉水再回来会再发一次；同一次停留期间不重复发。
   *   原版真实规则（间隔？轮次？泉水计时器？）无从取证。
   * - `augmentRound` 恒 `0`（不发、不改 —— 客户端 0 处引用，实测恒 0）。
   */

  // ───────────────────────────────────────── 特效

  /** 登记一个原生特效，见 `systems/presentation.ts` 的 `addEffect` */
  addEffect(e: CastEffect, hero?: string): SimEffect {
    return addEffectFromSystem(this.presentationHost(), e, hero);
  }

  private readonly castBuffer = new Map<number, {
    index: number; x?: number; y?: number; targetId?: number; expires: number; facing?: number;
  }>();
  private readonly attackBuffer = new Map<number, { targetId: number; expires: number }>();

  private flushCastBuffer(): void {
    for (const [peerId, input] of this.castBuffer) {
      const u = this.heroOf(peerId);
      if (!u?.alive || u.stun || u.silence || u.charm || u.airborne || u.dash || u.forcedMove ||
          (u.fearUntil ?? 0) > this.time || this.time > input.expires) {
        this.castBuffer.delete(peerId);
      } else if (!u._ryzeCast && (u.castUntil ?? 0) <= this.time && (u.skills?.[input.index] ?? 0) <= 0) {
        let x = input.x, y = input.y;
        const spec = input.index < 4 ? spellSpec(u.hero?.$hero ?? '', input.index) : null;
        // Keep an explicit aim unless the caster actually turned during the buffer.
        const reaim = x == null || y == null || (input.facing != null && u.facing != null && input.facing !== u.facing);
        if (reaim && input.targetId == null && spec && (spec.shape === 'direction' || spec.shape === 'cone')) {
          const rank = Math.max(1, u.spellRanks?.[input.index] ?? 1);
          const listed = spec.castRangeByRank?.[rank - 1];
          const range = typeof listed === 'number' && listed > 0 ? listed : (spec.coneDistance ?? 400);
          const facing = u.facing ?? 0;
          x = u.x + Math.sin(facing) * range;
          y = u.y + Math.cos(facing) * range;
        }
        this.cast(peerId, input.index, x, y, input.targetId);
      }
    }
  }

  private flushAttackBuffer(): void {
    for (const [peerId, input] of this.attackBuffer) {
      const u = this.heroOf(peerId);
      if (!u?.alive || cannotAttack(u, this.time) || u.silence || this.time > input.expires) {
        this.attackBuffer.delete(peerId);
      } else if (!u.attackWindup && (u._atkCd ?? 0) <= 0) {
        this.attackBuffer.delete(peerId);
        this.attackTarget(peerId, input.targetId);
      }
    }
  }

  // ───────────────────────────────────────── tick

  tick(dt: number): void {
    if (this.winner !== null) {
      if (this.endedAt === null) this.endedAt = this.time;
      this.time += dt;
      return;
    }
    // `SERVER_TICK_MS` 是 dt 的**上界**（防事件循环停顿一次推进一大跳），与推送节奏无关。
    const step = Math.min(dt, SERVER_TICK_MS / 1000);
    this.time += step;
    this.flushCastBuffer();
    this.flushAttackBuffer();
    runTickPhasesFromSystem(this.tickHost(), step);
  }

  protected tickDraft() {
    tickAugmentsFromSystem(this.units, this.winner, this.random);
  }

  private tickHost(): TickHost {
    return {
      units: this.units,
      tickAnimationPhases: () => tickAnimationPhasesFromSystem(this.animationHost()),
      reapZones: (step) => this.reapZones(step),
      addPassiveGold: (step) => {
        const {passiveGold, passiveIncome} = this.economy;
        const income = passiveIncome?.(this.time, step, passiveGold) ?? passiveGold * step;
        for (const slot of this.players.values()) slot.gold += income;
      },
      tickWaves: () => this.tickWaves(),
      freezePositions: () => freezePositionsFromSystem(this.spatialHost()),
      tickUnit: (u, step) => this.tickUnit(u, step),
      resolveLandings: () => {
        for (const {u, plan} of this.landings) this.land(u, plan);
        this.landings.length = 0;
      },
      separateUnits: (step) => this.separateUnits(step),
      resolvePendingAttacks: () => this.resolvePendingAttacks(),
      tickProjectiles: (step) => this.tickProjectiles(step),
      flushDamage: () => this.flushDamage(),
      tickRespawns: (step) => tickRespawnsFromSystem({ time: this.time, units: this.units, layout: this.layout }, step),
      tickRelics: () => tickRelicsFromSystem(this.relicHost()),
      tickCannon: () => this.tickCannon(),
      tickAugments: () => this.tickDraft(),
      reapDead: () => {
        this.units = reapDeadFromSystem(this.time, this.units);
      },
      reapEffects: () => {
        this.effects = reapEffectsFromSystem(this.effects, this.time);
      },
      reapSignals: () => {
        this.signals = reapSignalsFromSystem(this.signals, this.time);
      },
      reapFloaters: (step) => {
        this.floaters = reapFloatersFromSystem(this.floaters, step);
      },
      clampEventArrays: () => {
        if (this.events.length > EVENT_MAX) this.events.splice(0, this.events.length - EVENT_MAX);
        if (this.combatEvents.length > 64) this.combatEvents.splice(0, this.combatEvents.length - 64);
        if (this.killEvents.length > 32) this.killEvents.splice(0, this.killEvents.length - 32);
      },
    };
  }

  /** 单单位 tick：先走死亡时也要跑的计时器，再按 kind dispatch。 */
  private tickUnit(u: SimUnit, step: number): void {
    const mark = u.snowballMark;
    if (mark && (!u.alive || mark.until <= this.time || !this.unit(mark.target.$unit)?.alive)) delete u.snowballMark;
    const winding = u.attackWindup && this.unit(u.attackWindup.targetId);
    if (u.attackWindup && (!u.alive || !winding?.alive || winding._swallowed)) this.cancelWindup(u, true);
    else if (cannotAttack(u,this.time) || (winding && (winding.teemoStealth || !this.targetable(winding)))) this.cancelWindup(u);
    if (u._lunge && winding?.alive) this.stepLunge(u, winding, step);
    if (u._clone) {
      if (!u.alive) return;
      const owner = this.unit(u._clone.owner);
      if (!owner?.alive || this.time >= u._clone.until) {
        u.alive = false;
        u.destroyedAt = this.time;
        return;
      }
      tickControlTimers(u, step);
      if(u._pain)tickPain(this.time,u,step)
      if (this.tickForcedMove(u) || u.stun || u.charm || u.airborne || (u.fearUntil ?? 0) > this.time) return;
      if (u._pulse) {
        tickSkillPhase(this.abilityHost(), u);
        return;
      }
      if (u._staff && this.time >= u._staff.until) {
        u.range = (u.range ?? 0) - u._staff.range;
        delete u._staff;
      }
      if (u._atkCd <= 0) {
        const target = this.nearestEnemyOf(u, (u.range ?? 0) + u.radius + 35, t =>
          ['hero','minion','clone'].includes(t.kind) &&
          this.distFrozen(u, t) <= (u.range ?? 0) + u.radius + t.radius);
        if (target) this.tryAttack(u, target);
      }
      return;
    }
    // 攻击间隔每 tick 重算（源站如此）：放在 `!u.alive` 门之前，死亡单位也重置。
    if (u.kind === 'hero') {
      if (u._staff && (!u.alive || this.time >= u._staff.until)) {
        u.range = (u.range ?? 0) - u._staff.range;
        delete u._staff;
      }
      if (!u.alive || (u._haste && u._haste.until <= this.time)) delete u._haste;
      if (u._borrow && this.time >= u._borrow.until) {
        u.skills![3] = Math.max(0, u._borrow.ready - this.time);
        u.sylasStolenHero = null;
        delete u._borrow;
      }
      if (u._rockets && ((u.mp ?? 0) < 20 || !u.alive)) {
        u.range = (u.range ?? 0) - u._rockets.range;
        delete u._rockets;
        u.jinxRockets = false;
      }
      const cripple=(u.yiRUntil??0)>this.time?0:Math.max(wither(u,this.time),u._cripple&&u._cripple.until>this.time?u._cripple.amount:0);
      u.period = attackPeriod(u, (u._haste?.bonus??0)+((u._allyHaste?.until??0)>this.time?u._allyHaste!.bonus:0)) / (1-cripple) / (1 - (u._rockets?.penalty ?? 0));
      tickRegeneration(u, this.time, step);
      if (u._regen) {
        if(u._regen.ratio)u._regen.perSecond=u.maxHp*u._regen.ratio
        if (u.alive) u.hp = Math.min(u.maxHp, u.hp + u._regen.perSecond * Math.max(0, Math.min(step, u._regen.until - this.time + step)));
        if (!u.alive || this.time >= u._regen.until) delete u._regen;
      }
    }
    // 技能冷却/弹药/旋转在死亡时也照走。
    if (u.kind === 'hero') tickCooldowns(u, step);
    if (u._rush && u._rush.until <= this.time) {
      u.skills![3] = Math.max(0,u._rush.ready - this.time);
      delete u._rush;
    }
    if (u.kind === 'hero') tickHeroAmmoFromSystem(u, this.time);
    if (u.kind === 'hero' && typeof u.spin === 'number' && u.spin > 0) {
      u.spin = Math.max(0, u.spin - step);
    }
    // 被动持久字段挂在被挂单位身上，不能只对英雄跑。
    tickPassiveStatesFromSystem(this, u);
    tickShield(this, u);
    if (u._burn || u._blast) tickMonster(this.abilityHost(), u);
    if(u._stance)tickStance(this.abilityHost(),u);
    if(u._nextHit&&this.time>=u._nextHit.until)clearNextHit(u);
    if(u.alive && u._poisons)tickPoison(this.abilityHost(),u);
    if(u.alive && u._execute) tickExecute(this.abilityHost(),u);
    if((u.alive||u.karthusSpiritUntil)&&u.hero) kit(u.hero.$hero)?.tick?.(this.abilityHost(),u,step);
    // 借来的大招也必须推进，无需改写持有者英雄类型。
    if(u._xinR && u.hero?.$hero!=='XinZhao') tickSpear(this.abilityHost(),u);
    if ((u._counter || u._punch || u._challenge || u._healingField || u._detonate || u._swallowed || u._landing || u._beam || u._pulse) && tickSkillPhase(this.abilityHost(), u)) return;
    if(u.karthusSpiritUntil&&this.time+1e-8>=u.karthusSpiritUntil)expireSpirit(this.abilityHost(),u)
    if (!u.alive) return;
    if (u.kind === 'hero') {
      // 机器人英雄与玩家英雄共用同一套「控制计时 → 追击 → 位移」，只多一步自己选目标。
      if(u._rewind||u._lastBreath||u._alpha||(u.hero?.$hero==='MasterYi'&&(u.castUntil??0)>this.time))return;
      if (u._bot) this.tickBot(u, step);
      else this.tickHero(u, step);
    } else if (u.kind === 'minion') this.tickMinion(u, step);
    else if (u.kind === 'tower') this.tickTower(u, step);
  }

  /**
   * 回收尸体。全量广播下，死亡的英雄必须留着（客户端要显示复活倒计时），
   * 但小兵死掉后没有任何后续用途，留着会让 units 无限增长 ——
   * 目标搜索是 O(n)，几百个尸体就会把 tick 拖垮。
   * 保留一小段时间，让客户端来得及播死亡表现。
   */

  private tickWaves(): void {
    const step = tickWavesFromSystem({
      time: this.time,
      continuous: this.compactWaves,
      wave: this.wave,
      nextWave: this.nextWave,
      nextWaveAt: this.nextWaveAt,
      layout: this.layout,
      units: this.units,
      allocId: () => this.ids.alloc(),
    });
    this.wave = step.wave;
    this.nextWave = step.nextWave;
    this.nextWaveAt = step.nextWaveAt;
  }

  /** 从独立模板创建分身，保留模型字段和攻击属性，不继承本体的隐身、技能及装备状态。 */
  private spawnClone(owner: SimUnit, x: number, y: number, duration: number, factor: number): SimUnit {
    const hp = Math.max(1, owner.maxHp * 0.3);
    const clone: SimUnit = {
      ...baseHeroUnitFromSystem(owner.team, x, y, 'MonkeyKing'),
      id: this.ids.alloc(), kind: 'clone', model: 'MonkeyKing', classicClone: true, player: false,
      hero: { $hero: 'MonkeyKing' }, playerName: '分身', netPositionTime: this.time,
      hp, maxHp: hp, armor: owner.armor, mr: owner.mr, level: owner.level,
      facing: owner.facing, damage: (owner.damage ?? 0) * factor, range: owner.range,
      radius: owner.radius, period: owner.period, _atkCd: 0.15,
      order: 'hold', autoAttack: false,
      _clone: { owner: owner.id, until: this.time + duration, factor },
    };
    this.units.push(clone);
    return clone;
  }

  spawnMinion(team: Team, x: number, y: number, waveNo: number, dir: number, kind: MinionKind): void {
    spawnMinionFromSystem(
      { layout: this.layout, units: this.units, allocId: () => this.ids.alloc() },
      team, x, y, waveNo, dir, kind,
    );
  }

  /** 英雄共用流程，见 `systems/unit-tick.ts` 的 `tickHeroCommon` */
  private tickHero(u: SimUnit, dt: number): void {
    tickHeroCommonFromSystem(this.unitTickHost(), u, dt);
  }

  /** 机器人一帧，见 `systems/unit-tick.ts` 的 `tickBot`（决策间隔 `BOT.decideInterval`） */
  private tickBot(u: SimUnit, dt: number): void {
    tickBotFromSystem(this.unitTickHost(), u, dt, BOT.decideInterval);
  }

  /** R43：兵线路径点；实现见 `systems/movement.ts`。 */
  private nextWaypoint(u: SimUnit): { x: number; y: number } | null {
    return nextMovementWaypoint(this.walkWorld(), u);
  }

  private tickMinion(u: SimUnit, dt: number): void {
    tickMinionFromSystem(this.unitTickHost(), u, dt, this.unitTickConstants());
  }

  private tickTower(u: SimUnit, dt: number): void {
    tickTowerFromSystem(this.unitTickHost(), u, dt, this.unitTickConstants());
  }

  /** R39：不可选中窗口。R47：判据在 `systems/status.ts`。 */
  private targetable(t: SimUnit): boolean {
    return targetableFromSystem(this.unitTickHost(), t);
  }

  private nearestEnemy(u: SimUnit, range: number): SimUnit | null {
    return nearestEnemyOfFromSystem(this.unitTickHost(), u, range, () => true);
  }

  /** `nearestEnemy` 的可带过滤版本（R28 的小兵仇恨分层要用） */
  private nearestEnemyOf(u: SimUnit, range: number, pred: (t: SimUnit) => boolean): SimUnit | null {
    return nearestEnemyOfFromSystem(this.unitTickHost(), u, range, pred);
  }

  /** 单位逐帧宿主：现取一份，`units` / `time` 为实时值（见 `systems/unit-tick.ts`） */
  private unitTickHost(): UnitTickHost {
    return {
      units: this.units,
      time: this.time,
      unit: (id) => this.unit(id),
      distFrozen: (a, b) => this.distFrozen(a, b),
      posFrozen: (u) => this.posFrozen(u),
      tickDash: (u) => this.tickDash(u),
      tickForcedMove: (u) => this.tickForcedMove(u),
      stepMovement: (u, dt) => this.stepMovement(u, dt),
      tryAttack: (u, t) => this.tryAttack(u, t),
      fireProjectile: (src, t, dmg, type, name, speed) =>
        this.fireProjectile(src, t, dmg, type as DamageType, name, speed),
      nextWaypoint: (u) => this.nextWaypoint(u),
      abilityHost: () => this.abilityHost(),
      botDecide: (u) => botDecideFromSystem(this.botHost(), u),
    };
  }

  /** 塔与小兵的常量视图，取值与 `world.ts` 顶部的常量完全一致 */
  private unitTickConstants(): UnitTickConstants {
    return {
      towerRange: TOWER_RANGE,
      towerPeriod: TOWER_PERIOD,
      towerDamage: TOWER_DAMAGE,
      towerDamageNoMinions: TOWER_DAMAGE_NO_MINIONS,
      minionAggroRange: MINION_AGGRO_RANGE,
      minionAggroMargin: MINION_AGGRO_MARGIN,
    };
  }

  /**
   * 单位体积分离（R28）。每一帧把**重叠**的移动单位推到相切位置。
   *
   * 为什么必须由服务端做：
   *   - 导航栅格 `aipath.aimesh_ngrid` 里**没有建筑脚印** —— 实测 14 个建筑中心
   *     以及各自环上 36 个采样点，`canWalk` 全部为真（`tmp-deploy/R28-nav-towers.mjs`）；
   *   - 客户端**没有**任何单位间分离/推挤代码（R24 取证）。
   * 两者都不补 ⇒ 英雄可以走进塔里、整波小兵完全重叠，用户看到的正是「建筑/小兵/英雄都没有体积」。
   *
   * 为什么是**独立的帧末一遍**，而不是塞进 `stepMovement`：原地普攻（`order === 'attack'`）
   * 与待机的单位**根本不会走 `stepMovement`**（`!dest` 就早退），小兵交火时正好全是这种状态，
   * 于是「站住的小兵继续重叠」。实测第一版就是这样漏的（同队小兵间隙 -8.91）。
   *
   * 只推**移动者**、不推对方：tick 是按数组序逐个处理的（见 `freezePositions` 的确定性说明），
   * 双向推会让「谁先被处理」变成游戏规则。英雄之间互不阻挡（原版 LoL 的观感）。
   * 建筑（`kind` 不是 hero/minion）只当障碍、永远不当主动方，否则会把 `layout.ts` 的实测坐标推歪。
   *
   * 推出去后若落点不可行走，依次退化为「只推 x」「只推 y」，全不行就保持推之前的位置 ——
   * 宁可贴着站，也不要把单位塞进墙里。
   *
   * ⚠ 缺口：源站服务端是否做分离**无证据**（R24 结论）。这里按用户明确要求实现，
   * 参数（允许英雄互穿、建筑用实测 `radius` 全额）沿用原版 LoL 的观感，记在 GAP-INDEX。
   */
  // `protected` 而不是 `private`：`sym.layout.check.ts` 用子类把它置空，用来单独测
  // 「兵线推进/索敌」是否镜像对称 —— 分离是**顺序依赖**的（同一对单位里先处理的那只被推得远），
  // 逐 bit 镜像对称这个性质在加了体积之后本来就不成立。生产代码没有子类。
  protected separateUnits(step: number): void {
    separateUnitsFromSystem(
      { units: this.units, time: this.time, canWalk: (x, y) => this.nav.canWalk(x, y) },
      step,
      (beforePos) => clampSeparatedWallsFromSystem(this.spatialHost(), beforePos),
    );
  }


  /** 空间宿主：`units` / `snapPos` 为实时引用，墙体碰撞走世界的规则视图 */
  private spatialHost(): SpatialHost {
    return {
      units: this.units,
      snapPos: this.snapPos,
      time: this.time,
      canWalk: (x, y) => this.nav.canWalk(x, y),
      wallCollision: (from, to, u) => resolveWallCollision(rulesGameOf(this), rulesUnit(u), from, to),
    };
  }

  /** 快照距离，见 `systems/spatial.ts` 的 `distFrozen` */
  private distFrozen(a: { id: number; x: number; y: number }, b: { id: number; x: number; y: number }): number {
    return distFrozenFromSystem(this.spatialHost(), a, b);
  }

  /** 快照坐标取位置，见 `systems/spatial.ts` 的 `posFrozen` */
  private posFrozen(u: { id: number; x: number; y: number }): { x: number; y: number } {
    return posFrozenFromSystem(this.spatialHost(), u);
  }

  /**
   * R43：移动系统只读世界视图，避免把 `GameWorld` 本身传给纯函数。
   * `walkWorld()` 给只读导航 + 单位的路径（可站立/兵线点），`moveWorld()` 额外带时间与规则视图。
   */
  private walkWorld(): WalkWorld {
    return { nav: this.nav, units: this.units };
  }

  private moveWorld(): MovementWorld {
    return { nav: this.nav, units: this.units, time: this.time, game: rulesGameOf(this) };
  }

  /**
   * R41：该点对 `u` 是否可站立 —— 导航栅格 + 建筑碰撞圆（建筑不在 navgrid 里，
   * 这是「小兵/英雄卡在塔上」的根因：栅格说可走，单位直接撞进建筑）。
   * R43：实现见 `systems/movement.ts`。
   */
  private standable(u: SimUnit, x: number, y: number): boolean {
    return standableAt(this.walkWorld(), u, x, y);
  }

  // 强化挥击期间只贴近一小段，不增加索敌半径，也不触发突进类效果。
  private stepLunge(u: SimUnit, target: SimUnit, dt: number): void {
    const move=u._lunge, swing=u.attackWindup;
    if(!move || !swing || u.root || u.dash || cannotAttack(u,this.time))return;
    const p=this.posFrozen(target);
    const dx=p.x-u.x, dy=p.y-u.y, d=Math.hypot(dx,dy);
    const distance=Math.min(d-u.radius-target.radius-0.1,
      move.remaining*dt/Math.max(dt,swing.until-this.time+dt));
    if(distance<=0)return;
    const x=u.x+dx*distance/d, y=u.y+dy*distance/d;
    if(!this.standable(u,x,y))return;
    u.x=u.netX=x;
    u.y=u.netY=y;
    u.netPositionTime=this.time;
    move.remaining-=distance;
  }

  /** 朝 dest 前进；到达后转 idle。实现见 `systems/movement.ts`。 */
  private stepMovement(u: SimUnit, dt: number): void {
    stepUnitMovement(this.moveWorld(), u, dt);
  }

  /**
   * R48：普攻调度在 `systems/attacks.ts`；世界层只补 `attackStart` 事件。
   * 近战/远程判据、起手延迟、Nasus Q 加成均随实现搬入模块。
   */
  private tryAttack(u: SimUnit, target: SimUnit): void {
    tryAttackFromSystem(this, u, target, this.pendingAttacks, {
      onAttackStart: (src, tgt) => {
        // 普攻**起手**相位：客户端唯一的来源（派发循环里 `phase==="attackStart"` 那一支，
        // 名字取 `mapping[英雄].attack[0]`）⇒ 不发它，普攻就没有起手表现。
        this.pushCombatEvent({
          source: { $unit: src.id },
          hero: src.hero?.$hero ?? '',
          state: 'attack',
          phase: 'attackStart',
          target: { $unit: tgt.id },
          x: src.x,
          y: src.y,
        });
      },
    });
  }

  private fireProjectile(
    src: SimUnit,
    target: SimUnit,
    damage: number,
    type: DamageType,
    spellName: string,
    speed: number,
    effectState = 'attack',
    critical = false,
  ): void {
    // 出膛方向也取快照坐标：否则同一帧内先开火的单位与后开火的单位看到的目标位置不同
    const from = this.posFrozen(src);
    const to = this.posFrozen(target);
    // R44：弹道构造在 `systems/projectiles.ts`，世界层只补 launch 事件。
    const proj = fireBasicProjectile(
      this.projCtx(),
      src,
      target,
      from,
      to,
      damage,
      type,
      spellName,
      speed,
      effectState,
    );
    if (critical) proj.critical = true;
    // 强化状态按发射时刻锁定，飞行中结束不会吃掉这次命中反馈。
    if(src.hero?.$hero==='Ashe'&&src.asheQ){
      proj.missileEffect='Ashe_Base_Q_mis';
      proj.hitEffect='Ashe_Base_Q_tar';
    }else if(src.hero?.$hero==='Teemo'&&src.spellRanks?.[2]){
      proj.missileEffect='Teemo_Base_E_mis';
    }
    if (src._rockets && src.mp != null && src.mp >= 20 && effectState === 'attack') {
      src.mp -= 20;
      proj.damage *= src._rockets.multiplier;
      proj.rocketRadius = src._rockets.radius;
    }
    this.pushCombatEvent({
      source: { $unit: src.id },
      hero: src.hero?.$hero ?? '',
      state: effectState,
      phase: 'launch',
      x: from.x,
      y: from.y,
      from,
      missile: wireProjectileFromSystem(proj),
    });
  }

  /**
   * R27：结算**到期的普攻**（`attackStart` 之后过了起手延迟的那些）。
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
   */
  private resolvePendingAttacks(): void {
    // R48：到期筛选与近战/远程分派在 `systems/attacks.ts`；
    // 近战命中/远程出膛的结算仍留在世界层。
    this.pendingAttacks = resolvePendingAttacksFromSystem(this, this.pendingAttacks, {
      onMeleeHit: (src, target, damage, critical, strike, bonus, siphon, mundo) => {
        if (src._clone && (!this.unit(src._clone.owner)?.alive || src._clone.until <= this.time || src.stun || src.airborne)) return;
        if (this.blockedAttack(src, target)) return;
        if(mundo){
          target._trauma={by:src.id,at:this.time}
          if(target.kind==='minion')damage*=stat(src,2,'MinionMod',1.4)
          this.addSpellHitEffect(src,target,'DrMundo_Base_E_Tar')
        }
        if(bonus){
          if(src.hero?.$hero==='Ekko'){
            this.addSpellHitEffect(src,target,'Ekko_Base_E_Tar')
            const length=Math.hypot(target.x-src.x,target.y-src.y)||1
            const ratio=Math.max(0,1-(src.radius+target.radius)/length)
            const at=this.abilityHost().landing(src,src.x+(target.x-src.x)*ratio,src.y+(target.y-src.y)*ratio,length)
            this.abilityHost().teleport(src,at.x,at.y)
          }
          if(src.hero?.$hero==='Jax'){
            this.addSpellHitEffect(src,target,'Jax_base_W_tar')
            if(!['hero','minion','clone','monster'].includes(target.kind))bonus*=stat(src,1,'StructureMod',.5)
          }
          this.applyDamage(target,bonus,'magic',src)
        }
        if(siphon)src._siphon={target:target.id,at:this.time}
        if (strike || src._xinQ || src.hero?.$hero==='XinZhao')
          damage=empoweredHit(this.abilityHost(),src,target,damage,strike,critical);
        this.basicHit(src, target, damage, 'physical', critical);
      },
      onRangedAttack: (src, target, damage, speed, critical) => {
        this.fireProjectile(src, target, damage, 'physical', 'BasicAttack', speed, 'attack', critical);
      },
    });
  }

  // 近战接触与远程到达共用拦截判定。被挡住的普攻不触发命中被动和伤害音效。
  private blockedAttack(src: SimUnit, target: SimUnit): boolean {
    const dodge = target._counter && (target.jaxEUntil ?? 0) > this.time && src.kind !== 'tower';
    if (dodge && target._counter) target._counter.dodged++;
    const blind=(src._blindUntil??0)>this.time;
    if (!blind && !dodge && this.canDamage(target, src)) return false;
    if (src.kind === 'hero' || target.kind === 'hero') {
      this.pushCombatEvent({
        phase: blind ? 'miss' : dodge ? 'dodge' : 'block', state: 'attack', hero: src.hero?.$hero ?? '',
        source: { $unit: src.id }, target: { $unit: target.id }, x: target.x, y: target.y,
      });
    }
    return true;
  }

  private basicHit(src: SimUnit, target: SimUnit, damage: number, type: DamageType, critical: boolean, shot?: SimProjectile): void {
    // 使用接触前的弹道位置，射手走位后受击方向仍然正确。兵线互打不增加网络负担。
    const impact: AttackImpact | undefined = src.kind === 'hero' || target.kind === 'hero' ? {
      fromX: shot?.x ?? src.x, fromY: shot?.y ?? src.y, ranged: !!shot, health: 0, absorbed: 0,
    } : undefined;
    // 每箭独立结算物理伤害和吸血，命中特效和附带效果只触发一次。
    const arrows=shot?.missileEffect==='Ashe_Base_Q_mis'?5:1
    for(let i=0;i<arrows;i++)this.applyDamage(target, damage/arrows, type, src, true, impact,0,critical);
    pushHitEventFromSystem(this.presentationHost(), src, target, 'attack', critical, impact);
    if(shot?.hitEffect)this.addSpellHitEffect(src,target,shot.hitEffect);
    else addAttackHitEffectFromSystem(this.presentationHost(), src, target);
    markHitPersistentFromSystem(this, src, target, false);
    if(src.yuumiRider||src._bookHit)riderHit(this.abilityHost(),src,target)
    if(src.hero?.$hero==='Jax'||src.hero?.$hero==='Tristana'||['hero','minion','clone'].includes(target.kind)) kit(src.hero?.$hero)?.basic?.(this.abilityHost(),src,target,critical);
  }

  private silverHit(src: SimUnit, target: SimUnit): void {
    if(!src.spellRanks?.[1])return;
    if (!['hero','minion','clone'].includes(target.kind)) return;
    const rank = Math.max(1, src.spellRanks?.[1] ?? 1);
    const data = spellSpec('Vayne',1)?.resource?.DataValues;
    const value = (key:string, fallback:number) => data?.find(d=>d.name===key)?.values?.[rank] ?? fallback;
    const mark = src._silver;
    const stacks = mark && mark.id === target.id && mark.until > this.time ? mark.stacks+1 : 1;
    if (stacks < 3) {
      src._silver = {id:target.id, stacks, until:this.time + value('DebuffDuration',3.5)};
      return;
    }
    delete src._silver;
    const damage = Math.max(value('DamageFloor',40),target.maxHp * value('MaxHealthRatio',.04));
    this.applyPlannedHits(src,[{id:target.id,damage,damageType:'true'}],'w','Vayne',1,'Vayne_Base_W_tar');
  }

  private projCtx(): ProjectileContext {
    return {
      time: this.time,
      projectiles: this.projectiles,
      units: this.units,
      zones: this.zones,
      unit: (id) => this.unit(id),
      targetable: (u) => this.targetable(u),
      allocId: () => this.ids.alloc(),
    };
  }

  /**
   * R44：弹道推进在 `systems/projectiles.ts`；命中结算仍留在世界层，按原顺序同步回调。
   */
  private tickProjectiles(dt: number): void {
    const controlHit = (src: SimUnit, target: SimUnit, p: SimProjectile) => {
      if (!target.alive) return;
      if(p.castHero==='Tristana'&&p.effectState==='r'){
        busterShot(this.abilityHost(),src,target,p)
        return
      }
      if(p.castHero==='Ashe' && p.effectState==='r'){
        arrow(this.abilityHost(),src,target,p);
        return;
      }
      const control = p.onContact?.control;
      if (control) this.applyPlannedHits(src, [{ id: target.id, control }], p.effectState ?? '', src.hero?.$hero ?? '', -1);
      const move = p.onContact?.knockback;
      if (move) {
        const from = { x: target.x, y: target.y };
        const to = { x: from.x + move.to.x - move.from.x, y: from.y + move.to.y - move.from.y };
        if(p.castHero==='Vayne'&&p.effectState==='e'){
          const dx=to.x-from.x,dy=to.y-from.y
          const steps=Math.ceil(Math.hypot(dx,dy)/3)
          for(let i=1;i<=steps;i++){
            if(this.standable(target,from.x+dx*i/steps,from.y+dy*i/steps))continue
            to.x=from.x+dx*(i-1)/steps
            to.y=from.y+dy*(i-1)/steps
            target._pin={source:src.id,damage:p.damage*stat(src,2,'StunDamage',1.5),duration:stat(src,2,'StunDuration',1.5)}
            break
          }
        }
        this.startForcedMove({ ...move, from, to, start: this.time });
      }
    };
    this.projectiles = tickProjectilesFromSystem(this.projCtx(), dt, {
      onLaunch: (src, p) => this.emitLaunch(src, p),
      onLinearHit: (src, target, p) => {
        if (p.effectState === 'mark' && src.alive) {
          src.snowballMark = { target: { $unit: target.id }, until: this.time + 3 };
        }
        const shield = p.onContact?.shield;
        if (shield) {
          pushShieldPart(target, { key: 'luxW', remaining: shield.amount, until: this.time + shield.duration },
            p.returning?shield.amount*2:undefined);
          this.addSpellHitEffect(src, target, p.hitEffect);
          return;
        }
        const splash = p.onContact?.splash;
        if (splash) {
          const scale = Math.min(1, Math.hypot(target.x - p.fromX, target.y - p.fromY) / (1500 * nativeToMap()));
          const base = p.damage + (splash.maxDamage - p.damage) * scale;
          for (const victim of this.units) {
            if (victim.team === src.team || !victim.alive || !this.targetable(victim) ||
                (victim.kind !== 'hero' && victim.kind !== 'minion' && victim.kind !== 'clone') ||
                Math.hypot(victim.x - target.x, victim.y - target.y) > splash.radius + victim.radius) continue;
            const damage = (base + splash.missing * (victim.maxHp - victim.hp)) *
              (victim === target ? 1 : splash.multiplier);
            onLinearHitFromSystem(this.combatGlueHost(), src, victim, { ...p, damage });
          }
          return;
        }
        if(p.castHero==='Ryze'&&p.effectState==='q')p.damage=overload(this.abilityHost(),src,target,p.damage)
        onLinearHitFromSystem(this.combatGlueHost(), src, target, p);
        if(p.castHero==='Yuumi'&&p.effectState==='q')bookImpact(this.abilityHost(),src,target,p);
        controlHit(src, target, p);
      },
      onHomingHit: (src, target, p) => {
        if (p.basic && this.blockedAttack(src, target)) return;
        if(p.onContact?.charge!=null){
          src._charge={target:target.id,at:this.time+stat(src,2,'ActiveDuration',4),stacks:0,damage:p.onContact.charge}
          this.addSpellHitEffect(src,target,p.hitEffect)
          return
        }
        if(p.castHero==='Veigar'&&p.effectState==='r')p.damage*=Math.min(2,1+1.5*(1-target.hp/target.maxHp))
        if(p.onContact?.fluxDuration){
          markFlux(this.abilityHost(),src,target,p.onContact.fluxDuration)
          return
        }
        if(p.onContact?.foxHits)p.damage=foxImpact(src,target,p.onContact.foxHits)
        onHomingHitFromSystem(this.combatGlueHost(), src, target, p);
        if (src.hero?.$hero === 'Vayne' && (p.basic || p.effectState === 'e')) this.silverHit(src,target);
        if (p.rocketRadius) {
          for (const t of this.units) {
            if (t === target || t.team === src.team || !t.alive || !this.targetable(t) ||
                (t.kind !== 'hero' && t.kind !== 'minion' && t.kind !== 'clone') ||
                Math.hypot(t.x - target.x, t.y - target.y) > p.rocketRadius + t.radius) continue;
            this.applyPlannedHits(src, [{ id:t.id, damage:p.damage, damageType:'physical' }], 'q', 'Jinx', 0);
          }
        }
        controlHit(src, target, p);
      },
      onImpact: (src, p) => p.field ? openField(this.abilityHost(),src,p) : impactFromSystem(this.combatGlueHost(), p, src, t => controlHit(src, t, p)),
    });
  }

  /** 弹道落地：半径内敌人各吃一份伤害（顺序按 `units` 数组序，确定性）。`radius=0` 或非 AoE（追踪弹）时**直接 return、什么都不结算**（落点弹道 radius 取 0 不退化为单点命中） */
  /**
   * 法术弹道**命中**表现：每个被打到的单位一条 `effects[]`。
   *
   * 为什么不能指望 `combatEvents` 的 `hit`：客户端那一支只处理
   * `l.phase==="hit" && c.kind==="minion" && c.caster`（小兵打人），
   * 英雄技能的命中在客户端没有任何别的来源。源站就是按「每次命中一条 `effects[]`」发的
   * （Lux R / Ashe R / Jinx W 这些抓包里都是无名条目、由客户端回退到
   * `mapping[hero][state][2]`；我方直接把弹道上带的 `hitEffect` 名字写进去，等价）。
   *
   * 无弹道的瞬发技能不走这里 —— 它们的命中特效由 `cast.ts` 在施法当帧随 `plan.effects` 发。
   */
  private addSpellHitEffect(src: SimUnit, target: SimUnit, hitName: string | null | undefined): void {
    if (!hitName) return;
    this.addEffect({ nativeName: hitName, x: target.x, y: target.y, follow: { $unit: target.id } }, src.hero?.$hero);
  }

  /** 战斗胶水宿主：现取一份，回调都是实时方法（见 `systems/combat-glue.ts`） */
  private combatGlueHost(): CombatGlueHost {
    return {
      units: this.units,
      time: this.time,
      pushCombatEvent: (ev) => this.pushCombatEvent(ev),
      pushHitEvent: (src, t, state, critical) => pushHitEventFromSystem(this.presentationHost(), src, t, state, critical),
      basicHit: (src, t, damage, type, critical, shot) => this.basicHit(src, t, damage, type, critical, shot),
      addSpellHitEffect: (src, t, name) => this.addSpellHitEffect(src, t, name),
      markSkillHitPersistent: (src, t, heroId, slot) => this.skillHit(src,t,heroId,slot),
      targetable: (t) => this.targetable(t),
      posFrozen: (u) => this.posFrozen(u),
      applyDamage: (t, amount, type, src, basic, critical, drain) => this.applyDamage(t, amount, type, src, basic,undefined,drain,critical),
      fireBasic: (src, t, dmg, type, name, speed, state) => this.fireProjectile(src, t, dmg, type, name, speed, state),
    };
  }


  // ───────────────────────────────────────── 结算层

  private skillHit(src:SimUnit,t:SimUnit,heroId:string,slot:number) {
    markSkillHitPersistentFromSystem(this,src,t,heroId,slot);
    kit(heroId)?.hit?.(this.abilityHost(),src,t,slot);
  }

  private canDamage(target: SimUnit, src?: SimUnit): boolean {
    if (!target.alive || target._swallowed || target._rewind || isInvulnerableInSystem(this, target)) return false;
    const guard = target._xinR;
    return !(guard && this.time < guard.until && src && (src.kind === 'hero' || src.kind === 'clone') &&
        Math.hypot(src.x - target.x, src.y - target.y) > guard.shield);
  }

  /**
   * 伤害入账：**只登记不结算**，真正的扣血在帧末 flushDamage() 里一次性完成。
   *
   * 早期这里是即时扣血的，于是同一帧内先遍历到的单位先打死对手、对手当帧就不还手了。
   * tick 按 spawn 顺序遍历（team0 在前），这个偏向会随兵线自我放大 ——
   * 无头实验里正是它让两侧小兵数从 t=52s 起永久分叉（21 vs 18，之后一路拉开到 20 vs 99）。
   */
  applyDamage(target: SimUnit, amount: number, type: DamageType, src?: SimUnit, basic = false, impact?: AttackImpact, drain = 0, critical = false, periodic=false): void {
    if (!Number.isFinite(amount) || amount <= 0 || !this.canDamage(target, src)) return;
    this.pending.push({ target, amount, type, impact, drain, critical, periodic, basic: basic && !src?._clone, src: src?._clone ? this.unit(src._clone.owner) : src });
  }

  /**
   * 帧末统一结算。R46：伤害公式与减伤/护盾/扣血在 `systems/combat.ts`，
   * 击杀记账仍由世界层的 `kill()` 承担。
   */
  private flushDamage(): void {
    flushDamageFromSystem(this.pending, this, {
      onHeroDamage: (victim, attacker) => {
        triggerDoranDrain(attacker, this.time);
        for (const tower of this.units) {
          if (!tower.alive || tower.kind !== 'tower' || tower.team !== victim.team ||
              this.distFrozen(tower, attacker) > TOWER_RANGE ||
              this.distFrozen(tower, victim) > TOWER_RANGE + victim.radius) continue;
          const current = tower._towerFocus ? this.unit(tower._towerFocus) : undefined;
          if (!current?.alive || !this.targetable(current) || this.distFrozen(tower, current) > TOWER_RANGE)
            tower._towerFocus = attacker.id;
        }
      },
      onKill: (target, src) => this.kill(target, src),
    });
    if(this.economy.rewards && this.rewards.length){
      for(const {target,src,event} of this.rewards) reward(this,this.economy.rewards,target,src,event);
      this.rewards.length=0;
    }
  }

  private kill(target: SimUnit, src?: SimUnit): void {
    if(src?.hero?.$hero==='Garen')stackCourage(src,target);
    if(src?.hero?.$hero==='DrMundo')launchTrauma(this.abilityHost(),src,target)
    if(src?.hero?.$hero==='Tristana'){
      killExplosion(this.abilityHost(),src,target)
      if(target.kind==='clone'&&src.skills)src.skills[1]=0
    }
    if(src?.hero?.$hero==='Veigar'&&target._baleful?.by===src.id&&target._baleful.at===this.time)
      addEvil(src,target._siegeDamage!==undefined?3:1)
    if(src?.hero?.$hero==='Ahri'&&['minion','monster'].includes(target.kind))essence(this.abilityHost(),src,false)
    if(target.kind==='hero')for(const [id,time] of target._contributors??[]){
      const actor=this.unit(id)
      if(actor?.hero?.$hero==='Tristana'&&actor.skills&&this.time-time<=10)actor.skills[1]=0
      if(actor?.hero?.$hero==='Vayne')extendFinalHour(actor,this.time,time)
      if(actor?.hero?.$hero==='Veigar'&&this.time-time<=10)addEvil(actor,5)
      if(actor?.hero?.$hero==='Ahri'&&this.time-time<=3)essence(this.abilityHost(),actor,true)
    }
    if(src?._siphon?.at===this.time&&src._siphon.target===target.id&&['minion','hero','tower','clone','monster'].includes(target.kind)){
      src._nasusStacks=(src._nasusStacks??0)+stat(src,0,target.kind==='hero'||target._siegeDamage!==undefined?'BigStacks':'BasicStacks',4)
    }
    if (src?.alive && src.hero?.$hero === 'Karthus' && src.spellRanks?.[2] &&
        (target.kind === 'hero' || target.kind === 'minion')) {
      const rank = src.spellRanks?.[2] ?? 1;
      const mana = spellSpec('Karthus',2)?.resource?.DataValues?.find(d=>d.name==='ManaRestoreOnKill')?.values?.[rank] ?? 10;
      src.mp = Math.min(src.maxMp ?? 0, (src.mp ?? 0) + mana);
    }
    if(src?.yuumiRider)earnFriendship(this.abilityHost(),src,target)
    if(target.yuumiRider){
      const rider=this.unit(target.yuumiRider)
      if(rider)yuumiDetach(this.abilityHost(),rider)
    }
    if (target.hero?.$hero === 'Yuumi') yuumiDetach(this.abilityHost(), target, false);
    if (target.hero?.$hero === 'Singed') singedRemoveR(target);
    if(target.kind==='minion'||target.kind==='hero'||target.kind==='monster')nearbyDeath(this.abilityHost(),target)
    const out = killUnitFromSystem(this.killContext(), target, src);
    if(target.kind==='hero'&&target.hero?.$hero==='Karthus')deathDefied(this.abilityHost(),target)
    if(this.economy.rewards) this.rewards.push({target,src,event:out.killEvent});
    if (out.killEvent) this.killEvents.push(out.killEvent);
    if (out.eventText) this.events.push({ text: out.eventText, time: this.time });
    if (out.winner !== undefined) {
      this.winner = out.winner;
      this.score[this.winner]++;
      if (out.announce) {
        this.announce = out.announce.text;
        this.announceUntil = out.announce.until;
      }
    }
  }


  /**
   * 复活倒计时。⭐ `unit.respawn` 的**线上语义是「剩余秒数」**，不是绝对时刻 ——
   * 客户端三处读点都不减 `time` 直接渲染：`Math.ceil(t.respawn)`（玩家框）、
   * `Math.ceil(n.respawn||0)`（记分板行）、`String(Math.ceil(t.respawn))`（记分板计时格）。
   * 对照 Karthus 分支 `Math.ceil(i.karthusSpiritUntil - q.time)` —— 那里显式减了 `time`，
   * 说明「绝对时刻」这个口径在客户端是**显式写出来的**，`respawn` 不是。
   * 所以这里按剩余秒数递减，由 `tickRespawns` 每 tick 减 `step`。
   */

  /** 玩家数量，见 `systems/progression.ts` 的 `playerCount` */
  playerCount(): number {
    return playerCountFromSystem(this.progressionHost());
  }

  // ───────────────────────────────────────── 序列化

  /**
   * 全量快照中**与 viewer 无关**的那部分（`local` 之外的全部键）。
   *
   * 为什么把 `local` 拆出去：每 tick 每房只该构建一次共享 body，而不是给每个在局玩家
   * 各构建一次（10 人房 = 10 倍）。已核实（本函数即为证据）：`scoreboard` 遍历全部玩家、
   * `roomSummary` 被 `void` 掉，除此之外没有任何一处读 viewer。
   */
  snapshotShared(): Omit<GameSnapshot, 'local'> {
    return snapshotSharedFromSystem(this.wireHost(), this.snapshotState());
  }

  /** per-connection 个性化块（含 `gold`/`items`/`unitId`），同一 tick 对不同玩家内容不同 */
  localFor(viewerPeerId: number): LocalState {
    return localForFromSystem(this.wireHost(), { units: this.units }, viewerPeerId);
  }

  /** 全量快照。viewerPeerId 决定 `local` 块内容（per-connection 个性化） */
  snapshot(viewerPeerId: number, roomSummary: unknown): GameSnapshot {
    void roomSummary;
    return snapshotFromSystem(this.wireHost(), this.snapshotState(), viewerPeerId);
  }

}


import {canStartBreath,lastBreathRange} from '../kits/wind.ts'
import {cannotAttack,movementLocked} from './status.ts'
import {isBestFriend} from '../kits/friendship.ts'
import {surgicalAD} from '../kits/mundo.ts'
import {armorWithGranite,granite} from '../kits/stone.ts'
/**
 * 快照 / wire 投影（R56 从 `GameWorld` 抽离）。
 *
 * 只做「内存状态 → 客户端 schema」的纯投影：单位、特效、信号、炮弹、记分板、
 * per-viewer `local` 块。不推进世界、不结算伤害。
 *
 * `wireUnit` 需要 `slotOfUnit` 与 `ammoSpec` 两个世界查询，因此通过 `WireHost`
 * 注入；其余全部是纯函数。`round3` 也由本模块导出给世界层的地图 ping/特效使用。
 */
import type {
  CannonFlight,
  CannonLanding,
  Effect,
  GameSnapshot,
  LocalState,
  ScoreRow,
  Signal,
  Unit,
} from '../../shared/network.ts';
import type {
  PlayerSlot,
  SimCannonFlight,
  SimCannonLanding,
  SimEffect,
  SimSignal,
  SimUnit,
} from '../world.ts';
import type { SimProjectile } from './projectiles.ts';
import { wireProjectile } from './projectiles.ts';
import type { SimZone } from './zones.ts';
import { wireZone } from './zones.ts';

export function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/**
 * R23-G：有「弹药」机制、且**客户端真的读**的槽位 → 快照键名。逐条有读点，不是通用命名规则：
 *   - `Teemo.3` → `teemoAmmo`：`t.hero.id==="Teemo"&&f===3?String(t.teemoAmmo??3)`（`f` = 槽位号）
 *   - `Jhin.2`  → `jhinTraps`：`t.hero.id==="Jhin"&&f===2?String(t.jhinTraps??2)+"/2"`
 * 两条读点都在技能条 label 的同一个长三元表达式里（同一处渲染函数）。
 *
 * ⚠ **不发「恒发键」**：客户端兜底值 `??3`/`??2` 正好等于这两个槽的**一级**上限，所以
 * 「非该英雄不发这个键」与源站一致（源站 `_unit-keys-union.json` 288 键里有 `asheEAmmo`、
 * 有 `teemoStealth`，但**没有** `teemoAmmo`/`jhinTraps` —— 因为抓到的对局里没有提莫/烬，
 * 印证这类键是**按英雄**发的，不是恒发）。发恒发键会让每个玩家单位都多出两个无意义字段。
 */
const AMMO_WIRE_KEY: Readonly<Record<string, string>> = Object.freeze({
  'Teemo.3': 'teemoAmmo',
  'Jhin.2': 'jhinTraps',
});

export interface WireHost {
  readonly players: Map<number, PlayerSlot>;
  readonly time: number;
  unit(id: number): SimUnit | undefined;
  slotOfUnit(unitId: number): PlayerSlot | undefined;
  ammoSpec(heroId: string, slot: number, rank: number): { max: number; recharge: number } | null;
}

export interface SnapshotState {
  readonly time: number;
  readonly score: [number, number];
  readonly wave: number;
  readonly nextWave: number;
  readonly winner: GameSnapshot['winner'];
  readonly units: readonly SimUnit[];
  readonly projectiles: readonly SimProjectile[];
  readonly combatEvents: readonly unknown[];
  readonly zones: readonly SimZone[];
  readonly cannonFlights: readonly SimCannonFlight[];
  readonly cannonLandings: readonly SimCannonLanding[];
  readonly killEvents: readonly unknown[];
  readonly events: readonly unknown[];
  readonly relics: readonly unknown[];
  readonly signals: readonly SimSignal[];
  readonly announce: string;
  readonly announceUntil: number;
  readonly floaters: readonly unknown[];
  readonly effects: readonly SimEffect[];
}

/** 特效的 wire 投影：剥掉内部字段（`_until`） */
export function wireEffect(e: SimEffect): Effect {
  const { _until, ...rest } = e;
  void _until;
  return rest;
}

/** 信号的 wire 投影：剥掉内部字段（`_until`）。客户端按 shape 消费，`_` 前缀字段一律不发 */
export function wireSignal(s: SimSignal): Signal {
  const { _until, ...rest } = s;
  void _until;
  return rest;
}

/** 炮弹的 wire 投影：剥掉 `_unitId` */
export function wireCannonFlight(f: SimCannonFlight): CannonFlight {
  const { _unitId, _startAt, _fromX, _fromY, ...rest } = f;
  void _unitId; void _startAt; void _fromX; void _fromY;
  return rest;
}

/** 落地记录的 wire 投影：剥掉 `_until` */
export function wireCannonLanding(l: SimCannonLanding): CannonLanding {
  const { _until, ...rest } = l;
  void _until;
  return rest;
}

/**
 * 剥掉内部字段。**故意不发 netX/netY** —— 实测真机 wire 上只有 x/y：
 * 887 包累积的单位键并集（`_recon2/_unit-keys-union.json`，**288** 键）里没有 `netX`/`netY`，
 * `_probe-room.json` 与 `live-capture*.json` 两份实机 state 也都没有；
 * 客户端的 `Ef` 自己把服务端 x/y 搬到 netX/netY。
 * （`netPositionTime` **要发** —— 真服 887 包里 `n=7422`，是真字段。）
 */
export function wireUnit(host: WireHost, u: SimUnit): Unit {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(u)) {
    const v = u[k as keyof SimUnit];
    if (k.startsWith('_')) continue;
    if (k === 'netX' || k === 'netY') continue; // 内部字段，见上方注释
    if (v === undefined) continue;
    out[k] = v;
  }
  // 只投影画面需要的状态，重施、打断或死亡时由快照差分清除。
  if(u.hero?.$hero==='Yuumi'){
    if(u._guide||u._chapter?.steer)out.guiding=true
    if(u._guide)out.yuumiQ={steerable:true}
    const anchor=u.yuumiAttachedTo
    if(anchor!=null){
      out.friendPoints=u._friendship?.get(anchor)??0
      out.bestFriend=isBestFriend(u,{id:anchor,alive:true})
    }
    if(u._chapter)out.yuumiR={dir:Math.atan2(u._chapter.dy,u._chapter.dx),until:u._chapter.end}
  }
  if(u._bookHit&&u._bookHit.until>host.time)out.yuumiQBuffUntil=u._bookHit.until
  if(u._allyHaste&&u._allyHaste.until>host.time)out.yuumiEUntil=u._allyHaste.until
  if(u._sustainAt!=null&&host.time-u._sustainAt<.48)out.sustainAt=u._sustainAt
  if(u._triumph)out.triumph=u._triumph
  if(u.dash&&u._dashPlan?.heroId==='Alistar')out.headbutt=true
  if(u._pulverize&&!u._pulverize.queued)out.pulverize=u._pulverize.at
  if(u.hero?.$hero==='DrMundo'){
    out.damage=(u.damage??0)+surgicalAD(u)
    if(u._canister)out.canister=u._canister
    if(u.alive&&(u._resistReady??0)<=host.time)out.resistReady=true
  }
  if(u.hero?.$hero==='Malphite'){
    out.armor=armorWithGranite(u)
    if(u.alive&&granite(u)>0)out.granite=true
    if(u._stoneSlap)out.slamAt=u._stoneSlap.at
    if((u._clapUntil??0)>host.time)out.clapUntil=u._clapUntil
    if(u.dash&&u._dashPlan?.slot===3)out.stoneRush=true
  }
  if((u._huntUntil??0)>host.time)out.hunting=true
  if(u.hero?.$hero==='Teemo'&&u._haste&&u._haste.until>host.time)out.surpriseEnd=u._haste.until
  if(u._evil)out.evilStacks=u._evil;
  if(u._essence)out.essenceCount=u._essence;
  if(u._essenceAt!=null&&host.time-u._essenceAt<.6)out.essenceAt=u._essenceAt;
  if(u._rush)out.rushCount=u._rush.left;
  if(u._doubleStrike)out.doubleCount=u._doubleStrike.count;
  if((u._windShield??0)>host.time&&u.shield>0)out.windShield=u._windShield;
  if(u.hero?.$hero==='Yasuo'&&u.alive&&!u._lastBreath&&(u.spellRanks?.[3]??0)>0&&
    !u.skills?.[3]&&!u.silence&&(!u.dash||u._dashPlan?.slot===2)&&!movementLocked(u)&&!cannotAttack(u,host.time)&&
    !u.augments?.includes('ARAM_BacktoBasics')&&(u.castUntil??0)<=host.time){
    const ids:number[]=[],range=lastBreathRange(u)
    for(const slot of host.players.values()){
      const other=host.unit(slot.unitId)
      if(other&&canStartBreath(host,u,other,range))ids.push(other.id)
    }
    if(ids.length)out.windTargets=ids
  }
  if(u._lastBreath)out.breath={end:u._lastBreath.at,targets:[...u._lastBreath.ids]};
  if(u.yasuoStacks&&u._stormUntil)out.yasuoStackUntil=u._stormUntil;
  if(u._sweepBuff)out.sweepCount=u._sweepBuff.count;
  if(u._wither&&u._wither.stage>=0)out.witherEnd=u._wither.until;
  if(u._stance&&u.hero?.$hero==='Nasus')out.sandEnd=u._stance.until;
  if(u._xinR)out.crescentRadius=u._xinR.shield;
  if(u._relentless)out.jaxStacks=u._relentless.count;
  if(u._lamp&&u._lamp.count>=(u._stance?1:2))out.jaxLampUntil=u._lamp.until;
  if(u._stance&&u.hero?.$hero==='Jax'){
    out.jaxRUntil=u._stance.until;
    out.jaxAura=u._stance.targets??1;
  }
  if(u._empower&&u._empower.until>host.time)out.empowerEnd=u._empower.until;
  if(u._pulse?.hero==='DrMundo')out.pulseRadius=u._pulse.radius;
  if(u._poisons?.size)out.toxic=true;
  if((u._blindUntil??0)>host.time)out.blindEnd=u._blindUntil;
  if(u._xinQ)out.spearStrikes=u._xinQ.left;
  if(u._counter)out.counterRadius=u._counter.radius;
  if(u._nextHit&&u.hero?.$hero==='Jax')out.jaxWUntil=u._nextHit.until;
  if(u._alpha){
    const {start,at,count,ids,exitRadius,followRange}=u._alpha;
    out.alphaPath={start,at,exitRadius,followRange,targets:Array.from({length:count},(_,i)=>ids[i]??ids[0])};
  }
  if(u._fox){
    const {start,radius,left,mask}=u._fox;
    out.foxOrbit={start,radius,left,mask};
  }
  if(u._ryzeR)out.realmWarp=u._ryzeR;
  if(u._flux?.size){
    const until=Math.max(...u._flux.values());
    if(until>host.time)out.fluxUntil=until;
  }
  out.x = round3(u.x);
  out.y = round3(u.y);
  // R5：单位击杀记分 —— **权威在 `PlayerSlot`**，这里按 slot 投影（不在单位对象上另存一份，
  // 免两处漂移）。英雄单位恒有 slot（都由 `addPlayer` 创建）⇒ 这 6 个键**恒存在**、
  // 不会像 `castUntil` 那样时有时无。
  if (u.kind === 'hero') {
    // 只同步变化的计数和结束时间，客户端按对局时间绘制。
    if(u._silver) out.silverMark={id:u._silver.id,count:u._silver.stacks,until:u._silver.until};
    if(u._charge) out.bombMark={id:u._charge.target,count:u._charge.stacks,until:u._charge.at};
    if(u._runes) out.runeMark={count:u._runes.count,until:u._runes.until};
    if(u._requiem) out.requiemEnd=u._requiem.at;
    if(u._nextHit) out.nextHitEnd=u._nextHit.until;
    if(u._nasusStacks) out.siphonStacks=u._nasusStacks;
    const slot = host.slotOfUnit(u.id);
    if (slot) {
      out.kills = slot.kills;
      out.deaths = slot.deaths;
      out.assists = slot.assists;
      out.killStreak = slot.killStreak;
      out.lastKillAt = slot.lastKillAt;
      // 「按命失效令牌」：实测 9/9 —— 存活 ⇒ `deaths`，死亡中 ⇒ `deaths - 1`。
      out.lifeSerial = slot.deaths - (u.alive ? 0 : 1);
    }
    // R23-G：弹药存量。**只在该英雄真有弹药的那个槽上发这一个键**（见表 `AMMO_WIRE_KEY`
    // 的口径注释）；从未施过法 ⇒ 当级上限（满仓）。
    const heroId = u.hero?.$hero ?? '';
    for (const [slotKey, wireKey] of Object.entries(AMMO_WIRE_KEY)) {
      const dot = slotKey.lastIndexOf('.');
      if (slotKey.slice(0, dot) !== heroId) continue;
      const ammoSlot = Number(slotKey.slice(dot + 1));
      const rank = Math.max(1, u.spellRanks?.[ammoSlot] ?? 1);
      const ammo = host.ammoSpec(heroId, ammoSlot, rank);
      if (!ammo) continue;
      out[wireKey] = u._ammo?.[ammoSlot]?.count ?? ammo.max;
    }
  }
  // 技能冷却按实测口径保留 3 位小数（真机线上就是 `[0,0,0,63.229,0,34.167]` 这种）
  if (Array.isArray(u.skills)) out.skills = u.skills.map(round3);
  return out as Unit;
}

/**
 * 全量快照中**与 viewer 无关**的那部分（`local` 之外的全部键）。
 *
 * 为什么把 `local` 拆出去：每 tick 每房只该构建一次共享 body，而不是给每个在局玩家
 * 各构建一次（10 人房 = 10 倍）。
 */
export function snapshotShared(host: WireHost, state: SnapshotState): Omit<GameSnapshot, 'local'> {
  const scoreboard: ScoreRow[] = [...host.players.values()].map((s) => {
    const u = host.unit(s.unitId);
    return {
      id: s.peerId,
      unitId: s.unitId,
      name: s.name,
      hero: s.hero,
      team: s.team,
      connected: true,
      inGame: true,
      level: s.level,
      alive: Boolean(u?.alive),
      kills: s.kills,
      deaths: s.deaths,
      assists: s.assists,
      items: s.items,
      itemStacks: s.itemStacks,
      itemProgress: {},
      augments: [],
    };
  });
  return {
    time: state.time,
    score: [state.score[0], state.score[1]],
    wave: state.wave,
    nextWave: state.nextWave,
    winner: state.winner,
    units: state.units.map((u) => wireUnit(host, u)),
    projectiles: state.projectiles.filter(p => p.launchAt === undefined).map((p) => wireProjectile(p)),
    combatEvents: state.combatEvents as GameSnapshot['combatEvents'],
    zones: state.zones.filter(z=>z.age>=0).map((z) => wireZone(z)),
    cannonFlights: state.cannonFlights.map((f) => wireCannonFlight(f)),
    cannonLandings: state.cannonLandings.map((l) => wireCannonLanding(l)),
    crueltyComets: [],
    augmentZones: [],
    killEvents: state.killEvents as GameSnapshot['killEvents'],
    events: state.events as GameSnapshot['events'],
    relics: state.relics as GameSnapshot['relics'],
    scoreboard,
    // 真数组（原来是硬编码 `[]`，收集完就丢）。按 `_until > time` 过滤，
    // 与客户端 `Z_` 的 `t.until > i.time` 同一个口径。
    signals: state.signals.filter((s) => s._until > state.time).map((s) => wireSignal(s)),
    announce: state.announce,
    announceUntil: state.announceUntil,
    floaters: state.floaters as GameSnapshot['floaters'],
    effects: state.effects.map((e) => wireEffect(e)),
  };
}

/** per-connection 个性化块（含 `gold`/`items`/`unitId`），同一 tick 对不同玩家内容不同 */
export function localFor(host: WireHost, state: Pick<SnapshotState, 'units'>, viewerPeerId: number): LocalState {
  const slot = host.players.get(viewerPeerId);
  return {
    peerId: viewerPeerId,
    unitId: slot ? slot.unitId : (state.units[0]?.id ?? 0),
    gold: slot?.gold ?? 0,
    items: slot?.items ?? [],
    itemStacks: slot?.itemStacks ?? {},
    shopHistory: slot?.shopHistory ?? [],
    kills: slot?.kills ?? 0,
    deaths: slot?.deaths ?? 0,
    assists: slot?.assists ?? 0,
    spectator: false,
  };
}

/** 全量快照。viewerPeerId 决定 `local` 块内容（per-connection 个性化） */
export function snapshot(host: WireHost, state: SnapshotState, viewerPeerId: number): GameSnapshot {
  return { ...snapshotShared(host, state), local: localFor(host, state, viewerPeerId) };
}

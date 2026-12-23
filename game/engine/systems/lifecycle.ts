import {removeStance} from '../kits/stance.ts'
import { yiTakedown } from '../kits/yi.ts';
/**
 * 单位死亡 / 复活 / 尸体回收（R58 从 `GameWorld` 抽离）。
 *
 * `killUnit` 只改单位与槽位记账，**把 `killEvent` / 事件文案 / 胜负结果作为返回值**
 * 交给世界层落表 —— 这样数组顺序（killEvent → events）与抽离前一致。
 *
 * 复活与尸体回收是纯状态推进，直接读写单位字段。
 */
import type { GameSnapshot, Team } from '../../shared/network.ts';
import type { Layout } from '../layout.ts';
import type { PlayerSlot, SimUnit } from '../world.ts';

/** 小兵尸体的保留时长（秒），留给客户端播死亡表现 */
const CORPSE_LINGER = 1.5;

export interface KillContext {
  readonly time: number;
  unit?(id: number): SimUnit | undefined;
  slotOfUnit(unitId: number): PlayerSlot | undefined;
  allocId(): number;
  isFirstBlood(): boolean;
  markFirstBlood(): void;
}

export interface KillOutcome {
  killEvent?: GameSnapshot['killEvents'][number];
  eventText?: string;
  winner?: Team;
  announce?: { text: string; until: number };
}

/**
 * 复活倒计时（秒）。`unit.respawn` 的线上语义是**剩余秒数**，不是绝对时刻。
 */
export function respawnDelay(u: SimUnit, time: number): number {
  const lvl = u.level ?? 1;
  return Math.min(30, 6 + lvl * 1.5 + time * 0.02);
}

export function killUnit(ctx: KillContext, target: SimUnit, src?: SimUnit): KillOutcome {
  target.alive = false;
  target.destroyedAt = ctx.time;
  // R37/R39：死亡立即中断位移（否则尸体会带着 dash/forcedMove 继续被搬）
  target.dash = null;
  target._dashPlan = undefined;
  target.forcedMove = null;
  if (target.kind === 'minion' && src?.kind === 'hero' && src.team !== target.team) {
    src.creepScore = (src.creepScore ?? 0) + 1;
  }
  const victim = ctx.slotOfUnit(target.id);
  if (target.kind === 'hero') {
    delete target._ryzeR;
    delete target.snowballMark;
    if (target._rush) target.skills![3] = Math.max(0, target._rush.ready - ctx.time);
    delete target._rush;
    delete target._persevereAt;
    delete target._sustainAt;
    delete target._silver;
    if(target._nextHit)target.range=(target.range??0)-target._nextHit.range;
    delete target._nextHit;
    delete target._blindUntil;
    removeStance(target);
    delete target._lamp;
    delete target._relentless;
    delete target._swingAt;
    delete target._runes;
    delete target._pain;
    delete target._lightFlying;
    delete target._ryzeCast;
    delete target._warpLock;
    delete target._baleful;
    delete target._pin;
    delete target._poisons;
    target.teemoStealth=false;
    delete target._hiddenUntil;
    delete target._still;
    delete target._idleSince;
    delete target._scoutReady;
    delete target._lastHunt;
    delete target._huntUntil;
    delete target._flux;
    delete target._requiem;
    delete target._fox;
    delete target._focusFox;
    delete target._essenceAt;
    delete target._charge;
    if(target._trample?.range)target.range=(target.range??0)-target._trample.range;
    delete target._trample;
    delete target._pulverize;
    delete target._triumph;
    delete target._chapter;
    delete target._cursor;
    delete target._guide;
    delete target._shareHeal;
    delete target._bookHit;
    delete target._swapAt;
    delete target._attachPlan;
    delete target._bookWaves;
    delete target._allySpeed;
    delete target._allyHaste;
    delete target._wither;
    delete target._mundoRegenAt;
    delete target._zap;
    delete target._resisted;
    delete target._traumaShots;
    delete target._canister;
    if(target.hero?.$hero==='DrMundo')target.mundoRUntil=target.mundoWStored=target.mundoWUntil=0;
    delete target._graniteReady;
    delete target._stoneSlap;
    delete target._clapUntil;
    delete target._cripple;
    delete target._siphon;
    target.nasusQUntil=target.alistarEUntil=target.alistarEStacks=0;
    delete target.alistarEChargedUntil;
    delete target._grit;
    delete target._punch;
    delete target._counter;
    delete target._resistBuff;
    delete target._ekkoHistory;
    delete target._healthLost;
    delete target._rewind;
    delete target.classicEkkoMarks;
    delete target._ekkoHistAt;
    delete target.jaxEUntil;
    delete target.jaxERecastAt;
    target.castUntil = 0;
    target.tryndRUntil = 0;
    delete target._attackPath;
    delete target._slows;
    delete target._fearSource;
    delete target._charmSource;
    delete target._challenge;
    delete target._detonate;
    delete target._blast;
    delete target._burn;
    delete target._execute;
    delete target._thrust;
    delete target._tenacity;
    delete target._shred;
    delete target._spinHits;
    delete target._meditation;
    delete target._alpha;
    delete target._doubleStrike;
    delete target._secondSwing;
    delete target._meditateLinger;
    delete target._wuju;
    delete target._thrust;
    delete target._stormUntil;
    delete target._sweepLocks;
    delete target._sweepBuff;
    delete target._lastBreath;
    delete target._flowPoint;
    delete target._windShield;
    delete target._ignoreArmorUntil;
    delete target._flowFraction;
    if(target.yasuoFlow)target.yasuoFlow=0;
    if(target.yasuoStacks) target.yasuoStacks=0;
    if(target.spin) target.spin=0;
    target.asheFocus=target.asheQ=target.garenDR=target.garenQ=0;
    target.yiEUntil=target.yiRUntil=target.yiMeditateUntil=0;
    delete target.yiUntargetableUntil;
    delete target._strike;
    delete target._lunge;
    target.garenSpeed=0;
    delete target._speedBuffUntil;
    delete target._speedBuffMult;
    delete target._empower;
    delete target._greyHealth;
    delete target._haste;
    delete target._regen;
    delete target._landing;
    delete target._beam;
    delete target._determination;
    delete target._xinW;
    delete target._xinQ;
    delete target._xinR;
    delete target._xinDuel;
    delete target.classicXinMarked;
    delete target._pulse;
    if (target.karthusDefile) target.karthusDefile = false;
    target.respawn = respawnDelay(target, ctx.time);
    target.dest = null;
    target.target = null;
    target.order = 'idle';
    target.hp = 0;
    if (victim) {
      victim.deaths++;
      victim.killStreak = 0; // R5：死亡即断连杀（`kills` 累计数**不**回退，两者不是一回事）
    }
    // 防御塔或小兵补最后一击时，击杀归最近伤害过目标的敌方英雄。
    const contributors = [...(target._contributors ?? [])]
      .filter(([, time]) => ctx.time - time <= 10)
      .sort((a,b) => b[1] - a[1] || a[0] - b[0])
      .map(([id]) => ctx.slotOfUnit(id))
      .filter((p): p is PlayerSlot => !!p && p.team !== target.team);
    delete target._contributors;
    const killerSlot = (src ? ctx.slotOfUnit(src.id) : undefined) ?? contributors[0];
    const assists = contributors.filter(p => p !== killerSlot).map(p => {
      p.assists++;
      return { id:p.peerId, hero:p.hero, name:p.name, team:p.team };
    });
    if (killerSlot) {
      killerSlot.kills++; // 累计击杀（只增不减）
      killerSlot.killStreak++; // 连杀（死亡归零）
      killerSlot.lastKillAt = ctx.time; // 与 killEvent 的 `time` 逐位相等
    }
    for (const slot of contributors) {
      const unit = ctx.unit?.(slot.unitId);
      if (unit) yiTakedown(unit,ctx.time);
      if (unit) unit.augmentTakedowns = (unit.augmentTakedowns ?? 0) + 1;
    }
    if (src?.kind === 'hero' && !contributors.some(p => p.unitId === src.id && ctx.unit))
      src.augmentTakedowns = (src.augmentTakedowns ?? 0) + 1;
    // 真服 killEvent 是 **11 键**：`id,time,killer,victim,source,assists,firstBlood,execution,multi,streak,shutdown`
    const killerRef = killerSlot
      ? { id: killerSlot.peerId, hero: killerSlot.hero, name: killerSlot.name, team: killerSlot.team }
      : null;
    const firstBlood = ctx.isFirstBlood();
    ctx.markFirstBlood();
    const killEvent = {
      id: ctx.allocId(),
      time: ctx.time,
      killer: killerRef,
      victim: victim ? { id: victim.peerId, hero: victim.hero, name: victim.name, team: victim.team } : { id: 0, hero: '', name: target.kind },
      // 实测 `source` 与 `killer` **恒等**（两套抓包逐条相同），且无区分证据 ⇒ 照抄同一个对象。
      source: killerRef,
      assists,
      firstBlood,
      // `execution` 是**布尔**：真时客户端按 source 类型选文案。
      // ⛔ 触发条件**无证据**（48/48 实测恒 false）⇒ 发 `false`，README 记缺口，不许猜。
      execution: false,
      // 多杀窗口长度无证据 ⇒ 恒发 `1`，即「本窗口内首杀」这一唯一可判定的情形（README 记缺口）。
      multi: 1,
      // 语义修正：真服是**连杀数**，不是累计击杀数（早先这里写的是 `killerSlot.kills`）。
      // 客户端阈值 `streak>=3` ⇒ `OnKillingSpreeSet1..6`（`@3233149`）。
      streak: killerSlot ? killerSlot.killStreak : 0,
      // `shutdown` = 「终结了对手的连杀」。判据是**受害者**的连杀（不是击杀者），
      // 阈值实测只在 {2,3} 之间、无定论 ⇒ 发 `false`，README 记缺口，不许猜阈值。
      shutdown: false,
    } as GameSnapshot['killEvents'][number];
    return {
      killEvent,
      eventText: `${killerSlot?.name ?? src?.playerName ?? '某单位'} 击杀了 ${target.playerName ?? '某单位'}`,
    };
  }
  if (target.kind === 'nexus') {
    const winner = (target.team === 0 ? 1 : 0) as Team;
    return {
      winner,
      announce: {
        text: target.team === 0 ? '蓝方水晶枢纽被摧毁' : '红方水晶枢纽被摧毁',
        until: ctx.time + 8,
      },
    };
  }
  return {};
}

/**
 * 复活倒计时推进。
 *
 * ⭐ `unit.respawn` 的**线上语义是「剩余秒数」**，不是绝对时刻 ——
 * 客户端三处读点都不减 `time` 直接渲染。所以这里按剩余秒数递减。
 */
export function tickRespawns(state: {
  readonly time: number;
  readonly units: readonly SimUnit[];
  readonly layout: Layout;
}, step: number): void {
  for (const u of state.units) {
    if (u.alive || u.kind !== 'hero') continue;
    // `respawn <= 0` 的死亡单位**不参与**复活判定 —— 正常死亡路径一定写入 >0 的倒计时。
    if (!u.respawn || u.respawn <= 0) continue;
    u.respawn = Math.max(0, u.respawn - step);
    if (u.respawn > 0) continue;
    const spawn = state.layout.heroSpawn[u.team];
    u.alive = true;
    u.hp = u.maxHp;
    u.mp = u.noMana ? 0 : u.maxMp;
    u.x = spawn.x;
    u.y = spawn.y;
    u.netX = spawn.x;
    u.netY = spawn.y;
    u.netPositionTime = state.time;
    u.respawn = 0;
    u.shield = 0;
    u._shieldUntil = undefined;
    u.forcedMove = null;
    if (u.supportState && Array.isArray((u.supportState as { shieldParts?: unknown[] }).shieldParts)) {
      (u.supportState as { shieldParts: unknown[] }).shieldParts = [];
    }
    u.stun = 0;
    u.root = 0;
    u.grounded = 0;
    u.slow = 0;
    // R7：控制槽位在复活时必须一起清。不清的话，
    //  - `slow` 没了但 `slowPercent` 还留着 ⇒ 语义脏；
    //  - `airborne`/`airborneTotal` 还留着 ⇒ 客户端抬升弧会从**死亡位置**继续画；
    //  - `fearUntil` 是**绝对时刻**、不参与递减 ⇒ 留着会让复活后的单位一直处于恐惧态。
    // `airborneTotal` 清成 `undefined` 而不是 0：它平时**只在击飞过的单位上出现**，
    // 复活应当让它回到「缺席态」。
    u.slowPercent = 0;
    u.charm = 0;
    u.silence = 0;
    u.airborne = 0;
    u.airborneTotal = undefined;
    u.fearUntil = 0;
    u.dest = null;
    u.target = null;
    u.order = 'idle';
    // 复活点在兵线起点**之外**，旧的路径点游标必须清掉。
    u._wp = undefined;
  }
}

/** 递归回收小兵尸体；保留一小段时间让客户端播死亡表现。 */
export function reapDead(time: number, units: readonly SimUnit[]): SimUnit[] {
  if (!units.some((u) => !u.alive && (u.kind === 'minion' || u.kind === 'clone'))) return units as SimUnit[];
  return units.filter(
    (u) => u.alive || (u.kind !== 'minion' && u.kind !== 'clone') || time - (u.destroyedAt ?? time) < CORPSE_LINGER,
  );
}

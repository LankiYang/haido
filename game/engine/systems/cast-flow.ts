import {breakStealth} from '../kits/stealth.ts'
const fallbackCooldown:Record<string,number>={'Veigar.1':8,'Karthus.0':1,'Yuumi.2':10};
const instant=new Set(['Ashe.0','Vayne.0','Vayne.3','MasterYi.2','MasterYi.3','Garen.0','Garen.1','XinZhao.0','Jax.0','Jax.1','Nasus.0','DrMundo.2','Malphite.1','Alistar.1','Alistar.2','Alistar.3','Ahri.1','Ekko.2','Teemo.1']);
import {spiritCanCast} from '../kits/karthus.ts'
import {darkMatterCooldown} from '../kits/evil.ts'
import { kit } from '../kits/index.ts';
import { prepareDash, thrustCastTime, thrustCooldown } from '../kits/yasuo.ts';
/**
 * 施法编排（R60 从 `GameWorld` 抽离）。
 *
 * 固定顺序：入口校验 → 召唤师技能分流 → 英雄/槽位解析 → 重施法 → 冷却/弹药/蓝量 →
 * 特殊整段施法 → `planCast` → 持久状态 → after-cast → 命中/弹道/特效/区域 →
 * `cast` 事件 → 冷却/蓝量/弹药记账 → 动画 → 朝向 → 位移/强制位移。
 *
 * 本模块只编排；具体的命中结算、弹道构造、zone 创建、动画相位、位移执行都由
 * `CastHost` 注入。逐字搬移、零行为变化。
 */
import { abilityCooldown } from './ammo.ts';
import { planCast } from '../cast.ts';
import {stat} from '../kits/context.ts'
import {nativeToMap,spellDeps} from '../spells.ts';
import {liveSpell as spellSpec} from '../live-spells.ts'
import { spellVfx } from '../vfx.ts';
import type { CastEffect, CastForcedMove, CastHit, CastMovement, CastProjectile } from '../cast-api.ts';
import { movementLocked } from './status.ts';
import {lastBreathTarget} from '../kits/wind.ts'
import type { RulesZone } from '../rules/index.ts';
import type { SimUnit } from '../world.ts';
import { abilityHandler, type AbilityHost, type AbilityInfo } from './abilities.ts';
import { castMonster } from './monster-skills.ts';
import { finishCounter, startSkillPhase } from './skill-phases.ts';
import { pushShieldPart, writeCastPersistent } from './persistent.ts';
import {spellReward} from '../toy/draft.ts'
import { spawnZoneForCast, type ZoneCastHost } from './zone-cast.ts';
import type { SimProjectile } from './projectiles.ts';
import type { SimZone } from './zones.ts';

// 自定义处理器会自行生成位移。普通突进则直接校验 plan.movement。
const specialMovement = new Set(['MonkeyKing.1','Yone.2','Riven.0','Ekko.3','Ryze.3',
  'Galio.3','Yasuo.3','Yuumi.1','ElderDragon.2','RiftHerald.0','RiftHerald.3']);
const SLOT_STATES = ['q', 'w', 'e', 'r'] as const;
function slotKey(slot: number): string {
  return SLOT_STATES[slot] ?? '';
}

export interface CastHost {
  readonly time: number;
  readonly units: readonly SimUnit[];
  readonly zones: readonly SimZone[];
  heroOf(peerId: number): SimUnit | undefined;
  abilityHost(): AbilityHost;
  zoneCastHost(): ZoneCastHost;
  castSummoner(u: SimUnit, slot: number, x?: number, y?: number): void;
  ammoSpec(heroId: string, slot: number, rank: number): { max: number; recharge: number } | null;
  consumeAmmo(u: SimUnit, slot: number, ammo: { max: number; recharge: number }): void;
  applyPlannedHits(
    u: SimUnit,
    hits: readonly CastHit[],
    state: string,
    heroId: string,
    slot: number,
    hitEffect?: string | null,
  ): void;
  spawnSpellProjectile(
    u: SimUnit,
    p: CastProjectile,
    spellName: string,
    effectState: string,
    missileEffect: string | null,
    hitEffect: string | null,
  ): SimProjectile;
  addEffect(e: CastEffect, heroId?: string): void;
  pushCombatEvent(ev: Record<string, unknown>): void;
  startMovement(
    u: SimUnit,
    m: CastMovement,
    state: string,
    heroId: string,
    slot: number,
    hitEffect: string | null | undefined,
  ): void;
  startForcedMove(m: CastForcedMove): void;
  /** 写动画片段 / `animUntil` / 多相位队列（表 `ANIM_PHASES` 留在世界层）。 */
  applyCastAnimation(u: SimUnit, heroId: string, slot: number, state: string, castTime: number): void;
}

export function castFlow(
  host: CastHost,
  peerId: number,
  index: number,
  x?: number,
  y?: number,
  targetId?: number,
): void {
  const u = host.heroOf(peerId);
  if (!u || (!u.alive&&!spiritCanCast(u,host.time,index))) return;
  const breakFree=u.hero?.$hero==='Alistar' && index===3;
  if(!breakFree && (u.fearUntil??0)>host.time)return;
  const slot = Math.trunc(index);
  if (!Number.isFinite(slot) || slot < 0 || slot > 5) return;
  // 施法锁（客户端按钮的 `castUntil > time` 是同一件事）
  if ((u.castUntil ?? 0) > host.time && !(u._alpha&&(slot===2||slot===3)) && !(u.hero?.$hero==='Yasuo' && u.dash && slot===0)) return;
  // R37：位移期间不接新施法（客户端也按 `!!dash` 禁用按钮；服务端是权威闸门）
  if (u.dash && !(u.hero?.$hero==='Alistar'&&u._dashPlan?.slot===1&&(slot===0||slot===2||slot===3)) && !(u.hero?.$hero==='Tristana'&&u._dashPlan?.slot===1&&slot!==1) && !(u.hero?.$hero==='Vayne'&&slot===3) && !(u.hero?.$hero==='Ahri'&&slot===1) && !(u.hero?.$hero==='Ekko'&&u._dashPlan?.slot===2)&&
      !(u.hero?.$hero==='Jax' && u._dashPlan?.slot===0 && slot>=1 && slot<=3) &&
      !(u.hero?.$hero==='Yasuo' && u._dashPlan?.slot===2 && (slot===0||slot===3)) &&
      !(u.hero?.$hero==='XinZhao'&&u._dashPlan?.slot===2&&(slot===0||slot===3))) return;
  // R39：被击退/拉拽期间同样不能施法
  if (!breakFree&&u.forcedMove) return;
  // 禁施法的控制。客户端在按钮 `disabled` 判据里读的正是这几个槽位；
  // `root` **不**在此列 —— 禁锢允许施法与普攻。
  // ⚠ `airborne` 在客户端**只**用于抬升弧、按钮处不读 ⇒ 「击飞期间不能施法」是
  //   **服务端约定**（与 LoL 一致的手感），不是源站证据。README 记缺口。
  if (!breakFree && (u.stun>0||u.silence>0||u.charm>0)) return;
  if (!breakFree&&(u.airborne ?? 0) > 0) return;

  if (slot > 3) {
    host.castSummoner(u, slot, x, y);
    return;
  }

  if (u.spellRanks?.[slot] === 0 || (slot === 3 && u.augments?.includes('ARAM_BacktoBasics'))) return;
  const rush = slot === 3 && u._rush && u._rush.until > host.time ? u._rush : undefined;
  if(rush&&!rush.left)return;
  const heroId = rush ? 'Ahri' : u.hero?.$hero ?? '';
  if (heroId === 'Sylas' && slot === 3 && u.sylasStolenHero && u._borrow && u._borrow.until > host.time) {
    // 仅本次同步施法使用借来的规格和公式。非法目标不消耗已经窃取的技能。
    const original = u.hero;
    const borrow = u._borrow;
    if ((u.skills?.[3] ?? 0) > 0 || u.sylasStolenHero.$hero === 'Sylas') return;
    try {
      u.hero = u.sylasStolenHero;
      castFlow(host, peerId, slot, x, y, targetId);
    } finally {
      u.hero = original;
    }
    if ((u.skills?.[3] ?? 0) > 0) {
      if (u._rush) u._rush.ready = borrow.ready;
      else u.skills![3] = Math.max(0, borrow.ready - host.time);
      u.sylasStolenHero = null;
      delete u._borrow;
    }
    return;
  }
  const baseSpec = spellSpec(heroId, slot);
  const spec = baseSpec && heroId==='Yasuo' && slot===0
    ? {...baseSpec,castTime:thrustCastTime(u)} : baseSpec;
  if (!spec) {
    if (process.env.HX_DEBUG) console.log(`[cast] ${heroId} 槽位 ${slot} 查不到技能规格，忽略`);
    return;
  }
  const rank = Math.max(1, u.spellRanks?.[slot] ?? 1);
  // R49：`hero:slot` 注册表。落点归一化 / 槽位键 / VFX 在重施法之前就要备好。
  const abilityHost = host.abilityHost();
  if(heroId==='Yasuo'&&slot===3){
    const victim=lastBreathTarget(abilityHost,u,x,y,targetId)
    if(!victim)return
    targetId=victim.id
    x=victim.x
    y=victim.y
  }
  const target = targetId == null ? undefined : host.units.find(t => t.id === targetId);
  const detachSelf=heroId==='Yuumi'&&slot===1&&u.yuumiAttachedTo!=null&&target===u
  if (spec.shape === 'unit' && target && !detachSelf && (target.teemoStealth&&target.team!==u.team || target._swallowed ||
      (target.classicUntargetableUntil ?? 0) > host.time || (target.yiUntargetableUntil ?? 0) > host.time)) return;
  if (heroId === 'Sylas' && slot === 3 && (!target?.hero || target.hero.$hero === 'Sylas' ||
      (u._stealLocks?.[target.id] ?? 0) > host.time)) return;
  if (heroId === 'ElderDragon' && slot === 3 && target?.kind !== 'hero') return;
  const aim = {
    x: Number.isFinite(x) ? (x as number) : target?.x ?? u.x,
    y: Number.isFinite(y) ? (y as number) : target?.y ?? u.y,
  };
  const state = slotKey(slot);
  // 必须在技能结算消耗旋风层数前选片段。伤害、音效和粒子仍按原技能槽位分发。
  const clip=heroId==='Yasuo'&&slot===0
    ? u.dash?'qdash':(u.yasuoStacks??0)>=2?'q3':u.yasuoStacks===1?'q2':'q'
    : state;
  const vfx = spellVfx(heroId, slot);
  if (movementLocked(u) && specialMovement.has(heroId + '.' + slot)) return;
  const handler = abilityHandler(heroId, slot);
  const info: AbilityInfo = {
    rank,
    spec,
    aim,
    state,
    targetId: typeof targetId === 'number' ? targetId : undefined,
    cost: 0,
    vfx,
  };
  // R49：重施法优先于冷却与蓝量。返回 true = 本次施法已被消费。
  if (heroId === 'Karthus' && slot === 2 && !u.karthusDefile && (u.mp ?? 0) < (10+10*rank)/4) return;
  if (heroId === 'Jax' && slot === 2 && u._counter) {
    if (host.time >= (u.jaxERecastAt ?? 0)) finishCounter(abilityHost,u);
    return;
  }
  const rules=kit(heroId);
  if (rules?.recast?.(abilityHost,u,slot)) return;
  if (rules?.eligible && !rules.eligible(abilityHost,u,info,target)) return;
  if (['direction','cone','location'].includes(spec.shape) && Math.hypot(aim.x-u.x,aim.y-u.y)<1e-6 &&
      (spec.lineWidth || spec.shape!=='location' || heroId==='XinZhao')) return;
  if (handler?.onRecast?.(abilityHost, u, info)) return;
  if ((u.skills?.[slot] ?? 0) > 0) return; // 冷却中

  // R23-G 弹药门禁：该槽有弹药机制、且当前存量为 0 ⇒ 拒绝本次施法。
  // 表里没有这个槽 = 从未施过法 = 满仓 ⇒ 放行。
  const ammo = host.ammoSpec(heroId, slot, rank);
  if (ammo && (u._ammo?.[slot]?.count ?? ammo.max) <= 0) {
    if (process.env.HX_DEBUG) console.log(`[cast] ${u.playerName} ${spec.key} 被拒: 弹药为空`);
    return;
  }

  const cost = rush || !u.alive ? 0 : spec.manaByRank?.[rank - 1] ?? 0;
  if (cost > 0 && !u.noMana && (u.mp ?? 0) < cost) return; // 蓝不够
  info.cost = cost;

  // R49：整段特殊施法（Ekko R / Ryze R）不走 planCast 的普通命中/弹道路径。
  if (handler?.onCast?.(abilityHost, u, info)) return;

  const plan = planCast({
    time: host.time,
    caster: u,
    spec,
    rank,
    aim,
    targetId: typeof targetId === 'number' ? targetId : undefined,
    units: host.units,
    zones: host.zones as unknown as RulesZone[],
    deps: spellDeps(),
    effectNames: { cast: vfx.cast, missile: vfx.missile, hit: vfx.hit, source: vfx.source },
  });
  if (plan.ok && heroId==='Yasuo' && slot===2) prepareDash(u,{...info,plan},host.time);
  if (plan.movement && movementLocked(u)) return;
  if (!plan.ok) {
    if (process.env.HX_DEBUG && plan.reason) {
      const why = plan.gaps.filter((g) => g.startsWith('[射程]') || g.startsWith('[目标]')).join(' ');
      console.log(`[cast] ${u.playerName} ${spec.key} 被拒: ${plan.reason}${why ? ` | ${why}` : ''}`);
    }
    return;
  }

  // 在写入强化、冷却和蓝耗前确认有可行的突进终点。
  if (plan.movement) {
    const m = plan.movement;
    if(heroId==='Vayne'&&slot===0){
      const dx=aim.x-u.x,dy=aim.y-u.y,d=Math.hypot(dx,dy)
      if(d<1e-6)return
      const range=spec.castRangeByRank[rank-1]!
      m.to={x:u.x+dx/d*range,y:u.y+dy/d*range}
      m.duration=range/(500*nativeToMap()+(u.speed??0))
    }
    const distance = Math.hypot(m.to.x-u.x,m.to.y-u.y);
    if (distance > 1e-6) {
      const landing = abilityHost.landing(u,m.to.x,m.to.y,distance);
      const actual = Math.hypot(landing.x-u.x,landing.y-u.y);
      if (actual < Math.min(1,distance)) return;
      m.to = landing;
      if (m.duration > 0) m.duration *= actual / distance;
      for (const forced of plan.forcedMoves ?? []) {
        if (forced.kind === 'carry') {
          forced.to = landing;
          forced.duration = m.duration;
        }
      }
    }
  }

  // ── 执行（顺序固定：伤害入账 → 控制 → 弹道 → 特效 → 记账）──
  if(u.hero?.$hero==='Teemo'||u._hiddenUntil)breakStealth(u,host.time)
  writeCastPersistent({ time: host.time }, u, heroId, slot, rank, spec, aim);
  info.plan = plan;
  if (!castMonster(abilityHost, u, info)) startSkillPhase(abilityHost, u, info);
  const cast={...info,plan};
  rules?.cast?.(abilityHost,u,cast);
  handler?.onAfterCast?.(abilityHost, u, info);
  const castFrom = { x: u.x, y: u.y };
  host.applyPlannedHits(u, plan.hits, state, heroId, slot);
  for (const p of plan.projectiles) {
    const shield = p.onContact?.shield;
    if (shield) pushShieldPart(u, { key: 'luxW', remaining: shield.amount, until: host.time + shield.duration });
    // 曲光屏障对自己即时生效，飞出的法杖仍有 0.25 秒的起手。
    if (spec.castTime>0)p.launchAt=host.time+spec.castTime;
    host.spawnSpellProjectile(u, p, cast.vfx.missile ?? spec.spellId ?? 'Spell', state, cast.vfx.missile, cast.vfx.hit);
  }
  for (const e of plan.effects) host.addEffect(e, heroId);
  // R23-B 接线①：地面区域生产者。白名单外的技能第一行就返回，什么都不做。
  if (!plan.projectiles.some(p=>p.field)) spawnZoneForCast(
    host.zoneCastHost(),
    u,
    heroId,
    slot,
    state,
    rank,
    spec,
    plan.movement ? plan.movement.to : heroId==='Yasuo' && slot===1 ? plan.aim : aim,
    typeof targetId === 'number' ? targetId : undefined,
  );

  // `cast` 相位：客户端据此播施法动作 / 前摇。
  host.pushCombatEvent({
    source: { $unit: u.id },
    hero: heroId,
    state,
    phase: 'cast',
    fallback: !vfx.cast || undefined,
    warning: u._blast?.center,
    beam: u._beam?.to,
    delay: u._beam ? spec.castTime : undefined,
    spellName: vfx.cast ?? spec.spellId,
    x: aim.x,
    y: aim.y,
    aim: { x: aim.x, y: aim.y },
    from: { x: castFrom.x, y: castFrom.y },
    target: typeof targetId === 'number' ? { $unit: targetId } : undefined,
  });

  const baseCooldown = heroId === 'TahmKench' && slot === 3
    ? spec.resource?.DataValues?.find(d => d.name === 'DataCooldown')?.values?.[rank] ?? 120
    // 只有 cdPt 的技能（如拉克丝 Q、易 W）在满级也要沿用唯一的冷却值。
    : (spec.cdByRank?.length===1 ? spec.cdByRank[0] : spec.cdByRank?.[rank-1]) || fallbackCooldown[heroId+'.'+slot] || 0;
  u.skills![slot] = heroId==='Yasuo' && slot===0 ? thrustCooldown(u,baseCooldown) : abilityCooldown(u, slot, baseCooldown);
  if(heroId==='Vayne'&&slot===0&&u._hiddenUntil)
    u.skills![0]=u.skills![0]!*(1-stat(u,3,'TumbleCDReduction',30)/100)
  if(heroId==='Veigar'&&slot===1)u.skills![1]=darkMatterCooldown(u,u.skills![1]!)
  if(heroId==='Nasus'&&slot===0&&u._stance)u.skills![0]=u.skills![0]!*.5;
  if (heroId === 'Ahri' && slot === 3) {
    const value = (name:string, fallback:number) =>
      spec.resource?.DataValues?.find(d=>d.name===name)?.values?.[rank] ?? fallback;
    const window = rush ?? {
      left:value('RMaxCasts',3), until:host.time + value('RRecastWindow',15),
      ready:host.time + u.skills![slot]!,next:host.time,
    };
    window.next=host.time+value('RDashCooldown',1);
    u._rush=window;
    u.skills![slot]=--window.left>0?window.next-host.time:Math.max(0,window.ready-host.time);
  }
  if (heroId === 'Sylas' && slot === 3 && target?.hero) {
    u.sylasStolenHero = { $hero: target.hero.$hero };
    u._borrow = { until: host.time + 90, ready: host.time + u.skills![3]! };
    (u._stealLocks ??= {})[target.id] = host.time + Math.max(40, 2 * u.skills![3]!);
    u.skills![3] = 0.25;
  }
  if (cost > 0) u.mp = Math.max(0, (u.mp ?? 0) - cost);
  // R23-G：扣一发弹药 —— 只有这次施法真的落地了才扣。
  if (ammo) host.consumeAmmo(u, slot, ammo);
  if(u._ice)spellReward(u,slot,host.time,baseCooldown,abilityHost.units);
  const castTime = instant.has(heroId+'.'+slot) ? 0 : spec.castTime;
  if (castTime > 0) u.castUntil = Math.max(u.castUntil ?? 0, host.time + castTime);
  const motionTime = heroId==='Yasuo'&&slot===2 ? plan.movement?.duration??castTime : castTime;
  host.applyCastAnimation(u, heroId, slot, clip, motionTime);
  // 单位朝向是罗盘口径 atan2(dx, dy)（见 README §4.62）；特效自身的 facing 仍走 castFacing（标准口径）。
  if (clip!=='qdash' && Number.isFinite(aim.x) && (aim.x !== u.x || aim.y !== u.y)) u.facing = Math.atan2(aim.x - u.x, aim.y - u.y);
  // R37：位移放在施法事件/朝向都写完之后 —— blink 会立刻改 x/y，
  // 放前面会让 combatEvent.from 变成落点。
  if (plan.movement) host.startMovement(u, plan.movement, state, heroId, slot, vfx.hit);
  for (const fm of plan.forcedMoves ?? []) host.startForcedMove(fm);
}

import {attach as yuumiAttach,detach as yuumiDetach,recastAttachment,tickAttachment as tickYuumi} from '../kits/friendship.ts'
export {yuumiAttach,yuumiDetach}
/**
 * 技能系统：`hero:slot` 注册表（R49 从 `GameWorld` 抽离）。
 *
 * 目标：把「按英雄名字写死在 cast() 里的 if 链 + 20 多个私有方法」收敛成一张表。
 * 每个英雄槽位只声明自己关心的钩子：
 *
 *   - `onRecast`  二段/重施法，**冷却与蓝量之前**执行；返回 true 表示本次施法已消费；
 *   - `onCast`    整段特殊施法（Ekko/Ryze），在费用校验之后、`planCast` 之前执行；
 *   - `onAfterCast` `planCast` 成功、`writeCastPersistent` 之后执行（放影子/锚点/微前冲/附身）。
 *
 * 系统只通过 `AbilityHost` 调用世界层能力（位移、伤害、zone、事件、动画），
 * 不反向 import `GameWorld` 的运行时值。逐字搬移、零行为变化。
 */
import { movementLocked } from './status.ts';
import { abilityCooldown } from './ammo.ts';
import { planCast } from '../cast.ts';
import { classicBag } from '../classic.ts';
import { nativeToMap, spellDeps, spellSpec, type SpellSpec } from '../spells.ts';
import { spellVfx } from '../vfx.ts';
import type { CastForcedMove, CastEffect, CastHit, CastMovement, CastPlan, CastProjectile } from '../cast-api.ts';
import type { RulesZone } from '../rules/index.ts';
import type { DamageType, SimUnit } from '../world.ts';
import type { SimProjectile } from './projectiles.ts';
import type { SimZone } from './zones.ts';

/** 注册表 handler 能用的世界能力。 */
export interface AbilityHost {
  readonly time: number;
  readonly units: readonly SimUnit[];
  readonly zones: readonly SimZone[];
  unit(id: number): SimUnit | undefined;
  startForcedMove(move: CastForcedMove): void;
  startMovement(
    u: SimUnit,
    m: CastMovement,
    state: string,
    heroId: string,
    slot: number,
    hitEffect: string | null | undefined,
  ): void;
  applyDamage(target: SimUnit, amount: number, type: DamageType, src?: SimUnit,periodic?:boolean): void;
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
  spawnZone(
    kind: string,
    caster: SimUnit,
    at: { x: number; y: number },
    r: number,
    duration: number,
    extra?: Partial<SimZone>,
  ): SimZone;
  removeZone(id: number): void;
  pushCombatEvent(ev: Record<string, unknown>): void;
  landing(u: SimUnit, x: number, y: number, range: number): { x: number; y: number };
  teleport(u: SimUnit, x: number, y: number): void;
  playAnimation(u: SimUnit, name: string, duration: number): void;
  cancelDash(u: SimUnit): void;
  spawnClone(owner: SimUnit, x: number, y: number, duration: number, factor: number): SimUnit;
}

export interface AbilityInfo {
  rank: number;
  spec: SpellSpec;
  aim: { x: number; y: number };
  state: string;
  targetId?: number;
  /** 本次施法的蓝耗；`onRecast` 时为 0，`onCast` / `onAfterCast` 时为实际值。 */
  cost: number;
  vfx: ReturnType<typeof spellVfx>;
  plan?: CastPlan;
}

export interface AbilityHandler {
  onRecast?(host: AbilityHost, u: SimUnit, info: AbilityInfo): boolean;
  onCast?(host: AbilityHost, u: SimUnit, info: AbilityInfo): boolean;
  onAfterCast?(host: AbilityHost, u: SimUnit, info: AbilityInfo): void;
}

/** 与 `world.ts` 原来的 `specDv` 同一口径：按 name 匹配、`values[rank]` 是 1 基。 */
function specDv(spec: SpellSpec, rank: number, name: string, fallback = 0): number {
  const hit = spec.resource?.DataValues?.find((d) => d.name.toLowerCase() === name.toLowerCase());
  const v = hit?.values?.[rank];
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/** 通用：重施法突进到固定点 */
function recastDash(
  host: AbilityHost,
  u: SimUnit,
  to: { x: number; y: number },
  speedNative: number,
  state: string,
  heroId: string,
  slot: number,
): void {
  const dist = Math.hypot(to.x - u.x, to.y - u.y);
  if (dist <= 1e-6) return;
  const speed = speedNative * nativeToMap();
  host.startMovement(
    u,
    {
      mode: 'dash',
      from: { x: u.x, y: u.y },
      to: { x: to.x, y: to.y },
      start: host.time,
      duration: Math.max(0.12, dist / speed),
      speed,
      trackTarget: null,
      clientKind: null,
      hits: [],
      reason: `${heroId} E 二段`,
    },
    state,
    heroId,
    slot,
    null,
  );
}

/** 沿 aim 方向的小步位移（锐雯 Q） */
function microDash(
  host: AbilityHost,
  u: SimUnit,
  aim: { x: number; y: number },
  distance: number,
  state: string,
  heroId: string,
  slot: number,
  hitEffect: string | null | undefined,
): void {
  const dx = aim.x - u.x;
  const dy = aim.y - u.y;
  const d = Math.hypot(dx, dy);
  if (d <= 1e-6) return;
  const travel = Math.min(d, distance);
  host.startMovement(
    u,
    {
      mode: 'dash',
      from: { x: u.x, y: u.y },
      to: { x: u.x + (dx / d) * travel, y: u.y + (dy / d) * travel },
      start: host.time,
      duration: 0.12,
      speed: travel / 0.12,
      trackTarget: null,
      clientKind: null,
      hits: [],
      reason: `${heroId} 微前冲`,
    },
    state,
    heroId,
    slot,
    hitEffect,
  );
}

// ───────────────────────────────────────── 卡蜜尔 E

function camilleHookAt(host: AbilityHost, u: SimUnit, aim: { x: number; y: number }): void {
  const point = host.landing(u, aim.x, aim.y, spellSpec('Camille', 2)?.castRangeByRank[0] ?? 0);
  u.camilleHook = { ...point, until: host.time + 1.0 };
}

function camilleTryRecast(host: AbilityHost, u: SimUnit, info: AbilityInfo): boolean {
  const hook = u.camilleHook;
  if (!hook || hook.until <= host.time) return false;
  if (movementLocked(u)) return true;
  u.camilleHook = null;
  const spec = spellSpec('Camille', 2);
  recastDash(host, u, hook, 1050, info.state, 'Camille', 2);
  if (spec) {
    const dmg = specDv(spec, Math.max(1, u.spellRanks?.[2] ?? 1), 'BaseDamage', 0);
    const r = 130 * nativeToMap();
    for (const t of host.units) {
      if (!t.alive || t.team === u.team) continue;
      if (t.kind !== 'hero' && t.kind !== 'minion') continue;
      if (Math.hypot(t.x - hook.x, t.y - hook.y) > r + t.radius) continue;
      if (dmg > 0) host.applyDamage(t, dmg, 'magic', u);
    }
  }
  host.playAnimation(u, 'e2', 0.4);
  return true;
}

// ───────────────────────────────────────── 阿卡丽 E

function akaliMarkAt(host: AbilityHost, u: SimUnit, aim: { x: number; y: number }): void {
  const c = classicBag(u);
  c.eMark = { point: { x: aim.x, y: aim.y }, until: host.time + 3 };
}

function akaliTryRecast(host: AbilityHost, u: SimUnit, info: AbilityInfo): boolean {
  const c = classicBag(u);
  const mark = c.eMark as { point?: { x: number; y: number }; until?: number } | undefined;
  if (!mark?.point || (mark.until ?? 0) <= host.time) return false;
  if (movementLocked(u)) return true;
  const point = mark.point;
  c.eMark = undefined;
  const spec = spellSpec('Akali', 2);
  recastDash(host, u, point, 1200, info.state, 'Akali', 2);
  if (spec) {
    const rank = Math.max(1, u.spellRanks?.[2] ?? 1);
    const dmg = specDv(spec, rank, 'BaseDamage', 0);
    const r = 40 * nativeToMap();
    for (const t of host.units) {
      if (!t.alive || t.team === u.team) continue;
      if (t.kind !== 'hero' && t.kind !== 'minion') continue;
      if (Math.hypot(t.x - point.x, t.y - point.y) > r + t.radius) continue;
      if (dmg > 0) host.applyDamage(t, dmg, 'magic', u);
    }
  }
  host.playAnimation(u, 'e2', 0.4);
  return true;
}

// ───────────────────────────────────────── 锐雯 Q

function rivenFirstQ(
  host: AbilityHost,
  u: SimUnit,
  aim: { x: number; y: number },
  state: string,
  hitEffect: string | null | undefined,
): void {
  const c = classicBag(u);
  c.qCasts = 1;
  c.qUntil = host.time + 3.5;
  microDash(host, u, aim, 20, state, 'Riven', 0, hitEffect);
}

function rivenTryRecastQ(host: AbilityHost, u: SimUnit, info: AbilityInfo): boolean {
  const c = classicBag(u);
  const casts = Number(c.qCasts) || 0;
  if (casts <= 0 || (Number(c.qUntil) || 0) <= host.time) return false;
  const spec = spellSpec('Riven', 0);
  if (!spec) return false;
  const vfx = spellVfx('Riven', 0);
  const plan = planCast({
    time: host.time,
    caster: u,
    spec,
    rank: info.rank,
    aim: { x: info.aim.x, y: info.aim.y },
    units: host.units,
    zones: host.zones as unknown as RulesZone[],
    deps: spellDeps(),
    effectNames: { cast: vfx.cast, missile: vfx.missile, hit: vfx.hit, source: vfx.source },
  });
  if (plan.ok) {
    host.applyPlannedHits(u, plan.hits, info.state, 'Riven', 0);
    for (const p of plan.projectiles) {
      host.spawnSpellProjectile(u, p, vfx.missile ?? spec.spellId ?? 'Spell', info.state, vfx.missile, vfx.hit);
    }
    for (const e of plan.effects) host.addEffect(e, 'Riven');
  }
  const next = casts + 1;
  if (next >= 3) {
    c.qCasts = 0;
    c.qUntil = 0;
  } else {
    c.qCasts = next;
    c.qUntil = host.time + 3.5;
  }
  microDash(host, u, { x: info.aim.x, y: info.aim.y }, 20, info.state, 'Riven', 0, vfx.hit);
  host.playAnimation(u, 'q', 0.25);
  return true;
}

// ───────────────────────────────────────── 劫 W

function zedPlaceShadow(host: AbilityHost, u: SimUnit, info: AbilityInfo): void {
  const hit = info.spec.resource?.DataValues?.find((d) => d.name.toLowerCase() === 'shadowduration');
  const dur = hit?.values?.[info.rank];
  const duration = typeof dur === 'number' && dur > 0 ? dur : 5.25;
  const distance = Math.hypot(info.aim.x - u.x, info.aim.y - u.y);
  const factor = Math.min(1, (info.spec.castRangeByRank[info.rank - 1] ?? distance) / (distance || 1));
  const position = { x: u.x + (info.aim.x - u.x) * factor, y: u.y + (info.aim.y - u.y) * factor };
  const z = host.spawnZone('zedShadow', u, position, 20, duration, {
    readyAt: host.time + 0.3,
    _state: 'w',
  } as Partial<SimZone>);
  const c = classicBag(u);
  c.zedRecasts ??= {};
  (c.zedRecasts as Record<string, unknown>).w = {
    until: host.time + duration,
    readyAt: host.time + 0.3,
    inRange: true,
    zoneId: z.id,
  };
}

function zedTrySwap(host: AbilityHost, u: SimUnit, info: AbilityInfo): boolean {
  const c = classicBag(u);
  const recasts = c.zedRecasts as Record<string, { until?: number; zoneId?: number }> | undefined;
  const r = recasts?.w;
  if (!r || (r.until ?? 0) <= host.time) return false;
  const z = host.zones.find(
    (v) => v.kind === 'zedShadow' && v.source?.$unit === u.id && (r.zoneId === undefined || v.id === r.zoneId),
  );
  if (!z) {
    delete recasts!.w;
    return false;
  }
  if ((z.readyAt ?? 0) > host.time) return false;
  const prior = { x: u.x, y: u.y };
  if (movementLocked(u)) return true;
  const landing = host.landing(u, z.x, z.y, Math.hypot(z.x-u.x,z.y-u.y));
  if (landing.x === u.x && landing.y === u.y) return true;
  host.teleport(u, landing.x, landing.y);
  z.x = prior.x;
  z.y = prior.y;
  delete recasts!.w;
  host.playAnimation(u, 'w2', 0.35);
  host.pushCombatEvent({
    source: { $unit: u.id },
    hero: 'Zed',
    state: info.state,
    phase: 'cast',
    x: u.x,
    y: u.y,
    aim: { x: u.x, y: u.y },
    from: { x: u.x, y: u.y },
    animation: 'w2',
  } as unknown as Record<string, unknown>);
  return true;
}

// ───────────────────────────────────────── 永恩 E

export function yoneTryReturn(host: AbilityHost, u: SimUnit): boolean {
  const c = classicBag(u);
  const soul = c.soul as
    | { start?: number; returning?: boolean; anchor?: { x: number; y: number } }
    | undefined;
  if (!soul || soul.returning || !soul.anchor) return false;
  host.teleport(u, soul.anchor.x, soul.anchor.y);
  host.cancelDash(u);
  c.soul = undefined;
  host.playAnimation(u, 'e2', 0.3);
  return true;
}

function yoneDash(
  host: AbilityHost,
  u: SimUnit,
  aim: { x: number; y: number },
  state: string,
  heroId: string,
  slot: number,
  hitEffect: string | null | undefined,
): void {
  const c = classicBag(u);
  const soul = c.soul as { returning?: boolean } | undefined;
  if (!soul || soul.returning) return;
  const dx = aim.x - u.x;
  const dy = aim.y - u.y;
  const d = Math.hypot(dx, dy);
  const reach = 300 * nativeToMap();
  const travel = Math.min(d, reach);
  if (travel <= 1e-6) return;
  const speed = 1200 * nativeToMap();
  host.startMovement(
    u,
    {
      mode: 'dash',
      from: { x: u.x, y: u.y },
      to: { x: u.x + (dx / d) * travel, y: u.y + (dy / d) * travel },
      start: host.time,
      duration: Math.max(0.12, travel / speed),
      speed,
      trackTarget: null,
      clientKind: null,
      hits: [],
      reason: 'Yone E 去程',
    },
    state,
    heroId,
    slot,
    hitEffect,
  );
}

// ───────────────────────────────────────── 艾克 R / 瑞兹 R

function ekkoR(host: AbilityHost, u: SimUnit, info: AbilityInfo): boolean {
  const hist = u._ekkoHistory ?? [];
  const back = hist[0] ?? { x: u.x, y: u.y };
  const from={x:u.x,y:u.y};
  host.addEffect({nativeName:'Ekko_Base_R_Disappear',...from},'Ekko');
  const start=host.time+info.spec.castTime
  const end=start+.5
  const lost=(u._healthLost??[]).filter(s=>host.time-s.time<=4).reduce((sum,v)=>sum+v.amount,0)
  const base=specDv(info.spec,info.rank,'FlatHeal',100)+.6*(u.ap??0)
  u._rewind={start,end,from,to:{x:back.x,y:back.y},healed:false,
    heal:base*(1+3*Math.min(1,lost/u.maxHp)),
    damage:specDv(info.spec,info.rank,'Damage',200)+1.75*(u.ap??0),
    radius:specDv(info.spec,info.rank,'AoERadius',375)*nativeToMap()}
  u.dest=u.target=null
  u.order='hold'
  u.classicEcho=null
  u.classicUntargetableUntil=u.castUntil=end
  u.skills![3] = abilityCooldown(u, 3, info.spec.cdByRank?.[info.rank - 1] ?? 0);
  if (info.cost > 0) u.mp = Math.max(0, (u.mp ?? 0) - info.cost);
  host.playAnimation(u, 'r', end-host.time);
  host.pushCombatEvent({
    source: { $unit: u.id },
    hero: 'Ekko',
    state: 'r',
    phase: 'cast',
    x: back.x,
    y: back.y,
    aim: { x: back.x, y: back.y },
    from,
    spellName: info.spec.spellId,
  });
  return true;
}

function ryzeR(host: AbilityHost, u: SimUnit, info: AbilityInfo): boolean {
  const charge = specDv(info.spec, info.rank, 'ChargeTimeTooltip', 2);
  const range = info.spec.castRangeByRank[info.rank - 1] ?? 0;
  const dx=info.aim.x-u.x,dy=info.aim.y-u.y
  const distance=Math.hypot(dx,dy)
  if(distance<1e-6)return true
  const k=Math.max(1,specDv(info.spec,info.rank,'MinimumCastRange',1000)*nativeToMap()/distance)
  const landing=host.landing(u,u.x+dx*k,u.y+dy*k,range)
  if (landing.x === u.x && landing.y === u.y) return true;
  u._ryzeR = { ...landing, start:host.time, radius:465*nativeToMap(), at: host.time + charge, origin: { x:u.x, y:u.y } };
  u.skills![3] = abilityCooldown(u, 3, info.spec.cdByRank?.[info.rank - 1] ?? 0);
  if (info.cost > 0) u.mp = Math.max(0, (u.mp ?? 0) - info.cost);
  host.playAnimation(u, 'r', 0.5);
  host.pushCombatEvent({
    source: { $unit: u.id },
    hero: 'Ryze',
    state: 'r',
    phase: 'cast',
    ...landing,
    aim: landing,
    from: { x: u.x, y: u.y },
    spellName: info.spec.spellId,
  });
  return true;
}

// ───────────────────────────────────────── 每帧 tick

/** 每帧钩子：`onPreMove` 在位移/强制位移之前，`onPostMove` 在之后（返回 true = 占用本帧）。 */
export interface HeroTickHandler {
  onPreMove?(host: AbilityHost, u: SimUnit): void;
  onPostMove?(host: AbilityHost, u: SimUnit): boolean;
}

function tickEkkoHistory(host: AbilityHost, u: SimUnit): void {
  if (u.hero?.$hero !== 'Ekko') return;
  if (host.time + 1e-9 >= (u._ekkoHistAt ?? 0)) {
    u._ekkoHistAt = host.time + 0.2;
    const hist = (u._ekkoHistory ??= []);
    hist.push({ t: host.time, x: u.x, y: u.y });
    while (hist.length>1&&host.time-hist[1]!.t>=4-1e-8)hist.shift()
    while(u._healthLost?.length&&host.time-u._healthLost[0]!.time>4)u._healthLost.shift()
  }
  const oldest = u._ekkoHistory?.[0];
  u.classicEcho = oldest&&u.spellRanks?.[3]&&(u.skills?.[3]??0)<4&&!u._rewind ? { x: oldest.x, y: oldest.y } : null;
}

export function tickRyzeR(host: AbilityHost, u: SimUnit): void {
  const plan = u._ryzeR;
  if (!plan) return;
  if (!u.alive || u.stun || u.charm || u.airborne || u.silence || u.forcedMove || u._swallowed || (u.fearUntil ?? 0) > host.time) {
    delete u._ryzeR;
    return;
  }
  if (host.time < plan.at) return;
  const mates = host.units.filter(t=>t.alive&&t.team===u.team&&['hero','minion','clone'].includes(t.kind)&&
    !t._swallowed&&!t._rewind&&!(t.hero?.$hero==='Malphite'&&t._dashPlan?.slot===3)&&
    (u.classicRealmId??0)===(t.classicRealmId??0)&&Math.hypot(t.x-plan.origin.x,t.y-plan.origin.y)<=plan.radius)
  for(const t of mates){
    const x=plan.x+t.x-plan.origin.x,y=plan.y+t.y-plan.origin.y
    const point=host.landing(t,x,y,Math.hypot(x-t.x,y-t.y))
    host.cancelDash(t)
    t.forcedMove=null
    host.teleport(t,point.x,point.y)
    t.dest=null
    t.classicUntargetableUntil=Math.max(t.classicUntargetableUntil??0,host.time+.75)
    t._warpLock=host.time+.75
    t.root=Math.max(t.root,.75)
    t.silence=Math.max(t.silence,.75)
  }
  for(const p of [plan.origin,plan])host.addEffect({
    nativeName:'Ryze_Base_R_Portal_Close',x:p.x,y:p.y,nativeGround:true,
  },'Ryze');
  u._ryzeR = null;
}

function tickYoneE(host: AbilityHost, u: SimUnit): void {
  const c = classicBag(u);
  const soul = c.soul as { start?: number; returning?: boolean; anchor?: { x: number; y: number } } | undefined;
  if (!soul || soul.returning || !soul.anchor) return;
  if (host.time < (soul.start ?? 0) + 5) return;
  yoneTryReturn(host, u);
}

export function singedRemoveR(u: SimUnit): void {
  const b = u._singedRBonus;
  if (!b) return;
  u.ap = Math.max(0, (u.ap ?? 0) - b.ap);
  u.armor = Math.max(0, (u.armor ?? 0) - b.armor);
  u.mr = Math.max(0, (u.mr ?? 0) - b.mr);
  u._singedRBonus = null;
}

function tickSinged(host: AbilityHost, u: SimUnit): boolean {
  if (u._singedRBonus && host.time >= u._singedRBonus.until) singedRemoveR(u);
  if (u.singedGlue && u.singedGlue.until <= host.time) u.singedGlue = null;
  if (u.singedClouds?.length) {
    u.singedClouds = u.singedClouds.filter((c) => c.until > host.time);
  }
  if (!u.singedPoisonOn || !u.alive) return false;
  if (host.time + 1e-9 < (u._singedTickAt ?? 0)) return false;
  const spec = spellSpec('Singed', 0);
  if (!spec) return false;
  const rank = Math.max(1, u.spellRanks?.[0] ?? 1);
  const r = spec.radiusByRank?.[rank - 1] ?? 44.28;
  const dps = u._singedDps ?? 10;
  const dmg = dps / 4;
  u._singedTickAt = host.time + 0.25;
  for (const t of host.units) {
    if (!t.alive || t.team === u.team) continue;
    if (t.kind !== 'hero' && t.kind !== 'minion') continue;
    if (Math.hypot(t.x - u.x, t.y - u.y) > r + t.radius) continue;
    host.applyDamage(t, dmg, 'magic', u);
  }
  const clouds = (u.singedClouds ??= []);
  clouds.push({ x: u.x, y: u.y, until: host.time + 3.25 });
  if (clouds.length > 64) clouds.splice(0, clouds.length - 64);
  return false;
}

const HERO_TICKS: Readonly<Record<string, HeroTickHandler>> = Object.freeze({
  Ekko: { onPreMove: tickEkkoHistory },
  Yone: { onPreMove: tickYoneE },
  Yuumi: { onPostMove: tickYuumi },
  Singed: { onPostMove: tickSinged },
});

/** 查英雄的每帧 handler；没有注册返回 undefined。 */
export function heroTickHandler(heroId: string): HeroTickHandler | undefined {
  return HERO_TICKS[heroId];
}

// ───────────────────────────────────────── 注册表

const HANDLERS: Readonly<Record<string, AbilityHandler>> = Object.freeze({
  'Yuumi.1': {
    onRecast: (host,u,info)=>recastAttachment(host,u,info.targetId,info.aim),
    onAfterCast: (host, u, info) => yuumiAttach(host, u, info.targetId),
  },
  'Zed.1': { onRecast: zedTrySwap, onAfterCast: zedPlaceShadow },
  'Yone.2': {
    onRecast: (host, u) => yoneTryReturn(host, u),
    onAfterCast: (host, u, info) => yoneDash(host, u, info.aim, info.state, 'Yone', 2, info.vfx.hit),
  },
  'Camille.2': {
    onRecast: camilleTryRecast,
    onAfterCast: (host, u, info) => camilleHookAt(host, u, info.aim),
  },
  'Akali.2': {
    onRecast: akaliTryRecast,
    onAfterCast: (host, u, info) => akaliMarkAt(host, u, info.aim),
  },
  'Riven.0': {
    onRecast: rivenTryRecastQ,
    onAfterCast: (host, u, info) => rivenFirstQ(host, u, info.aim, info.state, info.vfx.hit),
  },
  'Ekko.3': { onCast: ekkoR },
  'Ryze.3': { onCast: ryzeR },
});

/** 查 `hero:slot` 的 handler；没有注册返回 undefined（走通用 planCast 路径）。 */
export function abilityHandler(heroId: string, slot: number): AbilityHandler | undefined {
  return HANDLERS[`${heroId}.${slot}`];
}

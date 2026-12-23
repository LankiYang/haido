/**
 * 弹道系统（R44 从 `GameWorld` 抽离）。
 *
 * 边界：**只负责弹道的构造、推进、线段/圆碰撞与风墙拦截**。
 * 命中后的伤害、控制、特效、持久字段（`markSkillHitPersistent` 等）仍由世界层
 * 通过 `ProjectileHooks` 同步回调 —— 这样结算顺序与抽离前逐帧一致，且移动/战斗语义
 * 不会漏进纯几何模块。
 *
 * 参照 `systems/movement.ts` 的做法：逐字搬移、零行为变化；
 * `test/r43-movement-parity.check.ts` 的 basic/linear/aoe 场景会把弹道坐标、寿命、
 * 命中集合与特效一并纳入逐帧 SHA-256 基线。
 */
import {advanceBook,flightTime} from '../kits/yuumi-missile.ts'
import {grenade,speedChange,orbReturn,skillLines,wand} from '../live-spells.ts'
import {expandGrenade,tickGrenade} from '../kits/ekko.ts'
import {nativeToMap} from '../spells.ts'
import { segmentCircleFirstHit } from '../rules/index.ts';
import {spellContact} from '../spell-contact.ts'
import type { GameSnapshot } from '../../shared/network.ts';
import type { CastProjectile } from '../cast-api.ts';
import type { DamageType, SimUnit } from '../world.ts';

export interface SimProjectile {
  guided?: CastProjectile['guided'];
  field?: CastProjectile['field'];
  onContact?: CastProjectile['onContact'];
  id: number;
  sourceId: number;
  targetId: number | null;
  x: number;
  y: number;
  fromX: number;
  fromY: number;
  /** 点到点弹道的终点（`targetId === null` 时有意义） */
  toX?: number;
  toY?: number;
  /** 到点爆炸的半径；> 0 且无追踪目标 → 落地时对半径内敌人结算 */
  hitRadius?: number;
  aoe?: boolean;
  /**
   * R35：Direction + missileSpeed 的直线导弹。每步用「本步扫过的线段」与敌方英雄/小兵
   * 做胶囊碰撞，命中最近的一个立即结算并消失；到终点未命中则空过。
   * 与 `aoe` 互斥（`aoe=false`、`hitRadius=0`）。
   */
  collideEnemies?: boolean;
  /** 直线导弹的碰撞半径（逻辑单位） */
  collisionRadius?: number;
  /** R36：命中后继续飞（`mMissileSpec.behaviors` 缺 `DestroyOnHit`） */
  pierce?: boolean;
  /** R36：直线导弹已命中过的单位 id（穿透时避免同一目标重复结算） */
  reflected?: boolean;
  expansion?: {age:number;duration:number;radius:number;slow:number};
  launchAt?: number;
  castHero?: string;
  rocketRadius?: number;
  returning?: boolean;
  hitIds?: Set<number>;
  vx: number;
  vy: number;
  speed: number;
  r: number;
  life: number;
  damage: number;
  damageType: DamageType;
  spellName?: string;
  basic?: boolean;
  critical?: boolean;
  /**
   * 客户端挑弹道特效名时**第一优先级**读的就是这三个键（`bundle@4473642` 的 `qf`）：
   * `effectState` 是查 `mapping[heroId]` 的键（`q/w/e/r` 或 `attack`），
   * `missileEffect` / `hitEffect` 是特效名（必须存在于站点 `effects` 名单里，
   * 查不到客户端会静默不播 —— 所以解析不出就填 `null`、不许编）。
   * 三者缺失时客户端退化成「该英雄的普通攻击弹道」，玩家看到的后果见 R22 §2-A。
   */
  effectState?: string;
  acceleration?: {rate:number; cap:number};
  missileEffect?: string | null;
  hitEffect?: string | null;
  /** 源站每个弹道对象都带、样例恒 `0`（`_recon2/_probe-long.json` 的 projectiles schema） */
  classicRealmId?: number;
  color?: string;
}

/** 风墙只需要这几个键；`SimZone` 结构上兼容。 */
export interface WindwallZone {
  dir?: {x:number;y:number};
  _wall?: {halfWidth:number;halfDepth:number};
  kind: string;
  source?: { $unit: number };
  x: number;
  y: number;
  r: number;
  age: number;
  duration: number;
}

/** 弹道系统只读的世界视图。 */
export interface ProjectileContext {
  readonly time?: number;
  readonly projectiles: SimProjectile[];
  readonly units: readonly SimUnit[];
  readonly zones: readonly WindwallZone[];
  unit(id: number): SimUnit | undefined;
  targetable(u: SimUnit): boolean;
  allocId(): number;
}

/**
 * 命中回调。三支对应抽离前 `tickProjectiles` 里的三个结算点，
 * 世界层必须**同步**执行（结算顺序与抽离前一致）。
 */
export interface ProjectileHooks {
  onLaunch?(src: SimUnit, p: SimProjectile): void;
  /** R36 直线导弹命中（穿透时每个目标各一次） */
  onLinearHit(src: SimUnit, target: SimUnit, p: SimProjectile): void;
  /** 追踪弹命中（普攻 / 技能） */
  onHomingHit(src: SimUnit, target: SimUnit, p: SimProjectile): void;
  /** 到点 AoE 落地 */
  onImpact(src: SimUnit, p: SimProjectile): void;
}

/**
 * 弹道上 wire。与 `launch` combatEvent 的 `missile` 项必须是**同一份实现**
 * （源站两处是同一套 20 键，见 README §4.23 的说明）。
 */
export function wireProjectile(p: SimProjectile): GameSnapshot['projectiles'][number] {
  return {
    id: p.id,
    source: { $unit: p.sourceId },
    x: p.x,
    y: p.y,
    fromX: p.fromX,
    fromY: p.fromY,
    vx: p.vx,
    vy: p.vy,
    speed: p.speed,
    r: p.r,
    life: p.life,
    damage: p.damage,
    damageType: p.damageType,
    target: p.targetId !== null ? { $unit: p.targetId } : null,
    pierce: p.pierce ?? false,
    basic: p.basic ?? true,
    ...(p.critical ? { critical: true } : {}),
    spellName: p.spellName ?? 'BasicAttack',
    // 五个键**恒发**（缺值发 null / 0）：源站弹道 `effectState` 是 100% 覆盖，
    // 客户端挑弹道特效名的第一优先级就读它们，缺键等于退回「该英雄的普攻弹道」。
    effectState: p.effectState ?? null,
    missileEffect: p.missileEffect ?? null,
    hitEffect: p.hitEffect ?? null,
    classicRealmId: p.classicRealmId ?? 0,
    color: p.color ?? null,
    hit: { $set: [] },
    // 真服弹道 schema（`_recon2/reports/state-schema.json`）里这两个字段分别覆盖 2149/2156 与 2141/2156：
    //   - `native`：客户端粒子路径按它选预算/基向量（`makeParticle` / `missileBasis`），也会被「弹道定格」调试读取；
    //   - `distance`：已飞距离（客户端「弹道定格」用它判断 >500 地图单位）。
    // 缺 `native` 时 `follow?.native` 为 undefined，部分发射器走不到导弹基向量分支。
    native: true,
    distance: Math.hypot(p.x - p.fromX, p.y - p.fromY),
  } as GameSnapshot['projectiles'][number];
}

/**
 * 法术弹道：追踪弹（`targetId`）or 点到点 AoE（`toX/toY` + `hitRadius`）。
 *
 * `effectState` / `missileEffect` / `hitEffect` 是给客户端挑弹道特效名用的（见
 * `SimProjectile` 的字段注释）。**故意不复用 `spellName` 充当 `missileEffect`**：
 * `spellName` 在解析不出特效名时会退成 `spec.spellId`（`GalioQ` 这种**不是特效名**的串），
 * 把它当 `missileEffect` 发出去客户端查不到、静默不播 —— 拿不到就发 `null`。
 */
export function spawnSpellProjectile(
  ctx: ProjectileContext,
  src: SimUnit,
  p: CastProjectile,
  spellName: string,
  effectState: string,
  missileEffect: string | null,
  hitEffect: string | null,
): SimProjectile {
  const d = Math.hypot(p.toX - p.fromX, p.toY - p.fromY);
  const speed = p.speed > 0 ? p.speed : 1200;
  const lineMissile = p.collideEnemies === true;
  const proj: SimProjectile = {
    id: ctx.allocId(),
    sourceId: src.id,
    targetId: p.targetId,
    launchAt: p.launchAt,
    acceleration: p.acceleration,
    guided:p.guided,
    ...(p.critical?{critical:true}:{}),
    castHero: src.hero?.$hero,
    x: p.fromX,
    y: p.fromY,
    fromX: p.fromX,
    fromY: p.fromY,
    vx: d > 0 ? ((p.toX - p.fromX) / d) * speed : speed,
    vy: d > 0 ? ((p.toY - p.fromY) / d) * speed : 0,
    toX: p.toX,
    toY: p.toY,
    speed,
    r: lineMissile ? (p.collisionRadius ?? 0) : p.radius > 0 ? p.radius : 6,
    hitRadius: lineMissile ? 0 : p.radius > 0 ? p.radius : 0,
    aoe: lineMissile ? false : p.targetId === null && p.radius > 0,
    collideEnemies: lineMissile,
    field: p.field,
    onContact: p.onContact,
    collisionRadius: lineMissile ? (p.collisionRadius ?? 0) : undefined,
    pierce: p.pierce === true,
    hitIds: lineMissile ? new Set<number>() : undefined,
    life: p.guided ? flightTime : d / speed + 0.5,
    damage: p.damage,
    damageType: p.damageType,
    spellName,
    basic: false,
    effectState,
    missileEffect,
    hitEffect,
    classicRealmId: 0,
  };
  ctx.projectiles.push(proj);
  return proj;
}

/**
 * 普攻弹道。`from` / `to` 由调用方传**快照坐标** —— 否则同一帧内先开火的单位与后开火的
 * 单位看到的目标位置不同。
 *
 * 普攻的 `missileEffect` / `hitEffect` **填 null**：客户端那两个名字取自
 * `mapping[hero].attack[1]/[2]`（普攻行），而我方 `vfx.ts` 的 `spellVfx()` 只暴露
 * `q/w/e/r` 四个槽位的三相位。拿到不存在的名字会让客户端静默不播。
 */
export function fireBasicProjectile(
  ctx: ProjectileContext,
  src: SimUnit,
  target: SimUnit,
  from: { x: number; y: number },
  to: { x: number; y: number },
  damage: number,
  type: DamageType,
  spellName: string,
  speed: number,
  effectState = 'attack',
): SimProjectile {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const d = Math.hypot(dx, dy) || 1;
  const proj: SimProjectile = {
    id: ctx.allocId(),
    sourceId: src.id,
    targetId: target.id,
    x: from.x,
    y: from.y,
    fromX: from.x,
    fromY: from.y,
    vx: (dx / d) * speed,
    vy: (dy / d) * speed,
    speed,
    r: 6,
    life: 3,
    damage,
    damageType: type,
    spellName,
    basic: true,
    effectState,
    missileEffect: null,
    hitEffect: null,
    classicRealmId: 0,
  };
  ctx.projectiles.push(proj);
  return proj;
}

/** R39：弹道是否被敌方亚索风墙拦下（按墙的实际朝向、宽度和厚度扫掠） */
export function windwallBlocks(
  zones: readonly WindwallZone[],
  unitOf: (id: number) => SimUnit | undefined,
  p: SimProjectile,
  src: SimUnit,
  nx: number,
  ny: number,
): boolean {
  if (src.kind === 'tower'||p.onContact?.fluxDuration) return false;
  for (const z of zones) {
    if (z.kind !== 'windwall' || z.age >= z.duration) continue;
    const ownerId = z.source?.$unit;
    const owner = typeof ownerId === 'number' ? unitOf(ownerId) : undefined;
    if (owner && owner.team === src.team) continue;
    // 将飞行线段投影到墙的法线和切线，求两个轴上相交时段的交集。
    if (z.dir && z._wall) {
      const {x,y}=z.dir;
      let first=0,last=1;
      const axis=(ax:number,ay:number,extent:number)=>{
        const start=(p.x-z.x)*ax+(p.y-z.y)*ay;
        const delta=(nx-p.x)*ax+(ny-p.y)*ay;
        const half=extent+(p.collisionRadius??0);
        if(Math.abs(delta)<1e-9) return Math.abs(start)<=half;
        const a=(-half-start)/delta,b=(half-start)/delta;
        first=Math.max(first,Math.min(a,b));
        last=Math.min(last,Math.max(a,b));
        return first<=last;
      };
      if(axis(x,y,z._wall.halfDepth)&&axis(-y,x,z._wall.halfWidth)) return true;
      continue;
    }
    if (Math.hypot(p.x - z.x, p.y - z.y) <= z.r) return true;
    if (segmentCircleFirstHit({ x: p.x, y: p.y }, { x: nx, y: ny }, z, z.r) !== null) return true;
  }
  return false;
}

/**
 * 推进所有弹道，返回保留下来的数组。
 *
 * 结算顺序与原 `world.ts` 的 `tickProjectiles` 逐行一致：
 * 寿命 → 风墙 → 直线碰撞（穿透/非穿透）→ 追踪弹 → 到点 AoE → 坐标推进。
 * 命中回调由调用方同步执行，因此伤害/特效/持久字段的时序不变。
 */
// 速度、网络快照中的速度向量和实际碰撞位移一起更新。到达速度上限后，余下时间匀速运动。
function travelDistance(p:SimProjectile,dt:number){
  if(!p.acceleration||p.speed<=0)return p.speed*dt
  const {cap,rate}=p.acceleration
  if(!rate)return p.speed*dt
  const start=p.speed
  const ramp=Math.min(dt,Math.max(0,(cap-start)/rate))
  p.speed=start+rate*ramp
  p.vx*=p.speed/start
  p.vy*=p.speed/start
  return (start+p.speed)*.5*ramp+p.speed*(dt-ramp)
}

export function tickProjectiles(
  ctx: ProjectileContext,
  step: number,
  hooks: ProjectileHooks,
): SimProjectile[] {
  const keep: SimProjectile[] = [];
  const reflect = (p: SimProjectile, src: SimUnit, t: SimUnit) => {
    if (p.reflected || p.onContact?.shield || p.onContact?.fluxDuration || !src.alive || (t._reflectUntil ?? 0) <= (ctx.time ?? 0)) return false;
    const distance = Math.hypot(src.x - t.x, src.y - t.y) || 1;
    keep.push({ ...p, id: ctx.allocId(), reflected: true, castHero:t.hero?.$hero, sourceId:t.id, targetId:src.id,
      fromX:t.x, fromY:t.y, x:t.x, y:t.y, toX:src.x, toY:src.y,
      vx:(src.x-t.x)*p.speed/distance, vy:(src.y-t.y)*p.speed/distance,
      life:distance / p.speed + 1, damage:p.damage * 0.4, collideEnemies:false, pierce:false,
      basic:false, effectState:'w', missileEffect:null, hitEffect:null, onContact:undefined,
      guided:undefined, rocketRadius:undefined, returning:false, hitIds:undefined });
    return true;
  };
  for (const p of ctx.projectiles) {
    let dt = step;
    if (p.launchAt !== undefined) {
      const owner = ctx.unit(p.sourceId);
      if (!owner?.alive || owner._swallowed) continue;
      const elapsed = (ctx.time ?? 0) - p.launchAt;
      if (elapsed < -1e-8) { keep.push(p); continue; }
      delete p.launchAt;
      hooks.onLaunch?.(owner, p);
      // 发射帧只走前摇之后的时间，前摇不消耗射程或弹道寿命。
      dt = Math.min(step, Math.max(0, elapsed));
      if (dt <= 1e-8) { keep.push(p); continue; }
    }
    if(p.expansion)tickGrenade(ctx,p,dt)
    if(p.guided){dt=Math.min(dt,p.life);advanceBook(p,ctx.unit(p.sourceId),dt)}
    const travel=travelDistance(p,dt)
    p.life -= dt;
    if (p.life <= 0&&!p.guided) continue;
    if (p.returning) {
      const owner = ctx.unit(p.sourceId);
      if (!owner) continue;
      p.toX = owner.x;
      p.toY = owner.y;
      const dist = Math.hypot(owner.x - p.x, owner.y - p.y) || 1;
      p.vx = (owner.x - p.x) * p.speed / dist;
      p.vy = (owner.y - p.y) * p.speed / dist;
    }
    // 末帧只检测剩余射程，避免一帧多扫一段并误中射程外的目标。
    if (p.targetId !== null) {
      const target = ctx.unit(p.targetId);
      if (!target?.alive || (!ctx.targetable(target)&&target.yuumiAttachedTo==null)) continue;
      const distance = Math.hypot(target.x-p.x,target.y-p.y) || 1;
      p.vx = (target.x-p.x)*p.speed/distance;
      p.vy = (target.y-p.y)*p.speed/distance;
    }
    const remaining = p.collideEnemies ? Math.hypot(p.toX! - p.x, p.toY! - p.y) : Infinity;
    const travelTime = p.speed>0?Math.min(travel,remaining)/p.speed:dt;
    const nx = p.x + p.vx * travelTime;
    const ny = p.y + p.vy * travelTime;
    // R39：亚索风墙拦截敌方弹道（含普攻/技能）
    const wingSrc = ctx.unit(p.sourceId);
    if (wingSrc) {
      if (windwallBlocks(ctx.zones, ctx.unit, p, wingSrc, nx, ny)) continue;
    }
    if (p.collideEnemies) {
      // R36：直线导弹（Direction + 4 个 mMissileSpec location 槽）。
      // 每步用「本步扫过的线段」与敌方英雄/小兵做胶囊碰撞：
      //  · 非穿透：命中**最近的未命中**敌人 → 结算 → 弹体消失；
      //  · 穿透（behaviors 缺 `DestroyOnHit`）：把本步碰到的敌人逐个结算（每个只一次），
      //    弹体继续飞到终点。
      const src = ctx.unit(p.sourceId);
      if (src) {
        const hitR = p.collisionRadius ?? 0;
        let spent = false;
        for (;;) {
          let bestT: number | null = null;
          let best: SimUnit | null = null;
          for (const u of ctx.units) {
            if (!u.alive || !ctx.targetable(u) || (u.classicRealmId??0)!==(src.classicRealmId??0)) continue;
            if (p.onContact?.shield ? u.team !== src.team || u.kind !== 'hero' || (u === src && !p.returning)
                                    : u.team === src.team) continue;
            if (u.kind !== 'hero' && u.kind !== 'minion' && u.kind !== 'clone') continue;
            if (p.onContact?.heroesOnly && u.kind !== 'hero') continue;
            if (p.hitIds?.has(u.id)) continue;
            const hit = spellContact(
              { x: p.x, y: p.y },
              { x: nx, y: ny },
              u,
              hitR + (u.radius ?? 0),
            );
            if (hit !== null && (bestT === null || hit < bestT ||
              (hit===bestT && best && p.onContact?.firstDrain &&
                Math.hypot(u.x-p.x,u.y-p.y)<Math.hypot(best.x-p.x,best.y-p.y)))) {
              bestT = hit;
              best = u;
            }
          }
          if (!best) break;
          if (reflect(p, src, best)) { spent = true; break; }
          p.hitIds?.add(best.id);
          const fraction = p.onContact?.healthRatio;
          if (fraction) p.damage = Math.max(p.damage, best.hp * fraction);
          if (!p.onContact?.shared?.has(best.id)) {
            p.onContact?.shared?.add(best.id);
            hooks.onLinearHit(src, best, p);
          }
          spent = !p.pierce || (p.hitIds?.size ?? 0) >= (p.onContact?.maxHits ?? Infinity);
          if (spent) break;
        }
        if (spent) continue;
      }
      // 未命中 / 穿透后：到达终点就消失（客户端弹道飞到 to 后自行结束）。
      if(src&&p.castHero==='Ekko'&&p.effectState==='q'&&!p.returning&&!p.expansion&&
          (remaining<=travel+1e-6||[...(p.hitIds??[])].some(id=>ctx.unit(id)?.kind==='hero'))){
        expandGrenade(p,src,nx,ny)
        p.x=nx
        p.y=ny
        keep.push(p)
        continue
      }
      if (remaining <= travel + 1e-6) {
        const recall = p.onContact?.recall;
        if (!recall || p.returning || !src) continue;
        p.returning = true;
        if (p.castHero==='Ahri'){
          p.missileEffect='Ahri_Base_Q_mis_02'
          p.speed=orbReturn.slowest*nativeToMap()
          p.acceleration=speedChange(orbReturn.slowest,orbReturn.fastest,skillLines.Ahri0.range)
        }
        if (p.castHero==='Ekko'){
          p.missileEffect='Ekko_Base_Q_Mis_Return'
          delete p.expansion
          p.r=p.collisionRadius=grenade.returnWidth*nativeToMap()/2
          p.speed=grenade.returnSpeed*nativeToMap()
        }
        if (p.castHero==='Lux'){
          p.missileEffect='Lux_Base_W_mis_return'
          p.speed=wand.slowest*nativeToMap()
          p.acceleration=speedChange(wand.slowest,wand.fastest,skillLines.Lux1.range)
        }
        p.hitIds?.clear();
        p.id = ctx.allocId();
        p.damage = recall.damage;
        p.damageType = recall.type;
        p.fromX = nx;
        p.fromY = ny;
        p.toX = src.x;
        p.toY = src.y;
        const distance = Math.hypot(src.x - nx, src.y - ny);
        p.life = distance / p.speed + 2;
        p.x = nx;
        p.y = ny;
        p.vx = (src.x-nx) * p.speed / (distance || 1);
        p.vy = (src.y-ny) * p.speed / (distance || 1);
        hooks.onLaunch?.(src, p);
      }
      p.x = nx;
      p.y = ny;
      keep.push(p);
      continue;
    }
    const target = p.targetId !== null ? ctx.unit(p.targetId) : undefined;
    if (target && target.alive && (ctx.targetable(target)||target.yuumiAttachedTo!=null)) {
      // 追踪：始终朝目标当前位置，命中半径放宽以保证必中
      const dx = target.x - p.x;
      const dy = target.y - p.y;
      const d = Math.hypot(dx, dy);
      p.vx = (dx / (d || 1)) * p.speed;
      p.vy = (dy / (d || 1)) * p.speed;
      if (d <= p.speed * dt + p.r + target.radius) {
        const src = ctx.unit(p.sourceId);
        if (src && !reflect(p, src, target)) hooks.onHomingHit(src, target, p);
        continue;
      }
    } else if (p.toX !== undefined && p.toY !== undefined) {
      // 点到点的法术弹道：飞到落点后按 `hitRadius` 半径结算（`hitRadius=0` ⇒ 直接 return，不结算）。
      // 与追踪弹同样在**落地那一刻**用实时坐标取目标，避免提前结算。
      const dx = p.toX - p.x;
      const dy = p.toY - p.y;
      const d = Math.hypot(dx, dy);
      // 爆炸半径只用于筛选受击者，不能从飞行距离里扣除。
      if (d <= p.speed * dt + 1e-6) {
        const src = ctx.unit(p.sourceId);
        if (src) hooks.onImpact(src, p);
        continue;
      }
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    keep.push(p);
  }
  return keep;
}

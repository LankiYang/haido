import { MINION_SLOT_SPACING } from './minion-stats.ts';
import {nightHunter,scoutSpeed,breakStealth} from '../kits/stealth.ts'
import {blocked,distance} from '../../shared/geometry.ts'
import {localRoute} from './local-route.ts'
/**
 * 移动系统（R43 从 `GameWorld` 抽离）。
 *
 * 只负责**位置推进**：普通走路、兵线路径点、建筑绕障、卡死重试、速度乘区与墙/死域夹取。
 * 不负责位移（dash/blink）与强制位移（forcedMove）—— 那两条仍由 `world.ts` 的
 * `tickDash` / `tickForcedMove` 驱动，因为它们完成时要结算命中（`applyPlannedHits`），
 * 属于战斗层而非纯移动。
 *
 * `test/r43-movement-parity.check.ts` 用逐帧基线检查移动和兵线推进。
 *
 * 依赖方向：本模块只读 `WalkWorld` / `MovementWorld` 视图，不反向 import `GameWorld`
 * 的运行时值（只有 `import type`），避免循环依赖。
 */
import { isTargetable } from './status.ts';
import { clampTargetToWalkable, laneWaypoints, midX, resolveStep, type Navigation } from '../navgrid.ts';
import { spellDeps } from '../spells.ts';
import type { CastForcedMove, CastHit, CastMovement } from '../cast-api.ts';
import {
  movementSpeedDelta,
  resolveWallCollision,
  slowResistMultiplier,
  supportMoveMultiplier,
  type RulesGame,
} from '../rules/index.ts';
import { rulesUnit } from '../rules-view.ts';
import type { SimUnit } from '../world.ts';

/**
 * 移动指令连续多少帧「一步都没挪动」就判定为被挡住并放弃（R30）。
 * 10 帧 ≈ 0.33 s：比一次贴墙滑行的起步时间（一两个 tick）长得多，又短到玩家感觉不到卡顿。
 */
export const STUCK_GIVE_UP_FRAMES = 10;

/** 走路只需要导航栅格与场上单位（建筑碰撞圆从 `units` 里取）。 */
export interface WalkWorld {
  readonly nav: Navigation;
  readonly units: readonly SimUnit[];
}

/** 完整移动还需要当前时间（速度窗口）与规则视图（墙/死域/移速乘区）。 */
export interface MovementWorld extends WalkWorld {
  readonly time: number;
  readonly game: RulesGame;
}

/** dash 到达时要结算的命中计划（由施法层构造，移动层只负责保存/交回）。 */
export interface SimDashPlan {
  targetId?: number | null;
  impact?: CastMovement['impact'];
  hits: CastHit[];
  state: string;
  heroId: string;
  slot: number;
  hitEffect: string | null;
}

/** `beginSelfDash` 的结果：blink 表示调用方要立刻结算命中并结束。 */
export interface SelfDashResult {
  blink: boolean;
  to: { x: number; y: number };
}

/**
 * R41：该点对 `u` 是否可站立 —— 导航栅格 + 建筑碰撞圆（建筑不在 navgrid 里，
 * 这是「小兵/英雄卡在塔上」的根因：栅格说可走，单位直接撞进建筑）。
 */
export function standableAt(walk: WalkWorld, u: SimUnit, x: number, y: number): boolean {
  if (!walk.nav.canWalk(x, y)) return false;
  // 桥两侧的导航格边缘略有出入。编队行军只取两侧都可走的通道，追击和位移仍按实际地形。
  if (u.kind === 'minion' && u.order === 'move' && u._splitLane && !walk.nav.canWalk(2 * midX() - x, y)) return false;
  for (const b of walk.units) {
    if (!b.alive) continue;
    if (b.kind !== 'tower' && b.kind !== 'inhibitor' && b.kind !== 'nexus') continue;
    if (Math.hypot(x - b.x, y - b.y) <= b.radius + u.radius + 2) return false;
  }
  return true;
}

/**
 * R41：绕障步进。
 *
 * 原 `resolveStep` 只有「整步 / 只 x / 只 y / 竖直找兵线点」四档，遇到圆形建筑时
 * 两轴同时被挡就只剩一个竖直微推 ⇒ 单位贴着塔抖动。这里改成角度探测：
 * 以目标方向为基准，按 ±20°、±40°… 逐个试一步，选第一个可站点；
 * 记住上次绕行侧（`_avoidSide`）避免拐角左右抖。全角度都不可走时再退回 `resolveStep`。
 */
export function steerStep(
  walk: WalkWorld,
  u: SimUnit,
  from: { x: number; y: number },
  dest: { x: number; y: number },
  desired: { x: number; y: number },
  stepLen: number,
): { x: number; y: number } {
  let dx = desired.x - from.x;
  let dy = desired.y - from.y;
  if (Math.hypot(dx, dy) < 1e-6) {
    dx = dest.x - from.x;
    dy = dest.y - from.y;
  }
  const d = Math.hypot(dx, dy);
  if (d < 1e-6 || stepLen <= 0) return { x: from.x, y: from.y };
  const base = Math.atan2(dy, dx);
  // 镜像安全：team 1 的「右手」在世界坐标里是 team 0 的左手（x 轴镜像）
  const side = (u._avoidSide ?? 1) * (u.team === 0 ? 1 : -1);
  const offsets = [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4, 1.75, -1.75, 2.1, -2.1, 2.6, -2.6, Math.PI];
  // 小兵落脚前给队友留出体积。两侧都被占用就等空位，避免先挤进队形再被推出。
  const nearby = u.kind === 'minion' ? walk.units.filter(o =>
    o !== u && o.alive && o.kind === 'minion' && o.team === u.team &&
    Math.abs(o.x - from.x) <= stepLen + u.radius + o.radius + 1 &&
    Math.abs(o.y - from.y) <= stepLen + u.radius + o.radius + 1) : [];
  const structures = walk.units.filter(o=>o.alive &&
    (o.kind==='tower' || o.kind==='inhibitor' || o.kind==='nexus') &&
    Math.abs(o.x-from.x)<=stepLen+o.radius+u.radius+2 &&
    Math.abs(o.y-from.y)<=stepLen+o.radius+u.radius+2);
  // 落脚时额外保留 0.1 单位，途中允许相同量级的擦边，避免贴边行军反复转向。
  const clear = (x:number,y:number) =>
    !structures.some(o=>blocked(from,{x,y},o,u.radius)) &&
    !nearby.some(o=>blocked(from,{x,y},o,u.radius-0.1));
  const marching = u.kind === 'minion' && u.order === 'move' && u.dest === dest;
  const last = u._laneStep;
  for (const scale of [1, 0.6, 0.3]) {
    const len = stepLen * scale;
    for (const raw of offsets) {
      if (u.kind === 'minion' && Math.abs(raw) > 1.4) break;
      const off = raw === 0 ? 0 : raw * side;
      const x = from.x + Math.cos(base + off) * len;
      const y = from.y + Math.sin(base + off) * len;
      if (marching && (x - from.x) * (u.team === 0 ? 1 : -1) < 0) continue;
      if (last && (x - from.x) * last.x + (y - from.y) * last.y < 0) continue;
      if (nearby.some(o => (x - o.x) ** 2 + (y - o.y) ** 2 < (u.radius + o.radius + 0.1) ** 2)) continue;
      if (!clear(x,y) || !standableAt(walk, u, x, y)) continue;
      if (u.kind === 'minion') u._laneStep = { x: x - from.x, y: y - from.y };
      if (off === 0) u._avoidSide = undefined;
      else u._avoidSide = raw > 0 ? 1 : -1;
      return { x, y };
    }
  }
  if (u.kind === 'minion') {
    if ((u._stuck ?? 0) >= 6) delete u._laneStep;
    return { ...from };
  }
  return resolveStep(walk.nav, u.team, from.x, from.y, desired.x, desired.y, stepLen, (x, y) =>
    clear(x,y) && standableAt(walk, u, x, y),
  );
}

/**
 * 小兵的下一个进兵目标：沿 `map.json` 的实测兵线路径点递增行军，走完最后一个点转为敌方枢纽。
 *
 * 到达或越过一个路点后只向前走。路点被建筑遮住时逐步收窄队形。
 */
export function nextWaypoint(walk: WalkWorld, u: SimUnit): { x: number; y: number } | null {
  const lane = laneWaypoints(u.team);
  const dir = u.team === 0 ? 1 : -1;
  const reach = Math.max(2, u.radius * 0.5);
  const offset = u._laneOffset ?? 0;
  // 五人兵线沿同一侧绕过枢纽和双塔，保持横向槽位。分走两侧会让近战兵多走一段回头路。
  const compact = u._splitLane === false;
  if (u.kind === 'minion' && !u._wp && lane[0] && (lane[0].x - u.x) * dir > 0) {
    const nexus = walk.units.find(b => b.kind === 'nexus' && b.team === u.team);
    if (nexus) {
      const side = offset < 0 ? -1 : 1;
      const y = compact ? nexus.y + 158 + offset : nexus.y + side * (125 + Math.abs(offset));
      for (const distance of [-55, 153]) {
        const x = nexus.x + distance * dir;
        if ((x - u.x) * dir > reach && standableAt(walk, u, x, y)) return { x, y };
      }
    }
  }
  for (let i = u._wp ?? 0; i < lane.length; i++) {
    const p = lane[i]!;
    if ((p.x - u.x) * dir <= reach) continue;
    // 刚出双塔的第一个点会造成急弯，直接过渡到水晶外侧。内侧槽距中线 60，
    // 足以绕过己方水晶和外塔。最后 250 单位并回地图原有中路。
    // 绕出双塔后直接向兵营外侧展开，避免两列被偏向单侧的第一个路点拉到一起。
    if (i === 0 && u._splitLane !== undefined) continue;
    if (compact && (midX() - p.x) * dir > 250) {
      const y = 92 + offset;
      if (standableAt(walk, u, p.x, y)) {
        u._wp = i;
        return { x: p.x, y };
      }
    }
    // 在途经己方建筑前分到两侧，避免目标点被占时直接跳过路点、走进塔和友军之间。
    const obstacle = u._splitLane && walk.units.find(b => b.team === u.team && b.alive &&
      (b.kind === 'tower' || b.kind === 'inhibitor') && Math.abs(p.x - b.x) < b.radius);
    if (obstacle) {
      const side = offset < 0 ? -1 : 1;
      const clearance = obstacle.radius + u.radius + 10;
      // 偶数排的最近槽在 ±16，奇数排在 0 / -32。只按所在侧的列号分配间距。
      const column = Math.abs(Math.floor(offset / MINION_SLOT_SPACING) + (side < 0 ? 1 : 0));
      const extra = column * MINION_SLOT_SPACING;
      for (const spacing of [extra, extra / 2, 0]) {
        const y = obstacle.y + side * (clearance + spacing);
        if (!standableAt(walk, u, p.x, y)) continue;
        u._wp = i;
        return { x: p.x, y };
      }
    }
    for (const shift of offset ? [offset, offset * 0.6, 0] : [0]) {
      const y = p.y + shift;
      if (!standableAt(walk, u, p.x, y)) continue;
      u._wp = i;
      return { x: p.x, y };
    }
  }
  u._wp = lane.length;
  return u._goal ? { ...u._goal } : null;
}

// 跨越墙体时只检查落点。若终点不可站立，沿射线退回，不把英雄推到射程之外。
export function landingPoint(walk: WalkWorld, u: SimUnit, x: number, y: number, range: number) {
  const dx = x - u.x, dy = y - u.y;
  const distance = Math.hypot(dx, dy);
  if (!Number.isFinite(distance) || distance < 1e-6) return { x: u.x, y: u.y };
  const reach = Math.min(distance, range);
  const tx = u.x + dx * (reach / distance), ty = u.y + dy * (reach / distance);
  if (standableAt(walk,u,tx,ty)) return {x:tx,y:ty};
  // 塔或水晶挡住落点时，在目标附近找最近的合法位置，不能扩大位移射程。
  // 地图外的点击仍只沿原方向退回，避免将向前的操作变成侧移。
  if (walk.nav.canWalk(tx,ty)) {
    const ux = dx/distance, uy = dy/distance;
    for (let r=2; r<Math.min(reach,180); r+=2) {
      for (let i=0; i<24; i++) {
        const angle = i*Math.PI/12;
        const along = reach-r*Math.cos(angle);
        const across = r*Math.sin(angle);
        if (along < 1 || Math.hypot(along,across) > reach+1e-6) continue;
        const px = u.x+along*ux-across*uy, py = u.y+along*uy+across*ux;
        if (standableAt(walk,u,px,py)) return {x:px,y:py};
      }
    }
  }
  for (let d = reach-1; d >= Math.min(1,reach); d -= 1) {
    const px = u.x + dx * (d / distance), py = u.y + dy * (d / distance);
    if (standableAt(walk, u, px, py)) return { x: px, y: py };
  }
  return { x: u.x, y: u.y };
}

// 贴身突进保留碰撞距离，穿越、携带和附身沿用各自的落点。
const contactDashes = new Set(['Alistar.1','Darius.3','Sylas.1','Jax.0','Diana.2','XinZhao.2','JarvanIV.3','MonkeyKing.2','Camille.3']);
function contactPoint(walk: WalkWorld, u: SimUnit, from: {x:number; y:number}, target: SimUnit) {
  const dx = from.x - target.x, dy = from.y - target.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 1e-6) return from;
  const gap = Math.min(distance, u.radius + target.radius);
  const angle = Math.atan2(dy, dx);
  for (const offset of [0, .35, -.35, .7, -.7]) {
    const x = target.x + gap * Math.cos(angle + offset);
    const y = target.y + gap * Math.sin(angle + offset);
    if (standableAt(walk, u, x, y)) return { x, y };
  }
  return from;
}

/**
 * R37：开始一次自我位移（dash / blink）。
 *
 * 落点不可站立时沿 from→to 退回最近可走点 —— 否则 dash 会把单位留在障碍里，
 * 下一帧 `stepMovement` 四档降级全部失败 ⇒ 卡死。
 *
 * 返回 `blink:true` 表示位置已经瞬间落定，调用方要立刻结算 `plan.hits`；
 * `blink:false` 时命中计划存进 `u._dashPlan`，由 `tickSelfDash` 在到达帧交回。
 */
export function beginSelfDash(
  walk: WalkWorld,
  time: number,
  u: SimUnit,
  m: CastMovement,
  plan: SimDashPlan,
): SelfDashResult {
  const target = contactDashes.has(plan.heroId + '.' + plan.slot)
    ? walk.units.find(t => t.id === m.trackTarget && t.team !== u.team) : undefined;
  const end = target ? contactPoint(walk, u, m.from, target) : m.to;
  const to = landingPoint(walk, u, end.x, end.y, Math.hypot(end.x - m.from.x, end.y - m.from.y));
  // 单位朝向 = atan2(dx, dy)（罗盘口径，见 README §4.62）
  const face = Math.hypot(to.x - m.from.x, to.y - m.from.y) > 1e-6
    ? Math.atan2(to.x - m.from.x, to.y - m.from.y)
    : u.facing;
  u.facing = face;
  // 不清 `target` / `dest` / `order`：位移只占用移动路径，结束后应回到原指令。
  u._stuck = 0;
  if (m.mode === 'blink' || m.duration <= 0) {
    u.x = to.x;
    u.y = to.y;
    u.netX = u.x;
    u.netY = u.y;
    u.netPositionTime = time;
    return { blink: true, to };
  }
  u.dash = {
    kind: m.clientKind ?? 'dash',
    from: { x: m.from.x, y: m.from.y },
    to: { x: to.x, y: to.y },
    trackTarget: m.trackTarget,
    start: m.start,
    duration: m.duration,
  };
  u._dashPlan = plan;
  u.netX = u.x;
  u.netY = u.y;
  return { blink: false, to };
}

/**
 * R37：推进 dash。`occupied:true` 表示本帧由位移接管。
 * 完成帧把 `plan` 交回调用方结算命中（本模块不认识战斗层）。
 */
export function tickSelfDash(world: MovementWorld, u: SimUnit): { occupied: boolean; plan?: SimDashPlan } {
  const d = u.dash as
    | { trackTarget?: number; from?: { x?: number; y?: number }; to?: { x?: number; y?: number }; start?: number; duration?: number }
    | null
    | undefined;
  if (!d) return { occupied: false };
  const charge = u._dashPlan?.heroId === 'XinZhao' && u._dashPlan.slot === 2;
  if (u._dashPlan?.state === 'mark' || charge) {
    const targetId = charge ? d.trackTarget : u._dashPlan?.hits[0]?.id;
    const target = world.units.find(t => t.id === targetId);
    if (!target?.alive || target._swallowed || !isTargetable(world, target)) {
      u.dash = null;
      u._dashPlan = undefined;
      return { occupied: false };
    }
    if (charge && d.from?.x != null && d.from.y != null) {
      d.to = contactPoint(world, u, {x:d.from.x, y:d.from.y}, target);
    } else if (standableAt(world, u, target.x, target.y)) d.to = { x: target.x, y: target.y };
  }
  const fx = Number(d.from?.x);
  const fy = Number(d.from?.y);
  const tx = Number(d.to?.x);
  const ty = Number(d.to?.y);
  const start = Number(d.start);
  const duration = Number(d.duration);
  if (![fx, fy, tx, ty, start, duration].every(Number.isFinite) || duration < 0) {
    // 畸形 dash 不能把单位永久卡住：直接清掉
    u.dash = null;
    u._dashPlan = undefined;
    return { occupied: false };
  }
  const t = duration <= 1e-6 ? 1 : Math.min(1, Math.max(0, (world.time - start) / duration));
  u.x = fx + (tx - fx) * t;
  u.y = fy + (ty - fy) * t;
  u.netX = u.x;
  u.netY = u.y;
  u.netPositionTime = world.time;
  if (Math.hypot(tx - fx, ty - fy) > 1e-6) u.facing = Math.atan2(tx - fx, ty - fy);
  if (t >= 1) {
    const plan = u._dashPlan;
    u.dash = null;
    u._dashPlan = undefined;
    return { occupied: false, plan };
  }
  return { occupied: true };
}

/**
 * R39：开始一次目标强制位移（击退/拉拽/携带）。
 * `holder` 用 `{$unit:id}`，客户端 Sett R 的弧线读 `forcedMove.holder.dash`。
 */
export function beginForcedMove(walk: WalkWorld, time: number, t: SimUnit, m: CastForcedMove): void {
  let to = m.to;
  if (!standableAt(walk, t, to.x, to.y)) {
    const cl = clampTargetToWalkable(walk.nav, m.from, to, (px, py) => standableAt(walk, t, px, py));
    if (cl.reachable) to = { x: cl.x, y: cl.y };
  }
  if (m.duration <= 1e-6) {
    t.x = to.x;
    t.y = to.y;
    t.netX = t.x;
    t.netY = t.y;
    t.netPositionTime = time;
    t.forcedMove = null;
    return;
  }
  t.dest = null;
  t.target = null;
  t.order = 'idle';
  t._stuck = 0;
  t.forcedMove = {
    kind: m.kind,
    from: { x: m.from.x, y: m.from.y },
    to: { x: to.x, y: to.y },
    start: m.start,
    duration: m.duration,
    holder: { $unit: m.holderId },
  };
  t.netX = t.x;
  t.netY = t.y;
}

/**
 * R39：推进 `forcedMove`。返回 true = 本帧由它接管位置（跳过索敌/走路）。
 * 控制计时仍由调用方在更早处递减。
 */
export function tickForcedMove(world: MovementWorld, u: SimUnit): boolean {
  const f = u.forcedMove as
    | { from?: { x?: number; y?: number }; to?: { x?: number; y?: number }; start?: number; duration?: number }
    | null
    | undefined;
  if (!f) return false;
  const fx = Number(f.from?.x);
  const fy = Number(f.from?.y);
  const tx = Number(f.to?.x);
  const ty = Number(f.to?.y);
  const start = Number(f.start);
  const duration = Number(f.duration);
  if (![fx, fy, tx, ty, start, duration].every(Number.isFinite) || duration < 0) {
    u.forcedMove = null;
    return false;
  }
  const t = duration <= 1e-6 ? 1 : Math.min(1, Math.max(0, (world.time - start) / duration));
  u.x = fx + (tx - fx) * t;
  u.y = fy + (ty - fy) * t;
  u.netX = u.x;
  u.netY = u.y;
  u.netPositionTime = world.time;
  if (t >= 1) {
    u.forcedMove = null;
    return false;
  }
  return true;
}

/** 朝 dest 前进；到达后转 idle。位置与朝向写回 `u`，调用方不再重复写。 */
export function stepMovement(world: MovementWorld, u: SimUnit, dt: number): void {
  if (u.stun > 0 || u.root > 0 || u.airborne > 0) return;
  const frightened = (u.fearUntil ?? 0) > world.time;
  const compelled = frightened || u.charm > 0;
  let dest = u.dest;
  if (compelled) {
    const sourceId = frightened ? u._fearSource : u._charmSource;
    const source = world.units.find(t => t.id === sourceId);
    if (!source) return;
    const dx = source.x - u.x, dy = source.y - u.y;
    const distance = Math.hypot(dx, dy);
    if (!frightened && distance <= source.radius + u.radius) return;
    const sign = frightened ? -1 : 1;
    dest = { x: u.x + sign * (distance ? dx / distance : 1) * 60, y: u.y + sign * dy / (distance || 1) * 60 };
  }
  if (!dest) return;
  const goal=dest
  if(u._detour){
    const route=u._detour
    if(compelled||distance(goal,route.goal)>24||distance(u,route.last)>.2)delete u._detour
    else{
      while(route.via.length&&distance(u,route.via[0]!)<.1)route.via.shift()
      if(!route.via.length||distance(u,goal)<u.radius)delete u._detour
      else dest=route.via[0]!
    }
  }
  const dx = dest.x - u.x;
  const dy = dest.y - u.y;
  const d = Math.hypot(dx, dy);
  const arrive = u._shortMove && u.order === 'move' ? 0.5 : Math.max(2, u.radius * 0.5);
  if (!u._detour && d <= arrive) {
    delete u._deflected
    u.dest = null;
    if (u.order === 'move' || u.order === 'attackMove') u.order = 'idle';
    return;
  }
  // 读**总数** `speed`（= `heroes.json` 基线 + 装备移速，见 `itemstats.ts`），不是裸基线
  // `baseMoveSpeed` —— 读基线的话买了鞋也不会变。无装备时二者严格相等（`applyItemStats`
  // 写的就是 `baseMoveSpeed + 0`），所以这条读取顺序对无装备单位零影响。
  const hunt=u.hero?.$hero==='Vayne'?nightHunter(world.units,u,world.time,dx,dy):0
  const baseSpeed = (u.speed ?? u.baseMoveSpeed ?? 0)+hunt;
  // augment 三个乘区 —— 逐字来自客户端 `U5` @3798234 的速度式
  //   `max(0, speed + G1.flat) * G1.m * L1 * (augmentMoveMultiplier||1) * 减速乘区 * dt`
  // 本服务端只搬与 augment 有关的这四项；同一式里的变羊/墙/英雄专属/召唤师乘区
  // **没有输入源**（缺口见 README）。三项都是恒等元（0 / 1），无头牌的单位零差异。
  const view = rulesUnit(u);
  const deps = spellDeps();
  const augDelta = movementSpeedDelta(world.game, view, dest, deps);
  let speed =
    Math.max(0, baseSpeed + augDelta.flat) *
    augDelta.m *
    supportMoveMultiplier(world.game, view, dest, deps) *
    ((u.augmentMoveMultiplier as number) || 1);
  // 减速乘区照抄客户端 @3798234：`1 - (slowPercent || .45) * Nu(e)`。
  // ⚠ 原实现是硬编码 `*= 0.6` —— 那是编的，既没读 `slowPercent` 也没读减速抗性。
  //   `.45` 是客户端写死的**缺省**减速比例（`slowPercent` 为 0/undefined 时用它）。
  // `Nu` 由 `rules/movement.ts` 的 `slowResistMultiplier()` 提供，**从目录读** `SlowResist`
  // （`cg("ARAM_LegDay","SlowResist")` @2554524），不再是写死的 0.4。
  if (u.slow > 0) speed *= 1 - (u.slowPercent || 0.45) * slowResistMultiplier(view, deps);
  // R38：Teemo W 等主动移速窗口（`ActiveMoveSpeedBonus` 是分数）
  if(u.hero?.$hero==='Teemo'){
    speed*=scoutSpeed(u,world.time)
    if(!u.root)breakStealth(u,world.time)
  }
  if ((u._healSpeedUntil ?? 0) > world.time) speed *= 1.3;
  if (u._allySpeed && u._allySpeed.until>world.time && (u.supportState as {shieldParts?:{key:string,remaining:number}[]}|undefined)?.shieldParts?.some(p=>p.key==='yuumiE'&&p.remaining>0)) speed*=1+u._allySpeed.bonus;
  if ((u._speedBuffUntil ?? 0) > world.time && (u._speedBuffMult ?? 1) > 1) {
    speed *= u._speedBuffMult ?? 1;
  }
  if (frightened || (u.charm>0&&!u.slow)) speed *= 0.5;
  let stepLen = Math.min(d, speed * dt);
  // 同一波的近战兵绕障减速时，后排也要收步。只限制行军，不影响接敌、控制或前排阵亡后的追击。
  if (!compelled && u.caster && u._splitLane === false && u._waveNo != null && u.order === 'move') {
    const dir = u.team === 0 ? 1 : -1;
    for (const ally of world.units) {
      if (!ally.alive || ally.kind !== 'minion' || ally.team !== u.team || ally.caster ||
          ally._waveNo !== u._waveNo || ally.order !== 'move' || ally.forcedMove) continue;
      stepLen = Math.min(stepLen, (ally.x - u.x) * dir - ally.radius - u.radius - 6);
    }
    if (stepLen <= 0) return;
  }
  // R23-B 接线③：把「墙 / 死域」的几何修正插进**生产移动路径**。
  // 修复前这条规则是死的：`resolveWallCollision` 的唯一调用点是 `walkStep`，而 `walkStep`
  // 在生产路径有 **0 个调用点**（生产走 `stepMovement` → `resolveStep`）。
  //
  // ⚠ **不要**索性把这段换成 `walkStep`：`walkStep` 里还有约 10 个**没有输入源**的移速乘区
  //   （变羊 / 英雄专属 / 召唤师乘区…），换过去等于凭空改移速。这里只补几何修正一件事。
  // 顺序是「先墙、后栅格」：栅格是硬障碍（`resolveStep` 会沿边滑动），墙是软约束（推回环内），
  //   先算墙能让栅格在墙推回后的位置上再做一次滑动，避免被推穿到障碍里。
  const cand = { x: u.x + (dx / d) * stepLen, y: u.y + (dy / d) * stepLen };
  const cl = resolveWallCollision(world.game, view, { x: u.x, y: u.y }, cand);
  const ox = u.x;
  const oy = u.y;
  const p0 = steerStep(world, u, { x: ox, y: oy }, dest, cl, stepLen);
  // 绕障后必须再夹一次墙/死域：steerStep 只认识栅格与建筑，不认识 zone 软墙。
  const p = resolveWallCollision(world.game, view, { x: ox, y: oy }, p0);
  u.x = p.x;
  u.y = p.y;
  if(u.kind==='hero'){
    if(u._detour)u._detour.last=p
    const last=u._deflected
    if(!compelled&&!u._detour&&Math.hypot(p.x-cl.x,p.y-cl.y)>.01){
      const stride={x:p.x-ox,y:p.y-oy}
      if(last&&last.x*stride.x+last.y*stride.y<0){
        u._detour=localRoute(world,u,goal)
        delete u._deflected
      }else u._deflected=stride
    }else if(last)delete u._deflected
  }
  if (!compelled && p.x === ox && p.y === oy) {
    u._stuck = (u._stuck ?? 0) + 1;
    // 连续 10 帧（≈0.33 s）一步都没挪 ⇒ 放弃这条指令，否则 dest 会永远留着。
    if (u._stuck >= STUCK_GIVE_UP_FRAMES) {
      // R41：先换一侧再试一轮（凹角/两侧不对称时常见）；换过仍卡才放弃指令。
      if (!u._avoidRetry) {
        u._avoidRetry = true;
        u._avoidSide = u._avoidSide === 1 ? -1 : 1;
        u._stuck = 0;
      } else {
        u._avoidRetry = false;
        u._stuck = 0;
        u.dest = null;
        if (u.order === 'move' || u.order === 'attackMove') u.order = 'idle';
      }
    }
  } else {
    u._stuck = 0;
    u._avoidRetry = false;
  }
  // 小兵朝实际行进方向转身，等空位时保持原朝向，不跟随绕行点来回扭头。
  if (u.kind !== 'minion') u.facing = Math.atan2(dx, dy);
  else if (p.x !== ox || p.y !== oy) u.facing = Math.atan2(p.x - ox, p.y - oy);
  u.netX = u.x;
  u.netY = u.y;
  u.netPositionTime = world.time;
  // 放弃卡死的 A 地板指令后保持 idle，单位决策层才能清掉旧攻击路径。
  if (!compelled && u.dest && u.order === 'idle') u.order = 'move';
}
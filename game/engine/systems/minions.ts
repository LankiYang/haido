import {tickPain} from '../kits/karthus.ts'
import type { SimUnit } from '../world.ts';
import type { UnitTickHost, UnitTickConstants } from './unit-tick.ts';
import { cannotAttack, isTargetable, tickControlTimers } from './status.ts';
import { counterBattery, MINION_SLOT_SPACING, minionReach } from './minion-stats.ts';

type MinionHost = Pick<UnitTickHost, 'units' | 'time' | 'distFrozen' | 'posFrozen' | 'tickForcedMove' |
  'stepMovement' | 'tryAttack' | 'nextWaypoint'>;
type Aggro = Pick<UnitTickConstants, 'minionAggroRange' | 'minionAggroMargin'>;

function targetPriority(u: SimUnit, target: SimUnit): number {
  if (target.kind === 'minion') return counterBattery(u, target) ? -1 : 0;
  return target.kind === 'hero' || target.kind === 'clone' ? 1 : 2;
}

/** 小兵选目标（R28）：敌方小兵 > 敌方英雄 > 敌方建筑。 */
export function pickMinionTarget(host: MinionHost, u: SimUnit, c: Aggro): SimUnit | null {
  const aggro = u._aggro ?? Math.min(c.minionAggroRange, (u.range ?? 0) + c.minionAggroMargin);
  const current = u.target?.$unit;
  let best: SimUnit | null = null;
  let priority = Infinity;
  let distance = Infinity;
  for (const t of host.units) {
    if (!t.alive || t.team === u.team || t._invulnerable || !isTargetable(host, t)) continue;
    const d = host.distFrozen(u, t);
    const reach = minionReach(u, t);
    if (d > Math.max(aggro, reach)) continue;
    // 同类优先攻击已在射程内的目标。站定后保持锁定，追击时容忍几步距离差。
    const score = targetPriority(u, t) * 2 + (d > reach ? 1 : 0);
    const cost = current === t.id ? (d <= reach ? -1 : d - 8) : d;
    if (score < priority || (score === priority && cost < distance - 1e-9)) {
      best = t;
      priority = score;
      distance = cost;
    }
  }
  return best;
}

// 五兵队形沿桥面 y=0 推进。用前方半个槽位的落点引导转向，避免撞上塔再逐帧试探。
// 同侧各槽等量平移，过塔后按原槽位回中，中央近战始终走正 y 侧。
function buildingOffset(x: number, u: SimUnit, building: SimUnit): number {
  const clearance = Math.abs(building.y) + building.radius + u.radius + 8;
  // 提前约两倍净空开始转向，给相邻的枢纽和门牙塔留出连续的弧线。
  const t = (x - building.x) / (2.25 * clearance);
  if (Math.abs(t) >= 1) return 0;
  // 曲线在进入和离开时斜率为零。
  return clearance * (1 - t * t) ** 2;
}

// 在原有的友军避让遍历中同时读取存活建筑，不另扫全场。
function steerMinion(host: MinionHost, u: SimUnit, dest: { x: number; y: number }) {
  const dir = u.team === 0 ? 1 : -1;
  const forward = (dest.x - u.x) * dir;
  if (forward <= 0) return dest;
  const march = u.order === 'move' && u._splitLane === false;
  const x = u.x + dir * MINION_SLOT_SPACING / 2;
  let shift = 0;
  const column = [];
  for (const ally of host.units) {
    if (ally === u || !ally.alive || ally.team !== u.team) continue;
    if (march && !ally.fountain && (ally.kind === 'tower' || ally.kind === 'inhibitor' || ally.kind === 'nexus')) {
      shift = Math.max(shift, buildingOffset(x, u, ally));
    }
    if (ally.kind !== 'minion' || ally.order !== 'attack') continue;
    const pos = host.posFrozen(ally);
    const gap = u.radius + ally.radius + 2;
    const ahead = (pos.x - u.x) * dir;
    if (ahead < -gap || ahead > Math.min(forward, gap + 42)) continue;
    column.push({ y: pos.y, gap, ahead });
  }
  const offset = u._laneOffset ?? 0;
  if (march) dest = { x, y: offset + (offset < 0 ? -shift : shift) };
  if (!column.length) return dest;
  let low = u.y, high = u.y, advance = forward;
  column.sort((a, b) => Math.abs(a.y - u.y) - Math.abs(b.y - u.y));
  for (const { y, gap, ahead } of column) {
    if (y + gap < low || y - gap > high) continue;
    low = Math.min(low, y - gap);
    high = Math.max(high, y + gap);
    advance = Math.min(advance, ahead - gap);
  }
  if (low === high) return dest;
  const preferLow = offset < 0;
  const y = u.y - low + (preferLow ? -10 : 10) < high - u.y ? low : high;
  return { x: u.x + dir * Math.max(10, advance), y };
}

export function tickMinion(host: MinionHost, u: SimUnit, dt: number, c: Aggro): void {
  tickControlTimers(u, dt);
  if(u._pain)tickPain(host.time,u,dt)
  // 同一攻击周期在 10/30/50 Hz 累减后可能留下微小正余量，不能因此多等一帧。
  if (u._atkCd < 1e-9) u._atkCd = 0;
  if (host.tickForcedMove(u)) return;

  if (cannotAttack(u, host.time)) {
    if (u.charm || (u.fearUntil ?? 0) > host.time) host.stepMovement(u, dt);
    return;
  }
  const target = pickMinionTarget(host, u, c);
  if (u.order === 'attack' || (u.target && u.target.$unit !== target?.id)) delete u._laneStep;
  if (target) {
    if (u.target?.$unit !== target.id) u.target = { $unit: target.id };
    if (host.distFrozen(u, target) <= minionReach(u, target)) {
      u.order = 'attack';
      u.dest = null;
      host.tryAttack(u, target);
      return;
    }
    u.dest = host.posFrozen(target);
    u.order = 'attackMove';
  } else {
    if (u.target || u.order === 'attackMove') u.dest = null;
    u.target = null;
    // 被挤过路点后直接走向下一点，避免转身往回挤。
    const dir = u.team === 0 ? 1 : -1;
    if (!u.dest || (u.dest.x - u.x) * dir <= u.radius * 0.5) {
      u.dest = u._splitLane === false && u._goal ? u._goal : host.nextWaypoint(u);
      u.order = u.dest ? 'move' : 'idle';
    }
  }
  const intended = u.dest;
  if (intended) u.dest = steerMinion(host, u, intended);
  host.stepMovement(u, dt);
  if (intended && u.dest && u.dest !== intended) u.dest = intended;
}

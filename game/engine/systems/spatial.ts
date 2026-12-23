/**
 * 空间与冻结坐标（R72 从 `GameWorld` 抽离）。
 *
 * - `freezePositions`：tick 开头冻结全场坐标，索敌与追击都读这份快照，与遍历顺序无关；
 * - `distFrozen` / `posFrozen`：基于快照的距离与位置读取，快照缺失时退回实时坐标；
 * - `dist`：纯几何距离；
 * - `clampSeparatedWalls`：分离后的墙体夹取（线段版，见注释）。
 *
 * 快照容器 `snapPos` 仍归 `GameWorld` 所有，本模块只通过宿主读写，不反向依赖世界。
 */
import type { SimUnit } from '../world.ts';

export interface SpatialHost {
  readonly units: readonly SimUnit[];
  readonly snapPos: Map<number, { x: number; y: number }>;
  readonly time: number;
  canWalk(x: number, y: number): boolean;
  /** 墙体夹取所需的 `resolveWallCollision` 调用，世界层提供规则视图 */
  wallCollision(from: { x: number; y: number }, to: { x: number; y: number }, u: SimUnit): { x: number; y: number };
}

/**
 * tick 开头冻结一份全场坐标。
 *
 * 不加这一步，`for (const u of this.units)` 的数组顺序就成了游戏规则：
 * 先被处理的单位先移动，后处理的单位会按**移动后**的坐标去锁定目标。
 * 冻结之后，一帧之内所有索敌都基于同一份坐标，与遍历顺序无关。
 */
export function freezePositions(host: SpatialHost): void {
  const snap = host.snapPos;
  snap.clear();
  for (const u of host.units) snap.set(u.id, { x: u.x, y: u.y });
}

/** 用快照坐标算距离（索敌/射程判定用）；快照缺失时退回实时坐标 */
export function distFrozen(
  host: Pick<SpatialHost, 'snapPos'>,
  a: { id: number; x: number; y: number },
  b: { id: number; x: number; y: number },
): number {
  const pa = host.snapPos.get(a.id) ?? a;
  const pb = host.snapPos.get(b.id) ?? b;
  return Math.hypot(pa.x - pb.x, pa.y - pb.y);
}

/**
 * 用快照坐标取位置。追击目标点也必须走这里，否则目标有没有移动仍取决于遍历顺序。
 */
export function posFrozen(
  host: Pick<SpatialHost, 'snapPos'>,
  u: { id: number; x: number; y: number },
): { x: number; y: number } {
  return host.snapPos.get(u.id) ?? { x: u.x, y: u.y };
}

export function dist(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * 分离之后的墙体夹取（线段版）。
 *
 * 用线段版（`from` → `to`）而不是点版：JarvanIV 的环按线段首次相交夹取，
 * 点版（`from === to`）线段长度 0，环约束会直接失效。
 * 夹回后的点若落在不可行走处就放弃这一次夹取：宁可这一帧越界，也不要把单位塞进栅格障碍。
 */
export function clampSeparatedWalls(host: SpatialHost, beforePos: Map<number, { x: number; y: number }>): void {
  if (beforePos.size === 0) return;
  for (const u of host.units as SimUnit[]) {
    const from = beforePos.get(u.id);
    if (!from || (from.x === u.x && from.y === u.y)) continue;
    const cl = host.wallCollision(from, { x: u.x, y: u.y }, u);
    if (cl.x === u.x && cl.y === u.y) continue;
    if (!host.canWalk(cl.x, cl.y)) continue;
    u.x = cl.x;
    u.y = cl.y;
    u.netX = cl.x;
    u.netY = cl.y;
    u.netPositionTime = host.time;
  }
}

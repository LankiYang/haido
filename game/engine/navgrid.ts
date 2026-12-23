/**
 * 导航栅格 + 兵线路径 —— 两份数据都直接来自游戏自己的资源，不是拟合值。
 *
 * **栅格**：`assets/map/navigation.bin`（本仓库 `site/lol-assets/<release>/assets/map/`），
 * 就是客户端读的那份高度场 + flags 栅格。布局见 `data/map.json` 的 `navgrid.bufferLayout`：
 *   偏移 0            `Float32Array(count)`  每格高度（native 单位）
 *   偏移 count*4      `Uint16Array(count)`   每格 flags，bit1（mask 2）= 不可行走
 *   `count = columns × rows = 248 × 237 = 58,776`，合计 352,656 字节。
 * 实测文件字节数与 `navgrid.expectedByteSize` 完全吻合（解码验证见 `test/navgrid.check.ts`）。
 *
 * ⚠ **逻辑平面 → 原生平面必须先换算**：原生帧相对逻辑帧旋转了约 44°
 * （`coordinateSystem.direction = [0.7198, 0.6942]`），拿 (x,y) 直接当行列会得到一份
 * 看似合理但完全错误的可走区。换算公式见 `cellIndex()`。
 *
 * **兵线**：`data/map.json` 的 `minions.lanes[0].waypoints`（14 个实测路径点）。
 * 原包注明「服务端推兵线时按 index 递增走点」—— 所以这里是行军路径，不是装饰数据。
 * 实测路径本身两侧并不对称（贴红方基地的点偏 x +14），因此红方一律取蓝方路径的镜像
 * （`x → MID_X*2 - x`），与 `layout.ts` 的 `symmetrize()` 同一个思路：对齐实测数据里的
 * 两侧偏差，否则刚刚修好的兵线镜像性会被路径分叉重新破坏。
 */

import {gameData,navSource,navigationBytes} from './data-source.ts'
import {retreatTarget} from '../shared/geometry.ts'
import type { Team } from '../shared/network.ts';

const MAP_FILE = 'map.json';
/** 静态根：<repo>/site（与 main.ts 的默认静态根一致） */

export interface NavClamp {
  x: readonly [number, number];
  y: readonly [number, number];
}

export interface Navigation {
  /** 是否真的载入到了栅格数据。false 时 `canWalk()` 恒为 true，调用方应改走合成分支 */
  readonly grid: boolean;
  /** 有导航数据时的位置夹取范围（原包 `logicalClamp`） */
  readonly clamp: NavClamp;
  /** 无导航数据时的合成地图边界（原包 `syntheticClamp`） */
  readonly synthetic: NavClamp;
  /** 逻辑坐标 (x,y) 是否可走；越界按阻挡处理 */
  canWalk(x: number, y: number): boolean;
  /** 该点所在格的高度（native 单位）；越界或未载入返回 `heightFallback` */
  height(x: number, y: number): number;
  /** 该点所在格的栅格下标；越界返回 -1 */
  cellIndex(x: number, y: number): number;
  /** 栅格下标是否可走（越界 false） */
  walkableCell(i: number): boolean;
  /** 栅格下标 → 该格中心的**逻辑**坐标 */
  cellCenter(i: number): { x: number; y: number };
  readonly columns: number;
  readonly rows: number;
  /** 栅格在逻辑平面的覆盖范围（四角反算），供自测核对用 */
  readonly extent: NavClamp;
  readonly source: string;
}

interface MapData {
  walkRules: {
    logicalClamp: { x: [number, number]; y: [number, number] };
    syntheticClamp: { x: [number, number]; y: [number, number] };
    heightFallback: number;
  };
  navgrid: {
    const: { minX: number; minZ: number; cellSize: number; columns: number; rows: number };
    blockedFlagMask: number;
    heightFallback: number;
  };
  coordinateSystem: {
    constants: { origin: [number, number, number]; direction: [number, number]; scale: number };
  };
  spawns: { heroes: { team: number; x: number; y: number }[] };
  minions: { lanes: { waypoints: { index: number; x: number; y: number }[] }[] };
}

/** map.json 缺失时的兜底常量（数值来自 map.json 本身，写死只为不让服务端起不来） */
const FALLBACK_MAP: MapData = {
  walkRules: {
    logicalClamp: { x: [5, 3195], y: [-400, 400] },
    syntheticClamp: { x: [65, 3135], y: [-212, 212] },
    heightFallback: -180,
  },
  navgrid: {
    const: { minX: 403.4114074707031, minZ: 318.9910888671875, cellSize: 50, columns: 248, rows: 237 },
    blockedFlagMask: 2,
    heightFallback: -180,
  },
  coordinateSystem: {
    constants: { origin: [936, -106, 1060], direction: [0.719773742778708, 0.694208728846253], scale: 4.742809854137102 },
  },
  spawns: { heroes: [{ team: 0, x: 40, y: -56 }, { team: 1, x: 3160, y: -56 }] },
  minions: { lanes: [{ waypoints: [] }] },
};

let mapCache: MapData | null = null;
function mapData(): MapData {
  if (mapCache) return mapCache;
  try {
    mapCache = JSON.parse(gameData(MAP_FILE)) as MapData;
  } catch (e) {
    console.warn(`[navgrid] ${MAP_FILE} 载入失败，退回内置常量: ${(e as Error).message}`);
    mapCache = FALLBACK_MAP;
  }
  return mapCache;
}

/** 逻辑平面的镜像轴 = 双方英雄出生点的中点（实测 40 与 3160 → 1600） */
let midCache: number | null = null;
export function midX(): number {
  if (midCache !== null) return midCache;
  const h = mapData().spawns?.heroes ?? [];
  const a = h.find((s) => s.team === 0);
  const b = h.find((s) => s.team === 1);
  midCache = a && b ? (a.x + b.x) / 2 : 1600;
  return midCache;
}

/**
 * 兵线路径点（按 x 升序 = 蓝方推进方向）。
 * 红方返回**逐点镜像**后的同一份表，顺序不变 —— 于是「队内第 k 个路径点」两侧严格镜像。
 */
let laneCache: readonly { x: number; y: number }[] | null = null;
const laneByTeam: (readonly { x: number; y: number }[] | null)[] = [null, null];
export function laneWaypoints(team: Team): readonly { x: number; y: number }[] {
  const hit = laneByTeam[team];
  if (hit) return hit;
  if (!laneCache) {
    const wps = mapData().minions?.lanes?.[0]?.waypoints ?? [];
    laneCache = [...wps].sort((a, b) => a.x - b.x).map((p) => ({ x: p.x, y: p.y }));
  }
  const mid = midX();
  return (laneByTeam[team] = team === 0 ? laneCache : laneCache.map((p) => ({ x: 2 * mid - p.x, y: p.y })));
}

/**
 * 撞墙兜底用：取 x 最接近的那个路径点（原包只比 x、不看 y，原样保留）。
 * 迭代顺序固定，并列时取更靠前的点 —— 必须确定性，否则两侧会分叉。
 */
export function nearestWaypointByX(team: Team, x: number): { x: number; y: number } | null {
  const lane = laneWaypoints(team);
  let best: { x: number; y: number } | null = null;
  let bestD = Infinity;
  for (const p of lane) {
    const d = Math.abs(p.x - x);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/**
 * 一步位移的落地判定 —— **逐字照搬原包 `walkStep` 尾部的四档降级**，抽出来是为了让
 * `world.ts` 与自测共用同一份实现（之前 world.ts 里是猜的矩形夹取，英雄会卡在桥中间）。
 *
 * 顺序：整步 → 只动 x → 只动 y → 沿最近 waypoint 竖直绕行；最后夹到原包的夹取范围。
 * 「只动 x / 只动 y」就是贴墙滑行；第四档是两侧都撞墙时的兜底（只比 x 找 waypoint、只推 y）。
 * 无栅格数据时走合成地图分支（原包 `clamp(65,3135)` / `clamp(-212,212)`）。
 */
export function resolveStep(
  nav: Navigation,
  team: Team,
  x: number,
  y: number,
  nx: number,
  ny: number,
  stepLen: number,
  walk?: (x: number, y: number) => boolean,
): { x: number; y: number } {
  const cl = (v: number, r: readonly [number, number]) => Math.min(r[1], Math.max(r[0], v));
  const ok = walk ?? ((px: number, py: number) => nav.canWalk(px, py));
  if (!nav.grid) {
    return { x: cl(nx, nav.synthetic.x), y: cl(ny, nav.synthetic.y) };
  }
  let rx = x;
  let ry = y;
  if (ok(nx, ny)) {
    rx = nx;
    ry = ny;
  } else if (ok(nx, y)) {
    rx = nx;
  } else if (ok(x, ny)) {
    ry = ny;
  } else {
    const wp = nearestWaypointByX(team, x);
    if (wp) {
      const tryY = y + Math.sign(wp.y - y) * stepLen;
      if (ok(x, tryY)) ry = tryY;
    }
  }
  return { x: cl(rx, nav.clamp.x), y: cl(ry, nav.clamp.y) };
}

/**
 * 把「想去的点」夹到可走区（R30）。
 *
 * 动机：客户端发来的落点可能在地图边界外或不可走处 —— 实测 `attackMove(x+900)` 会落到
 * x=4060，而可走区在 x≈3195 就结束了。`resolveStep` 的四档降级里，最后一档是
 * 「只推 y」，当 dy 恰好为 0 时它返回的仍是原坐标 ⇒ 英雄带着 `dest` **永久停在边界上**
 *（实测卡死 161 帧 / 5.5 s，`order` 一直是 `attackMove`）。
 *
 * 做法：先把点夹进逻辑边界，再从该点沿「目标 → 起点」的直线回退，取第一个可走点。
 * 只做直线回退、不做寻路 —— 绕障碍由 `resolveStep` 的贴墙滑行负责（与原包同口径）。
 * 返回 `reachable:false` 表示这条直线一个可走点都没有，调用方应保留原目标（滑行仍可能有效）。
 */
export function clampTargetToWalkable(
  nav: Navigation,
  from: { x: number; y: number },
  to: { x: number; y: number },
  walk?: (x: number, y: number) => boolean,
): { x: number; y: number; reachable: boolean } {
  const ok = walk ?? ((px: number, py: number) => nav.canWalk(px, py));
  const cl = (v: number, r: readonly [number, number]) => Math.min(r[1], Math.max(r[0], v));
  const bounds = nav.grid ? nav.clamp : nav.synthetic;
  const tx = cl(to.x, bounds.x);
  const ty = cl(to.y, bounds.y);
  if (ok(tx, ty)) return { x: tx, y: ty, reachable: true };
  const retreat = () => {
    const point=retreatTarget(from,{x:tx,y:ty},ok)
    return point ? {...point,reachable:true} : {x:from.x,y:from.y,reachable:false}
  }
  if (tx===from.x && ty===from.y) return retreat()
  // R41：落点落在建筑碰撞圈里时，沿 from→to 直线回退会一路退到 from（点塔等于原地不动）。
  // 只在**导航本身可走、但被建筑碰撞圈挡住**时做环搜索；地图边界外的点保持旧的直线回退，
  // 否则会把测试/客户端发来的越界坐标横移到地图内某个意外位置。
  if (!nav.canWalk(tx, ty)) return retreat()
  for (let r = 2; r <= 400; r += 2) {
    let best: { x: number; y: number } | null = null;
    let bestFrom = Infinity;
    for (let k = 0; k < 24; k++) {
      const a = (Math.PI * 2 * k) / 24;
      const px = tx + Math.cos(a) * r;
      const py = ty + Math.sin(a) * r;
      if (!ok(px, py)) continue;
      const fd = Math.hypot(px - from.x, py - from.y);
      if (fd < bestFrom) {
        bestFrom = fd;
        best = { x: px, y: py };
      }
    }
    if (best) return { ...best, reachable: true };
  }
  // 兜底：保留原直线回退（地图边界/极窄走廊）
  return retreat()
}


let cached: Navigation | null = null;

/**
 * 载入导航数据（进程内缓存）。栅格缺失时返回一个 `grid: false` 的对象，
 * 调用方按原包的「无 navigation」分支走合成边界，不会崩。
 */
export function loadNavigation(): Navigation {
  if (cached) return cached;
  const map = mapData();
  const g = map.navgrid.const;
  const { origin, direction, scale } = map.coordinateSystem.constants;
  const fallbackH = map.navgrid.heightFallback ?? map.walkRules.heightFallback;
  const clamp: NavClamp = { x: [...map.walkRules.logicalClamp.x], y: [...map.walkRules.logicalClamp.y] };
  const synthetic: NavClamp = { x: [...map.walkRules.syntheticClamp.x], y: [...map.walkRules.syntheticClamp.y] };

  const bin = navSource();
  /** 没有栅格时的降级对象：canWalk 恒真，调用方走合成边界分支 */
  const degraded = (source: string): Navigation => {
    if (source) console.warn(`[navgrid] ${source}，退回合成地图边界`);
    return (cached = {
      grid: false,
      clamp,
      synthetic,
      canWalk: () => true,
      height: () => fallbackH,
      cellIndex: () => -1,
      walkableCell: () => false,
      cellCenter: () => ({ x: 0, y: 0 }),
      columns: g.columns,
      rows: g.rows,
      extent: { x: [clamp.x[0], clamp.x[1]], y: [clamp.y[0], clamp.y[1]] },
      source: source ? `(${source})` : '(无栅格)',
    });
  };
  if (!bin) return degraded('未找到 navigation.bin');

  const buf = navigationBytes(bin);
  const count = g.columns * g.rows;
  if (buf.length !== count * 6) return degraded(`navigation.bin 大小 ${buf.length} ≠ 期望 ${count * 6}`);

  const heights = new Float32Array(buf.buffer, buf.byteOffset, count);
  const flags = new Uint16Array(buf.buffer, buf.byteOffset + count * 4, count);
  const mask = map.navgrid.blockedFlagMask;

  /** 逻辑 (x,y) → 原生 (nx,nz) → 栅格下标；越界 -1 */
  function cellIndex(x: number, y: number): number {
    const nx = origin[0] + (x * direction[0] - y * direction[1]) * scale;
    const nz = origin[2] + (x * direction[1] + y * direction[0]) * scale;
    const col = Math.floor((nx - g.minX) / g.cellSize);
    const row = Math.floor((nz - g.minZ) / g.cellSize);
    if (col < 0 || col >= g.columns || row < 0 || row >= g.rows) return -1;
    return row * g.columns + col;
  }

  // 栅格四角反算回逻辑平面，自测里用来核对它确实盖住 clamp 范围
  const toLogical = (nx: number, nz: number) => {
    const X = (nx - origin[0]) / scale;
    const Z = (nz - origin[2]) / scale;
    return { x: X * direction[0] + Z * direction[1], y: -X * direction[1] + Z * direction[0] };
  };
  const corners = [
    toLogical(g.minX, g.minZ),
    toLogical(g.minX + g.columns * g.cellSize, g.minZ),
    toLogical(g.minX, g.minZ + g.rows * g.cellSize),
    toLogical(g.minX + g.columns * g.cellSize, g.minZ + g.rows * g.cellSize),
  ];

  const extX: [number, number] = [Math.min(...corners.map((c) => c.x)), Math.max(...corners.map((c) => c.x))];
  const extY: [number, number] = [Math.min(...corners.map((c) => c.y)), Math.max(...corners.map((c) => c.y))];

  cached = {
    grid: true,
    clamp,
    synthetic,
    cellIndex,
    canWalk(x: number, y: number): boolean {
      const i = cellIndex(x, y);
      // 越界按阻挡处理。夹取矩形 x∈[5,3195] y∈[-400,400] 的四角**本来就在栅格之外**
      // （栅格是原生空间的轴对齐矩形，转到逻辑平面是个转 ~44° 的矩形），但自测证明
      // 从桥心沿可走格铺开永远走不到栅格边界（test/nav.check.ts），所以那里不会有
      // 玩家能撞上的「看不见的墙」。
      return i >= 0 && (flags[i]! & mask) === 0;
    },
    height(x: number, y: number): number {
      const i = cellIndex(x, y);
      return i >= 0 ? heights[i]! : fallbackH;
    },
    walkableCell(i: number): boolean {
      return i >= 0 && i < count && (flags[i]! & mask) === 0;
    },
    cellCenter(i: number): { x: number; y: number } {
      const row = Math.floor(i / g.columns);
      const col = i - row * g.columns;
      return toLogical(g.minX + (col + 0.5) * g.cellSize, g.minZ + (row + 0.5) * g.cellSize);
    },
    columns: g.columns,
    rows: g.rows,
    extent: { x: extX, y: extY },
    source: bin.slice(bin.lastIndexOf('lol-assets')),
  };
  return cached;
}

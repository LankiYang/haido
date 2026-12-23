/**
 * 炮台（R65 从 `GameWorld` 抽离）。
 *
 * 入口 / 取消 / 发射 / 飞行推进 / 落地记录。飞行阶段由服务端逐帧搬英雄本体
 * （客户端对 `cannonLandings` 只做表现，不做位移）。
 *
 * 所有事件与门禁语义沿用原实现；只通过 `CannonHost` 读写世界状态。
 */
import { clampTargetToWalkable, type Navigation } from '../navgrid.ts';
import type { SimCannonFlight, SimCannonLanding, SimUnit } from '../world.ts';

/**
 * 客户端离线模式自己的炮台常量表 `var _s={...}`（@char 3166705）。
 *
 * ⚠ `_s.` 的访问直方图只出现 3 个：`range`(2) / `radius`(1) / `useRange`(2)。
 * `speed` / `damage` / `apRatio` / `adRatio` / `cooldown` / `aimTimeout` / `minFlight` /
 * `maxFlight` **各 0 个消费点** —— 它们在客户端**不产生任何行为**，真服的真实数值无法验证。
 * 所以下面这几个是**我方模拟参数**，不是还原；`aimTimeout` 语义完全未知，**不据此实现瞄准超时**。
 */
const CANNON = {
  /** 射程。客户端**有**消费：`Math.hypot(target.x - source.x, target.y - source.y) <= range` */
  range: 1500,
  /** 飞行时长 = clamp(距离 / speed, minFlight, maxFlight)；客户端 0 消费 */
  speed: 900,
  minFlight: 0.65,
  maxFlight: 4,
};

/**
 * 两个炮台入口坐标 —— 客户端 `km(i,e)` 原文就是 `{x: e ? 3010 : 190, y: 100}`，
 * 之后会过 `navigation.snap(x,y)`。`navgrid.ts` 没有 `snap` 的等价函数，
 * 本轮**不自己编吸附逻辑**，直接用入口坐标（README 记为缺口）。
 */
const CANNON_ENTRY = [{ x: 190, y: 100 }, { x: 3010, y: 100 }] as const;

/**
 * 落地记录的保留时长（秒）。
 *
 * 客户端只在 `Number.isFinite(at) && at <= time && time - at <= 1` 时播落地特效，
 * 超过 1 秒才送到就是**永久丢失**。取比 1s 更大的余量（自选，>1 是硬要求）。
 */
const CANNON_LANDING_LINGER = 1.5;

/**
 * 非法落点的错误横幅文案。取自客户端自己的提示语（@3173275）；
 * ⛔ **真服发什么文案无证据**（客户端只是 `M.message || "落点无效"` 地兜底显示）。
 */
const CANNON_RANGE_ERROR = '落点超出射程';

export interface CannonHost {
  readonly time: number;
  readonly nav: Navigation;
  readonly cannonFlights: SimCannonFlight[];
  readonly cannonLandings: SimCannonLanding[];
  heroOf(peerId: number): SimUnit | undefined;
  unit(id: number): SimUnit | undefined;
  nextCannonId(): string;
}

export function cannonEnter(host: CannonHost, peerId: number, team: number): boolean {
  const u = host.heroOf(peerId);
  if (!u) return false;
  const entry = CANNON_ENTRY[team ? 1 : 0];
  u.cannonState = { phase: 'aim', x: entry.x, y: entry.y };
  return true;
}

export function cannonCancel(host: CannonHost, peerId: number): boolean {
  const u = host.heroOf(peerId);
  if (!u || !u.cannonState) return false;
  u.cannonState = null;
  return true;
}

/**
 * 发射。门禁：`cannonState?.phase === 'aim'`，否则拒绝（不报错、不改状态）。
 * 射程从施法者单位当前坐标量；非法落点返回错误文案，由 `store.ts` 回给该连接。
 */
export function cannonLaunch(host: CannonHost, peerId: number, x: number, y: number): string | null {
  const u = host.heroOf(peerId);
  if (!u) return null;
  const st = u.cannonState;
  if (!st || st.phase !== 'aim') return null;
  const dist = Math.hypot(x - u.x, y - u.y);
  if (!Number.isFinite(dist) || dist > CANNON.range) return CANNON_RANGE_ERROR;
  // 落点先夹到可走区：弹道终点、落地特效、英雄落点三处用同一个坐标。
  const land = clampTargetToWalkable(host.nav, u, { x, y });
  const tx = land.reachable ? land.x : x;
  const ty = land.reachable ? land.y : y;
  u.dest = null;
  u.order = 'idle';
  u.target = null;
  u.cannonState = { phase: 'flight', x: tx, y: ty };
  const flight = Math.min(CANNON.maxFlight, Math.max(CANNON.minFlight, dist / CANNON.speed));
  host.cannonFlights.push({
    id: host.nextCannonId(), // 必须 string：客户端 `yy()` 硬校验 id 类型
    x: tx,
    y: ty,
    until: host.time + flight,
    team: u.team,
    _unitId: u.id,
    _startAt: host.time,
    _fromX: u.x,
    _fromY: u.y,
  });
  return null;
}

/**
 * 炮弹推进：飞行中把人沿弹道搬过去，到 `until` 落地并清拥有者的 `cannonState`。
 * 返回新的 `cannonFlights` / `cannonLandings` 数组。
 */
export function tickCannon(host: CannonHost): {
  flights: SimCannonFlight[];
  landings: SimCannonLanding[];
} {
  let flights = host.cannonFlights;
  const landings = host.cannonLandings;
  if (flights.length) {
    const flying: SimCannonFlight[] = [];
    for (const f of flights) {
      const u = host.unit(f._unitId);
      const mine = !!u && u.cannonState?.phase === 'flight';
      if (f.until > host.time) {
        flying.push(f);
        if (mine) {
          const span = f.until - f._startAt;
          const p = span > 0 ? Math.min(1, Math.max(0, (host.time - f._startAt) / span)) : 1;
          u.x = f._fromX + (f.x - f._fromX) * p;
          u.y = f._fromY + (f.y - f._fromY) * p;
          u.dest = null; // 飞行期间不吃任何走路指令，位置只由这里写
        }
        continue;
      }
      // 落地：flight 与 landing **共用同一个 id** —— 客户端两侧是两套独立的去重表。
      landings.push({
        id: f.id,
        x: f.x,
        y: f.y,
        at: f.until,
        _until: f.until + CANNON_LANDING_LINGER,
      });
      if (mine) {
        u.x = f.x;
        u.y = f.y;
        u.dest = null;
        u.order = 'idle';
        u.target = null;
        u._stuck = 0;
        u.cannonState = null;
      }
    }
    flights = flying;
  }
  const keptLandings = landings.length ? landings.filter((l) => l._until > host.time) : landings;
  return { flights, landings: keptLandings };
}
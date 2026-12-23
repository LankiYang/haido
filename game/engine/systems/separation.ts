/**
 * 单位体积分离（R61 从 `GameWorld` 抽离）。
 *
 * 只推**移动者**、不推对方：tick 按数组序逐个处理，双向推会让「谁先被处理」变成游戏规则。
 * 英雄之间互不阻挡（原版 LoL 的观感）；建筑只当障碍、永远不当主动方。
 *
 * 推出去后若落点不可行走，依次退化为「只推 x」「只推 y」，全不行就保持推之前的位置。
 * 软墙夹取（Jarvan 环 / 莫德凯撒死域）由调用方在 `after` 回调里执行。
 */
import type { SimUnit } from '../world.ts';

const SEPARATION_EPS = 0.01;

export interface SeparationState {
  readonly units: SimUnit[];
  readonly time: number;
  canWalk(x: number, y: number): boolean;
}

export function separateUnits(
  state: SeparationState,
  step: number,
  after?: (beforePos: Map<number, { x: number; y: number }>) => void,
): void {
  // 分离前的坐标：分离最后要把位移重新夹回软墙（JarvanIV 环 = 线段、莫德凯撒死域 = 点收束）。
  const beforePos = new Map<number, { x: number; y: number }>();
  // 单遍不够：一帧里把所有单位各推一次，后处理的单位可能被推到**已处理完**的单位身上
  // （簇里会稳定残留半重叠，实测最差 -27）。跑几遍让它收敛；三遍已经覆盖实测最差的三体挤堆。
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (const u of state.units) {
      // 不动的单位（建筑）只当障碍、不当主动方：把建筑推开会破坏 `layout.ts` 的实测布局。
      if (!u.alive || (u.kind !== 'hero' && u.kind !== 'minion')) continue;
      // 站定攻击的小兵保持攻击位置，由正在移动的单位绕行，避免接触后持续挤动。
      if (u.kind === 'minion' && u.order === 'attack' && !u.dest) continue;
      // R37/R39：dash / forcedMove 中的单位位置由位移段定，分离不能把它推离轨迹。
      if (u.dash || u.forcedMove) continue;
      const bx = u.x;
      const by = u.y;
      if (pass === 0) beforePos.set(u.id, { x: bx, y: by });
      // 滑动距离用「这一帧本来能走多远」：`speed` 是总数（含装备/减速后的当前值）。
      // 只在第一遍给滑动量：切向滑动是**追赶辅助**（绕过挡路的塔），不是分离手段。
      const stepLen = pass === 0 ? Math.min(20, (u.speed ?? 0) * step) : 0;
      const p = pushOut(state, u, stepLen);
      if (p.x !== bx || p.y !== by) {
        u.x = p.x;
        u.y = p.y;
        u.netX = p.x;
        u.netY = p.y;
        u.netPositionTime = state.time;
        moved = true;
      }
    }
    if (!moved) break;
  }
  after?.(beforePos);
}

function pushOut(state: SeparationState, u: SimUnit, stepLen: number): { x: number; y: number } {
  const ox = u.x;
  const oy = u.y;
  let x = ox;
  let y = oy;
  // 行进意图：决定沿切线往哪边滑。没有 dest（原地普攻 / 待机）时不滑，只做径向推开。
  const mx = u.dest ? u.dest.x - ox : 0;
  const my = u.dest ? u.dest.y - oy : 0;
  const ml = Math.hypot(mx, my);
  for (const o of state.units) {
    if (o === u || !o.alive) continue;
    // R37/R39：位移中的单位不参与体积分离（既不被推，也不推别人）
    if (o.dash || o.forcedMove) continue;
    if (u.kind === 'hero' && o.kind === 'hero') continue;
    // 同队「英雄 × 小兵」互不阻挡（两个方向都不挡）：原版里英雄可以自由穿过己方小兵，
    // 否则站在兵线后面就动不了。⚠ 这条豁免**只**覆盖英雄×小兵。
    const heroMinion =
      (u.kind === 'hero' && o.kind === 'minion') || (u.kind === 'minion' && o.kind === 'hero');
    if (heroMinion && (u.team === o.team || u.spin || o.spin)) continue;
    const minD = u.radius + o.radius;
    const dx = x - o.x;
    const dy = y - o.y;
    const d = Math.hypot(dx, dy);
    if (d >= minD) continue;
    // 完全重合时给一个**确定**方向，不用随机数（会打破对称性自测）。
    // R37：英雄用「朝自家方向」而不是 id 哈希 —— 突进正好落在目标圆心时（位移层会出现），
    // 哈希方向在左右镜像局里是**同一个绝对方向**，两侧会被同向推开（实测镜像和偏 108）。
    const hashAngle = ((u.id * 2654435761) % 360) * (Math.PI / 180);
    const nx = d > 1e-6 ? dx / d : u.kind === 'hero' ? (u.team === 0 ? -1 : 1) : Math.cos(hashAngle);
    const ny = d > 1e-6 ? dy / d : u.kind === 'hero' ? 0 : Math.sin(hashAngle);
    const push = minD - d + SEPARATION_EPS;
    const px = x + nx * push;
    const py = y + ny * push;
    if (state.canWalk(px, py)) {
      x = px;
      y = py;
    } else if (state.canWalk(px, y)) {
      x = px;
    } else if (state.canWalk(x, py)) {
      y = py;
    }
    // 三个候选都不可行走时**什么都不做**：`x`/`y` 此时仍是这一次推之前的值。
    // 沿切线补一段滑动：只有径向推开会让「目标点在障碍正后方」的单位**永远停住**。
    if (ml > 1e-6 && stepLen > 0) {
      const tx = -ny;
      const ty = nx;
      const s = mx * tx + my * ty >= 0 ? 1 : -1;
      const slide = Math.min(stepLen, ml) * 0.75;
      const sx = x + tx * s * slide;
      const sy = y + ty * s * slide;
      if (state.canWalk(sx, sy)) {
        x = sx;
        y = sy;
      }
    }
  }
  return { x, y };
}
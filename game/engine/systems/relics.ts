/**
 * 地面遗物回复（R64 从 `GameWorld` 抽离）。
 *
 * 英雄踩到遗物点时按最大生命/法力 8% 回复，并推一条 `+N` 飘字；遗物进入 30 秒冷却。
 * 只读写传入的视图，不反向依赖 `GameWorld`。
 */
import type { SimUnit } from '../world.ts';

const RELIC_RADIUS = 40;
const RELIC_COOLDOWN = 30;

export interface Relic {
  x: number;
  y: number;
  worldY: number;
  ready: number;
}

export interface RelicFloater {
  id: number;
  x: number;
  y: number;
  z: number;
  text: string;
  side: number;
  age: number;
}

export interface RelicHost {
  readonly time: number;
  readonly units: readonly SimUnit[];
  readonly relics: Relic[];
  allocId(): number;
  pushFloater(f: RelicFloater): void;
}

export function tickRelics(host: RelicHost): void {
  for (const u of host.units) {
    if (!u.alive || u.kind !== 'hero') continue;
    for (const r of host.relics) {
      if (r.ready > host.time) continue;
      if (Math.hypot(u.x - r.x, u.y - r.y) > RELIC_RADIUS) continue;
      const heal = u.maxHp * 0.08;
      u.hp = Math.min(u.maxHp, u.hp + heal);
      if (!u.noMana && u.maxMp) u.mp = Math.min(u.maxMp, (u.mp ?? 0) + u.maxMp * 0.08);
      r.ready = host.time + RELIC_COOLDOWN;
      // `side` 是**数字** ±1（客户端 `n = i.side || 1` 直接参与速度乘法）；方向本身只是左右镜像，
      // 源站取哪一侧无从取证，这里按队伍取符号。`age` 由 `reapFloaters()` 每 tick 推进。
      host.pushFloater({
        id: host.allocId(),
        x: u.x,
        y: u.y,
        z: 35,
        text: `+${Math.round(heal)}`,
        side: u.team === 0 ? -1 : 1,
        age: 0,
      });
    }
  }
}
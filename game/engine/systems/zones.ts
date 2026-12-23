/**
 * 区域系统（R45 从 `GameWorld` 抽离）。
 *
 * 边界：只负责 zone 的**创建、`age` 推进、过期摘除、放逐字段还原与 wire 投影**。
 * `spawnZoneForCast` 仍在世界层 —— 它要读技能 DataValues、写 `u.spin` / `u.classicRealmId`
 * 并决定 `mfRain` / `windwall` 等 kind 的额外字段，属于「技能 → 区域」的适配，
 * 不是区域生命周期本身。
 *
 * 与 `systems/movement.ts` / `systems/projectiles.ts` 同一原则：逐字搬移、零行为变化；
 * `test/r43-movement-parity.check.ts` 已把 zones 纳入逐帧 SHA-256 基线。
 */
import type { GameSnapshot } from '../../shared/network.ts';
import type { SimUnit } from '../world.ts';

/**
 * 地面区域（`zones`）的内部记录。
 *
 * ⚠ 这个类型的每一个 wire 键都是**有读点**的，不是照抄一份 schema 摆着看：
 *   - `kind`：客户端按它分支画法（`bundle@4429072` 起，10 种已实现的 kind 都有专属分支）；
 *   - `x/y/r`：圈形区域的位置与半径（**地图单位**，口径见 `ZONE_BY_SLOT` 的注释）；
 *   - `duration` / `age`：`age < duration` 是**有效性判据**，规则层与客户端都在用
 *     （`age` 由本模拟每帧推进；源站 `zones` schema 里 `age` 是 100% 键）；
 *   - `classicRealmId`：死域用（客户端**读**它，我们目前发的恒 `0` —— 死域的「域 id」是记在
 *     **单位**身上的 `classicRealmId`，见 `SimUnit.classicRealmId`）；
 *   - `source`：`{$unit}` 指向施法者。
 * R33 新增（都绑定在具体 kind 上，不是恒发键）：
 *   - `start` / `until`：**绝对游戏时刻**（秒），只给 `mfRain`。客户端
 *     `bundle@4470870` 的判据是 `if(l.kind!=="mfRain"||a<l.start||a>=l.until)continue;`，
 *     其中 `a=e.time`（同段 `Su.update(e){let t=this.vfx,a=e.time;...}`，@4470635）
 *     ⇒ 两个字段与 `game.time` 同一时钟，不是相对 `age` 的偏移。
 *   - `explodeAt`：只给 `jhinTrap`，客户端 `Nf()`（`bundle@4424015`）与 @4425228
 *     （`n.explodeAt>0?"detonate":...`）判「已炸」并改播 `detonate`。我们只做
 *     「已放置、未炸」⇒ 恒 0。
 * `_realm` / `_state` 是**内部**字段（`_` 前缀 ⇒ `wireZone()` 会剥掉），只为回收时用。
 */
export interface SimZone {
  id: number;
  source: { $unit: number };
  kind: string;
  x: number;
  y: number;
  r: number;
  duration: number;
  classicRealmId: number;
  age: number;
  /**
   * 放逐记录（**只为还原**）：谁被写进了这条死域、写之前是什么值。
   * 用**记录表**而不是「把旧值也写进 zone」是因为同一个域可能圈到多个单位，
   * 且每个单位的旧值可能不同（有的本来就是 `undefined`）。
   */
  _realm?: { id: number; prev: number | undefined }[];
  /** 只为 `zoneEnd` 事件能带上 `state`（源站 combatEvent 的 `state` 是 100% 键） */
  _state?: string;
  arm?:number;
  _ground?:import('../kits/fields.ts').GroundEffect;
  _drift?:{x:number;y:number;dx:number;dy:number};
  _wall?: {halfWidth:number;halfDepth:number};
  _light?: {damage:number;linger:number;slow:number};
  /** `karthusWall` 专用：线段两端（客户端读这 4 个键，**不读 `r`**） */
  ax?: number;
  ay?: number;
  bx?: number;
  by?: number;
  activeAt?: number;
  _crossings?:Set<number>;
  /** `mfRain` 专用：撒粒子的时间窗 `[start, until)`，**绝对**游戏秒（见类型头注释） */
  start?: number;
  until?: number;
  /** `jhinTrap` 专用：`>0` 时客户端改播 `detonate`；已放置未炸恒 0 */
  explodeAt?: number;
  /** `windwall` 专用：施法方向（客户端 `atan2` 读点） */
  dir?: { x: number; y: number };
  /** `windwall` 专用：原生特效名 */
  nativeEffect?: string;
  nativeHeight?: number;
  /** `zedShadow` 专用：可换位的起始时刻 */
  readyAt?: number;
}

/** 区域系统只读视图。 */
export interface ZoneWorld {
  readonly zones: SimZone[];
  unit(id: number): SimUnit | undefined;
}

/** 过期区域回调；世界层负责 `zoneEnd` 的客户端分支与事件发送。 */
export interface ZoneHooks {
  onZoneEnd(z: SimZone, caster: SimUnit | undefined): void;
}

export function spawnZone(
  zones: SimZone[],
  allocId: () => number,
  kind: string,
  caster: SimUnit,
  at: { x: number; y: number },
  r: number,
  duration: number,
  extra?: Partial<SimZone>,
): SimZone {
  const zone: SimZone = {
    id: allocId(),
    source: { $unit: caster.id },
    kind,
    x: at.x,
    y: at.y,
    r,
    duration,
    classicRealmId: 0,
    age: 0,
    ...extra,
  };
  zones.push(zone);
  return zone;
}

/**
 * 推进 `age` 并摘除过期区域。
 *
 * ⚠ 调用点必须在 `tick()` **开头**（`this.time += step` 之后、任何移动之前），不能和
 * `reapDead` 一起放帧尾：规则层与客户端判有效性都用 `age < duration`，放帧尾会让墙/死域
 * **多活整整一帧**（本帧的移动判定会读到上一帧的 `age`）。
 */
export function reapZones(world: ZoneWorld, step: number, hooks: ZoneHooks): SimZone[] {
  if (!world.zones.length) return world.zones;
  for (const z of world.zones) {
    z.age+=step
    const path=z._drift
    if(!path)continue
    const f=1-(1-Math.min(1,z.age/.5))**3
    z.x=path.x+f*path.dx
    z.y=path.y+f*path.dy
    if(f===1)delete z._drift
  }
  const dead = world.zones.filter((z) => z.age >= z.duration);
  if (!dead.length) return world.zones;
  const alive = world.zones.filter((z) => z.age < z.duration);
  for (const z of dead) {
    if (z._realm) {
      for (const rec of z._realm) {
        const v = world.unit(rec.id);
        if (!v) continue;
        // 还原（而不是写 0）：`undefined` = 从未被放逐，与「刚出域」必须可区分
        if (rec.prev === undefined) delete v.classicRealmId;
        else v.classicRealmId = rec.prev;
      }
    }
    const caster = world.unit(z.source.$unit);
    hooks.onZoneEnd(z, caster);
  }
  return alive;
}

/**
 * 区域上 wire。**剥掉 `_` 前缀的键与 `undefined` 值**（`_realm` / `_state` 是内部字段，
 * 泄漏上去是 NaN 坐标级别的隐患）。
 *
 * 不发 `damage` / `arm` / `root` / `slowPercent` / `castToken`：源站采样里它们都**不是**
 * 100% 键（`damage` 只有 514/624 条有），而我们实现的这 10 种 kind 一个都不需要它们
 * —— 缺键时客户端有自己的回落分支。宁可不发，也不用 0/占位值冒充。
 */
export function wireZone(z: SimZone): GameSnapshot['zones'][number] {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(z)) {
    if (k.startsWith('_') || v === undefined) continue;
    out[k] = v;
  }
  return out as GameSnapshot['zones'][number];
}
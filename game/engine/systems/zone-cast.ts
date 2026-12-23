/**
 * 施法 → 地面区域（R52 从 `GameWorld` 抽离）。
 *
 * 负责 `hero:slot` 白名单里的 zone 生产者：半径/时长全部回查技能自己的数据，
 * 取不到就不开 zone，绝不用猜测值凑数。`spawnZone` 的生命周期在 `zones.ts`，
 * 本模块只做「技能数据 → 区域参数」的适配。
 *
 * `zoneStart` 事件仍由调用方（世界层宿主）发送，保持与抽离前同一顺序。
 */
import { nativeToMap, type SpellSpec } from '../spells.ts';
import type { SimUnit } from '../world.ts';
import type { SimZone } from './zones.ts';

/**
 * 白名单：**槽位 → 该槽开花时的取值来源**。
 *
 * 口径（**全程不写死数字**，一律回查技能自己的数据）：
 *   - `castRadius`：用 `SpellSpec.radiusByRank[rank-1]`。它**已经是地图单位**
 *     （`spells.ts` 里乘过 `nativeToMap() = 1 / meta.units.mapScale = 0.21084547573158785`）
 *     ⇒ 这里**不要再乘一次**。Lux E 实测 295 native → `62.199415`，与源站实样 `r=62.199` 吻合。
 *   - `dataValue`：原生值 × `nativeToMap()`。莫德凯撒死域实测 `ZoneRadius=1200` → `253.014571`。
 *   - `durationName`：**秒**，不缩放（Lux E 的 `SlowZoneDuration=5` 与源站实样 `duration=5` 吻合）。
 *
 * 不在白名单里的技能**什么都不做**（`spawnZoneForCast` 第一行就返回）：源站 21 种 kind 里
 * 只有这 10 种能取到「半径 + 时长」两个必需量，其余 8 种宁可不实现，也不用猜测值凑数。
 *
 * R33 新增的 6 种（逐条核过客户端读点，见 `tmp-deploy/R32-zones.md` §1）：
 *   - `trap`（Jinx E）：zoneStart 只读 `kind`+`duration`（@4503145 的分派三元式），
 *     快照里另载 3D 陷阱模型，模型缩放写死 `1.100000023841858`（@4498408）而**不读 `r`**
 *     ⇒ 半径只影响规则/绘制圈。
 *   - `vision`（Ashe E）：同一个分派式只读 `kind`+`duration`，无 `r` 读点。
 *   - `spin`（Garen E）：`updateSpinEffects`（@4499592）只读 `source.alive` / `source.spin` /
 *     `source.x,y`（判据 @4499653），连 `r` 都不读。
 *     ⚠ `source.spin<=0` 直接 `continue` ⇒ 开 zone 的同时必须写单位字段 `u.spin`，
 *     否则一个粒子都不播（写入与语义核实见 `spawnZoneForCast` 里 `kind === 'spin'` 那一段）。
 *   - `mfRain`（MF E）：读 `start`/`until`/`x`/`y`/`r`（@4470870），半径必须对
 *     （粒子撒在 `sqrt(c)*l.r*.92` 内）。
 *   - `teemoTrap`（Teemo R）：快照里载 `TeemoMushroom` 模型（创建 @4426058），缩放取模板
 *     `skinScale ?? 1.5`（@4426653），**不读 `r`、也不读 `TriggerRadius`/`ExplosionRadius`**。
 *     动画判据 `n.age < (n.arm ?? 1)`（@4426772），默认 1 秒正与 DataValue `ArmTime=1` 相等
 *     ⇒ 不补 `arm`。
 *   - `jhinTrap`（Jhin E）：载 `JhinTrap` 模型（创建 @4424531），缩放取模板 `skinScale ?? 2`
 *     （@4425128），同样不读 `r`；可见性 `Nf()` 用 `team ?? source.team`（我们靠 `source` 兜底）。
 */
export interface ZoneSpec {
  kind: string;
  radiusFrom: 'castRadius' | 'dataValue';
  /** `radiusFrom === 'dataValue'` 时读哪个 DataValue（按 `name` 匹配，不按键名） */
  radiusName?: string;
  durationName: string;
  /** 线段类区域（`karthusWall`）的宽度来源 */
  widthName?: string;
}

export const ZONE_BY_SLOT: Readonly<Record<string, ZoneSpec>> = Object.freeze({
  'Lux.2': { kind: 'lux', radiusFrom: 'castRadius', durationName: 'SlowZoneDuration' },
  'JarvanIV.3': { kind: 'jarvanWall', radiusFrom: 'castRadius', durationName: 'WallDuration' },
  'Mordekaiser.3': { kind: 'mordeRealm', radiusFrom: 'dataValue', radiusName: 'ZoneRadius', durationName: 'SpiritRealmDuration' },
  'Karthus.1': { kind: 'karthusWall', radiusFrom: 'castRadius', durationName: 'WallDuration', widthName: 'TT_WallWidth' },
  // R33：以下 6 条的半径**一律取英雄自己的 `castRadius`**（已由 `spells.ts` 换算成地图单位）。
  // 盖伦 E 的 7.3796（= 35 native）看着小，但那正是客户端数据里 `castRadius:[35,…]`
  // 的原值（bundle@1260706 的 `GarenE` 记录）；「325」是同一条记录里的
  // `castRangeDisplayOverride`（@1260651），是 UI 射程显示，不是半径 —— 不要拿它替换。
  'Jinx.2': { kind: 'trap', radiusFrom: 'castRadius', durationName: 'GrenadeDuration' },
  'Ashe.2': { kind: 'vision', radiusFrom: 'castRadius', durationName: 'VisionDuration' },
  'Garen.2': { kind: 'spin', radiusFrom: 'castRadius', durationName: 'Duration' },
  'MissFortune.2': { kind: 'mfRain', radiusFrom: 'castRadius', durationName: 'BaseDuration' },
  'Jhin.2': { kind: 'jhinTrap', radiusFrom: 'castRadius', durationName: 'TrapDuration' },
  // R38：亚索 W。客户端 `updateWindwallEffects`（@4499089）只读
  // `kind==="windwall"` / `dir` / `nativeEffect` / `duration` / `x,y`，不读 `r`；
  // 这里用 `BubbleRadius` 填 r（仅规则/调试用，不影响渲染）。
  'Yasuo.1': { kind: 'windwall', radiusFrom: 'dataValue', radiusName: 'BubbleRadius', durationName: 'WallLife' },
});

export interface ZoneCastHost {
  readonly time: number;
  unit(id: number): SimUnit | undefined;
  spawnZone(
    kind: string,
    caster: SimUnit,
    at: { x: number; y: number },
    r: number,
    duration: number,
    extra?: Partial<SimZone>,
  ): SimZone;
  pushCombatEvent(ev: Record<string, unknown>): void;
}

/**
 * 一次施法要不要开一朵地面区域。
 *
 * **取值全部回查技能自己的数据**，本函数里没有任何写死的半径/时长 —— 理由见
 * `ZONE_BY_SLOT` 的口径注释（照抄数字就等于自己编，而且 R23-D 正在改形状源）。
 *
 * 两道「读不出来就不做」的闸：`r` 与 `duration` 任一为空/非正就返回。
 * 这是**有意的**：源站 21 种 zone kind 里只有这 10 种两个量都取得到，硬凑一个猜测值
 * 会让客户端按错误的半径画圈。
 */
export function spawnZoneForCast(
  host: ZoneCastHost,
  u: SimUnit,
  heroId: string,
  slot: number,
  state: string,
  rank: number,
  spec: SpellSpec,
  aim: { x: number; y: number },
  targetId: number | undefined,
): void {
  const zs = ZONE_BY_SLOT[`${heroId}.${slot}`];
  if (!zs) return;

  // DataValue 按 `name` 的**值**匹配（不是按键名）：`{name, raw[7], byRank[5]}` 存在
  // `data.DataValues[]` 里，`spells.ts` 归一化时把 `raw` 抄进了 `values`，且是 **1 基**
  // （`values[rank]`，rank 从 1 数）。⚠ 用 `grep -c` 判断「某 DataValue 存不存在」是错的
  // （数的是行、子串包含会让两个计数互相冒充），必须这样按值定位。
  const dv = (name: string): number | null => {
    const hit = spec.resource?.DataValues?.find((d) => d.name.toLowerCase() === name.toLowerCase());
    const v = hit?.values?.[rank];
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };

  let r: number | null = null;
  if (zs.radiusFrom === 'castRadius') {
    // `radiusByRank` **已经是地图单位**（`spells.ts` 里乘过 nativeToMap()）⇒ 不再缩放。
    const arr = spec.radiusByRank;
    if (arr && arr.length) {
      const v = arr[Math.max(1, Math.min(arr.length, rank)) - 1];
      r = typeof v === 'number' && Number.isFinite(v) ? v : null;
    }
  } else {
    const native = zs.radiusName ? dv(zs.radiusName) : null;
    r = native === null ? null : native * nativeToMap();
  }
  const duration = dv(zs.durationName);
  if (r === null || !(r > 0) || duration === null || !(duration > 0)) return;

  const extra: Partial<SimZone> = { _state: state };
  if (zs.kind === 'mfRain') {
    // bundle@4470870：`if(l.kind!=="mfRain"||a<l.start||a>=l.until)continue;`，
    // `a=e.time` ⇒ 两个键都是**绝对游戏时刻**（与 `game.time` 同一时钟），不是 `age` 偏移。
    extra.start = host.time;
    extra.until = host.time + duration;
  } else if (zs.kind === 'jhinTrap') {
    // 客户端 @4425228：`n.explodeAt>0` ⇒ 播 `detonate`，否则 `idle`。我们只表达「已放置、
    // 未炸」的陷阱，没有爆炸/触发判定 ⇒ 发 0。注：源站 `zones` 采样并集里**没有**这个键
    // （R32 §2），发 0 与省略在客户端等价（`undefined > 0` 也是 false），这里选显式 0。
    extra.explodeAt = 0;
  } else if (zs.kind === 'karthusWall') {
    // ⚠ 朝向**没有任何源站实样**（源站 `zones` 采样里 0 条 karthusWall，也找不到写
    //   `ax/ay/bx/by` 的地方）⇒ 这里取「过落点、垂直于施法方向」这个**我们自己定的**口径，
    //   并已记进 GAP-INDEX。长度用本技能自己的 `TT_WallWidth[rank]`。
    const half = (zs.widthName ? dv(zs.widthName) : null) ?? 0;
    if (half > 0) {
      const dx = aim.x - u.x;
      const dy = aim.y - u.y;
      const len = Math.hypot(dx, dy);
      // 落点与自身重合时方向读不出来 ⇒ 退回施法者朝向（不是编一个角度）
      const ux = len > 1e-6 ? dx / len : Math.sin(u.facing ?? 0);
      const uy = len > 1e-6 ? dy / len : Math.cos(u.facing ?? 0);
      const h = (half * nativeToMap()) / 2;
      extra.ax = aim.x - uy * h;
      extra.ay = aim.y + ux * h;
      extra.bx = aim.x + uy * h;
      extra.by = aim.y - ux * h;
      extra.activeAt = host.time+spec.castTime;
    }
  } else if (zs.kind === 'windwall') {
    // R38：客户端风墙渲染读 `dir`（`atan2(s.x-l.x,s.z-l.z)`，s = x+dir.x）与
    // 资源包中风墙按技能等级分为 1 至 5，未带数字的基础名没有对应粒子。
    // `dir` 取施法方向；落点与自身重合时退回 facing。
    const dx = aim.x - u.x;
    const dy = aim.y - u.y;
    const len = Math.hypot(dx, dy);
    extra.dir = {
      x: len > 1e-6 ? dx / len : Math.sin(u.facing ?? 0),
      y: len > 1e-6 ? dy / len : Math.cos(u.facing ?? 0),
    };
    extra._wall = {halfWidth:(dv('Width')??320)*nativeToMap()/2,halfDepth:(dv('Thickness')??100)*nativeToMap()/2};
    extra.nativeEffect = 'Yasuo_Base_W_windwall' + rank;
    extra.nativeHeight = 100;
  }

  const zone = host.spawnZone(zs.kind, u, aim, r, duration, extra);
  if(zs.kind==='windwall'&&zone.dir){
    const dx=zone.x-u.x,dy=zone.y-u.y
    zone._drift={x:u.x,y:u.y,dx,dy}
    zone.x=u.x
    zone.y=u.y
  }
  if(zs.kind==='vision'&&spec.missileSpeed){
    const flight=Math.hypot(zone.x-u.x,zone.y-u.y)/spec.missileSpeed
    // 负 age 表示等待抵达。完整的视野时间从抵达算起。
    zone.age=-(spec.castTime+flight)
    host.pushCombatEvent({source:zone.source,hero:heroId,state,phase:'scout',
      from:{x:u.x,y:u.y},x:zone.x,y:zone.y,delay:spec.castTime,flight})
    return
  }
  if (zs.kind === 'spin') {
    // ⚠ 只开 zone **不够**：客户端 `updateSpinEffects`（@4499666）判据是
    //   `if(a.kind!=="spin"||!a.source.alive||a.source.spin<=0)continue;`
    //   ⇒ `source.spin` 不大于 0 就一个粒子都不播。所以这里必须同时写单位字段。
    //
    // `spin` 的语义（全 bundle 78 处 `spin` 命中里，单位 `spin` 的读点逐条核过）：
    //   - @2195441 `Garen:{2:i=>i.spin>0}`（技能按钮可用性）、
    //   - @3678048 `[2,e.spin>0]`（buff 图标）、@3680372 `t.spin>0`（重施判定）、
    //   - @4524792 `p.hero?.id==="Garen"&&p.spin>0?"e":…`（旋转期间锁 `e` 动画）、
    //   - @4499666 本特效。
    //   **一律是与 0 比较，没有布尔读取、也没有客户端递减** ⇒ 语义是「剩余的旋转秒数」，
    //   由服务端递减（本文件 `tick()` 的计时器块）。
    //   ⚠ 与 `classic.spin` **不是同一个字段**：后者是猴子 R 的 `{until,cancelAt}` 对象
    //   （@3247200 的 `Ne(e).spin?.until`、@3426069 的 `m.spin?.until`），挂在 `classic` 下。
    //
    // 数值口径：客户端只读 `>0`，量级**不可观测**（抓包里没有盖伦 E 的样本）⇒ 取本技能
    //   自己的 `Duration`（`values[rank]`，rank1 = 3）。这是「用技能数据填一个客户端看不见
    //   量级的字段」，不是猜；记一条 GAP：源站实际存的是不是 3 秒，无实机样本。
    u.spin = duration;
  }
  if (zs.kind === 'mordeRealm') {
    // 死域必须**同时**把 `classicRealmId` 写到施法者与目标身上：
    // `geometry.ts` 的收束是 `zones.find(c => c.id === realmId(unit))`，不写就永远匹配不上。
    const victims: SimUnit[] = [u];
    const t = typeof targetId === 'number' ? host.unit(targetId) : null;
    if (t && t !== u) victims.push(t);
    zone._realm = victims.map((v) => ({ id: v.id, prev: v.classicRealmId }));
    for (const v of victims) v.classicRealmId = zone.id;
  }
  host.pushCombatEvent({
    source: { $unit: u.id },
    hero: heroId,
    state,
    phase: 'zoneStart',
    zone: { id: zone.id, kind: zone.kind, duration: zone.duration, x: zone.x, y: zone.y },
    x: zone.x,
    y: zone.y,
  });
}
/**
 * geometry —— 碰撞 / 线段几何工具
 *
 * 来源：`game-20261017.js`（单行 minified）
 *
 * | 本文件导出                | 原函数 | 原偏移  |
 * |---------------------------|--------|---------|
 * | `segmentCircleFirstHit`   | `Ih`   | 3243114 |
 * | `resolveWallCollision`    | `qm`   | 3243389 |
 * | `resolveRealmClamp`       | `an`   | 2191804 |
 * | `realmId`                 | `qa`   | 2191718 |
 * | `sameRealm`               | `_0`   | 2191772 |
 * | `clamp`                   | `gp`   | 3797701 |
 * | `scaleToMeters`           | `oa`   | 3243699（`pf` @3264659 同体） |
 * | `scaleToUnits`            | `vr`   | 2542301（`Y9` @2306243 同体） |
 * | `dist`                    | `ra`   | 3243731（`I1` @2306205 / `O1` @2542329 / `qA` @3798851 同体） |
 *
 * 偏移均为**原始单行文件** `game-20261017.js` 的 `indexOf` 结果。
 * 改写点见 `README.md`；表达式本身逐字保留。
 */
import type { RulesGame, RulesUnit, Vec } from './deps.ts';

/* ------------------------------------------------------------------ *
 * 标量 / 距离
 * ------------------------------------------------------------------ */

/** 原 `gp=(i,e,t)=>Math.max(e,Math.min(t,i))` @3797701 */
export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * 原 `vr=i=>i.mapConfig?.scale||2` @2542301（`Y9` @2306243 是同一个 lambda）
 * 游戏单位 → native 单位。`scale` 实测 4.742809854137102。
 */
export function scaleToUnits(game: RulesGame): number {
  return game.mapConfig?.scale || 2;
}

/**
 * 原 `oa=i=>1/(i.mapConfig?.scale||2)` @3243699（`pf` @3264659 是同一个 lambda）
 * native 单位 → 游戏单位。
 */
export function scaleToMeters(game: RulesGame): number {
  return 1 / (game.mapConfig?.scale || 2);
}

/** 原 `ra` @3243731 / `I1` @2306205 / `O1` @2542329 / `qA` @3798851：都是同一个 `Math.hypot(dx,dy)` */
export function dist(a: Vec, b: Vec): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/* ------------------------------------------------------------------ *
 * 线段 vs 圆
 * ------------------------------------------------------------------ */

/**
 * 原 `Ih(i,e,t,a)` @3243114 —— 线段 `from→to` 与圆 `(center, radius)` 的**首个**交点参数。
 *
 * 语义（照搬，未改名参数以免混淆）：
 *   `i`=线段起点, `e`=线段终点, `t`=圆心, `a`=半径
 *   返回 `[0,1]` 区间内最小的根；无交点返回 `null`。
 *
 * 注意原式用二次方程 `r t² + c t + m = 0` 求根（`r` 是线段长度的平方），
 * 与"先归一化方向再解"等价，但**数值路径不同**，故逐字保留。
 */
export function segmentCircleFirstHit(from: Vec, to: Vec, center: Vec, radius: number): number | null {
  const n = to.x - from.x;
  const l = to.y - from.y;
  const s = from.x - center.x;
  const o = from.y - center.y;
  const r = n * n + l * l;
  if (r < 1e-12) return null;
  const c = 2 * (s * n + o * l);
  const m = s * s + o * o - radius * radius;
  const p = c * c - 4 * r * m;
  if (p < 0) return null;
  const u = [(-c - Math.sqrt(p)) / (2 * r), (-c + Math.sqrt(p)) / (2 * r)].filter((d) => d >= 0 && d <= 1);
  return u.length ? Math.min(...u) : null;
}

/**
 * 原 `qm(i,e,t,a)` @3243389 —— 单位位移的碰撞收束。
 *
 * 输入：`game`、`unit`、`from`（单位当前位置）、`to`（积分出的候选落点）。
 * 处理两类约束，顺序与原来一致：
 *  1. JarvanIV 的 `jarvanWall` 环形 zone：把落点沿 `from→to` 拉回到环外（留 `0.002` 余量）；
 *     站在环内时把环半径**减去**单位半径，站环外时**加上** —— 于是"墙体有内外两侧"。
 *     `Math.max(2, o)` 保证半径不为 0。
 *  2. 交给 `resolveRealmClamp`（Mordekaiser 大招死域收束）。
 *
 * 原实现里 `n={...a}` 是浅拷贝（避免改到调用方对象），这里保留同样语义。
 */
export function resolveWallCollision(game: RulesGame, unit: RulesUnit, from: Vec, to: Vec): Vec {
  let p: Vec = { ...to };
  for (const l of game.zones || []) {
    if (l.kind !== 'jarvanWall' || (l.age as number) >= (l.duration as number)) continue;
    const inside = Math.hypot(from.x - l.x, from.y - l.y) < l.r;
    const o = l.r + (inside ? -1 : 1) * ((unit.radius || 0) + 4);
    const r = segmentCircleFirstHit(from, p, l, Math.max(2, o));
    if (r !== null) {
      const c = Math.max(0, r - 0.002);
      p = { x: from.x + (p.x - from.x) * c, y: from.y + (p.y - from.y) * c };
    }
  }
  return resolveRealmClamp(game, unit, p);
}

/* ------------------------------------------------------------------ *
 * 死域（Mordekaiser R）分域
 * ------------------------------------------------------------------ */

/** 原 `qa=i=>i?.classicRealmId??i?.source?.classicRealmId??0` @2191718 */
export function realmId(u: RulesUnit | null | undefined): number {
  return (u?.classicRealmId as number) ?? ((u?.source as { classicRealmId?: number } | undefined)?.classicRealmId) ?? 0;
}

/** 原 `_0=(i,e)=>!i||!e||qa(i)===qa(e)` @2191772 */
export function sameRealm(a: RulesUnit | null | undefined, b: RulesUnit | null | undefined): boolean {
  return !a || !b || realmId(a) === realmId(b);
}

/**
 * 原 `an(i,e,t)` @2191804 —— 把落点收束进该单位所在死域。
 *
 * `realmId` 为 0（不在任何死域）直接返回原点；否则找同 id、`kind==="mordeRealm"`、
 * 尚未过期的 zone，超出 `r - unit.radius` 就沿半径方向拉回圆周。
 */
export function resolveRealmClamp(game: RulesGame, unit: RulesUnit, p: Vec): Vec {
  const a = realmId(unit);
  if (!a) return p;
  const zone = (game.zones || []).find(
    (c) => c.id === a && c.kind === 'mordeRealm' && (c.age as number) < (c.duration as number),
  );
  if (!zone) return p;
  const l = p.x - zone.x;
  const s = p.y - zone.y;
  const o = Math.hypot(l, s);
  const r = zone.r - (unit.radius || 0);
  return o <= r ? p : { x: zone.x + (l / o) * r, y: zone.y + (s / o) * r };
}

/* ================================================================== *
 * 命中几何：官方半径 / cone 角度（R7 取证）
 *
 * 证据（全部可复现，偏移 = `site/lol-assets/bootstrap/game-fiora-fix-20261017.js`
 * 的 latin1 字符偏移）：
 *
 * 1) `castRadius:[…]` —— 每条技能记录里紧邻 `castRange` 的平铺字段。
 *    例：Volley(Ashe W) @1127420 `castRadius:[100,…],castConeAngle:20,castConeDistance:1200`。
 *    **已知抽进 `data/heroes.json`（字段名 `castRadius`）。**
 *
 * 2) **客户端自己的 AoE 半径口径**（UI 目标指示器构建器 `m5` @3278379）：
 *      ```
 *      let a=ji(i,e.index)?.data;
 *      c = o.find(m=>m.__type==="TargeterDefinitionAoe");
 *      if(c) return {shape:"area", range:s, radius:(a.castRadius?.[1]||100)*l, texture:…};
 *      ```
 *    `l = i.nativeUnitsMultiplier || .5`。即 **AoE 半径 = `castRadius[1]`**，缺省兜 100。
 *
 * 3) ~~`mTargeterDefinitions[].overrideRadius`~~ —— **⛔ 已裁定为「不参与取值」。**
 *    精确探针（`tmp-deploy/R7-radius-priority-probe3.mjs`，总协调人跑）：
 *    **`overrideRadius` 全包 46 处，全部是数据字面量 `overrideRadius:{mPerLevelValues:…}`，
 *    代码读取 0 处。** 客户端真正选指示器贴图用的是旁边的 **`textureRadiusOverrideName`**
 *    （全包 52 处），从不当数字读。
 *    ⇒ 它只是**指示器贴图半径**，不是结算半径。**不要拿它当半径兜底**（那是编造）。
 *
 *    客户端真正算半径只有两处，都用 `castRadius`：
 *      `bundle@3278379`（`m5`，通用 AoE 分支）
 *        `let a=ji(i,e.index)?.data; … c=o.find(m=>m.__type==="TargeterDefinitionAoe");
 *         if(c) return {shape:"area",range:s,radius:(a.castRadius?.[1]||100)*l,…}`
 *      `bundle@3279086`（兜底分支）
 *        `return {shape:"area",range:s,radius:(i.hero.id==="Ezreal"?35:a.castRadius?.[1]||100)*l}`
 *    ⚠ 偏移口径：本文件用的是**锚点原文的 `indexOf`**（`radius:(a.castRadius?.[1]||100)*l`
 *    → 3278379；`a.castRadius?.[1]||100)*l}}` → 3279086）。总协调人的探针在同一表达式上
 *    记作 @3278389 / @3279088（锚点取的子串不同，同一条代码）。两套都指向同一处，不必改。
 *    ⚠ 注意早退顺序：`hs(...).startsWith("Self")` / `hs(...)==="Unit"` **先返回**
 *    `{shape:"range"}` —— **Unit 形状根本走不到 `castRadius` 那一行**。
 *
 * 4) 客户端逐英雄硬编码表（`Ph` @3236286 / `m5` @3276316 起的分派表）——
 *    `DrMundo` 下标 1 → `{shape:"range",range:325*t}` @3276636
 *    （**DrMundo W 自 AoE 半径 325**，而 data 里 `castRadius` 是 `null`）；
 *    `Jhin` 下标 3 → `{shape:"cone",range:3500*t,width:4041*t}` @3277529
 *    （与 coneRange 3500 交叉吻合）；
 *    `Alistar` → `mf(i,0,"AoERadius",375)`（读名为 `AoERadius` 的 DataValue，兜底 375）。
 *    ⚠ `Darius` 下标 0 的 `{shape:"range",range:425*t}` 是**射程不是半径** —— 别拿它当 Q 的
 *      AoE 半径（Q 的 `castRadius` 是 `null`，本轮结论是「无半径证据」）。
 *
 * 5) **cone 角度**：权威字段是 `TargeterDefinitionCone.coneAngleDegrees`（配 `coneRange`）。
 *    ⚠ **`castConeAngle`（平铺字段）不是它的可靠副本** —— 实测反例：
 *      MissFortune.Q `castConeAngle:60`（bundle@1557095）而 cone targeter 是 **30°/435**；
 *      Yone.W `castConeAngle:55`（bundle@244891）而 cone targeter 是 **40°/700**。
 *    只在 Darius.E / Chogath.W / MissFortune.R 三处恰好同值。
 *    ⇒ **不要拿 `castConeAngle` 当命中角度**，它只作交叉验证（同值时才提）。
 *
 *    ⚠⚠ **别把缺口说成「heroes.json 抽不到 `castConeAngle`」—— 那是错的。**
 *    实测（`tmp-deploy/R7-coneangle-actual.mjs` / `R7-ccangle-count.mjs`）：`castConeAngle`
 *    **就在 heroes.json 里**，形态是**顶层标量键**（不在 `data` 下，也非逐级数组）：
 *    **204 个技能槽位全都有这个键** —— **20 个是数字、184 个 `null`、0 个 `undefined`**；
 *    20 个数字里 **14 个是 0**、非零只有 **6 个**
 *    （Ashe.W 20 / Darius.E 25 / MissFortune.Q 60 / MissFortune.R 17 / Chogath.W 28 / Yone.W 55）。
 *    它之所以在，是因为抽取器的 `SPELL_KEEP`（`extract-heroes.ts:379`）**收了它**，
 *    并在 `extract-heroes.ts:833` 平铺出来。
 *    真正的缺口只有一处：`targeterSummary` 的 KEYS 少了 `coneAngleDegrees`/`coneRange`（下一段）。
 *    ⇒ 修法是在 `extract-heroes.ts:441` 的 KEYS 里**补两个 targeter 键**，
 *      **不是**往哪个白名单里补 `castConeAngle`（它已经在里面了）。
 *
 *    ⚠ **命名陷阱**：抽取函数叫 **`targeterSummary()`**（`:439`），
 *    但落盘到 heroes.json 的字段名是 **`data.targeterGeometry`**（`:455`
 *    `out.targeterGeometry = targeterSummary(...)`）。**函数名 ≠ 落盘名** ——
 *    照着「targeterSummary」去 grep heroes.json 会扑空。引用时写成
 *    「`extract-heroes.ts:439 targeterSummary()` → heroes.json `data.targeterGeometry`」。
 *
 *    ⚠ **bundle 48 条 vs heroes.json 20 条 ≠ 漏抽**（已查清，勿立假缺口）：
 *    bundle 里 `castConeAngle:<n>` 字面量共 **48 条**（非零 13），而 heroes.json 只留 20 个数字。
 *    差额来自 heroes.json **每槽位只留一条规范化记录**，bundle 里同一槽位还带它的
 *    missile / passive / 第二段记录：Ashe 的 `Volley` + `VolleyRank2..5` **5 条各 20**、
 *    Galio Q 一族（`GalioQ`/`GalioQMissile`/`GalioQMissileR`/`GalioQSuper`）、
 *    Irelia E 一族（`IreliaE`/`IreliaE2`/`IreliaESecondary`/`IreliaEMissile`）；
 *    另有非槽位记录 `YasuoPassive` / `JhinPassiveReload` / `HeraldLeapAttack` /
 *    `HeraldSpinAttack` / `LuxUltimateSkinElementMissile` / `MissFortuneBulletEMPTY`(23) /
 *    `YasuoWMovingWallEnemy`(22.32) / **`RivenIzunaBlade`(22)**。
 *    ⚠ **准确说法是「`RivenIzunaBlade` 这条记录不属于 heroes.json 保留的槽位」**，
 *    **不是**「Riven 不在 heroes.json 里」—— Riven **在表里**（4 个槽位 Q/W/E/R，
 *    这 4 条的 `castConeAngle` 全是 `null`）。heroes.json 每英雄只留 4~5 个**主技能槽位**，
 *    bundle 里的 missile / passive / 派生段 / 第二段记录不进表 ⇒ 从 22 只能推出
 *    「它不在保留槽位里」，推不出「英雄不存在」（verify-formula 复核订正）。
 *    逐条归因（48/48）见 `tmp-deploy/R7-ccangle-rec3.mjs`。
 *    ⚠ 归因正则须同时容忍 `recordHash:"{hex}"` 与 `recordHash:"Characters/…"`（路径式）
 *    两种写法，只认哈希式会有 31/48 落到「未归类」（我和 verify-formula 各栽过一次）。
 *    ⇒ heroes.json 的 20 是**规范化后的每槽位一条**，不是抽取丢失。
 *
 *    ⚠ README §4.2-③ 说「`TargeterDefinitionCone` 不含角度字段」是**抽取器的锅**：
 *    `tools/server/tools/extract-heroes.ts:439 targeterSummary()` 的 KEYS 白名单
 *    （该函数的产物落盘为 heroes.json 的 `data.targeterGeometry`，见 `:455`）
 *    `['constraintRange','overrideRadius','lineWidth','splineWidth','castRange','radius',
 *      'length','width','angle','mRadius','mWidth']`
 *    **没有 `coneAngleDegrees` / `coneRange`**，所以角度在 heroes.json 里被丢掉了，源数据一直在。
 *    （`perRankValues` 见 `extract-heroes.ts:430`；补白名单是 `R7-geometry-wire.md` 接线项 2。）
 *
 *    **cone 的判定 gate**：`targeterGeometry` 里**存在 `TargeterDefinitionCone`**，
 *    且 `targetType` 不在 `Unit`/`Direction`/`TargetOrLocation` 里
 *    —— 后半条照搬客户端 `m5` @3278379 的早退：`hs(...)==="Unit"` 时直接返回
 *    `{shape:"range"}`，**根本不读 radius**。所以 Unit 形状技能的 cone targeter 不参与命中几何。
 *
 * 6) **cone 的官方空间模型**（唯一一处客户端真的自己算 cone 几何：Sett W `vl` @2564692）：
 *      ```
 *      Ws = Xe.Sett.spells.SettW.data.mClientData.mTargeterDefinitions
 *             .find(i=>i.__type==="TargeterDefinitionCone")
 *      vl = Object.freeze({range:Ws.coneRange, angle:Ws.coneAngleDegrees,
 *        farHalfWidth: Ws.coneRange*Math.tan(Ws.coneAngleDegrees*Math.PI/360),   // @2564768
 *        nearHalfWidth:80, centerHalfWidth:40, …})
 *      ```
 *    `angle*PI/360` = 半角（度→弧度），`farHalfWidth = range*tan(半角)`
 *    ⇒ **cone 以瞄准方向为中心，张角 ±angleDeg/2**。
 *    扇形渲染器 @3282461 同口径：`if(s.shape==="sector"){let c=s.angle/2;
 *    for(u=0..48){let d=-c+s.angle*u/48; …}}` —— 从 `-angle/2` 扫到 `+angle/2`。
 *    `shape:"cone"` 在客户端是**矩形贴图**（@3284650 `this.place(parts[0],
 *    c.x+dir.x*range/2, c.y+dir.y*range/2, s.width, s.range)`），`s.width` 是手调的
 *    贴图宽度、**不由角度推导** —— 所以别拿 `width` 反推角度。
 * ================================================================== */

/** `targeterGeometry` 元素（抽取器 `targeterSummary` 的产物，字段已裁剪） */
export interface TargeterGeometryEntry {
  type?: string | null;
  /** `{mPerLevelValues:[…]}` 展平后的逐级数组（下标 1 == 1 级） */
  overrideRadius?: number[];
  constraintRange?: number[];
  lineWidth?: number[];
  [k: string]: unknown;
}

/** 技能规格里与命中几何有关的字段子集（`spells.ts` 的 `SpellSpec` 是它的超集） */
export interface GeometrySpec {
  /** 客户端 `hs()` 给出的形状（`spells.ts` 叫 `targetType`） */
  targetType?: string | null;
  /** 原始平铺字段，**约定 (A)**（下标 1 == 1 级）；heroes.json 里逐级恒定 */
  castRadius?: number[] | null;
  castConeAngle?: number | null;
  /** `heroes.json` 的 `castRangeByRank`，**约定 (B)**（下标 0 == 1 级） */
  castRange?: number[] | null;
  /** 原始字段，**约定 (A)** */
  castRangeDisplayOverride?: number[] | null;
  mLineWidth?: number | null;
  targeterGeometry?: TargeterGeometryEntry[] | null;
  [k: string]: unknown;
}

/**
 * ⚠ **本仓库里同时存在两套「1 级」下标约定，别混用。**
 *
 * **(A) 原始 bundle 数组：下标 `1` == 1 级。**
 * 依据 `m5` 的 `a.castRadius?.[1]`、`vl` 的 `nn.castRangeDisplayOverride[1]`、
 * `Gs=(i,e,t=1,a=0)=>…values?.[t]??a`（默认 `t=1`）。
 * → 用 {@link bundleRankValue}。本文件只对**直接从 bundle 抄下来的**数组用它。
 *
 * **(B) `data/heroes.json` 里已归一的数组：下标 `0` == 1 级。**
 * 依据抽取器 `tools/extract-heroes.ts:430 perRankValues`：
 * `arr.length >= 6 ? arr.slice(1,6) : arr.slice(0,5)` —— 长度 ≥6 的原始数组**砍掉首项**
 * 后固定 5 项（rank 1..5）。所以 `targeterGeometry[].overrideRadius` / `lineWidth` /
 * `constraintRange` 与 `castRangeByRank` 都已经是下标 0 == 1 级。
 * 与 `src/sim/cast.ts:391 atRank`（`values[clamp(rank,1,len)-1]`）同口径。
 * → 用 {@link rankValue}。
 *
 * ⚠ 唯一的例外：`castRadius` 是**平铺原始字段**（未经 `perRankValues`），
 * 长度 7，属约定 (A)。但它**逐级恒定**（实测 153 个数组、0 个逐级变化），
 * 所以两套约定取到同一个数。**这条是实测结论，不是想当然** —— 见
 * `test/geometry.check.ts` 的 B 段断言。
 *
 * ⚠ **口径说明（153 的射程）**：`153` 是 **`heroes.json` 英雄技能槽位**口径
 * （204 个技能槽位里 153 个带 `castRadius` 数组）。**全包 `castRadius:[` 字面量是 686 处**
 * （`tmp-deploy/R7-scope-note2.mjs`；`castRadius` 字样共 713 次，另 2 次是读取点
 * `castRadius?.[`）。两个数不矛盾，是不同范围；引用时必须连范围一起说。
 *
 * 实测（`tmp-deploy/R7-rankchk.mjs` / `R7-conv2.mjs` / `R7-scope-note5.mjs`）：
 * `overrideRadius` **按 targeter 类型拆开是 17 处 `TargeterDefinitionAoe` + 1 处
 * `TargeterDefinitionArc`（Diana.Q）＝ 18 处**，全逐级恒定；本文档提到「17」时一律指
 * **AoE 口径**（半径来源只可能出在 Aoe 上，Arc 那一处不参与半径判定，故 18 与 17 不冲突）。
 * `castRangeByRank` 仅 3 处逐级变化
 * （Garen.W / Sett.Q / DrMundo.E / RiftHerald.Q / RiftHerald.W / BaronNashor.E / Jax.R 全 0）。
 * 换句话说：**改错下标在今天不会改变任何数值** —— 所以它必须靠断言守，不能靠数值巧合守。
 */

/** 约定 (B)：`heroes.json` 已归一数组，下标 `0` == 1 级 */
export function rankValue(arr: readonly number[] | null | undefined, rank: number): number | null {
  if (!arr || !arr.length) return null;
  const i = Math.max(1, Math.min(arr.length, Math.trunc(rank) || 1)) - 1;
  const v = arr[i];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** 约定 (A)：原始 bundle 数组，下标 `1` == 1 级 */
export function bundleRankValue(arr: readonly number[] | null | undefined, rank: number): number | null {
  if (!arr || arr.length < 2) return null;
  const i = Math.max(1, Math.min(arr.length - 1, Math.trunc(rank) || 1));
  const v = arr[i];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** 半径来源分档（写进 `source` 便于审计；见文件头 1)..4) 的编号） */
export type RadiusSource =
  | 'spec.castRadius' // 1)+2)：客户端 `m5` @3278379/@3279086 的口径，**唯一**结算半径来源
  | 'clientHardcode'; // 4)：客户端逐英雄硬编码表（data 里 castRadius 为 null 时）

export interface ResolvedRadius {
  radius: number;
  source: RadiusSource;
  /** `source` 的证据偏移（bundle latin1 字符偏移） */
  evidence: string;
}

/**
 * 客户端硬编码的**自 AoE 半径**（data 里 `castRadius` 为 `null` 时的唯一来源）。
 * 键 = `<heroId>.<slot>`（Q/W/E/R）。
 * 全部逐字来自 `m5` @3276316 起的分派表。
 */
export const CLIENT_HARDCODED_RADIUS: Readonly<Record<string, ResolvedRadius>> = Object.freeze({
  // if(i.hero.id==="DrMundo"&&e.kind==="skill"&&e.index===1)return{shape:"range",range:325*t}
  'DrMundo.W': { radius: 325, source: 'clientHardcode', evidence: 'bundle@3276636' },
});

// ⚠ 偏移口径：本文件所有 `bundle@N` 都钉在**原始** bundle 上 —— fnv1a 37f7cef1 / 4553489 字节
//   （与 data/*.json 的基线同一口径）。但 site/lol-assets/bootstrap/game-fiora-fix-20261017.js
//   已于 2026-10-20 经 R12-d 本地化（2 处绝对 CDN URL 改同源相对路径）而**短 38 字节**（4553451）。
//   换算：原始 < 2303863 不变；[2303863, 3166930) 减 27；≥ 3166930 减 38。
//   原始副本：同目录 game-fiora-fix-20261017.js.bak-r12d（内容 = _recon2/game-20261017.js）。

/**
 * 客户端硬编码的 **cone 参数**（角度，度；range 为 native 单位）。
 * 键 = `<heroId>.<slot>`。用于 `castConeAngle` / `targeterGeometry` 都给不出的槽位。
 */
export interface ConeHardcode {
  angleDeg: number;
  range: number;
  /** 近端半宽（Sett W 的 `nearHalfWidth:80`）；0 = 纯三角形 */
  nearHalfWidth?: number;
  evidence: string;
  /** 交叉验证来源 */
  corroboration?: string;
}

export const CLIENT_HARDCODED_CONE: Readonly<Record<string, ConeHardcode>> = Object.freeze({
  // ⚠ 表里的 `angleDeg` / `range` 逐字来自 bundle 的 **`TargeterDefinitionCone`**
  //   字段 `coneAngleDegrees` / `coneRange`（heroes.json 因抽取器白名单漏项而拿不到，
  //   见文件头 5)）。**不要**改用 `castConeAngle`。

  // bundle@1445729 `coneAngleDegrees:25,coneRange:535`（cone 字面量 @1445763）
  // 交叉验证：castConeAngle@1444790=25（**同值**，属巧合而非通例）
  'Darius.E': { angleDeg: 25, range: 535, evidence: 'bundle@1445729 coneAngleDegrees:25,coneRange:535', corroboration: 'castConeAngle@1444790=25（同值）' },

  // bundle@1727694 `coneAngleDegrees:28,coneRange:675`（cone 字面量 @1727728）
  'Chogath.W': { angleDeg: 28, range: 675, evidence: 'bundle@1727694 coneAngleDegrees:28,coneRange:675', corroboration: 'castConeAngle@1726683=28（同值）' },

  // bundle@1577484 `coneAngleDegrees:17,coneRange:1400`（cone 字面量 @1577615）
  'MissFortune.R': { angleDeg: 17, range: 1400, evidence: 'bundle@1577484 coneAngleDegrees:17,coneRange:1400', corroboration: 'castConeAngle@1576433=17（同值）' },

  // bundle@1622181（JhinR 记录内）：coneAngleDegrees:28, coneRange:3500
  // 交叉验证：m5 @3277529 `return{shape:"cone",range:3500*t,width:4041*t}`
  'Jhin.R': { angleDeg: 28, range: 3500, evidence: 'bundle@1622181 coneAngleDegrees:28,coneRange:3500', corroboration: 'bundle@3277529' },

  // bundle@967340（CamilleW 记录内）：外层 coneAngleDegrees:35, coneRange:650
  //（内层 @967469 是 35/325，取外层）
  // 交叉验证：`pl` @3265364 `if(i.hero.id==="Camille")return[0,650,800,475][e]`
  'Camille.W': { angleDeg: 35, range: 650, evidence: 'bundle@967340 coneAngleDegrees:35,coneRange:650（外层）', corroboration: 'bundle@3265364' },

  // bundle@1422894（SettW 记录内）：coneAngleDegrees:27, coneRange:805（cone 字面量 @1423021）
  // 客户端**唯一**一处自算 cone 几何 `vl` @2564692 就读这两个字段：
  //   farHalfWidth = coneRange*Math.tan(coneAngleDegrees*Math.PI/360)  @2564768，nearHalfWidth:80
  // ⚠ Sett.W 的 `targetType` 是 `Location` 不是 `Cone` ⇒ 靠「有 cone targeter」这条 gate 才可达
  'Sett.W': { angleDeg: 27, range: 805, nearHalfWidth: 80, evidence: 'bundle@1422894 coneAngleDegrees:27,coneRange:805', corroboration: 'bundle@2564678 vl' },

  // bundle@245886（YoneW 记录内）：coneAngleDegrees:40, coneRange:700（cone 字面量 @245920）
  // ⚠ 同样是 `targetType='Location'` + cone targeter，靠 gate 可达。
  // ⚠ 反例记录：它的 `castConeAngle:55`（@244891）**不等于** 40 —— 别用平铺字段
  'Yone.W': { angleDeg: 40, range: 700, evidence: 'bundle@245886 coneAngleDegrees:40,coneRange:700', corroboration: 'castConeAngle@244891=55（**不同值**，故不采用）' },

  // bundle@3236392：Akali 走客户端专用函数 `Ph` @3236286
  //   `e===0?{shape:"sector",range:550*t,angle:Math.PI/2}`
  // 扇形渲染器 @3282461 证 `s.angle` 是**全角（弧度）** ⇒ 90°。
  // ⚠ **豁免条目**：Akali.Q 的 targeter 是 [Range, Line]，**没有 cone targeter**，
  //   所以它过不了 gate —— 保留是因为 `Ph` 直接给出了 sector 几何（客户端自画）。
  //   交叉验证：AkaliQ 记录 @544396 `castRange:[550,…]`
  'Akali.Q': { angleDeg: 90, range: 550, evidence: 'bundle@3236392 Ph {shape:"sector",range:550*t,angle:Math.PI/2}', corroboration: 'bundle@544396 castRange:[550,…]（无 cone targeter，gate 豁免）' },

  // m5 @3276726 `if(i.hero.id==="ElderDragon"&&e.kind==="skill"&&e.index===0)return{shape:"cone",range:750*t,angle:53}`
  // ⚠ **硬编码豁免条目**：ElderDragon.Q 没有 cone targeter，但有客户端**直接**给出的
  //   cone 几何（与 DrMundo W 的 325 同一档证据）。保留。
  'ElderDragon.Q': { angleDeg: 53, range: 750, evidence: 'bundle@3276726 m5 {shape:"cone",range:750*t,angle:53}', corroboration: '无 cone targeter（硬编码豁免）' },

  // ⛔ 已删除 `Ashe.W`：原条目 angleDeg:20 / range:1200 **站不住**。
  //    (a) AsheW 的 targeter 是 7×`TargeterDefinitionLine` + 1×`TargeterDefinitionRange`，
  //        **0 个 `TargeterDefinitionCone`**；全包 20 处 `coneAngleDegrees` 的取值集合
  //        {17,22,22.32,23,25,27,28,30,35,40,45,50} 里**没有 20**。
  //    (b) 原 range 1200 取自 `castConeDistance` —— 正是本文件自己声明「不是臂长」的字段。
  //    ⇒ Ashe.W 现在解析为 `point`（缺口），见 `R7-geometry-wire.md`。
});

/**
 * 解析 AoE 圆半径（**native 单位**）。
 *
 * 优先级（R7 裁定 1：`castRadius` 优先，`overrideRadius` 彻底出局）：
 *   ① `spec.castRadius` —— 客户端 `m5` @3278379 / @3279086 唯一的半径口径
 *   ② `CLIENT_HARDCODED_RADIUS`（逐英雄硬编码表；`castRadius` 为 null 时）
 *   ③ `null`（**不编**：调用方据此记缺口）
 *
 * ⛔ **`targeterGeometry` 的 `TargeterDefinitionAoe.overrideRadius` 不参与取值。**
 *    精确探针：全包 46 处 `overrideRadius` **全是数据字面量、代码读取 0 处**；
 *    客户端选指示器贴图用的是 `textureRadiusOverrideName`（52 处）。详见文件头 3)。
 *
 * ⚠ **不要**在这条路径上叠加客户端 `(castRadius?.[1]||100)` 的 `||100` 兜底 ——
 *   那会凭空给一批槽位造出 100(native) 的半径。`||100` 是客户端的空值护栏，
 *   不是权威半径；本轮按裁定只做 ①②③，`||100` 已报给总协调人待裁。
 */
export function resolveAoeRadius(
  spec: GeometrySpec | null | undefined,
  rank: number,
  heroId?: string,
  slot?: string,
): ResolvedRadius | null {
  const cr = bundleRankValue(spec?.castRadius, rank);
  if (cr != null && cr > 0) {
    return {
      radius: cr,
      source: 'spec.castRadius',
      evidence: 'spec.castRadius（客户端 m5 @3278379 / @3279086 同口径；原始数组属约定 (A)，逐级恒定）',
    };
  }
  if (heroId && slot) {
    const h = CLIENT_HARDCODED_RADIUS[`${heroId}.${slot}`];
    if (h) return h;
  }
  return null;
}

/** 命中形状 */
export type HitKind = 'point' | 'circle' | 'cone';

export interface ResolvedHitGeometry {
  kind: HitKind;
  /** `circle` 的半径（native 单位）；`point`/`cone` 为 0 */
  radius: number;
  /** `cone` 的全张角（度）；其余为 0 */
  angleDeg: number;
  /** `cone` 的臂长（native 单位） */
  range: number;
  /** `cone` 近端半宽（纯三角形为 0） */
  nearHalfWidth: number;
  source: string;
  evidence: string;
}

/**
 * 把一条技能规格折成命中几何。**不编数**：拿不到就返回 `point`（等效半径 0），
 * 调用方据此写 gap（见 `tmp-deploy/R7-geometry-wire.md`）。
 */
export function resolveHitGeometry(
  spec: GeometrySpec | null | undefined,
  rank: number,
  heroId?: string,
  slot?: string,
): ResolvedHitGeometry {
  const shape = (spec?.targetType ?? '').toString();
  const coneKey = heroId && slot ? `${heroId}.${slot}` : '';
  const hard = coneKey ? CLIENT_HARDCODED_CONE[coneKey] : undefined;
  // cone 的判定 gate（R7 裁定 4 的落地）：
  //   A. 硬编码表有条目 —— 表里每条都有 bundle 出处（含 Akali.Q / ElderDragon.Q 的
  //      「无 cone targeter 但客户端直接给了 cone 几何」豁免）；
  //   B. 否则必须 targeterGeometry 里**真的有 `TargeterDefinitionCone`**，
  //      且形状不是 Unit/Direction/TargetOrLocation
  //      —— 后半条照搬 `m5` @3278379 的早退（`hs(...)==="Unit"` 直接 return `{shape:"range"}`）。
  // 于是 `targetType==='Cone'` **不再**是充分条件，只是不再必要。
  const hasConeTargeter = (spec?.targeterGeometry ?? []).some((t) => t?.type === 'TargeterDefinitionCone');
  const unitShaped = shape === 'Unit' || shape === 'Direction' || shape === 'TargetOrLocation';

  if (hard || (hasConeTargeter && !unitShaped)) {
    if (!hard) {
      // 有 cone targeter 却没进表：不许编角度/臂长 —— 记缺口（抽取器白名单缺项，见接线项 2）
      return {
        kind: 'point', radius: 0, angleDeg: 0, range: 0, nearHalfWidth: 0,
        source: 'none',
        evidence: '有 TargeterDefinitionCone，但该槽位未进硬编码表，且 resolveHitGeometry 当前在生产代码里无调用点；heroes.json 自 R11 起已能拿到 coneAngleDegrees/coneRange（抽取器白名单已补），本分支不出 cone 几何',
      };
    }
    return {
      kind: 'cone', radius: 0, angleDeg: hard.angleDeg, range: hard.range,
      nearHalfWidth: hard.nearHalfWidth ?? 0,
      source: hasConeTargeter ? 'targeterCone.coneAngleDegrees' : 'clientHardcode',
      evidence: hard.evidence + (hard.corroboration ? ` / ${hard.corroboration}` : ''),
    };
  }

  if (shape === 'Self' || shape === 'SelfAoe' || shape === 'Location' || shape === 'LocationClamped' || shape === 'Area' || shape === 'AreaClamped') {
    const r = resolveAoeRadius(spec, rank, heroId, slot);
    if (r) return { kind: 'circle', radius: r.radius, angleDeg: 0, range: 0, nearHalfWidth: 0, source: r.source, evidence: r.evidence };
    return { kind: 'point', radius: 0, angleDeg: 0, range: 0, nearHalfWidth: 0, source: 'none', evidence: '无半径证据' };
  }

  // Unit / Direction / TargetOrLocation：单点命中，官方口径本来就是点
  return { kind: 'point', radius: 0, angleDeg: 0, range: 0, nearHalfWidth: 0, source: 'point', evidence: '该形状无 AoE 半径概念' };
}

/* ------------------------------------------------------------------ *
 * 命中判定
 *
 * 碰撞体重叠口径与 `cast.ts` 一致：圆 → `dist <= r + targetRadius`。
 * cone 用客户端自己的模型（文件头 6)）：半角 = `angleDeg/2`，
 * `halfWidth(沿距离 d) = max(nearHalfWidth, d*tan(半角))`。
 * ------------------------------------------------------------------ */

/** 圆心 `center`、半径 `radius` 的圆是否覆盖到 `target`（含目标碰撞体半径） */
export function circleHitsUnit(center: Vec, radius: number, target: Vec, targetRadius: number): boolean {
  return dist(center, target) <= radius + (targetRadius || 0);
}

/**
 * `origin` 出发、朝向 `dir`（**弧度**）、全张角 `angleDeg`、臂长 `range` 的扇面
 * 是否覆盖到 `target`（含目标碰撞体半径）。
 *
 * `dir` 用弧度而非向量：客户端 `Ph` 的 `angle:Math.PI/2` 与扇形渲染器
 * 都是弧度口径，保持一致。
 */
export function coneHitsUnit(
  origin: Vec,
  dir: number,
  angleDeg: number,
  range: number,
  target: Vec,
  targetRadius: number,
  nearHalfWidth = 0,
): boolean {
  const half = (angleDeg * Math.PI) / 360; // 半角（弧度）
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const along = dx * Math.cos(dir) + dy * Math.sin(dir);
  const perp = Math.abs(-dx * Math.sin(dir) + dy * Math.cos(dir));
  const extra = targetRadius || 0;
  if (along < -extra) return false; // 在身后
  if (along > range + extra) return false; // 超出臂长
  const d = Math.max(0, along);
  return perp <= Math.max(nearHalfWidth, d * Math.tan(half)) + extra;
}
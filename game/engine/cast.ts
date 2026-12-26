/**
 * 技能结算层 —— `planCast()`
 *
 * 分工见 `cast-api.ts` 的文件头：本模块**只结算**（不改任何单位、不碰 world 状态、不读时钟），
 * 把「打到谁、打多少、播什么特效」算成 `CastPlan` 交给 `world.ts` 执行。
 *
 * ## 纯度与确定性
 * - 纯函数：时间只从 `input.time` 拿，不用 `Math.random()` / `Date`，不写任何单位。
 * - ⚠ 规则层的 `rulesUnit()` 视图给 `classic` / `supportState` 挂了 getter，**读**它们会把
 *   per-unit 草稿袋懒初始化写回宿主单位（`rules/formula.ts` 的 `classic(unit)`；`castRangeBase`
 *   对 native 英雄会走 `heroOverrideCastRange`，第一行就是 `classic(unit)`）。为了不把副作用
 *   渗到调用方的单位对象上，本模块只把**浅拷贝**交给 `rulesUnit()` —— 副作用落在那份一次性
 *   拷贝里。同一个 cast 内缓存复用视图（`rules-view.ts` 要求视图按需创建，但一次调用是同步的，
 *   字段不会中途变化，所以只建一轮）。
 * - 遍历顺序只取决于 `input.units` 按 id 升序（`Array#sort` 稳定；同 id 保持入参顺序，即「取 id 小者」
 *   的并列口径）。命中集合最终再按 id 升序排一次。`Set` / `Map` 只做按 key 查找，**从不迭代**决定顺序。
 *
 * ## 单位口径
 * 全部是**地图单位**（native × `meta.units.nativeUnitsMultiplier`）。`CastInput` 里没有 `mapConfig`，
 * 拿不到 `rangeMultiplier(game)`；本模块用
 *     换算系数 = `spec.castRangeByRank[rank-1]` ÷ `rules.castRangeBase(caster, slot, deps)`
 * 反推（分子是官方 `pl()` 的输出换算成地图单位后的表，分母是 `pl()` 的 native 输入，两者同源；
 * 51 英雄 × 4 槽位实测 157/159 与 `heroes.json` 的 `meta.units.nativeUnitsMultiplier` 一致，
 * 另 2 个是 Tristana 的等级成长导致的，不是口径差异）。反推不到就直接用 `spec.castRangeByRank`
 * 做距离校验并记 gap。
 *
 * ## 各形状的判定口径（几何都写在这里，world 不用再猜）
 * - `self`      ：施法者自己（buff/护盾/回血）；若该技能出伤害且官方半径可得，**同时**按自爆圆波及敌人。
 *                 半径缺失时只登记自己，不猜半径。
 * - `selfAoe`   ：以施法者为心的圆。命中判定 = `dist(caster, u) <= r + u.radius`（**碰撞体重叠**）。
 * - `unit`      ：`input.targetId` 指向的单位。伤害型要求异队，正向技能（见下）要求同队。
 * - `location` / `area`：以（夹取后的）`input.aim` 为心，半径同 `selfAoe` 的碰撞体重叠判定。
 *                 半径读不出来时取等效半径 0 并记 gap，后果按分支不同：非弹道分支退化为**单点命中**（落点须落在目标碰撞体内），
 *                 弹道分支（`radius > 0`）才是落点 AoE。
 *                 ⚠ **R23-D 守卫**：`radius = 0` 时**不**走弹道分支 —— world 侧
 *                 `aoe = (targetId === null && radius > 0)` ⇒ `radius=0` 的弹道落地时
 *                 `impact()` 直接 return，伤害被**静默删掉**。所以判据是
 *                 `dmg !== null && isPosNum(speed) && r > 0`，半径 0 一律走单点命中分支
 *                 （仍近乎打不中 —— 有证据的半径本轮拿不到，不编兜底值，记 GAP-INDEX）。
 * - `direction` ：从施法者沿 aim 方向的线段，长度 = 射程，宽度 = `spec.lineWidth`；
 *                 命中判定 = `segmentCircleFirstHit`（线段 × 圆，圆半径 = `u.radius + lineWidth/2`，即胶囊）。
 * - `cone`      ：距离 = `spec.coneDistance ?? 射程`，半角 = `spec.coneAngle / 2`。
 *                 命中判定把目标碰撞半径计入距离和夹角，与 direction 的胶囊口径对齐。
 *
 * ## 正向技能（治疗/护盾）
 * 只有标签明确正向（`Trait_ActiveHeal` / `Trait_Shield` / `Trait_PassiveShield`）**且不带**
 * `Trait_DamageAbility` 时才走友方/自己分支 —— 因为 `CastHit` 只有 `damage` / `heal` / `control`，
 * 护盾与「谁被治疗」在 data 里都没有字段可依（见 gaps 的 `[未做]` 条目）。
 *
 * ## 口径更正：`SELF_RADIUS_SPELLS` **不是**自爆半径表
 * 原包里它（`hg` @2563634）**只被 `ny`（`castRange`）用过一次**：
 * `hg[s]?.includes(t) && e.radius || 0` —— 它是「这几个技能下标在算射程时要**额外加上施法者自身半径**」
 * 的**成员表**，值域是技能下标 `0..3`（`Yuumi:[1]` / `Tristana:[2,3]` …），不是长度。
 * 拿它当半径用等于把下标 0/1/2/3 当半径（编数值），所以本模块的半径一律只取
 * `spec.radiusByRank`（官方 `castRadius`）或官方 `targeterGeometry.overrideRadius`，
 * 两个来源都没有就**不做**该形状的命中并记 gap。它在本模块的正确用途已经由 `rules.castRange` 覆盖。
 *
 * ## 伤害计算键（calcKey）的选取，含 `{hex}` 压缩名的解压
 * 官方 data 里有一部分名字被压缩成 `{8 位十六进制}`。实测**就是「名字小写后的 FNV-1a 32 位」**：
 * 四对已知映射全部复现（`{03da00f9}`=`basedamage`、`{e30c799f}`=`apratio`、`{382d671b}`=`adratio`、
 * `{1be488a9}`=`rbasedamage`）。所以公式树里的 **DataValue 引用可以解压** —— 用该技能自己的
 * `DataValues` 名逐个算 FNV-1a 建反查表即可（全 roster 181/181 条引用全部解出，零遗漏）。
 * 计算键名本身不在 DataValue 词表里（154 个只解出 18 个，且都是巧合同名），所以选键**不看键名含义**，
 * 而是看这条公式**引用了哪些 DataValue**（见 `pickDamageCalcKey` 的三段优先级）。
 * 这属于「按证据选口径」，不是编数值：命中的名字（如 `basedamage` / `damage`）就是官方数据里写的。
 *
 * 光靠选键还不够：**求值**也走名字查表（`dataValue()` 是 `DataValues.find(name 相等)`），
 * 公式树引用压缩名、条目叫可读名照样查不到，会静默取 0（Ashe W 修复前就是 0 伤害）。
 * 所以本模块给规则层调用传一份 `depsWithNameAliases()` 生成的 **deps 视图**：把每个可读名对应的
 * `{hash}` 别名条目追加进该技能的 `DataValues`（浅拷贝 + 追加，`input.deps` 一个字段都不动）。
 * 公式与数值都没改，只是让名字对得上。
 *
 * ## 导出面
 * 除 `planCast` 外额外导出 `pickDamageCalcKey` 与 `coneContains`。
 *
 * ## 本层明确**没做**的（都会写进 `CastPlan.gaps`，逐条可查）
 * 1. 护盾值/护盾时长、以及「伤害技能附带回复」的回复对象（data 无字段）。
 * 2. 控制效果只认 DataValue 名字能 1:1 对应、**且客户端真的会读**的槽位（R7 从 3 种扩到 7 种，见
 *    `CONTROL_BY_DATAVALUE`）：`StunDuration`→stun / `RootDuration`→root /
 *    `SlowDuration`→slow / `CharmDuration`→charm / `SilenceDuration`→silence /
 *    `*KnockupDuration`→airborne / `R*FearDuration`→fear。
 *    名字读不出唯一槽位的（`CCDuration` / `GrabDuration` / `BlindDuration` / `KnockbackDistance` /
 *    `KnockTowardsDistance`）**不映射**，只在 gaps 里登记（`UNMAPPED_CC_DATAVALUE`）。
 *    无任何技能数据可做的：变羊、压制、嘲讽、接地、位移（`DashDistance`/`LeapDistance` 是距离不是时长）。
 * 3. 建筑（`kind` 不在 hero/minion/clone）默认不吃技能；命中范围内出现建筑时记一条 gap，
 *    不猜「对建筑加成」。
 * 4. 弹道自己的碰撞半径（data 里没有该字段，`CastProjectile.radius` 对 unit 形状恒 0）。
 * 5. `spec.gaps`（技能规格层的缺口）会原样带上，前缀 `[spec] `，方便一次看到全貌；
 *    不想看可以按前缀过滤。
 * 6. 伤害键仍选不出的技能：带 `Trait_DamageAbility` 的 118 个技能里选中 111 个（三个选键口径见上）。
 *    剩下 7 个是 Garen R、Jinx Q、Darius W/E、DrMundo Q、Chogath W、Vayne Q —— 要么 `calcKeys` 为空，
 *    要么公式只引用百分比 / AD 系数（充能型区间 Min/Max、普攻附伤）。它们在 gaps 里明写
 *    「本次不出伤害」，不用近似值顶替。`world.ts` 若需要它们，得先补一张「技能 → 伤害口径」的表。
 */

import {
  castRange,
  castRangeBase,
  clamp,
  dataValue,
  dist,
  enemyCombatUnits,
  evalSpellCalculation,
  isAlive,
  segmentCircleFirstHit,
  spellData,
  spellRank,
} from './rules/index.ts';
import type { RulesDeps, RulesGame, RulesUnit, RulesZone } from './rules/index.ts';
// `rules/index.ts` **不** re-export 几何解析（它是独立模块）⇒ 直接从 geometry.ts 引。
// R11 的 cone 角度源切换要用的就是它（`heroes.json`/客户端硬编码表的唯一出口）。
import { resolveHitGeometry } from './rules/geometry.ts';
import { heroIdOf, rulesUnit } from './rules-view.ts';
import type { RulesViewSource } from './rules-view.ts';
import {volleyRays} from '../shared/volley.ts';
import { nativeToMap } from './spells.ts';
import { resolveMovement, type MovementDecision } from './movement.ts';
import type {
  CastDamageType,
  CastEffect,
  CastEffectNames,
  CastHit,
  CastInput,
  CastPlan,
  CastProjectile,
  CastSpellSpec,
  CastUnitView,
  CastMovement,
  CastForcedMove,
} from './cast-api.ts';

/* ------------------------------------------------------------------ *
 * R36：投递方式描述符（数据驱动）
 *
 * 之前由 `cast.ts` 里的形状分支各自决定「瞬发 / 追踪 / 到点 AoE / 直线」，
 * 于是同一个「其实是导弹」的槽会因为形状不同走错通道（R35 的 Direction、R36 的 4 个
 * `location` + `mMissileSpec` 但官方半径缺失的槽）。这里把选择抽成一条纯函数：
 * 输入只看**数据**（形状、弹速、落地半径、`mMissileSpec` 宽度/行为），输出运动模式。
 *
 * 判据优先级（与 `world.ts` 的四种弹道模式一一对应）：
 *  1. 无弹速 → `instant`（施法当帧结算）。
 *  2. 有目标单位 + 弹速 → `homing`（追踪弹，命中即结算）。
 *  3. 有正落地半径 + 弹速 → `toPointAoe`（飞到落点后按半径结算）。
 *  4. `direction` 或 `mMissileSpec` 声明（宽度/行为非空）+ 弹速 → `lineCollide`
 *     （直线飞行，途中与敌人做线段碰撞；`DestroyOnHit` 缺失 ⇒ 穿透）。
 *  5. 其余（有弹速但既无半径也无导弹规格）→ `instant` + 缺口（Galio Q / Diana Q / Yuumi Q）。
 * ------------------------------------------------------------------ */
export type DeliveryMode = 'instant' | 'homing' | 'toPointAoe' | 'lineCollide';

export interface DeliveryDecision {
  mode: DeliveryMode;
  speed: number;
  /** `mMissileWidth`（地图单位）；0 = 数据没给 */
  width: number;
  /** 直线模式下命中后是否继续飞（由 `DestroyOnHit` 缺失推断） */
  pierce: boolean;
  reason: string;
}

export function resolveDelivery(input: {
  shape: CastSpellSpec['shape'];
  hasUnitTarget: boolean;
  speed: number | null;
  radius: number | null;
  missileWidth?: number | null;
  missileBehaviors?: string[];
}): DeliveryDecision {
  const { shape, hasUnitTarget, speed, radius } = input;
  const behaviors = input.missileBehaviors ?? [];
  const width = typeof input.missileWidth === 'number' ? input.missileWidth : 0;
  const no = (reason: string): DeliveryDecision => ({ mode: 'instant', speed: 0, width: 0, pierce: false, reason });
  if (!(typeof speed === 'number' && Number.isFinite(speed) && speed > 0)) return no('无弹速 ⇒ 瞬发');
  // 形状先决定「是不是投递型」：
  //  - self / selfAoe / cone：自身或扇形范围结算，`missileSpeed` 在这类数据里常是别的语义
  //    （攻速/施法速度），不能据此造弹道。
  //  - unit：点目标；有弹速就是追踪弹（半径只是命中圈，不是落地 AoE）。
  //  - direction：方向型；有弹速就是直线导弹（落点半径不适用）。
  //  - location / area：落点型；正半径 → 到点 AoE，无半径但声明了导弹规格 → 直线导弹。
  if (shape === 'self' || shape === 'selfAoe' || shape === 'cone') return no('非投递形状（自身/扇形）⇒ 瞬发');
  if (shape === 'unit' || hasUnitTarget) return { mode: 'homing', speed, width: 0, pierce: false, reason: '点目标 + 弹速 ⇒ 追踪弹' };
  if (shape === 'direction') {
    const pierce = behaviors.length > 0 ? !behaviors.includes('DestroyOnHit') : false;
    return {
      mode: 'lineCollide',
      speed,
      width,
      pierce,
      reason: `direction + 弹速 ⇒ 直线碰撞（width=${width.toFixed(2)}，behaviors=${behaviors.join('|') || '—'}）`,
    };
  }
  if (typeof radius === 'number' && radius > 0) {
    return { mode: 'toPointAoe', speed, width: 0, pierce: false, reason: '有正落地半径 + 弹速 ⇒ 到点 AoE' };
  }
  const declared = behaviors.length > 0 || width > 0;
  if (declared) {
    // `DestroyOnHit` 存在 ⇒ 命中即消失；缺失 ⇒ 穿透（数据里 Irelia R / Aatrox W / Mel E 属于后者）
    const pierce = !behaviors.includes('DestroyOnHit');
    return {
      mode: 'lineCollide',
      speed,
      width,
      pierce,
      reason: `mMissileSpec 声明为导弹（width=${width.toFixed(2)}，behaviors=${behaviors.join('|') || '—'}）且无落地半径 ⇒ 直线碰撞`,
    };
  }
  return no('有弹速但既无落地半径、也无 mMissileSpec ⇒ 仍瞬发（缺口）');
}

/* ------------------------------------------------------------------ *
 * 取自官方数据的固定口径（不是调参，是数据里的分类值）
 * ------------------------------------------------------------------ */

/** 正向效果标签（`heroes.json` 的 `spellTags` 全集里只有这三个是「对友方/自己」的正向标签） */
const POSITIVE_TAGS = ['Trait_ActiveHeal', 'Trait_Shield', 'Trait_PassiveShield'];

/**
 * 源站口径：`unit` 形状里**允许指向队友**的槽位（逐英雄逐槽位白名单）。
 *
 * 出处 = 源站客户端的目标判定函数（`_recon2/game-20261017.js`，抽法与全文见
 * `tmp-deploy/R23-spec-I.md` §1.3）：外层 `Ju` 的默认分支是 `!t.alive || t.team === i.team ? false : …`
 * ⇒ **默认只许指敌人**；指队友由两层覆盖表实现 —— `ly` 写死了 `LeeSin` 槽 1 与 `Galio` 槽 3，
 * `iy` 另有两对走附属判定（`Yuumi` 槽 1 → `f1`、`TahmKench` 槽 3 → `ay`）。
 *
 * 机器人和玩家共用同一表。加里奥与塔姆的大招在 skill-phases.ts 分阶段结算。
 */
export const ALLY_TARGET_SLOTS: ReadonlyArray<readonly [string, number]> = [
  ['LeeSin', 1], // 盲僧 W（`ly`）
  ['Galio', 3], // 加里奥 R（`ly`）
  ['Yuumi', 1], // 悠米 W（`iy` → `f1`）
  ['TahmKench', 3], // 塔姆 R（`iy` → `ay`；源站还允许「带 3 层印记的敌人」）
];

/** 可当技能目标的兵种。建筑（tower/inhibitor/nexus）与其它 kind 默认不吃技能（见文件头第 3 条） */
const TARGETABLE_KINDS = ['hero', 'minion', 'clone'];

/**
 * `CastHit.control.kind` 的**完整取值域**（R7 定）。
 *
 * ⚠ 这不是从客户端抄来的枚举 —— 客户端 bundle 里**根本没有**解析控制类型的代码
 * （`CastHit`/`castHit`/`casthit` 三种写法在 4,553,489 字节里**各 0 命中**；260 处 `control`
 * 全是 `minimap-controls` / `mControlPoint1` / `mControlPoint2` 之类的无关同名词）。
 * 控制是**服务端权威**的：真服只把结果写进单位 state 槽位，客户端只读槽位。
 * ⇒ 这 7 种由「客户端**真的读**的单位 state 槽位」反推，每一种都能指到 bundle 读取点：
 *
 * | kind | 单位槽位 | 客户端读取点（latin1 字节偏移） |
 * |------|----------|-------------------------------|
 * | `stun` | `stun` | @3417957（`y5()` 技能面板总判据）、@4142851（血条眩晕图标 + 中文「眩晕」） |
 * | `root` | `root` | @3418113 等 8 处（`disabled: l || e.root>0 || e.grounded>0`） |
 * | `slow` | `slow` | @3798208（移速合成）、@3417957 |
 * | `charm` | `charm` | @3417957、@3425019、@3851383…（共 8 处） |
 * | `silence` | `silence` | @3417957、@2561126、@2576349…（共 11 处） |
 * | `airborne` | `airborne` + `airborneTotal` | @2567776（竖直抬升弧 `sin(π·t)·85`） |
 * | `fear` | `fearUntil` | **0 处**（纯 parity，客户端不读；仍按数据做，见 `resolveControl`） |
 *
 * `duration` 字段的口径**恒为「时长（秒）」**，不是绝对时刻 —— `fear` 的槽位是绝对时刻
 * （`fearUntil`），由 `world.ts` 在施加时换算，`cast.ts` 只给时长。
 */
export type CastControlKind = 'stun' | 'root' | 'slow' | 'charm' | 'silence' | 'airborne' | 'fear';

/**
 * 控制时长：DataValue 名字（小写后 `includes` 子串）→ `CastHit.control.kind`。
 *
 * 表序即**优先级**：一个技能槽位同时带多种可映射控制时取表中**第一个**命中的
 * （实测只有 Alistar/W 会撞上：`KnockBackDistance | StunDuration | KnockUpDuration` ⇒ 判成 airborne）。
 * 每一种的「为什么是这个名字」都有官方 data 里的名字本身做依据（1:1 命名），
 * 反例（名字对不上唯一槽位）一律不进来，见 `UNMAPPED_CC_DATAVALUE`。
 */
const CONTROL_BY_DATAVALUE: { match: string; kind: CastControlKind; exclude?: string; note: string }[] = [
  // `KnockupDuration` / `KnockUpDuration` / `RKnockupDuration` / `Q3KnockupDuration` 都收；
  // Yasuo/Q 的 `KnockUpDurationTOOLTIPONLY` 按名字就是「只给 tooltip 用」，排除。
  { match: 'knockupduration', kind: 'airborne', exclude: 'tooltip', note: '击飞时长 = airborne 剩余秒；同时上 airborneTotal' },
  { match: 'stunduration', kind: 'stun', note: '含 EnragedStunDuration / StunDurationOuter（同族同名，同槽位）' },
  { match: 'charmduration', kind: 'charm', note: 'Ahri/E' },
  { match: 'silenceduration', kind: 'silence', note: 'Garen/Q' },
  { match: 'rootduration', kind: 'root', note: 'Lux/Q · Jinx/E · Jhin/W' },
  { match: 'slowduration', kind: 'slow', note: '17 个槽位' },
];

/**
 * **认得出是控制、但不映射**的 DataValue 名（精确等值匹配；命中就在 gaps 里记一条理由，不出 control）。
 *
 * 全部属**无证据**，禁止猜：名字不指向唯一槽位、单位不是时长、或单位在同一批数据里自相矛盾。
 * 只有「本槽位一条映射规则都没命中」时才会走到这里，所以已能出控制的技能不会被噪音污染。
 */
const UNMAPPED_CC_DATAVALUE: Record<string, string> = {
  ccduration:
    '同名不同槽位：Ryze/W 是禁锢（客户端有 root 槽位）、Irelia/R 是缴械（客户端无对应槽位），光看名字判不出',
  ccdurationmin: '区间端点：真值是 Min↔Max 之间的一条曲线，曲线形状无证据',
  ccdurationmax: '区间端点：真值是 Min↔Max 之间的一条曲线，曲线形状无证据',
  grabduration: 'Sett/R 抓取式压制；客户端没有 suppress/taunt 槽位',
  blindduration: 'Teemo/Q 致盲；客户端没有 blind 槽位',
  knockbackdistance: '位移的**距离**不是时长；客户端 forcedMove/dash 要的是位移段对象，数据给不出 start/duration',
  kickdistance: '位移的**距离**不是时长（LeeSin/R）；同上',
  knocktowardsdistance: '位移的**距离**不是时长（Mordekaiser/E）；同上',
  rknocktowardsspeed: '位移的**速度**不是时长（Yone/R）；同上',
  knockupdurationtooltiponly: '官方名字就标注「仅供 tooltip」，不是真实时长（Yasuo/Q）',
  slowpercent:
    '减速**幅度**；同一批数据里单位不统一（0.1~0.99 的分数 / 20~90 的百分数 / -0.25~-0.65 的负数并存），无证据决定换算 ⇒ 不写 `slowPercent`',
  slowamount: '减速**幅度**；同上（单位不统一）',
  slowamountpercentage: '减速**幅度**；同上（单位不统一）',
  slowpotency: '减速**幅度**；同上（单位不统一，且这批是负数）',
  baseslowamount: '减速**幅度**；同上（单位不统一）',
};

/** 按目标兵种二选一的恐惧时长名（Aatrox/R）：小兵用小兵值、其余用英雄值 */
const FEAR_MINION_DATAVALUE = 'rminionfearduration';
const FEAR_CHAMPION_DATAVALUE = 'rchampionfearduration';

/** 挑中的伤害键若含这些词，说明它可能是 tooltip / 小兵专用 / 区间端点，记一条 gap 提醒 */
const LIMITED_DAMAGE_KEY = /min|max|percent|tooltip|pve|monster|nonchamp|tt$/;

/**
 * 「这条公式引用的 DataValue 是不是伤害本体」的排除词。
 * 只用于**第三段**选键（键名读不出来时靠公式内容判断），判据是名字含 `damage`；
 * 排除这些是因为它们是伤害的**修饰量**而不是伤害值本身（倍率 / 减免 / 阈值 / 小兵专属 / 说明文本）。
 */
const NON_DAMAGE_REF =
  /tooltip|duration|cooldown|multiplier|reduction|threshold|amplification|penetration|minion|monster|nonchamp|pve|takedown|missing/i;

/** 压缩名形状：`{8 位十六进制}`（见文件头「伤害计算键的选取」） */
const HASHED_NAME = /^\{[0-9a-f]{8}\}$/i;

/** 1e-6 弧度的角度容差（≈5.7e-5 度）：只用来吸收浮点误差，不是判定口径 */
const ANGLE_EPS = 1e-6;

/** 退化 aim 的兜底最小长度（aim 与施法者重合时视为没有方向信息） */
const MIN_DIR_LEN = 1e-6;

/** 扇形命中：距离 ≤ 上限+半径，夹角 ≤ 半角+asin(半径/距离)。 */
export function coneContains(
  cx: number, cy: number, ux: number, uy: number,
  limit: number, halfRad: number,
  v: { x: number; y: number; radius?: number },
): boolean {
  const vx = v.x - cx;
  const vy = v.y - cy;
  const d = Math.hypot(vx, vy);
  const radius = Math.max(0, v.radius || 0);
  if (d > limit + radius) return false;
  if (d <= MIN_DIR_LEN) return true;
  const axis = Math.hypot(ux, uy);
  const nx = axis > MIN_DIR_LEN ? ux / axis : 1;
  const ny = axis > MIN_DIR_LEN ? uy / axis : 0;
  const cos = (vx * nx + vy * ny) / d;
  const extra = d > radius ? Math.asin(Math.min(1, radius / d)) : Math.PI;
  return Math.acos(clamp(cos, -1, 1)) <= halfRad + extra + ANGLE_EPS;
}

/** `heroes.json` 的 `data.targeterGeometry` 里本模块会读的字段（官方 `mTargeterDefinitions` 的扁平视图） */
interface TargeterGeometryEntry {
  type?: string;
  /** native 单位；TargeterDefinitionAoe 的 AoE 半径 */
  overrideRadius?: number[];
}

/* ------------------------------------------------------------------ *
 * 伤害计算键的选取
 * ------------------------------------------------------------------ */

/** `spellData()` 返回的技能 data 里本模块用到的字段（结构化声明，避免依赖 spells.ts 的运行时类型） */
interface CastSpellResource {
  DataValues?: { name?: string; values?: (number | null)[] }[];
  mSpellCalculations?: Record<string, unknown>;
  /** 旧版「每 effectIndex 一份数值」表；只用来判断「有没有可查但没依据的表」，不取值 */
  mEffectAmount?: unknown;
}

/** FNV-1a 32 位（名字先转小写）；官方 data 的 `{hex}` 压缩名就是这个值，见文件头 */
function fnv1a32(name: string): string {
  const bytes = new TextEncoder().encode(name.toLowerCase());
  let h = 0x811c9dc5;
  for (const b of bytes) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * 建 `{hex}` → 可读名 的反查函数：用该技能**自己的** `DataValues` 名逐个小写做 FNV-1a。
 * 认不出的哈希原样返回（不能用，但不至于把名字吞掉）。
 */
function dataValueNameReader(res: CastSpellResource | null | undefined): (name: string) => string {
  const table = new Map<string, string>();
  for (const dv of res?.DataValues ?? []) {
    if (typeof dv?.name === 'string' && !HASHED_NAME.test(dv.name)) table.set(fnv1a32(dv.name), dv.name);
  }
  return (name: string) => {
    if (typeof name !== 'string' || !HASHED_NAME.test(name)) return name;
    return table.get(name.slice(1, -1)) ?? name;
  };
}

/** 深度收集一条 GameCalculation 里引用的所有 `mDataValue`（按树遍历顺序去重，顺序稳定） */
function collectDataValueRefs(calc: unknown): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const walk = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const x of node) walk(x);
      return;
    }
    for (const [k, v] of Object.entries(node)) {
      if (k === 'mDataValue' && typeof v === 'string') {
        if (!seen.has(v)) {
          seen.add(v);
          out.push(v);
        }
      } else {
        walk(v);
      }
    }
  };
  walk(calc);
  return out;
}

/**
 * 把 `{hex}` 压缩名作为**别名条目**补进该技能的 `DataValues`，返回一份新的 `deps` 视图。
 *
 * 为什么需要：规则层 `dataValue()` / `evalSpellCalculation()` 是按**名字字符串**查 DataValue 的
 * （`DataValues.find(n => n.name.toLowerCase() === name)`）。而 data 里这些技能的公式树引用的是
 * `{03da00f9}` 这种压缩名、`DataValues` 条目却叫 `BaseDamage` —— 名字对不上，查值直接落到
 * fallback 0。ASHE W 在修复前打出的就是 0 伤害。补一层同名别名的 `DataValues` 条目后，
 * 同一条公式就能取到真实数值，**不改公式、不改数值**。
 *
 * 纯度：只做浅拷贝 + 追加数组，`input.deps` 本身一个字段都不动；别名条目与原条目**共享** `values`
 * 数组（规则层只读它）。拿不到技能 data 时返回 `null`，调用方退回原 deps。
 */
function depsWithNameAliases(deps: RulesDeps, heroId: string | null, slot: number): RulesDeps | null {
  if (!heroId) return null;
  const hero = deps.heroes?.[heroId];
  const ability = hero?.abilityNames?.[slot];
  const spell = ability ? hero?.spells?.[ability] : undefined;
  const dvs = spell?.data?.DataValues;
  if (!hero || !ability || !spell || !Array.isArray(dvs)) return null;
  const seen = new Set(dvs.map((d) => String(d?.name ?? '').toLowerCase()));
  const aliases: { name: string; values: unknown }[] = [];
  for (const dv of dvs) {
    if (typeof dv?.name !== 'string' || HASHED_NAME.test(dv.name)) continue;
    const alias = '{' + fnv1a32(dv.name) + '}';
    if (seen.has(alias.toLowerCase())) continue;
    aliases.push({ name: alias, values: dv.values });
  }
  if (!aliases.length) return null;
  const data = { ...(spell.data as Record<string, unknown>), DataValues: [...dvs, ...aliases] };
  return {
    ...deps,
    heroes: {
      ...deps.heroes,
      [heroId]: { ...hero, spells: { ...hero.spells, [ability]: { ...spell, data } } },
    },
  } as unknown as RulesDeps;
}

/**
 * 从 `spec.calcKeys`（= 官方 `data.mSpellCalculations` 的键名列表，顺序即数据里的键顺序）里挑伤害键。
 *
 * 优先级（每一段都取**最先出现**的那个 —— 顺序只取决于数组，不依赖任何 Set/Map 迭代）：
 *   1. 键名（解压后小写）含 `totaldamage`
 *   2. 键名（解压后小写）含 `damage`
 *   3. 前两段都没有时，看**公式内容**：按 `calcKeys` 顺序找第一条引用了名字含 `damage` 的 DataValue
 *      （排除 `NON_DAMAGE_REF` 里的修饰量）的公式 —— 这是 `{hex}` 压缩键名的主力路径
 *   4. 都选不出 → `null`（该技能本层不出伤害，调用方记 gap）
 *
 * 第 3 段需要技能 data（`spellData()` 的返回值）才能读公式树与解压引用；不传就只走前两段。
 * `{hex}` 键名本身多数解不出来（不在 DataValue 词表里），所以第 3 段判的是**公式引用了谁**。
 * 第 1/2 段选中的键若带 `LIMITED_DAMAGE_KEY` 的限定词（如 `MinTotalDamage`），调用方会记 gap
 * 提醒「这可能是区间端点」—— 不做 Min/Max 取舍，没有依据。
 */
/**
 * **结构标志**：官方自己给「非绝对伤害」项打的标记。
 * 不是我们编的名单 —— 这是 `heroes.json` 的 `mSpellCalculations` 里逐条带的字段：
 *   - `tooltipOnly: true`：只给 tooltip 用（例：`Singed.Q` 的 `ApproximateTotalDamageTooltip`）；
 *   - `mDisplayAsPercent: true`：按百分比显示（例：`Camille.Q` 的 `DamageConversionPercentage`、
 *     `TahmKench.R` 的 `PercentHPDamage`）。
 */
function structNonDamage(calc: unknown): boolean {
  if (!calc || typeof calc !== 'object') return false;
  const c = calc as Record<string, unknown>;
  return c.tooltipOnly === true || c.mDisplayAsPercent === true;
}

/**
 * **名字级**第二过滤：键名（或它引用的 DataValue 名）里出现这些词的候选一律不作主候选。
 * ⚠ 必须与结构级**同时**用在三级选键的**每一级**上：第三级（公式引用扫描）用的是
 * `NON_DAMAGE_REF`，而那张表里**没有** `percent` ⇒ 只过滤前两级的话，
 * `PercentHPDamage` 这类键会在第三级重新被选中。
 */
const NON_DAMAGE_NAME_KEY = /percent|conversion|tooltip|approximate|missinghealth|belowhealth/i;

/** `pickDamageCalcKey` 的结果与过程（`fallback` 供调用方决定记哪条 gap） */
export interface DamageKeyPick {
  key: string | null;
  /** true = 过滤后一个候选都不剩、已回退到**改动前的键顺序**（`key` 非 null 时才是「回退选中」） */
  fallback: boolean;
  /** 被结构级或名字级过滤剔掉的候选键名（原顺序） */
  skipped: string[];
  /**
   * **R23-D 之前**那套规则在同一份输入上的结果（诊断用，不参与求值）。
   * 有了它，「这次过滤到底改了几处判」可以**自证**，不必靠人工对表：
   * 全部 204 槽里 `key !== legacyKey` 的应当只有 Camille.Q / Singed.Q 两处。
   */
  legacyKey: string | null;
}

/**
 * 选伤害计算键。三级（第一级 `totaldamage` → 第二级 `damage` → 第三级公式引用扫描），
 * **每一级都先剔掉**带百分比/工具提示标志的候选（R23-D §5.1）。
 *
 * 全被剔光时**回退到改动前的原顺序**（`legacyDamagePick`，与旧实现逐字等价）并置 `fallback=true`
 * —— 不许静默取空：`TahmKench.R` / `Nasus.R` / `Mel.W` 三槽走这条，它们的伤害确实是百分比语义
 * （需要「目标最大生命 / 本次接到的伤害」这类运行时参照量），换算见 GAP-INDEX。
 */
export function pickDamageCalcKeyInfo(
  spec: CastSpellSpec,
  res?: CastSpellResource | null,
): DamageKeyPick {
  const keys = spec.calcKeys || [];
  if (!keys.length) return { key: null, fallback: false, skipped: [], legacyKey: null };
  const read = dataValueNameReader(res);
  const lower = keys.map((k) => read(k).toLowerCase());
  const calcs = res?.mSpellCalculations;
  const bad = keys.map((k) => structNonDamage(calcs?.[k]) || NON_DAMAGE_NAME_KEY.test(read(k)));
  const skipped = keys.filter((_, i) => bad[i] === true);
  const legacyKey = legacyDamagePick(keys, lower, calcs, read);
  const pick = (pred: (l: string) => boolean): string | null => {
    const i = lower.findIndex((l, idx) => bad[idx] !== true && pred(l));
    return i >= 0 ? keys[i]! : null;
  };
  const filtered =
    pick((l) => l.includes('totaldamage')) ??
    pick((l) => l.includes('damage')) ??
    pickByFormulaRefs(keys, bad, calcs, read);
  if (filtered !== null) return { key: filtered, fallback: false, skipped, legacyKey };
  return { key: legacyKey, fallback: legacyKey !== null, skipped, legacyKey };
}

/** 第三级：公式树里引用了名字含 `damage` 的 DataValue；`bad` 的键跳过 */
function pickByFormulaRefs(
  keys: string[],
  bad: boolean[],
  calcs: Record<string, unknown> | undefined,
  read: (name: string) => string,
): string | null {
  if (!calcs) return null;
  for (const [idx, key] of keys.entries()) {
    if (bad[idx] === true) continue;
    const calc = calcs[key];
    if (!calc) continue;
    for (const ref of collectDataValueRefs(calc)) {
      const name = read(ref);
      if (/damage/i.test(name) && !NON_DAMAGE_REF.test(name)) return key;
    }
  }
  return null;
}

/** R23-D §5.1 **之前**的原顺序（回退专用；与旧实现逐字等价，不加任何过滤） */
function legacyDamagePick(
  keys: string[],
  lower: string[],
  calcs: Record<string, unknown> | undefined,
  read: (name: string) => string,
): string | null {
  const total = lower.findIndex((k) => k.includes('totaldamage'));
  if (total >= 0) return keys[total]!;
  const any = lower.findIndex((k) => k.includes('damage'));
  if (any >= 0) return keys[any]!;
  if (!calcs) return null;
  for (const key of keys) {
    const calc = calcs[key];
    if (!calc) continue;
    for (const ref of collectDataValueRefs(calc)) {
      const name = read(ref);
      if (/damage/i.test(name) && !NON_DAMAGE_REF.test(name)) return key;
    }
  }
  return null;
}

/** 只要键名的旧接口（`test/*` 在用）—— 等价于 `pickDamageCalcKeyInfo(...).key` */
export function pickDamageCalcKey(
  spec: CastSpellSpec,
  res?: CastSpellResource | null,
): string | null {
  return pickDamageCalcKeyInfo(spec, res).key;
}

/**
 * 治疗键（内部用）。
 *
 * 第一档：**键名**含 `heal` 但不含 `health` —— 否则 `MissingHealthPercent` 之类会被误选。
 * 第二档（R23-D §6）：键名是压缩名（`{hex}`）时第一档永远匹配不到 ⇒ 再扫
 * `collectDataValueRefs(calc)`，若该键**引用的 DataValue 名**匹配 `/heal/i && !/health/i`
 * 就采纳。实测命中 `MasterYi.W` 的 `{3d3d6f53}`（它引用的 DataValue 叫 `BaseHeal`）。
 */
function pickHealCalcKey(spec: CastSpellSpec, res?: CastSpellResource | null): string | null {
  const keys = spec.calcKeys || [];
  const byName = keys.find((k) => {
    const l = k.toLowerCase();
    return l.includes('heal') && !l.includes('health');
  });
  if (byName) return byName;
  const calcs = res?.mSpellCalculations;
  if (!calcs) return null;
  const read = dataValueNameReader(res);
  for (const key of keys) {
    const calc = calcs[key];
    if (!calc) continue;
    for (const ref of collectDataValueRefs(calc)) {
      const name = read(ref);
      if (/heal/i.test(name) && !/health/i.test(name)) return key;
    }
  }
  return null;
}

/* ------------------------------------------------------------------ *
 * 小工具
 * ------------------------------------------------------------------ */

function isPosNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

/** `values` 是逐级表（1..N），`rank` 从 1 起；越界一律夹到表内，取不到返回 null */
function atRank(values: (number | null)[] | null | undefined, rank: number): number | null {
  if (!Array.isArray(values) || !values.length) return null;
  const v = values[clamp(Math.floor(rank), 1, values.length) - 1];
  return isPosNum(v) ? v : null;
}

/** gap 去重 + 保持首次出现顺序（数组保序，Set 只做查找） */
function uniqGaps(list: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const g of list) {
    if (seen.has(g)) continue;
    seen.add(g);
    out.push(g);
  }
  return out;
}

/** 浅拷贝：把规则层视图的懒初始化副作用挡在调用方对象之外（见文件头） */
function forRules(u: CastUnitView): RulesViewSource {
  return { ...u };
}

/* ------------------------------------------------------------------ *
 * 客户端会不会自己播 cast
 * ------------------------------------------------------------------ */

/**
 * 客户端 generic cast 分支**被截胡**的 (英雄, 槽位字母)，逐个有读点
 * （`tmp-deploy/R32-cast-paths.md` §2.2，bundle@4501552 / 4501913 / 4502204）：
 *
 *   - `Ashe.e` / `Garen.e` / `Jinx.e`：改用 zone（`vision` / `spin` / `trap`）播；
 *   - `Lux.e`：改用 zone `lux`；
 *   - `MissFortune.e`：改用 zone `mfRain`；
 *   - `Yasuo.e`：由 `this.yasuo.cast` 播；
 *   - `Jax.e`：由 `jaxE` 持续体按 `jaxEUntil` 播；
 *   - `Jinx.q` / `MissFortune.w`：**没有任何替代路径** —— 客户端黑名单里被 `continue`，
 *     也没有 bespoke 派发器接管 ⇒ 只有服务端发这一条路。
 *
 * 这张表是「客户端**不**用它自己那份 mapping」的**白名单补集**：不在这里的 (英雄, 状态)
 * 只要 `mapping[hero][state][0]` 非空，客户端就会自己 emit ⇒ 服务端不能重发。
 * 反面：表里的槽位客户端不播，服务端 `effects[]` 必须发（否则这一格的 cast 直接消失）。
 *
 * ⚠ 换 zone / 持续体实现时要**回头核这张表**：`Jax.e` 这一条的有效前提是
 * `world` 真的写了 `jaxEUntil`（否则客户端那个子系统也不播，等于两边都没有）。
 */
const CLIENT_CAST_HANDLED_ELSEWHERE: ReadonlySet<string> = new Set([
  'Ashe.e',
  'Garen.e',
  'Jinx.e',
  'Jinx.q',
  'Lux.e',
  'MissFortune.e',
  'MissFortune.w',
  'Yasuo.e',
  'Jax.e',
]);

/** 客户端会不会用 `mapping[hero][state][0]` 播这一格。`false` ⇒ 必须由服务端发。 */
function clientPlaysCast(heroId: string, slotKey: string): boolean {
  // `spec.key` 是 `'Q' | 'W' | 'E' | 'R'`（`spells.ts:117`），客户端的状态名是小写。
  return !CLIENT_CAST_HANDLED_ELSEWHERE.has(`${heroId}.${slotKey.toLowerCase()}`);
}

/* ------------------------------------------------------------------ *
 * planCast
 * ------------------------------------------------------------------ */

// 输入是鼠标位置，但以下投射物的方向由鼠标决定，终点由射程决定。
// 本地玩法参数，独立于数据表中的地面选区半径。其余落点技能仍按原有路径处理。
const rayRules = new Map<string, { maxHits: number; heroesOnly?: boolean }>([
  ['Lux.Q', { maxHits: 2 }], ['Veigar.Q', { maxHits: 2 }],
  ['Ahri.Q', { maxHits: Infinity }], ['Ezreal.R', { maxHits: Infinity }],
  ['Zed.Q', { maxHits: Infinity }], ['Ekko.Q', { maxHits: Infinity }],
  ['Jinx.R', { maxHits: 1, heroesOnly: true }], ['Lux.W', { maxHits: Infinity }],
  ['Kaisa.W', { maxHits: 1 }], ['LeeSin.Q', { maxHits: 1 }],
  ['DrMundo.Q', { maxHits: 1 }], ['Ahri.E', { maxHits: 1 }],
  ['Jinx.W', { maxHits: 1 }], ['Ashe.R', { maxHits: 1, heroesOnly: true }],
]);

export function planCast(input: CastInput): CastPlan {
  const spec = input.spec;
  const deps: RulesDeps = input.deps;
  const names: CastEffectNames = input.effectNames;

  // 技能规格层的缺口原样带上（前缀 [spec] 便于过滤）
  const gaps: string[] = (spec.gaps || []).map((g) => `[spec] ${g}`);

  const rank = Math.max(1, Math.floor(input.rank) || 1);
  const ray = spec.shape === 'location' && isPosNum(spec.missileWidth ?? spec.lineWidth) && isPosNum(spec.missileSpeed)
    ? rayRules.get(spec.heroId + '.' + spec.key) : undefined;
  const shape = ray ? 'direction' : spec.shape;
  const caster = input.caster;
  const cx = caster.x;
  const cy = caster.y;
  const casterTeam = caster.team;

  // id 升序稳定遍历（并列保持入参顺序 → 等价于「取 id 小者」）
  const ordered: readonly CastUnitView[] = [...input.units].sort((a, b) => a.id - b.id);

  // 规则层只读视图：整场只建一轮，缓存复用
  const casterView = rulesUnit(forRules(caster));
  const views: RulesUnit[] = ordered.map((u) => rulesUnit(forRules(u)));
  const viewById = new Map<number, RulesUnit>();
  for (const v of views) if (!viewById.has(v.id)) viewById.set(v.id, v);
  // `zones` 目前是**防御性接线**（本文件全程不调 `rules/geometry.ts`，零读者）——
  // 见 `cast-api.ts` 里 `CastInput.zones` 的注释。
  const game: RulesGame = { time: input.time, units: views, zones: input.zones as RulesZone[] | undefined };

  // 求值用的 deps：补上 `{hex}` 名字别名，让规则层按压缩名引用也能查到 DataValue（懒建、只建一次）
  let evalDepsCache: RulesDeps | null = null;
  function evalDeps(): RulesDeps {
    evalDepsCache ??= depsWithNameAliases(deps, heroIdOf(caster), spec.slot) ?? deps;
    return evalDepsCache;
  }

  const aimIn = { x: input.aim.x, y: input.aim.y };
  const dx = aimIn.x - cx;
  const dy = aimIn.y - cy;
  const aimLen = Math.hypot(dx, dy);
  // aim 与施法者重合时没有方向信息：几何退化到 +x，facing 留给 world 补（见文件头）
  const ux = aimLen > MIN_DIR_LEN ? dx / aimLen : 1;
  const uy = aimLen > MIN_DIR_LEN ? dy / aimLen : 0;
  const aimAngle = aimLen > MIN_DIR_LEN ? Math.atan2(dy, dx) : 0;

  let planAim = { x: aimIn.x, y: aimIn.y };
  let castFacing: number | undefined = aimLen > MIN_DIR_LEN ? aimAngle : undefined;

  /* ---------------- 候选单位 ---------------- */

  // 官方口径的敌人集合（异队 + canHit 可选中 + 同分域），顺序 = id 升序
  const allOpponents = enemyCombatUnits(game, casterView, true);
  const enemies = allOpponents.filter((v) => TARGETABLE_KINDS.includes((v.kind as string) || ''));
  const skippedNonCombat = allOpponents.filter((v) => !TARGETABLE_KINDS.includes((v.kind as string) || ''));
  const allies = views.filter((v) => v.team === casterTeam && isAlive(v));

  /* ---------------- 射程与换算系数 ---------------- */

  const baseRange = castRangeBase(casterView, spec.slot, deps); // native
  const specRange = atRank(spec.castRangeByRank, rank); // 地图单位
  // E/R 的静态射程表是满级值。以它反除随等级增长的基础射程会抵消整个被动。
  const rangeMult = spec.heroId==='Tristana'&&(spec.slot===2||spec.slot===3)?nativeToMap():
    isPosNum(baseRange) && specRange !== null && specRange / baseRange > 0 ? specRange / baseRange : null;

  const rulesRank = spellRank(casterView, spec.slot);
  if (rulesRank !== rank) {
    gaps.push(
      `[接缝] input.rank=${rank} 与 caster.spellRanks[${spec.slot}]=${rulesRank} 不一致：伤害/数值按规则层口径（unit.spellRanks=${rulesRank}）求值，spec 逐级表按 input.rank=${rank} 取`,
    );
  }

  if (rangeMult === null) {
    gaps.push(
      specRange === null
        ? `[射程] spec.castRangeByRank 没有 rank ${rank} 的值（官方射程数据缺失），本次不做距离校验`
        : `[射程] 反推 native→地图单位系数失败（castRangeBase=${baseRange}、castRangeByRank[rank ${rank}]=${specRange}）：距离校验退化为直接用 spec.castRangeByRank（少了 target.radius / 自身半径两项）`,
    );
  }

  // 指向技能需要真实目标 id（例如赵信 E），只有地面坐标使用零半径点。
  function castDistanceFor(target: RulesUnit = { id:-1, x:aimIn.x, y:aimIn.y, radius:0 }): number | null {
    if (isPosNum(baseRange) && rangeMult !== null) {
      return castRange(game, casterView, spec.slot, target, baseRange, rangeMult);
    }
    return specRange;
  }

  /* ---------------- 数值：伤害 / 治疗 / 控制 ---------------- */

  const dataRes = spellData(casterView, spec.slot, deps) as CastSpellResource | null;
  const damagePick = pickDamageCalcKeyInfo(spec, dataRes);
  const damageKey = damagePick.key;
  const damageSpell = spec.tags.includes('Trait_DamageAbility');
  if (damageKey === null) {
    if (damageSpell) {
      const cand = (spec.calcKeys || []).join(',') || '（空）';
      gaps.push(
        Array.isArray(dataRes?.mEffectAmount)
          ? `[伤害] 该技能带 Trait_DamageAbility，但 calcKeys=[${cand}] 既没有含 damage 的键名，公式树里也没引用名字含 damage 的 DataValue；data 另有 mEffectAmount 可查，但该用哪个 effectIndex 没有依据，未采用 —— 本次不出伤害`
          : `[伤害] 该技能带 Trait_DamageAbility，但 calcKeys=[${cand}] 既没有含 damage 的键名，公式树里也没引用名字含 damage 的 DataValue，本次不出伤害`,
      );
    }
  } else {
    if (damagePick.fallback) {
      gaps.push(
        `[伤害] 所有候选都带百分比/工具提示标志（官方 mDisplayAsPercent / tooltipOnly，或键名含 percent|conversion|tooltip|approximate|missinghealth|belowhealth）：${damagePick.skipped.join(',')} ⇒ 已回退到**改动前的键顺序**选中 "${damageKey}"。百分比/工具提示键需要运行时参照量（目标最大生命 / 本次接到的伤害）才能变成绝对伤害，本轮**不换算** ⇒ 数值很可能不是伤害量，见 GAP-INDEX 的「百分比类伤害换算」`,
      );
    } else {
      if (damagePick.skipped.length) {
        gaps.push(
          `[伤害] 已按官方结构标志剔除非伤害候选：${damagePick.skipped.join(',')}（mDisplayAsPercent / tooltipOnly，或键名/引用名含 percent|conversion|tooltip|approximate|missinghealth|belowhealth），选中 "${damageKey}"`,
        );
      }
      if (LIMITED_DAMAGE_KEY.test(damageKey.toLowerCase())) {
        gaps.push(
          `[伤害] 所选伤害键 "${damageKey}" 名字里含 min/max/percent/tooltip/pve/monster 之类限定词，可能不是主伤害口径；同级候选按 data.mSpellCalculations 的键顺序取首个，本层不做取舍`,
        );
      }
    }
  }

  let damageValue: number | null = null;
  let damageEvaled = false;
  function evalDamage(): number | null {
    if (damageEvaled || damageKey === null) return damageValue;
    damageEvaled = true;
    try {
      const v = evalSpellCalculation(casterView, spec.slot, damageKey, evalDeps());
      if (!Number.isFinite(v)) {
        gaps.push(`[公式] evalSpellCalculation(${damageKey}) 返回非有限值（${v}），本次不出伤害`);
        damageValue = null;
      } else {
        damageValue = v;
      }
    } catch (e) {
      gaps.push(`[公式] evalSpellCalculation(${damageKey}) 抛错：${(e as Error).message}，本次不出伤害`);
      damageValue = null;
    }
    return damageValue;
  }

  // 伤害类型：spec 有就用；为 null 时按惯例兜底，但要明确这不是数据（只在真的出伤害时才记）
  let damageTypeGapPushed = false;
  /**
   * R38：官方 data 里明确写着、但通用选键器选不出来的伤害口径。
   *
   * 只收**同一槽位 DataValue 里 1:1 对得上**的公式，不做通用猜测：
   *  - Garen R：`BaseDamage + ExecuteDamage × 目标已损失生命`（`ExecuteDamage` 名字就是处决系数）
   *  - Chogath W：`mEffectAmount[0].byRank`（第一个 effect amount = 基础伤害；第二项 1.6 是 AP 系数，未采用）
   *
   * 这两个槽在改动前 `calcKeys` 为空/不含 damage ⇒ 伤害为 0（技能完全没效果）。
   */
  function specialDamageFor(v: RulesUnit): number | null {
    const heroId = heroIdOf(caster);
    if (heroId === 'Garen' && spec.slot === 3) {
      const base = dataValue(casterView, spec.slot, 'BaseDamage', evalDeps(), 0);
      const execute = dataValue(casterView, spec.slot, 'ExecuteDamage', evalDeps(), 0);
      const missing = Math.max(0, ((v.maxHp as number) || 0) - ((v.hp as number) || 0));
      const val = base + execute * missing;
      return Number.isFinite(val) && val > 0 ? val : null;
    }
    if (heroId === 'Chogath' && spec.slot === 1) {
      const table = (dataRes as { mEffectAmount?: Array<{ byRank?: (number | null)[]; values?: (number | null)[] }> } | null)
        ?.mEffectAmount;
      const first = table?.[0];
      const val = first?.byRank?.[rank - 1] ?? first?.values?.[rank] ?? null;
      return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : null;
    }
    return evalDamage();
  }

  function damageTypeFor(): CastDamageType {
    if (spec.damageType) return spec.damageType;
    if (!damageTypeGapPushed) {
      damageTypeGapPushed = true;
      gaps.push(
        '[伤害类型] spec.damageType 为 null（客户端不做伤害结算，官方 data 里也没有类型字段）；本次按「英雄技能默认魔法伤害」兜底 —— 这是惯例**不是数据**，world 若要区分请自行覆盖',
      );
    }
    return 'magic';
  }

  const taggedPositive = POSITIVE_TAGS.some((t) => spec.tags.includes(t));
  // `unit` 形状的目标阵营按源站口径判定（见 `ALLY_TARGET_SLOTS` 的注释）：
  // 正向标签说「友方」**必须**同时被白名单收录，才算真是指队友。
  // ⇒ 莫德凯撒 R 带 `Trait_ActiveHeal`（描述的是**自身**效果）但白名单没收它
  //   ⇒ 它打的是敌人（#108 修的就是这一条：过去点敌人被拒、大招永远放不出来）。
  const unitAllyTarget = shape === 'unit' && ALLY_TARGET_SLOTS.some(([h, s]) => h === heroIdOf(caster) && s === spec.slot);
  // 施法目标和伤害目标是两个概念：选队友落地的技能也带伤害标签。
  const allyUlt = unitAllyTarget && spec.slot === 3;
  const positiveSpell = shape === 'unit' ? unitAllyTarget : !damageSpell && taggedPositive;
  if (damageSpell && POSITIVE_TAGS.some((t) => spec.tags.includes(t))) {
    gaps.push(
      `[未做] 该技能同时带 Trait_DamageAbility 与正向标签（${spec.tags.filter((t) => POSITIVE_TAGS.includes(t)).join(', ')}）：data 里没有「谁被治疗/加盾」的字段，未出 heal，避免把回复加到敌人身上`,
    );
  }

  let healValue: number | null = null;
  let healEvaled = false;
  function evalHeal(): number | null {
    if (healEvaled) return healValue;
    healEvaled = true;
    const key = pickHealCalcKey(spec, dataRes);
    if (key === null) {
      const cands = spec.calcKeys || [];
      gaps.push(
        `[未做] 正向技能（治疗/护盾）：护盾值没有字段可传（CastHit 只有 damage/heal/control）；且 calcKeys=${JSON.stringify(cands)} 里没有可识别的回血键 —— ${cands.length} 个候选（键名 + 公式引用的 DataValue 名）都不含 heal，盾类键如 ShieldAmount/TotalShield 不是回血、未挪用；本次只登记目标，不回血`,
      );
      return null;
    }
    try {
      const v = evalSpellCalculation(casterView, spec.slot, key, evalDeps());
      healValue = Number.isFinite(v) ? v : null;
      if (healValue === null) gaps.push(`[公式] evalSpellCalculation(${key}) 返回非有限值，本次不出治疗量`);
    } catch (e) {
      gaps.push(`[公式] evalSpellCalculation(${key}) 抛错：${(e as Error).message}，本次不出治疗量`);
      healValue = null;
    }
    return healValue;
  }

  /**
   * 控制结果按**目标兵种**缓存：只有 `fear` 的时长依赖兵种（`RMinionFearDuration` /
   * `RChampionFearDuration`），其余 6 种与目标无关，所以同一兵种的第二个目标直接命中缓存。
   * gaps 只由第一次解析发出，免得一次 AoE 打两种兵种就把同一条缺口记两遍。
   */
  const controlByVictimKind = new Map<string, CastHit['control'] | null>();
  let controlGapsEmitted = false;

  function controlFor(v: RulesUnit): CastHit['control'] | undefined {
    const k = typeof v.kind === 'string' ? v.kind : '';
    if (controlByVictimKind.has(k)) return controlByVictimKind.get(k) ?? undefined;
    const c = resolveControl(v, !controlGapsEmitted);
    controlGapsEmitted = true;
    controlByVictimKind.set(k, c ?? null);
    return c ?? undefined;
  }

  /**
   * 读一个技能槽位的控制效果。判据只有一条：**官方 DataValue 的名字**。
   *
   * 顺序：`fear`（名字按目标兵种二选一）→ `CONTROL_BY_DATAVALUE` 表序（表序即优先级）。
   * 时长一律取 `DataValues.raw[rank]`（经 `dataValue()`，与伤害/治疗同一条查表路径）；
   * 取不到正值就不出 control，并记 gap。**不写死任何数值**。
   */
  /**
 * R38：减速比例的数据名。
 *
 * 官方 `SlowPercent` / `SlowBase` 在同一批数据里既有百分数（30..90）也有分数（0.1..0.99），
 * 还有少数负数；客户端 `slowPercent` 的读法是 `1 - (slowPercent || .45)`（分数），
 * 所以这里统一绝对值 + 大于 1 就除以 100。证据口径写进 README §4.38。
 */
const SLOW_PERCENT_NAMES = ['slowpercent', 'slowbase'] as const;

/** 没有 `SlowDuration` 时，减速持续时间可用的同槽位 DataValue 名（按优先级） */
const SLOW_DURATION_NAMES = [
  'slowduration',
  'slowzoneduration',
  'slowlingerduration',
  'debuffduration',
  'wallduration',
  'wduration',
  'duration',
] as const;

function resolveControl(v: RulesUnit, emitGaps: boolean): CastHit['control'] | undefined {
    const dvs = spellData(casterView, spec.slot, deps).DataValues || [];
    const named = dvs.filter((d): d is { name: string } => typeof (d as { name?: unknown }).name === 'string');

    const findDv = (names: readonly string[], exactOnly = false): string | null => {
      for (const key of names) {
        const exact = named.find((d) => d.name.toLowerCase() === key);
        if (exact) return exact.name;
        if (exactOnly) continue;
        const loose = named.find((d) => d.name.toLowerCase().includes(key));
        if (loose) return loose.name;
      }
      return null;
    };

    const slowPercentFor = (): number | null => {
      const name = findDv(SLOW_PERCENT_NAMES);
      if (!name) return null;
      const raw = dataValue(casterView, spec.slot, name, evalDeps(), 0);
      if (typeof raw !== 'number' || !Number.isFinite(raw) || raw === 0) return null;
      let p = Math.abs(raw);
      if (p > 1) p /= 100;
      return p > 0 && p < 1 ? p : null;
    };

    const slowDurationFallback = (): number | null => {
      // 只找持续时间，不碰 `SlowPercent` 本身
      const name = findDv(SLOW_DURATION_NAMES, true);
      if (!name) return null;
      const raw = dataValue(casterView, spec.slot, name, evalDeps(), 0);
      return isPosNum(raw) ? raw : null;
    };

    const fearName = v.kind === 'minion' ? FEAR_MINION_DATAVALUE : FEAR_CHAMPION_DATAVALUE;
    const fearHit = named.find((d) => d.name.toLowerCase() === fearName);
    if (fearHit) {
      const value = dataValue(casterView, spec.slot, fearHit.name, evalDeps(), 0);
      if (isPosNum(value)) return asControl('fear', value);
      if (emitGaps) gaps.push(`[控制] 恐惧时长 DataValue "${fearHit.name}" 在 rank ${rank} 取不到正值，未出 control`);
      return undefined;
    }

    for (const { match, kind, exclude } of CONTROL_BY_DATAVALUE) {
      const matches = named.filter(
        (d) => d.name.toLowerCase().includes(match) && !(exclude && d.name.toLowerCase().includes(exclude)),
      );
      if (!matches.length) continue;
      const name = matches[0]!.name;
      if (emitGaps && matches.length > 1) {
        gaps.push(
          `[控制] 匹配到多个时长 DataValue（${matches.map((m) => m.name).join(', ')}），按 data 数组顺序取首个 "${name}" 当 ${kind} 时长；Min/Max 之类端点未做取舍`,
        );
      }
      const value = dataValue(casterView, spec.slot, name, evalDeps(), 0);
      if (isPosNum(value)) {
        // R38：减速同时带上幅度；其它控制没有 percent
        const percent = kind === 'slow' ? slowPercentFor() : null;
        return asControl(kind, value, percent ?? undefined);
      }
      if (emitGaps) gaps.push(`[控制] 时长 DataValue "${name}" 在 rank ${rank} 取不到正值，未出 control`);
      return undefined;
    }

    // R38：没有 `SlowDuration` 的减速技能（Karthus W / Singed W / Nasus W / Lux E …）
    // 用「SlowPercent + 同槽位持续时间名」组合出 slow。两者都有才出，缺一不猜。
    const slowPercent = slowPercentFor();
    const slowDuration = slowDurationFallback();
    if (slowPercent !== null && slowDuration !== null) {
      if (emitGaps) {
        gaps.push(
          `[控制] R38：无 SlowDuration，用 SlowPercent=${slowPercent.toFixed(3)} + 持续时间 ${slowDuration.toFixed(3)}s 组合出 slow（客户端 slowPercent 读法见 cast.ts 顶部）`,
        );
      }
      return asControl('slow', slowDuration, slowPercent);
    }

    // 认得出是控制、但无证据决定写哪个槽位 ⇒ 只登记理由，绝不猜
    if (emitGaps) {
      const unmapped = named
        .map((d) => [d.name, UNMAPPED_CC_DATAVALUE[d.name.toLowerCase()]] as const)
        .filter(([, reason]) => Boolean(reason));
      if (unmapped.length) {
        gaps.push(
          `[未做] 控制：这个技能带 ${unmapped.map(([n]) => `"${n}"`).join(' / ')}，但无证据可依，本次不出 control。理由 —— ` +
            unmapped.map(([n, r]) => `${n}：${r}`).join('；'),
        );
      }
    }
    return undefined;
  }

  /**
   * 唯一一处把 `CastControlKind` 塞进 `CastHit['control']` 的地方。
   */
  function asControl(kind: CastControlKind, duration: number, percent?: number): CastHit['control'] {
    return { kind, duration, ...(percent === undefined ? {} : { percent }) } as CastHit['control'];
  }

  /* ---------------- 半径 ---------------- */

  /**
   * 官方半径（地图单位）。优先级：
   *   1. `spec.radiusByRank[rank-1]`（spells.ts 从官方 `castRadius` 推出）
   *   2. `deps` 里该技能资源的 `targeterGeometry`：`TargeterDefinitionAoe.overrideRadius`（native → 地图单位）
   * 两个来源都记 gap 说明出处；都取不到返回 null。
   *
   * 换算系数优先用 `rangeMult`（= `castRangeByRank / castRangeBase` 反推的比例，可算时就等于
   * `nativeToMap()`）；**反推不出来时不能放弃** —— 射程取不到值与「没有半径」是两件事
   * （`Ekko/R`：官方 `castRangeByRank = [0,0,0,0,0]` ⇒ `castRangeBase === 0` ⇒ 没法反推，
   * 但 targeter 的 `overrideRadius = 375` 是有的）。这种情况退用 meta 的单位换算系数
   * `nativeToMap()`，与 `spells.ts` 把 `castRadius` 变成 `radiusByRank` 用的是**同一个系数**。
   */
  function resolveRadius(): number | null {
    const fromSpec = atRank(spec.radiusByRank, rank);
    if (fromSpec !== null) return fromSpec;
    const raw = spellData(casterView, spec.slot, deps).targeterGeometry;
    if (!Array.isArray(raw)) return null;
    const aoe = (raw as TargeterGeometryEntry[]).find((t) => t?.type === 'TargeterDefinitionAoe');
    const native = atRank(aoe?.overrideRadius, rank);
    if (native === null) return null;
    const factor = rangeMult ?? nativeToMap();
    const map = native * factor;
    gaps.push(
      `[口径] spec.radiusByRank 为空（官方 castRadius 缺失），半径改用 deps 里 targeterGeometry 的 TargeterDefinitionAoe.overrideRadius=${native}（native）换算成 ${map.toFixed(3)} 地图单位；targeter 半径是官方 targeter 圈的半径，与结算半径是否完全同源**未经验证**（例：Galio R 的 castRadius=325 而 targeter overrideRadius=650，两者差 2 倍）` +
        (rangeMult === null
          ? `。本次换算系数**不是射程比例**，而是 meta 的单位换算系数 nativeToMap()=${factor}（射程比例反推不出来：castRangeBase=${baseRange}、castRangeByRank[rank ${rank}]=${specRange}）`
          : ''),
    );
    return map;
  }

  /* ---------------- 命中收集 ---------------- */

  const hitMap = new Map<number, CastHit>();

  function addHit(v: RulesUnit, patch: Partial<CastHit>): void {
    const id = v.id;
    const prev = hitMap.get(id);
    if (!prev) {
      hitMap.set(id, { id, ...patch });
      return;
    }
    if (patch.damage !== undefined) prev.damage = patch.damage;
    if (patch.damageType !== undefined) prev.damageType = patch.damageType;
    if (patch.heal !== undefined) prev.heal = patch.heal;
    if (patch.control !== undefined && prev.control === undefined) prev.control = patch.control;
  }

  /**
   * 命中：同一技能每个目标的伤害同值（只会求值一次）。
   *
   * 返回值仍是「**伤害**求出来了没有」，但**控制不再挂在伤害上**：
   * 伤害键选不出来的技能（Darius W/E、DrMundo Q …）过去连一条 hit 都不产生 ⇒ 它们的
   * `SlowDuration` 明明在官方 data 里，却静默失效。现在伤害为 null 时照样出一条
   * 「只有 control」的 hit（`world.ts` 的 `if (h.damage && h.damage > 0)` 会跳过伤害、
   * `if (h.control)` 会照常施加）。伤害口径一个字没动。
   */
  function addDamage(v: RulesUnit): boolean {
    const dmg = specialDamageFor(v);
    const control = controlFor(v);
    if (dmg === null && control === undefined) return false;
    addHit(v, { ...(dmg === null ? {} : { damage: dmg, damageType: damageTypeFor() }), control });
    return dmg !== null;
  }

  /** 正向效果的作用对象：数值读不出来也要登记目标（world 才知道这次作用在谁身上） */
  function addHeal(v: RulesUnit): void {
    const h = evalHeal();
    addHit(v, h === null ? {} : { heal: h });
  }

  /** 圆命中（碰撞体重叠）：圆心 center、半径 r，目标自身碰撞体与之相交即命中 */
  function inCircle(centerX: number, centerY: number, r: number, v: RulesUnit): boolean {
    return Math.hypot(v.x - centerX, v.y - centerY) <= r + ((v.radius as number) || 0);
  }

  /** 扇形命中：距离和夹角都计入目标碰撞半径，擦边大体型也能打中。 */
  function inCone(limit: number, halfRad: number, v: RulesUnit): boolean {
    return coneContains(cx, cy, ux, uy, limit, halfRad, v);
  }

  /* ---------------- 形状分派 ---------------- */

  const projectiles: CastProjectile[] = [];
  /** R39：目标强制位移 */
  const forcedMoves: CastForcedMove[] = [];
  /** 弹道（或线/扇的视觉弹道）的终点，供 missile 特效用 */
  let missileEnd: { x: number; y: number } | null = null;
  let failReason: string | null = null;
  /** R37：施法者本人的位移（dash/blink）；null = 不移动 */
  let movement: CastMovement | null = null;

  /** 位移速度兜底：官方数据没给速度时用 1200 native/s（≈253 地图单位/s） */
  function movementSpeed(preferred: number): number {
    if (Number.isFinite(preferred) && preferred > 0) return preferred;
    return 1200 * nativeToMap();
  }

  /** 距离 → 时长：0.12–0.55 s 的手感包络；数据只给距离与速度，包络是 R37 的推断值 */
  function movementDuration(distance: number, speed: number): number {
    if (distance <= 1e-6 || speed <= 0) return 0;
    return Math.max(0.12, Math.min(0.55, distance / speed));
  }

  function makeMovement(
    decision: MovementDecision,
    to: { x: number; y: number },
    trackTarget: number | null,
    hits: CastHit[],
  ): CastMovement {
    const distance = Math.hypot(to.x - cx, to.y - cy);
    const speed = movementSpeed(decision.speed);
    const duration = decision.mode === 'blink' ? 0 : movementDuration(distance, speed);
    return {
      mode: decision.mode === 'blink' ? 'blink' : 'dash',
      from: { x: cx, y: cy },
      to,
      start: input.time,
      duration,
      speed: decision.mode === 'blink' ? 0 : speed,
      trackTarget,
      clientKind: decision.clientKind,
      hits,
      reason: decision.reason,
    };
  }

  /**
   * R39：登记一次目标强制位移。
   *
   * 只接受**数据里明确写出的距离**（`KnockBackDistance` / `KickDistance` / `FlingDistance` /
   * `KnockbackDistance`）。`XinZhao.R` 的数据里没有距离，使用 LoL 口径 450 native 并记 gap。
   * 方向：默认沿「施法者→目标」向外推；`behind` = 越过施法者抛到身后（Singed E）。
   */
  function pushForcedMove(
    target: RulesUnit,
    kind: CastForcedMove['kind'],
    nativeDistance: number,
    mode: 'away' | 'behind' | 'to',
    toPoint?: { x: number; y: number },
    durationOverride?: number,
    reason = '',
  ): void {
    const dx = target.x - cx;
    const dy = target.y - cy;
    const d = Math.hypot(dx, dy) || 1;
    let to = toPoint;
    if (!to) {
      const dist = Math.max(0, nativeDistance) * nativeToMap();
      to = mode === 'behind'
        ? { x: cx - (dx / d) * dist, y: cy - (dy / d) * dist }
        : { x: target.x + (dx / d) * dist, y: target.y + (dy / d) * dist };
    }
    const travel = Math.hypot(to.x - target.x, to.y - target.y);
    const duration = durationOverride ?? Math.max(0.15, Math.min(0.45, travel / (1200 * nativeToMap())));
    forcedMoves.push({
      targetId: target.id,
      from: { x: target.x, y: target.y },
      to,
      start: input.time,
      duration,
      kind,
      holderId: caster.id,
      reason,
    });
  }

  const dvNative = (name: string, fallback = 0): number => {
    const v = dataValue(casterView, spec.slot, name, evalDeps(), fallback);
    return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  };

  /** R39：unit 形状的击退/携带；没有对应数据的槽不动 */
  function addUnitForcedMoves(target: RulesUnit): void {
    const key = `${heroIdOf(caster)}.${spec.slot}`;
    switch (key) {
      case 'Alistar.1':
        pushForcedMove(target, 'knockback', dvNative('KnockBackDistance', 700), 'away', undefined, undefined, 'Alistar W：KnockBackDistance');
        break;
      case 'LeeSin.3':
        pushForcedMove(target, 'knockback', dvNative('KickDistance', 800), 'away', undefined, undefined, 'LeeSin R：KickDistance');
        break;
      case 'Singed.2':
        pushForcedMove(target, 'knockback', dvNative('FlingDistance', 420), 'behind', undefined, undefined, 'Singed E：FlingDistance（过肩摔到施法者身后）');
        break;
      case 'Tristana.3':
        pushForcedMove(target, 'knockback', dvNative('KnockbackDistance', 400), 'away', undefined, undefined, 'Tristana R：KnockbackDistance');
        break;
      case 'Vayne.2':
        pushForcedMove(target, 'knockback', dvNative('KnockbackDistance', 475), 'away', undefined, undefined, 'Vayne E：KnockbackDistance');
        break;
      case 'Sett.3':
        if (movement) {
          pushForcedMove(target, 'carry', 0, 'to', movement.to, movement.duration, 'Sett R：把目标携带到落点');
        }
        break;
      default:
        break;
    }
  }

  if (spec.heroId === 'Garen' && spec.slot === 0) {
    // Q 激活只强化自身，控制和伤害在普攻接触时结算。
    hitMap.set(caster.id, { id:caster.id });
  } else if (spec.heroId === 'XinZhao' && spec.slot !== 2) {
    if (shape === 'self') hitMap.set(caster.id, { id:caster.id });
    gaps.push('[接缝] 赵信 Q 在普攻命中时，W / R 在各段前摇结束时判定');
  } else if (shape === 'self') {
    const radius = resolveRadius();
    if (damageKey !== null && radius === null) {
      gaps.push(
        '[半径] self 形状的伤害型技能拿不到官方半径（castRadius 与 targeterGeometry 都没有），本次只登记施法者自身，不波及敌人（`SELF_RADIUS_SPELLS` 是射程加成的技能下标表，不是半径，见文件头）',
      );
    }
    // ⚠ 这里**不能**再挂 `evalDamage() !== null` 的门（R7 修正）。
    // 挂了它的后果：**伤害键选不出来的 self 技能，控制被静默丢掉**。
    // 实测（`tmp-deploy/R7-self-shape-delta.mjs`，用 mutation 回旧门控取差集）：
    // 64 个 self 技能里旧实现能落 10 个、丢掉 4 个 —— Darius/W(slow)、Tryndamere/W(slow)、
    // Fiora/E(slow)、Aatrox/R(fear)；改后 14 个落地，delta = +4 / −0（无回归）。
    // （R8 起 `test/cc.check.ts` 的夹具已改成真值驱动（`spellSpec()`），它的 `Aatrox/R`
    //  钉子看得见这条分支 —— 变异回旧门控会让它变红，见 README §4.14.3。）
    // 改成只看半径后，`addDamage()` 自己的「伤害与控制都取不出才 return」守卫保证：
    // 其余 60 个技能行为逐字节不变。
    // ⚠ 证据分档：`castRadius` 是官方字段（extractor `SPELL_KEEP` 收录、`heroes.json` 已平铺），
    // 但「`Self` 目标类型的技能把 DataValue 里的控制施加到**半径内敌人**身上」这一目标集语义
    // **未经实测验证**（源站不产生这条路径的抓包）—— README §4.13 记为缺口。
    if (radius !== null) {
      for (const v of enemies) if (inCircle(cx, cy, radius, v)) addDamage(v);
    }
    if (positiveSpell) addHeal(casterView);
    // 自身条目：buff/护盾/回血类没有伤害也要登记，world 才知道这次施法作用在自己身上
    if (!hitMap.has(caster.id)) hitMap.set(caster.id, { id: caster.id });
  } else if (shape === 'selfAoe') {
    const radius = resolveRadius();
    if (radius === null) {
      gaps.push(
        '[半径] selfAoe 形状拿不到官方半径（castRadius 与 targeterGeometry 都没有），本次不出命中（`SELF_RADIUS_SPELLS` 是射程加成的技能下标表，不是半径，见文件头）',
      );
    } else {
      if (positiveSpell) {
        for (const v of allies) if (inCircle(cx, cy, radius, v)) addHeal(v);
      } else {
        for (const v of enemies) if (inCircle(cx, cy, radius, v)) addDamage(v);
      }
      for (const v of skippedNonCombat) {
        if (inCircle(cx, cy, radius, v)) {
          gaps.push(`[未做] 半径内有非战斗单位（id=${v.id} kind=${v.kind}），建筑/其它 kind 默认不吃技能，未命中`);
        }
      }
    }
  } else if (shape === 'unit') {
    const targetId = input.targetId;
    const target = targetId === undefined || targetId === null ? null : viewById.get(targetId) ?? null;
    if (!target) {
      failReason = 'no-target';
      gaps.push(`[目标] unit 形状需要 input.targetId 指向场上单位，本次 ${targetId === undefined || targetId === null ? '没有 targetId' : `targetId=${targetId} 不在 units 里`}`);
    } else if (!isAlive(target)) {
      failReason = 'no-target';
      gaps.push(`[目标] targetId=${target.id} 已死（alive/hp 判定不过），不出手`);
    } else if (!TARGETABLE_KINDS.includes((target.kind as string) || '') &&
        !(spec.heroId==='Tristana'&&spec.slot===2&&target.kind==='tower')) {
      failReason = 'no-target';
      gaps.push(`[目标] targetId=${target.id} 的 kind=${target.kind} 不在 ${TARGETABLE_KINDS.join('/')} 里（建筑/其它 kind 默认不作为技能目标），不出手`);
    } else {
      const sameTeam = target.team === casterTeam;
      const devour = spec.heroId === 'TahmKench' && spec.slot === 3 && !sameTeam &&
        target.tahmTasteTeam === casterTeam && Number(target.tahmTasteStacks) >= 3;
      const allyLeap=spec.heroId==='Jax'&&spec.slot===0&&sameTeam&&target.id!==caster.id;
      if ((allyUlt && (target.kind !== 'hero' || target.id === caster.id)) ||
          (!devour && !allyLeap && (positiveSpell ? !sameTeam : sameTeam))) {
        failReason = 'no-target';
        gaps.push(
          positiveSpell
            ? `[目标] 该槽在源站的友方指向白名单里（ALLY_TARGET_SLOTS），只作用于友方，而 targetId=${target.id} 是敌方，不出手`
            : `[目标] 该槽按源站口径只能指敌方（伤害型技能一律只作用于敌方），而 targetId=${target.id} 与施法者同队（team=${casterTeam}），不出手`,
        );
      } else {
        const limit = castDistanceFor(target);
        if (limit !== null && dist(casterView, target) > limit) {
          failReason = 'out-of-range';
          gaps.push(`[射程] 目标距离 ${dist(casterView, target).toFixed(3)} > 施法距离 ${limit.toFixed(3)}（地图单位），不出手`);
        } else {
          planAim = { x: target.x, y: target.y };
          castFacing = Math.hypot(target.x - cx, target.y - cy) > MIN_DIR_LEN ? Math.atan2(target.y - cy, target.x - cx) : castFacing;
          const moveDecision = resolveMovement({
            heroId: heroIdOf(caster) ?? '',
            slot: spec.slot,
            shape,
            tags: spec.tags,
            speed: spec.missileSpeed,
          });
          if (allyUlt) {
            // 由辅助技能系统处理落地和释放，绝不把友军送入敌方伤害公式。
            hitMap.set(target.id, { id: target.id });
          } else if (moveDecision.mode !== 'none') {
            // R37：位移型 unit 技能不再造「追踪弹」—— 人真的走过去/闪过去，伤害在到达时结算。
            const dmg = allyLeap ? null : evalDamage();
            const moveHits: CastHit[] = [];
            if (dmg !== null) {
              moveHits.push({ id: target.id, damage: dmg, damageType: damageTypeFor() });
            }
            // 控制保持 R7 的时窗口径（施法瞬间），见 CastMovement.hits 的注释。
            const control = controlFor(target);
            const charge = spec.heroId === 'XinZhao' && spec.slot === 2;
            if (control && !charge) addHit(target, { control });
            if (positiveSpell) addHeal(target);
            // R37：unit 位移的落点就是目标位置。**不要**额外留站位：
            // J4 R 的墙心在目标脚下，留站位会把施法者挡在墙外；精确落在目标圆心由
            // `separateUnits` 的镜像安全推开来处理（见 `pushOut` 的 team 方向）。
            // R39：Sett R 例外 —— 抱起目标一起落到目标身后约 60 地图单位，否则
            // 「携带」在 wire 上看不出位移（目标和施法者停在同一格）。
            let to = { x: target.x, y: target.y };
            if (heroIdOf(caster) === 'Sett' && spec.slot === 3) {
              const dx = target.x - cx;
              const dy = target.y - cy;
              const d = Math.hypot(dx, dy) || 1;
              to = { x: target.x + (dx / d) * 60, y: target.y + (dy / d) * 60 };
            }
            movement = makeMovement(moveDecision, to, target.id, charge ? [] : moveHits);
            if (charge) movement.impact = {
              radius:dvNative('AoERadius',250)*nativeToMap(), damage:dmg ?? 0, damageType:'magic',
              control:{ kind:'slow', percent:dvNative('SlowAmount',30)/100, duration:dvNative('SlowDuration',.5) },
            };
            gaps.push(
              `[位移] R37：${moveDecision.reason}；目标 id=${target.id}；`
                + `距离=${Math.hypot(to.x - cx, to.y - cy).toFixed(2)}，`
                + `速度=${movementSpeed(moveDecision.speed).toFixed(2)}，`
                + `时长=${movement.duration.toFixed(3)}s；伤害延迟到到达时结算，控制仍按施法瞬间（R7 兼容口径）`,
            );
          } else {
            const dmg = evalDamage();
            const speed = spec.missileSpeed;
            if (dmg !== null && isPosNum(speed)) {
              // 有弹道：伤害挂弹道，到达时由 world 结算，不重复进 hits
              projectiles.push({
                fromX: cx,
                fromY: cy,
                toX: target.x,
                toY: target.y,
                targetId: target.id,
                onContact: { maxHits: 1, control: controlFor(target) },
                speed,
                radius: 0,
                damage: dmg,
                damageType: damageTypeFor(),
              });
              missileEnd = { x: target.x, y: target.y };
              gaps.push(
                '[接缝] 该技能有 missileSpeed：伤害挂在 CastProjectile 上（hits 里不重复出），由 world 在到达时结算；弹道自身的碰撞半径 data 里没有，radius 填 0（此处 `targetId !== null` ⇒ 走追踪命中、不经过 `impact()`，radius=0 不影响结算；与落点分支的 radius=0 后果不同）',
              );
            } else {
              // 伤害键选不出来时也会走这里 ⇒ 至少把控制发出去（见 addDamage 的说明）
              addDamage(target);
            }
            if (positiveSpell) {
              addHeal(target);
            } else if (!damageSpell) {
              // 单体 buff 类（对自己人的增益）：登记目标，但 data 里没有可读的数值字段
              if (!hitMap.has(target.id)) hitMap.set(target.id, { id: target.id });
            }
          }
          // R39：击退/携带（与本人是否位移无关）
          addUnitForcedMoves(target);
          const missile = projectiles.find(p => p.targetId === target.id);
          if (missile?.onContact && forcedMoves.at(-1)?.kind === 'knockback') {
            missile.onContact.knockback = forcedMoves.pop();
          }
        }
      }
    }
  } else if (shape === 'location' || shape === 'area') {
    const limit = castDistanceFor();
    if (limit !== null && aimLen > limit) {
      // 落点类超距 ⇒ **夹到射程**，不拒绝。原站实测（R25，自定义房全量 state）：
      //   · Galio Q（data.targetType = `Location`，我们的 `clamped=false`）在 1917 地图单位处点地：
      //     施法**被接受**（cd 起跳），落点被夹到 `range ≈ 200.3` 后发出两段曲线弹道；
      //   · 对照组 Garen R（Unit，dist 483）与 Fiora R（Unit，784）超距时 cd 完全没动 ⇒
      //     单位目标类仍然是「拒绝」，规则没变。
      // 修复前这里对 `clamped=false` 直接 `failReason='out-of-range'`：玩家点到射程外，
      // 技能**静默不出**（无回执、无特效、不扣蓝），看起来像「技能坏了」。
      planAim = { x: cx + ux * limit, y: cy + uy * limit };
      // 夹取后 facing 仍是同一方向，无需改
      gaps.push(
        `[射程] 落点 ${aimLen.toFixed(3)} 超出射程 ${limit.toFixed(3)}，按射线夹到最大距离（地图单位；落点类施法不拒绝）`,
      );
    }
    if (failReason === null) {
      const radius = resolveRadius();
      if (radius === null) {
        gaps.push(
          '[半径] 落点技能拿不到官方半径（castRadius 与 targeterGeometry 都没有）：等效半径取 0，这不是官方 AoE 口径；半径 0 的后果按分支不同 —— 非弹道分支退化为**单点命中**（只有落点落在目标碰撞体内才算命中）。⚠ 有 `missileSpeed` 但半径 0 的槽位由 R23-D 守卫**改判**到这里（走弹道会被 world 静默删伤害，见下面的 `[半径] … 走弹道分支时…` 条）',
        );
      }
      const r = radius ?? 0;
      const dmg = evalDamage();
      const speed = spec.missileSpeed;
      // R37：先判「施法者本人要不要移动」。位移型槽不再造投递弹道，
      // 伤害延迟到落点（到达时结算），控制仍按 R7 的时窗口径留在 hits。
      const moveDecision = resolveMovement({
        heroId: heroIdOf(caster) ?? '',
        slot: spec.slot,
        shape,
        tags: spec.tags,
        speed: spec.missileSpeed,
      });
      if (moveDecision.mode !== 'none') {
        const moveTo = planAim;
        movement = makeMovement(moveDecision, moveTo, null, []);
        movement.impact = {
          radius: r, damage: dmg ?? 0, damageType: damageTypeFor(), control: controlFor(casterView),
          pull: spec.heroId === 'Yone' && spec.slot === 3,
        };
        gaps.push(
          `[位移] R37：${moveDecision.reason}；落点=(${moveTo.x.toFixed(2)},${moveTo.y.toFixed(2)})，`
            + `距离=${Math.hypot(moveTo.x - cx, moveTo.y - cy).toFixed(2)}，`
            + `速度=${movementSpeed(moveDecision.speed).toFixed(2)}，`
            + `时长=${movement.duration.toFixed(3)}s；到达时按半径 ${r.toFixed(2)} 筛选当前目标`,
        );
      } else {
        // R36：投递方式由数据决定（判据表见 resolveDelivery）。
        //  · 有正落地半径 → toPointAoe（保持 R23-D 之前的既有行为）
        //  · 无半径但 mMissileSpec 声明（宽度/行为）→ lineCollide（4 个槽：Irelia R / Aatrox W /
        //    Tahm Q / Mel E；不再需要落地半径，伤害在途中命中时结算）
        //  · 其余 → instant（Galio Q / Diana Q / Yuumi Q 仍记缺口）
        const decision = resolveDelivery({
          shape,
          hasUnitTarget: false,
          speed,
          radius,
          missileWidth: spec.missileWidth,
          missileBehaviors: spec.missileBehaviors,
        });
        if (dmg !== null && decision.mode === 'toPointAoe') {
          projectiles.push({
            fromX: cx,
            fromY: cy,
            toX: planAim.x,
            toY: planAim.y,
            targetId: null,
            speed: decision.speed,
            // ⚠ radius 在这里是「到达时的结算半径」（0 ⇒ world 侧 `aoe=false`、落地直接 return 不结算，**不是**「单点命中」），不是弹道碰撞半径（见文件头第 4 条）
            radius: r,
            onContact: { maxHits: Infinity, control: controlFor(casterView) },
            damage: dmg,
            damageType: damageTypeFor(),
          });
          missileEnd = { x: planAim.x, y: planAim.y };
          gaps.push(
            '[接缝] 该技能有 missileSpeed：伤害挂在 CastProjectile 上（hits 里不重复出伤害），由 world 在到达时按 CastProjectile.radius 结算；但 world 侧 `aoe = (targetId === null && radius > 0)`，所以 radius=0 时 aoe=false、impact() 直接 return ⇒ **伤害彻底不结算**（贴脸也不掉血），不存在「单点命中」这一档；控制和伤害在落地时一同结算',
          );
        } else if (dmg !== null && decision.mode === 'lineCollide') {
          projectiles.push({
            fromX: cx,
            fromY: cy,
            toX: planAim.x,
            toY: planAim.y,
            targetId: null,
            speed: decision.speed,
            radius: 0,
            damage: dmg,
            damageType: damageTypeFor(),
            collideEnemies: true,
            collisionRadius: decision.width / 2,
            pierce: decision.pierce,
            onContact: { maxHits: Infinity, control: controlFor(casterView) },
          });
          gaps.push(
            `[接缝] R36 投递描述符：${decision.reason}；`
              + `命中${decision.pierce ? '后继续飞（穿透，按 behaviors 缺 DestroyOnHit 判定）' : '最近一个后消失'}`,
          );
        } else {
          if (dmg !== null && isPosNum(speed) && r <= 0 && decision.mode === 'instant') {
            gaps.push(
              `[半径] 该技能有 missileSpeed（${speed} 地图单位/秒）但结算半径为 0，且没有 mMissileSpec 导弹规格：`
                + '无法走弹道（会静默删伤害）也无法确定碰撞宽度 ⇒ 仍按落点单点命中（近乎打不中）。'
                + '要真正修好必须有**有证据**的半径/宽度（Galio Q / Diana Q / Yuumi Q，GAP-INDEX）',
            );
          }
          // 伤害键选不出来时也会走这里 ⇒ 至少把控制发出去（见 addDamage 的说明）
          for (const v of enemies) if (inCircle(planAim.x, planAim.y, r, v)) addDamage(v);
        }
      }
      if (positiveSpell) {
        for (const v of allies) if (inCircle(planAim.x, planAim.y, r, v)) addHeal(v);
      }
      for (const v of skippedNonCombat) {
        if (inCircle(planAim.x, planAim.y, r, v)) {
          gaps.push(`[未做] 落点半径内有非战斗单位（id=${v.id} kind=${v.kind}），建筑/其它 kind 默认不吃技能，未命中`);
        }
      }
    }
  } else if (shape === 'direction') {
    const length = specRange;
    if (length === null) {
      gaps.push('[形状] direction 形状的长度取射程，但 spec.castRangeByRank 没有可用值，本次不出命中');
    } else {
      const to = { x: cx + ux * length, y: cy + uy * length };
      planAim = to;
      const from = { x: cx, y: cy };
      const missileSpeed = spec.missileSpeed;
      const cleaver = ray && spec.heroId === 'DrMundo' && spec.slot === 0;
      const staff = ray && spec.heroId === 'Lux' && spec.slot === 1;
      const dmg = staff ? 0 : cleaver ? dataValue(casterView, spec.slot, 'MinimumDamage', evalDeps(), 0) : evalDamage();
      const healthRatio = cleaver ? dataValue(casterView, spec.slot, 'CurrentHealthDamage', evalDeps(), 0) : undefined;
      // R36：投递方式由数据决定（Direction + 弹速 ⇒ 直线导弹；穿透看 DestroyOnHit 是否缺失）。
      const decision = resolveDelivery({
        shape,
        hasUnitTarget: false,
        speed: missileSpeed,
        radius: null,
        missileWidth: spec.missileWidth ?? spec.lineWidth,
        missileBehaviors: spec.missileBehaviors,
      });
      if (dmg !== null && decision.mode === 'lineCollide') {
        // R35：Direction + missileSpeed 是**飞行导弹**（Ezreal Q/W、Ryze Q）。
        // 过去这里沿线段瞬发结算并把 missile 名静态画在施法者脚下 + `nativeBeamEnd`；
        // 但客户端 **0 处读 `missileEnd`**，`nativeBeamEnd` 只有艾瑞莉娅 E 的专属渲染器读，
        // 通用飞行物只认 `projectiles[].missileEffect`（`qf` @4473746）⇒ 表现成「特效在身上」。
        projectiles.push({
          fromX: cx,
          fromY: cy,
          toX: to.x,
          toY: to.y,
          targetId: null,
          speed: decision.speed,
          radius: 0,
          damage: dmg,
          damageType: damageTypeFor(),
          collideEnemies: true,
          collisionRadius: decision.width / 2,
          pierce: ray ? ray.maxHits > 1 : decision.pierce,
          onContact: ray ? { ...ray, healthRatio, control: staff ? undefined : controlFor(casterView),
            ...(staff ? { shield: {
              amount: dataValue(casterView, 1, 'BaseShieldAmount', evalDeps(), 0) +
                (Number(caster.ap) || 0) * dataValue(casterView, 1, 'APRatio', evalDeps(), 0),
              duration: dataValue(casterView, 1, 'ShieldDuration', evalDeps(), 0),
            } } : {}),
            ...(staff || (spec.slot === 0 && (spec.heroId === 'Ahri' || spec.heroId === 'Ekko')) ? {
              recall: {
                damage: spec.heroId === 'Ekko' ? evalSpellCalculation(casterView, 0, 'RecallDamage', evalDeps()) : dmg,
                type: spec.heroId === 'Ahri' ? 'true' : damageTypeFor(),
              },
            } : {}),
            ...(spec.heroId === 'Jinx' && spec.slot === 3 ? { splash: {
              radius: dataValue(casterView, 3, 'AoERadius', evalDeps(), 0) * nativeToMap(),
              multiplier: dataValue(casterView, 3, 'AoEDamageMult', evalDeps(), 0),
              maxDamage: evalSpellCalculation(casterView, 3, spec.calcKeys[1]!, evalDeps()),
              missing: dataValue(casterView, 3, 'PercentDamage', evalDeps(), 0) / 100,
            } } : {}),
          } : { maxHits: Infinity, control: controlFor(casterView) },
        });
      } else {
        let half = 0;
        if (isPosNum(spec.lineWidth)) {
          half = spec.lineWidth / 2;
        } else {
          gaps.push('[口径] spec.lineWidth 为空：线宽按 0 处理（只有线段本身与目标碰撞体相交才算命中），非官方口径');
        }
        for (const v of enemies) {
          if (segmentCircleFirstHit(from, to, v, ((v.radius as number) || 0) + half) !== null) addDamage(v);
        }
        for (const v of skippedNonCombat) {
          if (segmentCircleFirstHit(from, to, v, ((v.radius as number) || 0) + half) !== null) {
            gaps.push(`[未做] 线段穿过非战斗单位（id=${v.id} kind=${v.kind}），建筑/其它 kind 默认不吃技能，未命中`);
          }
        }
        if (isPosNum(missileSpeed)) {
          missileEnd = to;
          gaps.push(
            '[接缝] direction 形状带 missileSpeed 但伤害键求不出：退化为线段瞬发（只发控制），missile 特效走 nativeBeamEnd（客户端不读，仅旧行为兜底）',
          );
        }
      }
    }
  } else if (shape === 'cone') {
    // R23-D §2：扇面参数改问官方几何源（`rules/geometry.ts` 的 `resolveHitGeometry`）——
    // R11 已裁定、本轮落地。硬编码表按 `<heroId>.<slot 字母>` 索引 ⇒ 必须传 `heroId` 与
    // `spec.key`（字母），**不是** `spec.slot`（数字）。
    // ⚠ `SpellSpec` **不携带** `targetType`/`targeterGeometry`（`spells.ts` 已把它们归一化成
    //   `shape`），而 `resolveHitGeometry` 的第二个 gate 要读 `targeterGeometry` ⇒
    //   这里只喂 `targetType: 'Cone'`（shape 映射表里 `Cone → 'cone'` 是唯一映射，
    //   所以本分支每个槽位都成立），于是「不在硬编码表里」的槽位一律得到 `point`。
    //   这是**诚实**的结果（无证据 ⇒ 不编角度/臂长），不是静默兜底；只有真取到 `cone` 才用它。
    const geo = resolveHitGeometry({ targetType: 'Cone' }, rank, spec.heroId, spec.key);
    const fromGeo = geo.kind === 'cone';
    // `resolveHitGeometry` 返回的是 **native** ⇒ 必须乘 `nativeToMap()`（见文件头口径）
    const angle = fromGeo ? geo.angleDeg : spec.coneAngle;
    const limit = fromGeo ? geo.range * nativeToMap() : (spec.coneDistance ?? specRange);
    if (!isPosNum(angle) || !isPosNum(limit)) {
      gaps.push(
        `[形状] cone 形状拿不到扇面参数：官方几何源判定为 ${geo.kind}（不在客户端硬编码表里、heroes.json 的 coneAngleDegrees/coneRange 也没接上），平铺字段 castConeAngle/castConeDistance 同样缺失或非正（coneAngle=${JSON.stringify(spec.coneAngle)}、coneDistance=${JSON.stringify(spec.coneDistance)}、射程=${JSON.stringify(specRange)}）⇒ 无法判定扇面，本次不出命中`,
      );
    } else {
      if (!fromGeo) {
        gaps.push(
          `[形状] cone 形状的官方几何源判定为 ${geo.kind}（该槽位不在客户端硬编码表里）⇒ 回退到平铺字段 castConeAngle=${JSON.stringify(spec.coneAngle)} / 臂长 ${JSON.stringify(limit)}：**这一档没有客户端依据**（R7 裁定 3 已按此删过一次硬编码条目），见 GAP-INDEX 的形状源条目`,
        );
      }
      const halfRad = ((angle as number) / 2) * (Math.PI / 180);
      if (spec.heroId === 'Ashe' && spec.slot === 1 && isPosNum(spec.missileSpeed)) {
        const {angles,offsets}=volleyRays(rank);
        const shared = new Set<number>();
        const scale=nativeToMap()
        const damage=evalDamage()??0
        for (let i = 0; i < angles.length; i++) {
          const theta = aimAngle + angles[i]!;
          const fromX=cx+(75*ux-offsets[i]!*uy)*scale,fromY=cy+(75*uy+offsets[i]!*ux)*scale
          projectiles.push({ fromX,fromY,toX: cx + Math.cos(theta) * limit,
            toY: cy + Math.sin(theta) * limit, speed: 2000*scale, targetId: null,
            damage, damageType: 'physical', radius: 0,
            collideEnemies: true, collisionRadius: 10*scale,
            onContact: { maxHits: 1, shared } });
        }
      } else for (const v of enemies) if (inCone(limit as number, halfRad, v)) addDamage(v);
      for (const v of skippedNonCombat) {
        if (inCone(limit as number, halfRad, v)) {
          gaps.push(`[未做] 扇面内有非战斗单位（id=${v.id} kind=${v.kind}），建筑/其它 kind 默认不吃技能，未命中`);
        }
      }
      planAim = { x: cx + ux * (limit as number), y: cy + uy * (limit as number) };
      if (isPosNum(spec.missileSpeed)) missileEnd = planAim;
    }
  }

  /* ---------------- 收尾 ---------------- */

  if (failReason !== null) {
    return {
      ok: false,
      reason: failReason,
      aim: planAim,
      shape,
      hits: [],
      projectiles: [],
      effects: [],
      gaps: uniqGaps(gaps),
    };
  }

  const hits = [...hitMap.values()].sort((a, b) => a.id - b.id);

  /* ---------------- 特效 ---------------- */

  const effects: CastEffect[] = [];
  const groundShape = shape === 'location' || shape === 'area';
  // R32：cast 相位**只在客户端自己播不出来时**才走 `effects[]`。
  // 客户端派发循环（bundle@4501000）对每个 `cast` 先取 `data.mapping[hero][state]`，
  // 有这一行就直接 `emit(row[0], host(施法者))` —— 也就是说 `source.cast === 'mapping'`
  // 的名字客户端会自己播。我们再往 `effects[]` 塞一份，就是同一发特效叠两层。
  // 源站抓包印证：Lux/Garen/Ashe/Jinx 这些有官方行的英雄，`effects[]` 里只有普攻，
  // 一条技能特效都没有；只有 Galio/MasterYi/Chogath/Fiora/Zed 这类**没有官方行**
  // （或该格为空，如 Alistar 的 Q/R）的英雄才有具名技能特效。
  // ⚠ 但「有官方行」≠「客户端会播」：§2.2 的黑名单（见 `CLIENT_CAST_HANDLED_ELSEWHERE`）
  // 里那几格客户端是 `continue` 掉的，服务端必须照发 —— 例如 Jinx Q / MF W 客户端哪条路径
  // 都没有，抑制掉就等于这一格彻底没特效。
  if (names.cast !== null && (names.source?.cast !== 'mapping' || !clientPlaysCast(spec.heroId, spec.key))) {
    effects.push({
      nativeName: names.cast,
      x: cx,
      y: cy,
      follow: { $unit: caster.id },
      ...(castFacing === undefined ? {} : { facing: castFacing }),
    });
  }
  // R32：有弹道时**不再**往 `effects[]` 里塞 missile 相位。
  // 客户端的弹道渲染循环（bundle@4504134）用 `qf(data, projectile)` 的第一档取
  // `projectile.missileEffect` 播放 —— 而 `world.spawnSpellProjectile()` 塞进去的正是
  // 这里的 `names.missile`。两条通道发同一个名字的结果是：一条跟着弹道飞（对），
  // 另一条静态画在施法者脚下（错）—— `nativeBeamEnd` 客户端**从不读**。
  if (names.missile !== null && missileEnd !== null && projectiles.length === 0) {
    effects.push({
      nativeName: names.missile,
      x: cx,
      y: cy,
      ...(castFacing === undefined ? {} : { facing: castFacing }),
      nativeBeamEnd: { x: missileEnd.x, y: missileEnd.y },
    });
  }
  // 有弹道时命中发生在**落地那一刻**，而且 `hits` 里这时装的只是「控制已登记」的单位
  // （伤害挂在 CastProjectile 上）⇒ 在施法当帧发命中特效是**提前**播。
  // 这一档交给 `world.ts` 的弹道命中处理（`addSpellHitEffect` 按真正被打到的单位发）。
  if (names.hit !== null && projectiles.length === 0 && movement === null) {
    // 落点类技能的所有命中共用同一个命中点坐标 ⇒ 只发一条（原先按 hits 逐条 push，
    // 命中 5 个小兵就在同一点叠 5 层同名特效，纯 overdraw）。
    // **仍然只在真有命中时才发**：源站的命中特效是「每个被打到的单位一条」，
    // 落点上没人就没有这条 —— 提前发就等于凭空多一次爆炸。
    if (groundShape) {
      if (hits.length) effects.push({ nativeName: names.hit, x: planAim.x, y: planAim.y });
    }
    for (const h of hits) {
      if (groundShape) continue;
      const v = viewById.get(h.id);
      const px = h.id === caster.id ? cx : v ? v.x : cx;
      const py = h.id === caster.id ? cy : v ? v.y : cy;
      effects.push({ nativeName: names.hit, x: px, y: py, follow: { $unit: h.id } });
    }
  }

  return {
    ok: true,
    aim: planAim,
    shape,
    hits,
    projectiles,
    effects,
    ...(movement ? { movement } : {}),
    ...(forcedMoves.length ? { forcedMoves } : {}),
    gaps: uniqGaps(gaps),
  };
}
/**
 * 命中型被动与每帧衰减（R51 从 `GameWorld` 抽离）。
 *
 * 覆盖：Mordekaiser / Ekko / Zed / Yuumi / TahmKench / Fiora / Akali / Riven / LeeSin /
 * Irelia 的命中叠层、破绽加速、被动就绪与衰减。
 *
 * 只依赖 `time` 与单位自身字段，不需要位移/伤害/事件能力。逐字搬移、零行为变化；
 * `r34-passives` /击中的 r38/r39/r40 用例覆盖此路径。
 */
import { classicBag } from '../classic.ts';
import { dataValue, passiveDataValue } from '../rules/index.ts';
import { rulesUnit } from '../rules-view.ts';
import { spellDeps } from '../spells.ts';
import type { SimUnit } from '../world.ts';
import type { PersistentContext } from './persistent.ts';

/** Akali 强化窗口：源站是「离开 pRing 圈才给」，本服务端没有 pRing 生产者（近似，README 记缺口）。 */
const AKALI_EMPOWER_WINDOW = 4;

/**
 * 任意**伤害命中**触发的持久状态（Mordekaiser 被动层数等，艾克三环由英雄模块结算）。
 *
 * 四个结算点都要调：瞬发 hits、追踪弹命中、`impact()` 落点 AoE、近战普攻
 * （远程普攻走追踪弹那一支）。层数上限与时长一律回查被动 DataValues，不写死。
 */
export function markHitPersistent(
  ctx: PersistentContext,
  src: SimUnit,
  t: SimUnit,
  fromSkill = false,
): void {
  const heroId = src.hero?.$hero;
  if (!heroId || src.team === t.team) return;
  if (heroId === 'Mel' && t.kind === 'hero') {
    const prior = t.melOverwhelmTeam === src.team && (t.melOverwhelmUntil ?? 0) > ctx.time ? t.melOverwhelmStacks ?? 0 : 0;
    t.melOverwhelmTeam = src.team;
    t.melOverwhelmStacks = prior + 1;
    t.melOverwhelmUntil = ctx.time + 6;
  }
  if (src._challenge?.id === t.id && (src.fioraRUntil ?? 0) > ctx.time) {
    const side = Math.round(Math.atan2(src.y - t.y, src.x - t.x) * 2 / Math.PI);
    src._challenge.sides.add((side + 4) % 4);
    src.fioraRHits = src._challenge.sides.size;
  }
  if (heroId === 'Mordekaiser') {
    const c = classicBag(src);
    const deps = spellDeps();
    const view = rulesUnit(src);
    const max = passiveDataValue(view, 'MaximumStacks', deps, 3) || 3;
    const track = passiveDataValue(view, 'CombatTrackingDuration', deps, 4) || 4;
    // 超过跟踪窗口 ⇒ 层数归零重新累计（`pUntil` 同时也是客户端/规则层的「有效」判定）
    const prev = Number(c.pUntil) > ctx.time ? Number(c.pStacks) || 0 : 0;
    c.pStacks = Math.min(max, prev + 1);
    c.pUntil = ctx.time + track;
  }
  if (!fromSkill && heroId === 'Zed') markZedPassive(ctx, src, t);
  // 技能 + 普攻都算：Tahm 叠层、Fiora 破绽加速（近似）。
  if (heroId === 'TahmKench') applyTahmTasteStack(ctx, src, t);
  if (heroId === 'Fiora' && t.kind === 'hero') markFioraSpeed(ctx, src);
  // Akali：技能命中英雄 → 强化窗口；窗口内的普攻命中 → 消耗（归零）。
  // 源站是「离开 pRing 圈才给窗口」，本服务端没有 pRing 生产者，见 AKALI_EMPOWER_WINDOW 注释。
  if (heroId === 'Akali' && t.kind === 'hero') {
    const c = classicBag(src);
    if (fromSkill) c.pEmpoweredUntil = ctx.time + AKALI_EMPOWER_WINDOW;
    else if (Number(c.pEmpoweredUntil) > ctx.time) c.pEmpoweredUntil = 0;
  }
  // R34-G4/G5：Riven 充能 / LeeSin flurry 只被**普攻**消耗（施法与技能命中不加层）。
  if (!fromSkill && heroId === 'Riven') {
    const c = classicBag(src);
    const n = Number(c.passiveCharges) || 0;
    if (n > 0) c.passiveCharges = n - 1;
  }
  if (!fromSkill && heroId === 'LeeSin') {
    const c = classicBag(src);
    const n = Number(c.flurry) || 0;
    if (n > 0) c.flurry = n - 1;
  }
}

/**
 * R34：Zed 被动低血量标记。
 *
 * 客户端读点 @4457252（原句）：
 *   `for(let[c,m] of Object.entries(r.classic?.passiveTargets||{})){let p=(e.units||[]).find(u=>String(u.id)===c&&u.alive);m>e.time&&p&&o("passive:"+c,"Zed_Base_P_Timer_Ring_10s",p,p)}`
 * ⇒ `classic.passiveTargets` 是「**目标 id → 到期绝对时刻**」的对象，不是数组/数字。
 *
 * 触发与数值来自源站实机抓包 `tmp-deploy/r25-m-ultprobe-Zed-3-enemy.jsonl`：
 *   - `at=20670` t=2655.17 普攻 `hit` 命中 id=40059（小兵，命中前 644.4/1344 = 47.9%），
 *     同帧 `passiveTargets={"40059":2665.167}` ⇒ `until = 命中时刻 + PerUnitCD(10)`；
 *   - `at=22877` / `at=24877` 对 40803 / 40807 也是 `命中时刻 + 10`。
 * 阈值取被动 DataValue `CurrentHealthThreshold`（0.5），用**命中前**的 `hp` 判
 * （伤害在帧末 `flushDamage()` 才扣，命中点读到的就是命中前血量）。
 * 源站不清理已过期的条目（抓包里 `m<time` 的条目仍在），这里同样只增不删。
 */
function markZedPassive(ctx: PersistentContext, src: SimUnit, t: SimUnit): void {
  if (t.kind !== 'hero' && t.kind !== 'minion') return;
  const deps = spellDeps();
  const view = rulesUnit(src);
  const threshold = passiveDataValue(view, 'CurrentHealthThreshold', deps, 0.5) || 0.5;
  if (!(t.maxHp > 0) || t.hp / t.maxHp >= threshold) return;
  const cd = passiveDataValue(view, 'PerUnitCD', deps, 10) || 10;
  const c = classicBag(src);
  const map = (c.passiveTargets ?? (c.passiveTargets = {})) as Record<number, number>;
  map[t.id] = ctx.time + cd;
}

/**
 * R34：TahmKench 被动叠层（客户端 @2562001：`Math.min(3,Math.floor(s.tahmTasteStacks||0))` → `Marker01..03`）。
 *
 * 上限/时长/衰减间隔全部回查被动 DataValues：`MaxStacks=3` / `Duration=5` / `PerStackDecayTimer=1`。
 * 口径：命中 +1（封顶 3）并把衰减时刻推到 `time+Duration`；之后每 `PerStackDecayTimer` 秒 −1。
 * 只打在**英雄**身上：客户端同一段会把 `tahmTasteStacks>=3` 当作 R「吞噬」的敌方目标条件
 * （@2561309 `e.tahmTasteStacks>=3&&e.tahmTasteTeam===i.team`），叠在小兵上只会画出无意义标记。
 */
function applyTahmTasteStack(ctx: PersistentContext, src: SimUnit, t: SimUnit): void {
  if (t.kind !== 'hero') return;
  const deps = spellDeps();
  const view = rulesUnit(src);
  const max = passiveDataValue(view, 'MaxStacks', deps, 3) || 3;
  const duration = passiveDataValue(view, 'Duration', deps, 5) || 5;
  const decay = passiveDataValue(view, 'PerStackDecayTimer', deps, 1) || 1;
  const prev = typeof t.tahmTasteStacks === 'number' ? t.tahmTasteStacks : 0;
  t.tahmTasteTeam = src.team;
  t.tahmTasteStacks = Math.min(max, prev + 1);
  t._tahmTasteDecayAt = ctx.time + duration;
  t._tahmTasteDecayStep = decay;
}

/**
 * R34：Fiora 破绽加速（**近似**）。
 *
 * 客户端读点 @4398802（原句）：`if(l.fioraSpeedUntil>e.time){a("speed:"+l.id,"Fiora_Base_Passive_Speed_Buf",this.host(l,!1));...}`
 * ⇒ 数字到期时刻。时长取被动 DataValue `MovementSpeedDuration = 2`（全等级 2s）；
 * 源站实机 `tmp-deploy/r25-m-ultprobe-Fiora-3-enemy.jsonl` `at=57642` t=23.20 → `fioraSpeedUntil=25.2`，与 `+2` 吻合。
 * ⚠ 源站只在**命中破绽**时给（`fioraVitals`），本服务端没有破绽系统 ⇒ 近似为「命中敌方英雄」，
 *   偏离记在交付报告 `R34-G2`。
 */
function markFioraSpeed(ctx: PersistentContext, src: SimUnit): void {
  const d = passiveDataValue(rulesUnit(src), 'MovementSpeedDuration', spellDeps(), 2) || 2;
  src.fioraSpeedUntil = ctx.time + d;
}

/**
 * **技能命中**触发的持久状态。`slot` 是槽位下标 0..3（Q/W/E/R）。
 *
 * 赵信 W 仅在突刺段写入印记，由 skill-phases 在实际命中时处理。
 *  - LeeSin Q：`classic.qTarget` / `classic.qUntil`（规则层 `targeting.ts:305` 读）。
 */
export function markSkillHitPersistent(
  ctx: PersistentContext,
  src: SimUnit,
  t: SimUnit,
  heroId: string,
  slot: number,
): void {
  if (heroId === 'LeeSin' && slot === 0) {
    const c = classicBag(src);
    // R33-G8 体验优先：`impact()` 会遍历半径内所有敌人，`qTarget` 只能存一个 ⇒
    //   取**第一个进入结算循环**的敌人（按 `units` 数组序，确定性）。
    c.qTarget = t.id;
    c.qUntil = ctx.time + (dataValue(rulesUnit(src), 0, 'ReactivateTime', spellDeps(), 3) || 3);
  }
  if (heroId === 'Irelia') {
    // R34：客户端 @4446734 `if(l.stacks>=4&&l.stackUntil>e.time){…"Irelia_Base_P_buf"…}`；
    // 音频表 @4148394 `{key:"p",until:"stackUntil",count:"stacks",minimum:4,…}`。
    // 层数上限/时长回查被动 DataValues：`MaxStacks=4` / `BuffDuration=6`（全等级）。
    // 触发口径：**技能命中** +1（普攻不加，源站同样是「技能命中叠层」；无源站抓包可复核 ⇒ R34-G3）。
    const c = classicBag(src);
    const deps = spellDeps();
    const view = rulesUnit(src);
    const max = passiveDataValue(view, 'MaxStacks', deps, 4) || 4;
    const dur = passiveDataValue(view, 'BuffDuration', deps, 6) || 6;
    const prev = Number(c.stackUntil) > ctx.time ? Number(c.stacks) || 0 : 0;
    c.stacks = Math.min(max, prev + 1);
    c.stackUntil = ctx.time + dur;
  }
  markHitPersistent(ctx, src, t, true);
}

/**
 * 命中后按时间衰减的被动状态。每 tick 推进，不靠事件：
 *  - TahmKench 叠层（挂在命中目标身上）：`applyTahmTasteStack` 把 `_tahmTasteDecayAt`
 *    推到 `命中时刻 + Duration(5)`，到期后每 `PerStackDecayTimer(1)` 秒 −1，归零即清。
 *  - Yuumi 被动就绪：消耗后 `_yuumiPReadyAt = 消耗时刻 + PassiveCooldown`，到期翻回 true。
 * 两个 `_` 前缀内部字段不上 wire（`wireUnit` 过滤），客户端只看到 `tahmTasteStacks` / `yuumiPReady`。
 */
export function tickPassiveStates(ctx: PersistentContext, u: SimUnit): void {
  const stacks = typeof u.tahmTasteStacks === 'number' ? u.tahmTasteStacks : 0;
  if (stacks > 0 && typeof u._tahmTasteDecayAt === 'number' && ctx.time >= u._tahmTasteDecayAt) {
    const decayStep = typeof u._tahmTasteDecayStep === 'number' && u._tahmTasteDecayStep > 0 ? u._tahmTasteDecayStep : 1;
    // 一帧跨过多个衰减步（服务端卡顿 / dt 被夹到 100ms 以上）时一次扣完，
    // 否则叠层会比游戏时钟慢半拍。
    const n = 1 + Math.floor((ctx.time - u._tahmTasteDecayAt) / decayStep);
    u.tahmTasteStacks = Math.max(0, stacks - n);
    u._tahmTasteDecayAt += n * decayStep;
    if (u.tahmTasteStacks === 0) {
      u.tahmTasteTeam = undefined;
      u._tahmTasteDecayAt = undefined;
      u._tahmTasteDecayStep = undefined;
    }
  }
  if (u.yuumiPReady === false && typeof u._yuumiPReadyAt === 'number' && ctx.time >= u._yuumiPReadyAt) {
    u.yuumiPReady = true;
    u._yuumiPReadyAt = undefined;
  }
}
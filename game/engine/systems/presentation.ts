/**
 * 表现层（R67 从 `GameWorld` 抽离）：战斗事件、命中、特效、信号、飘字的登记与回收。
 *
 * 只读写宿主给的数组与 id 分配器，不反向依赖 `GameWorld`。
 * 回收函数返回新数组，由调用方回写（`this.x = reapX(this.x, …)`），
 * 与重构前 `this.x = this.x.filter(…)` 的引用语义一致。
 */
import type { CastEffect } from '../cast-api.ts';
import type { Team } from '../../shared/network.ts';
import { attackVfx, spellVfx } from '../vfx.ts';
import type { SimEffect, SimFloater, SimSignal, SimUnit } from '../world.ts';
import type { AttackImpact } from './combat.ts';
import { round3 } from './wire.ts';

/**
 * 飘字寿命（秒）。官方客户端 `T6()` 的 `alpha = age <= decayDelay ? 1 : 1-(age-decayDelay)/decay`，
 * 本模拟发的飘字不带 `damageType` ⇒ 客户端回落 `PhysicalDamage` 风格，其
 * `decayDelay = 0.4`、`decay = 0.45` ⇒ `age ≥ 0.85` 后完全透明。取 0.9 留一帧余量。
 */
const FLOATER_LIFETIME = 0.9;
/** 客户端只画尾部 `Bf.maxItems = 20` 个飘字（`t.slice(-Bf.maxItems)`），服务端按同一上限裁表 */
const FLOATER_MAX = 20;

/**
 * 成就徽章信号的保留时长 —— **自选值，无证据**。
 *
 * 真服 `signals` 在全部样本里恒 `[]`，所以真服一条 mastery 信号长什么样没见过；
 * 客户端只用 `Math.max(.1, s.until - e.time)` 当播放时长，不校验上限。
 * 取 1.0 的理由：比客户端 0.8s 的信号节流窗口长，保证节流窗口内信号不会先过期。
 * **这是缺口，不是还原**（见 README）。
 */
const MASTERY_SIGNAL_SECONDS = 1;

/**
 * 客户端**自己**会播普攻命中的英雄 —— 这些英雄再发 `effects[]` 就是叠两层。
 *
 * 依据（bundle）：`HS()` @4433994 对 `phase==="hit" && state==="attack" && target` 的事件
 * 从 `V6` 表取名字自己 `emit`（表内 9 位：Kaisa/LeeSin/Diana/Riven/Irelia/XinZhao/
 * JarvanIV/Aatrox/Galio）；另有 4 个 bespoke 派发器在 `hit` 时点名 `state==="attack"`：
 * akali（@4453624）、zed（@4455859）、monkey（@4458955）、
 * classic（@4465768 的 `o` 表：Mordekaiser/Yone/Ekko）。
 */
const CLIENT_ATTACK_HIT = new Set<string>([
  'Kaisa', 'LeeSin', 'Diana', 'Riven', 'Irelia', 'XinZhao', 'JarvanIV', 'Aatrox', 'Galio',
  'Akali', 'Zed', 'MonkeyKing', 'Mordekaiser', 'Yone', 'Ekko',
]);

/**
 * 表现层需要的宿主视图。每次调用现取一份（见 `GameWorld.presentationHost()`），
 * 所以 `time` 与数组引用都是调用时刻的值。
 */
export interface PresentationHost {
  readonly time: number;
  readonly combatEvents: unknown[];
  readonly effects: SimEffect[];
  readonly signals: SimSignal[];
  /** `combatEvents` 的单调 id 游标，返回自增后的值 */
  nextCombatId(): number;
  allocId(): number;
  heroOf(peerId: number): SimUnit | undefined;
}

/** `pushSignal` 的入参。`id` / `time` / `_until` 一律由 world 分配，调用方不要自己造 */
export interface SignalSpec {
  kind: string;
  sourceId: number;
  x: number;
  y: number;
  /** 保留时长（秒）。缺省 = `MASTERY_SIGNAL_SECONDS` */
  duration?: number;
  team?: Team;
  peerId?: number;
  /** ping 的类型（`Oo[s.type]` 的键，13 个合法值见 `PING_KINDS`） */
  type?: string;
  /** 发送者玩家名（ping 文字行 `` `${s.name}：${p.label}` ``） */
  name?: string;
  targetId?: number;
}

/**
 * 写一条 `combatEvents` 元素。`id` 由 `combatId` 单调分配 —— 客户端拿它做游标，
 * 缺 id 或回退会让**整套** combatEvent 特效静默失效。
 *
 * `time` 与 `classicRealmId` 在这里**统一补**：源站 15480 条事件里这两个键是 100% 覆盖，
 * 逐个调用点手写迟早会漏（R22 §2-B 的教训：「通道缺键 ⇒ 客户端整条决策链拿不到输入」）。
 */
export function pushCombatEvent(host: PresentationHost, ev: Record<string, unknown>): void {
  host.combatEvents.push({ id: host.nextCombatId(), time: host.time, classicRealmId: 0, ...ev });
}

/**
 * 一条 `hit` 相位事件（技能直伤 / 弹道命中 / 近战普攻共用同一个形状）。
 * 只在**伤害真的落到目标身上**时调用。
 */
export function pushHitEvent(host: PresentationHost, src: SimUnit, target: SimUnit, state: string, critical = false, impact?: AttackImpact): void {
  pushCombatEvent(host, {
    source: { $unit: src.id },
    hero: src.hero?.$hero ?? '',
    state,
    phase: 'hit',
    fallback: /^[qwer]$/.test(state) && src.hero && !spellVfx(src.hero.$hero, 'qwer'.indexOf(state)).hit || undefined,
    target: { $unit: target.id },
    x: target.x,
    y: target.y,
    critical,
    ...(impact ? { impact } : {}),
  });
}

/**
 * 普攻**命中**表现：往 `effects[]` 发一条 `<英雄普攻命中名>`，跟着被打的单位。
 *
 * 客户端的 `hit` 战斗事件只处理「小兵打人」那一支，英雄打英雄 / 英雄打小兵的命中在客户端
 * 没有任何表现，所以必须走 `effects[]`。小兵/防御塔不发（它们走客户端那条 `hit` 事件分支，
 * 发了就是两遍）；`CLIENT_ATTACK_HIT` 里的英雄也不发（客户端 bespoke 派发器已经自己播了）。
 */
export function addAttackHitEffect(host: PresentationHost, src: SimUnit, target: SimUnit): void {
  const hero = src.hero?.$hero;
  if (!hero) return;
  if (CLIENT_ATTACK_HIT.has(hero)) return;
  const name = attackVfx(hero).hit;
  if (!name) return;
  addEffect(host, { nativeName: name, x: target.x, y: target.y, follow: { $unit: target.id } }, hero);
}

/**
 * 登记一条信号。
 *
 * - `id` 走 `allocId()`（从 1 起单调递增）。客户端信号渲染器是
 *   `if (s.id <= this.lastId) continue; this.lastId = s.id;`（`this.lastId` 初值 0）
 *   → **`id: 0` 永远不渲染**，而且必须严格递增。
 * - `time` = 产生的绝对游戏时间（客户端用它做 0.8s 节流：`time - s.time > .8` 就跳过）。
 * - `_until` = 内部过期时刻，**不上 wire**（`wireSignal` 剥掉）。
 */
export function pushSignal(host: PresentationHost, s: SignalSpec): SimSignal {
  const until = host.time + (s.duration ?? MASTERY_SIGNAL_SECONDS);
  const sig: SimSignal = {
    id: host.allocId(),
    kind: s.kind,
    sourceId: s.sourceId,
    x: round3(s.x),
    y: round3(s.y),
    until,
    time: host.time,
    _until: until,
  };
  if (s.team !== undefined) sig.team = s.team;
  if (s.peerId !== undefined) sig.peerId = s.peerId;
  if (s.type !== undefined) sig.type = s.type;
  if (s.name !== undefined) sig.name = s.name;
  if (s.targetId !== undefined) sig.targetId = s.targetId;
  host.signals.push(sig);
  return sig;
}

/** 过期信号剔除。返回新数组，由调用方回写 */
export function reapSignals(signals: SimSignal[], time: number): SimSignal[] {
  if (!signals.length) return signals;
  return signals.filter((s) => s._until > time);
}

/**
 * `{type:'mastery'}` —— Ctrl + 6 的成就徽章亮标。
 *
 * 客户端门禁（@3211239）：`e.ctrlKey && (code==="Digit6"||"Numpad6"||key==="6")`
 * 且 `!e.repeat`，且客户端自己的 `getGame().mastery()` 返回假才发。
 *
 * ⛔ **CD 数值不实现（恒允许）**：真服的单位键并集里没有 `masteryReadyAt`，包内没有参考值，不许编。
 * ⛔ 也不依据 `masteryLevel: 10` / `masteryDuration: 4` 做逻辑。
 */
export function mastery(host: PresentationHost, peerId: number): boolean {
  const u = host.heroOf(peerId);
  // 客户端 `Z_` 对非 ping 信号的过滤条件：sourceId 命中且 `alive && visible !== false`
  if (!u || !u.alive || u.visible === false) return false;
  pushSignal(host, {
    kind: 'mastery',
    sourceId: u.id,
    x: u.x,
    y: u.y,
    peerId,
    duration: MASTERY_SIGNAL_SECONDS,
  });
  return true;
}

/**
 * 登记一条原生特效。`id` 由 world 分配，客户端按 `id` 严格递增去重。
 * 保留窗口 = `nativeDuration`（缺省 0.65s，与客户端自己的兜底一致）。
 * 客户端不读 `life`/`max`；这里保留一段时间只是为了让「晚到一帧的快照」也能看到。
 *
 * `hero` 只在调用方知道是哪个英雄时发（`cast()` 传 `u.hero?.$hero`）：
 * 物品/无主特效不带 `hero`，与源站形态一致。
 */
export function addEffect(host: PresentationHost, e: CastEffect, hero?: string): SimEffect {
  const dur = e.nativeDuration;
  const eff: SimEffect = {
    id: host.allocId(),
    type: 'native',
    x: round3(e.x),
    y: round3(e.y),
    nativeName: e.nativeName,
    _until: host.time + Math.max(dur ?? 0.65, 0.2),
  };
  if (dur !== undefined) eff.nativeDuration = dur;
  if (e.facing !== undefined) eff.facing = e.facing;
  if (e.follow !== undefined) eff.follow = e.follow;
  if (e.nativeGround !== undefined) eff.nativeGround = e.nativeGround;
  if (e.nativeHeight !== undefined) eff.nativeHeight = e.nativeHeight;
  if (e.nativeBone !== undefined) eff.nativeBone = e.nativeBone;
  if (e.nativeBeamEnd) eff.nativeBeamEnd = { x: round3(e.nativeBeamEnd.x), y: round3(e.nativeBeamEnd.y) };
  if (e.replaceKey !== undefined) eff.replaceKey = e.replaceKey;
  if (hero) eff.hero = hero;
  host.effects.push(eff);
  return eff;
}

/** 过期特效剔除。返回新数组，由调用方回写 */
export function reapEffects(effects: SimEffect[], time: number): SimEffect[] {
  if (!effects.length) return effects;
  return effects.filter((e) => e._until > time);
}

/**
 * 回收飘字：推进 `age` → 剔除过期 → 按客户端上限裁表。
 *
 * 为什么要服务端自己推 `age`：客户端的 `floaters` 是从 wire **整体替换**进来的，
 * 透明度又只由 `age` 决定 ⇒ 服务端不推，客户端手上的就永远是 `age = 0` 的残影，永不淡出。
 * 为什么要裁表：`floaters` 每帧随全量快照重发，不裁则报文大小随对局时长线性增长。
 */
export function reapFloaters(floaters: SimFloater[], step: number): SimFloater[] {
  if (!floaters.length) return floaters;
  for (const f of floaters) f.age += step;
  let kept = floaters.filter((f) => f.age < FLOATER_LIFETIME);
  if (kept.length > FLOATER_MAX) kept = kept.slice(kept.length - FLOATER_MAX);
  return kept;
}

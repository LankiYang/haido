/**
 * 强化牌（augments）流程（R62 从 `GameWorld` 抽离）。
 *
 * 选牌 / 重抽 / 发牌窗口推进。报价与池子在 `sim/augments.ts`；本模块只做门禁与状态落地，
 * 并通过 `AugmentHost` 回调 `syncItemStats` 让牌面平加效果重新落到单位字段上。
 */
import {
  AUGMENTS,
  CARDS_PER_DEAL,
  cardRejectReason,
  dealPool,
  drawOffers,
  legalBindingSlots,
  needsBinding,
} from '../augments.ts';
import type { SimUnit } from '../world.ts';

/**
 * 发牌窗口的 x 阈值（`mg()` 的 `mapConfig` 分支）。
 * 取 2990 / 210 的依据：`_recon2` 三包里 **22/22 个单位**逐单位核对吻合。
 */
const AUGMENT_SPAWN_X = { team1: 2990, team0: 210 } as const;

/** `Ns(game,unit)` 里 `mg()` 的那一半：该单位**是否站在发牌窗口内**。 */
export function inAugmentWindow(u: SimUnit): boolean {
  return u.team === 1 ? u.x >= AUGMENT_SPAWN_X.team1 : u.x <= AUGMENT_SPAWN_X.team0;
}

export interface AugmentHost {
  random(): number;
  readonly winner: number | null;
  heroOf(peerId: number): SimUnit | undefined;
  syncItemStats(peerId: number): void;
}

/**
 * `chooseAugment` 的**判定部分**：可接受返回 `""`，否则返回要回给客户端的文案。
 *
 * 拆出来是为了让 `store.ts` 能把文案回成 `{type:'error'}`（客户端会弹横幅），
 * 而 `chooseAugment` 仍然是一个纯 boolean 门禁 —— 两份判定共用同一段代码，不会漂移。
 */
export function augmentChoiceError(
  host: AugmentHost,
  peerId: number,
  id: unknown,
  binding?: unknown,
): string {
  const u = host.heroOf(peerId);
  if (!u) return '你现在没有可操作的英雄单位。';
  if (typeof id !== 'string' || !id) return '强化牌请求不合法。';
  if (!AUGMENTS().has(id)) return '该强化未接入当前版本。';
  const offers = Array.isArray(u.augmentOffers) ? u.augmentOffers : [];
  if (!offers.includes(id)) return '这张强化牌已不在本次候选中。';
  // 门禁 4 = 客户端 `Wu(player,id)` 的忠实等价。
  const reason = cardRejectReason(u, id);
  if (reason !== '') return reason + ' 请刷新此卡。';
  if (needsBinding(id)) {
    const slots = legalBindingSlots(u, id);
    if (!Number.isInteger(binding) || !slots.includes(binding as number)) {
      return '这张强化牌需要绑定一个已接入的技能。';
    }
  }
  return '';
}

/**
 * 选牌。通过后：`id` 进 `augments[]`、需要绑定时写 `augmentBindings`、
 * **清空** `augmentOffers`、`augmentRerolls = 0`。
 *
 * ⭐ 「清空」而不是「移掉一项」是客户端语义：`augmentOffers` 变空是客户端关闭遮罩的
 * 唯一条件。若只移掉一项，玩家会被冻在遮罩里直到把三张全点完。
 */
export function chooseAugment(
  host: AugmentHost,
  peerId: number,
  id: unknown,
  binding?: unknown,
): boolean {
  const u = host.heroOf(peerId);
  if (!u || augmentChoiceError(host, peerId, id, binding) !== '') return false;
  const augments = Array.isArray(u.augments) ? u.augments : [];
  augments.push(id as string);
  u.augments = augments;
  if (needsBinding(id as string)) {
    const bindings = u.augmentBindings && typeof u.augmentBindings === 'object'
      ? (u.augmentBindings as Record<string, number>)
      : {};
    bindings[id as string] = binding as number;
    u.augmentBindings = bindings;
  }
  u.augmentOffers = [];
  u.augmentRerolls = 0;
  // 选牌是数值重算的第四个触发点：牌的一切平加效果在这里立刻落到单位字段上。
  host.syncItemStats(peerId);
  return true;
}

/**
 * `{type:'augmentReroll', index}` —— `index` 是 `augmentOffers` 的数组下标。
 *
 * 门禁：`0 <= index < offers.length` → `augmentRerolls !== 0` → `Ns()` 的等价条件。
 * 通过后从 `dealPool(unit)` 抽 1 张替换 `offers[index]`，`augmentRerolls = 0`。
 * ⛔ 「重抽后额度怎么递减」无证据（只观测到 `-1` 与 `0`）⇒ 一次即耗尽。
 */
export function rerollAugment(host: AugmentHost, peerId: number, index: number): boolean {
  const u = host.heroOf(peerId);
  if (!u) return false;
  const offers = Array.isArray(u.augmentOffers) ? u.augmentOffers : [];
  if (!Number.isInteger(index) || index < 0 || index >= offers.length) return false;
  if (u.augmentRerolls === 0) return false;
  // `Ns(game,unit)` 的等价条件：活着 + 未分胜负 + 窗口标记为真 + 坐标在窗口内
  if (u.alive === false || host.winner !== null || u.augmentSpawnWindow === false || !inAugmentWindow(u)) return false;
  const next = offers.slice();
  const [pick] = drawOffers(dealPool(u), 1, host.random);
  // 池子可能已空（145 张全发完/全选完）⇒ 抽不到就保持原样，仍然消耗额度
  if (pick !== undefined) next[index] = pick;
  u.augmentOffers = next;
  u.augmentRerolls = 0;
  return true;
}

/**
 * 每帧推进发牌窗口。
 *
 * - `augmentSpawnWindow` 每 tick = `inAugmentWindow(u)`（`mg()` 的 mapConfig 分支，22/22 吻合）；
 * - 触发时机＝窗口从 false/未初始化变 true 的那一帧（推断，无证据）；
 * - 真人：窗口上升沿且手上无牌 ⇒ 发 `CARDS_PER_DEAL` 张，`augmentRerolls = -1`；
 * - 机器人：恒清空 `offers` / `rerolls = 0`。
 */
export function tickAugments(units: readonly SimUnit[], winner: number | null, random: () => number): void {
  for (const u of units) {
    if (u.kind !== 'hero') continue;
    const now = inAugmentWindow(u);
    // 「刚创建」= `_augPrev` 还是 undefined ⇒ 第一次 tick 必算上升沿（开局在泉水要发牌）
    const rising = now && u._augPrev !== true;
    u._augPrev = now;
    u.augmentSpawnWindow = now;
    // 真人判定：不是服务端机器人 **且** 有连接 peer（`netPeerId` 由 `addPlayer` 写入）
    const human = !u._bot && Number(u.netPeerId ?? 0) > 0;
    if (!human) {
      if (!Array.isArray(u.augmentOffers) || u.augmentOffers.length) u.augmentOffers = [];
      if (u.augmentRerolls !== 0) u.augmentRerolls = 0;
      continue;
    }
    if (!u.alive || winner !== null) continue;
    if (!rising) continue;
    const offers = Array.isArray(u.augmentOffers) ? u.augmentOffers : [];
    if (offers.length) continue;
    u.augmentOffers = drawOffers(dealPool(u), CARDS_PER_DEAL, random);
    // 实测：真人待选时 `augmentRerolls === -1`（选一张或重抽一次后落到 0）
    u.augmentRerolls = -1;
  }
}
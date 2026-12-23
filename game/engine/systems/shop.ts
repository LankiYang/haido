/**
 * 商店（买 / 卖 / 撤销）（R59 从 `GameWorld` 抽离）。
 *
 * 校验与报价仍走 `sim/items.ts` 的纯函数；本模块只落地 `PlayerSlot` 状态变更，
 * 并通过 `ShopHost.syncItemStats` 让装备属性重新落到英雄单位上。
 *
 * 撤销栈的语义：存交易前整份状态，撤销即精确回滚；栈上限是本实现自选值（bundle 无证据）。
 */
import { canShopAt, quoteItem, sellPriceOf, type ShopContext } from '../items.ts';
import type { PlayerSlot, SimUnit } from '../world.ts';

/**
 * 可撤销交易栈的深度上限 —— **推断 ⑤，本实现自选，包里无证据**（bundle 里
 * `shopHistory` 只被读 `.length`，没有任何长度约束）。
 */
const SHOP_HISTORY_MAX = 32;

export interface ShopHost {
  readonly winner: number | null;
  unit(unitId: number): SimUnit | undefined;
  syncItemStats(slot: PlayerSlot): void;
}

/** `quoteItem` / `Hu` 需要的最小上下文（纯函数接口，见 `sim/items.ts`） */
function shopContext(host: ShopHost, slot: PlayerSlot): ShopContext | null {
  const u = host.unit(slot.unitId);
  if (!u) return null;
  return {
    gold: slot.gold,
    items: slot.items,
    itemStacks: slot.itemStacks,
    winner: host.winner,
    alive: u.alive,
    team: u.team,
    x: u.x,
  };
}

/** 记一笔可撤销交易：存交易前的整份状态，撤销即精确回滚（推断 ①②，见 `ShopRecord`） */
function recordShop(slot: PlayerSlot, kind: 'buy' | 'sell', id: string): void {
  slot.shopHistory.push({
    kind,
    id,
    goldBefore: slot.gold,
    itemsBefore: slot.items.slice(),
    itemStacksBefore: { ...slot.itemStacks },
  });
  // 推断 ⑤：交易栈设上限，只保留最近 SHOP_HISTORY_MAX 笔。
  // `shopHistory` 是**每帧全量重发**的 local 字段，而客户端只读它的 `.length`、
  // undo 也只用栈顶一条；不设上限时，在泉水里反复买/卖就能把每帧报文撑到任意大。
  if (slot.shopHistory.length > SHOP_HISTORY_MAX) slot.shopHistory.shift();
}

/**
 * 购买。返回是否真的改了状态（不抛）。
 *
 * 校验与报价全在 `quoteItem`（客户端 `N1` 的移植）；这里只落地原文给的结果：
 * `items := remaining ++ [新 id]`、扣 `cost`、药水叠数 +1。
 */
export function buy(host: ShopHost, slot: PlayerSlot, id: string): boolean {
  const ctx = shopContext(host, slot);
  if (!ctx) return false;
  const q = quoteItem(ctx, id);
  if (!q.ok || !q.item) return false;
  const item = q.item;
  // `ok` 为真 ⇒ 这几个字段一定在（见 `Quote` 的注释）
  const cost = q.cost!;
  const remaining = q.remaining!;

  recordShop(slot, 'buy', item.id);
  slot.gold -= cost;
  // 叠瓶：不占新格，只把叠数 +1（原文的 `c` —— 装备栏闸门里 stack 时才不加那一格）。
  if (q.stack) {
    slot.itemStacks[item.id] = (slot.itemStacks[item.id] || 1) + 1;
    slot.items = remaining;
  } else {
    slot.items = [...remaining, item.id];
    // 唯一可叠的物品就是 2003（`items.json` 里 maxStack>1 的只有它，客户端口径也写死了它）。
    // 首次占格时把叠数显式记成 1。
    if (item.id === '2003') slot.itemStacks[item.id] = 1;
  }
  host.syncItemStats(slot);
  return true;
}

/**
 * 出售第 `index` 格。返回是否真的改了状态（不抛）。
 *
 * 客户端发的是**下标**（`{type:'sell', index}`），退还额取 `sellPrice`。
 * 叠瓶物品（客户端口径里只有 2003）卖一瓶 = 叠数 -1，减到 0 才移除那一格（推断 ③）。
 * 门禁与客户端的 `sell()` 前置校验一致：`canShop()` = `winner === null && Hu`。
 */
export function sell(host: ShopHost, slot: PlayerSlot, index: number): boolean {
  if (!Number.isInteger(index)) return false;
  const id = slot.items[index];
  if (typeof id !== 'string') return false;
  const ctx = shopContext(host, slot);
  if (!ctx) return false;
  if (host.winner !== null || !canShopAt(ctx)) return false;

  recordShop(slot, 'sell', id);
  slot.gold += sellPriceOf(id);
  // 客户端只把 2003 当叠瓶（`itemQuantity` 里写死了 `id === "2003"`）
  const bottles = id === '2003' ? slot.itemStacks[id] || 1 : 1;
  if (bottles > 1) slot.itemStacks[id] = bottles - 1;
  else {
    slot.items = slot.items.filter((_, i) => i !== index);
    delete slot.itemStacks[id];
  }
  host.syncItemStats(slot);
  return true;
}

/**
 * 撤销最近一笔买/卖。返回是否真的改了状态（不抛）。
 *
 * **协议上没有回执**：客户端是发后不管，没有 pending 对象、不轮询 state。
 * 但客户端在**发出去的那一刻**就会弹「已撤销上一次交易」，而那个返回值只表示
 * 「意图有没有发出去」，**不是服务端的受理结果** —— 所以服务端必须自己保证
 * 只在真能撤销时才改状态。按钮可用条件是 `canShop() && shopHistory.length`。
 */
export function undo(host: ShopHost, slot: PlayerSlot): boolean {
  const rec = slot.shopHistory[slot.shopHistory.length - 1];
  if (!rec) return false;
  const ctx = shopContext(host, slot);
  if (!ctx) return false;
  if (host.winner !== null || !canShopAt(ctx)) return false;

  slot.shopHistory.pop();
  slot.gold = rec.goldBefore;
  slot.items = rec.itemsBefore.slice();
  slot.itemStacks = { ...rec.itemStacksBefore };
  host.syncItemStats(slot);
  return true;
}
/**
 * 物品表装载 + 购买报价（`quoteItem`）
 *
 * 语义出处：客户端 bundle `site/lol-assets/bootstrap/game-fiora-fix-20261017.js`
 * 的 `N1`（@2540425，`As.prototype.quoteItem` 调的就是它）与查表函数 `Ht` / 别名表 `tg`。
 * 逐条取证（原文 + 字节偏移）见 `_recon2/reports/shop.md` §2。
 *
 * **本文件的闸门顺序与每一条 reason 文案都与 bundle 逐字一致**，不要按 LoL 端游的常识改。
 * `N1` 本来是客户端的函数（用来给商店 UI 灰掉买不起的项），服务端用同一套规则结算。
 *
 * 数值表：`data/items.json`（由 `tools/extract-items.ts` 从同一个 bundle 抽出）。
 */
import {gameData,hasData} from './data-source.ts'

export interface ItemDef {
  id: string;
  name: string;
  /** 购买全价 */
  price: number;
  /** 出售退还额；缺失时按 0 —— 推断 ④（bundle 里没有这个兜底） */
  sellPrice?: number;
  /** 合成组件（直接上层） */
  from: string[];
  /** `starter` / `basic` / `epic` / `legendary` / `mythic` / `boots` / `consumable` */
  tier?: string;
  /** 只能由已有装备转化获得，不能直接买 */
  transformedOnly?: boolean;
  maxStack?: number;
  stats?: Record<string, number>;
  [key: string]: unknown;
}

interface ItemTable {
  items: Map<string, ItemDef>;
  /** 槽位别名（bundle 的 `tg`；`data/items.json` 的 `slotAliases`） */
  aliases: Record<string, string>;
}

const DATA_FILE = 'items.json';

let cache: ItemTable | null = null;

/**
 * 载入物品表。文件缺失/解析失败时**退化**为一张空表：商店会一律回「物品不存在」，
 * 服务端其余部分不受影响（不抛）。
 */
export function loadItems(): ItemTable {
  if (cache) return cache;
  const items = new Map<string, ItemDef>();
  const aliases: Record<string, string> = {};

  if (hasData(DATA_FILE)) {
    try {
      const raw = JSON.parse(gameData(DATA_FILE)) as Record<string, unknown>;
      const list = raw.items as unknown;
      const entries: unknown[] = Array.isArray(list)
        ? list
        : list && typeof list === 'object'
          ? Object.values(list as Record<string, unknown>)
          : [];
      for (const e of entries) {
        const it = normalizeItem(e as Record<string, unknown>);
        if (it) items.set(it.id, it);
      }
      const al = raw.slotAliases;
      if (al && typeof al === 'object') {
        for (const [k, v] of Object.entries(al as Record<string, unknown>)) {
          if (typeof v === 'string') aliases[k] = v;
        }
      }
      if (items.size) {
        console.log(`[items] 已从 data/items.json 载入 ${items.size} 件物品、${Object.keys(aliases).length} 个槽位别名`);
      }
    } catch (e) {
      console.warn(`[items] data/items.json 解析失败，商店将一律拒绝购买: ${(e as Error).message}`);
    }
  } else {
    console.warn('[items] data/items.json 不存在，商店将一律拒绝购买（所有购买都回「物品不存在」）');
  }

  cache = { items, aliases };
  return cache;
}

function normalizeItem(o: Record<string, unknown>): ItemDef | null {
  const id = o.id;
  if (typeof id !== 'string' || !id) return null;
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const sell = o.sellPrice;
  return {
    ...(o as object),
    id,
    name: typeof o.name === 'string' ? o.name : id,
    price: num(o.price),
    sellPrice: typeof sell === 'number' && Number.isFinite(sell) ? sell : undefined,
    from: Array.isArray(o.from) ? o.from.filter((x): x is string => typeof x === 'string') : [],
  } as ItemDef;
}

/**
 * 查表 —— bundle 的 `Ht = i => eg.get(tg[i] || String(i))`。
 * 别名表 `tg` 与 `data/items.json` 的 `slotAliases` 逐字段一致（已核对），
 * 所以 `"sword"` / `"crystal"` / `"armor"` / `"boots"` 与各自的物品 id 是同一件。
 */
export function itemById(id: string): ItemDef | undefined {
  const t = loadItems();
  return t.items.get(t.aliases[id] || String(id));
}

/** 出售退还额。bundle @4135897 的按钮 title 取的就是 `sellPrice`；缺失按 0（推断 ④） */
export function sellPriceOf(id: string): number {
  const s = itemById(id)?.sellPrice;
  return typeof s === 'number' && Number.isFinite(s) ? s : 0;
}

/**
 * 客户端的「买/卖是否成功」判定口径（bundle @4126589）——
 * **这是客户端唯一的依据**：服务端只要让它变大（买）或变小（卖），客户端自己就弹成功提示，
 * 否则 5 秒后弹「购买尚未确认，请检查连接及金币」（`syncPurchase` @4125956）。
 *
 * 原文 `items.filter(a => a === t).length * (t === "2003" && itemStacks[t] || 1)`；
 * 注意运算优先级：`len * ((t === "2003" && stacks) || 1)` —— 药水按叠瓶数、其它按格数。
 */
export function itemQuantity(items: string[], id: string, itemStacks: Record<string, number>): number {
  const slots = items.filter((a) => a === id).length;
  return slots * ((id === '2003' && itemStacks[id]) || 1);
}

/** `quoteItem` 需要的最小上下文 —— 不引用 `GameWorld`，纯函数好写好测 */
export interface ShopContext {
  gold: number;
  /** 装备栏（物品 id 字符串数组） */
  items: string[];
  /** 客户端 `local.itemStacks` 的读法：缺项即 1（目前只有 2003 用得上） */
  itemStacks: Record<string, number>;
  /** 对局胜者；`null` = 未结束 */
  winner: number | null;
  alive: boolean;
  team: number;
  x: number;
}

export interface Quote {
  ok: boolean;
  reason: string;
  /**
   * 下面这些字段**只在查表命中后才有值** —— 与 bundle 的提前
   * `return { ok:!1, reason:"物品不存在" }` 同形。
   */
  item?: ItemDef;
  /** 实付价 = `max(0, price - 已持有组件折价)` */
  cost?: number;
  discount?: number;
  /** 被吃掉的背包下标 */
  consumed?: number[];
  /** 吃掉组件后剩下的背包；服务端落地为 `remaining ++ [新 id]` */
  remaining?: string[];
  /** 买的这件是不是叠到已有药水上（不占新格） */
  stack?: boolean;
}

/**
 * 出生点判定 —— bundle 的 `Hu`（@2540425）：
 *   `!player.alive || (team === 1 ? x >= 2720 : x <= 480)`
 * 原文里还有 `mapConfig` 分支（2990 / 210），但那个字段只在客户端本地的
 * `useOriginalMap()`（@3799880）里赋值，**联网时永远是 undefined**，故服务端只保留 2720 / 480。
 */
export function canShopAt(ctx: { alive: boolean; team: number; x: number }): boolean {
  if (!ctx.alive) return true;
  return ctx.team === 1 ? ctx.x >= 2720 : ctx.x <= 480;
}

/**
 * `N1`（bundle @2540425）的忠实移植。闸门顺序即原文的短路顺序：
 *   物品不存在 → `transformedOnly` → `winner !== null` → `Hu`
 *   （`Hu` 为真时再看「非 2003 的消耗品」，为假时直接判不在出生点）
 *   → 药水叠满 5 瓶 → 装备栏满 → 金币不足
 */
export function quoteItem(ctx: ShopContext, id: string): Quote {
  const t = itemById(id);
  if (!t) return { ok: false, reason: '物品不存在' };

  /** 已被吃掉的下标（原文的 `a`），折扣与 `remaining` 共用 */
  const used = new Set<number>();
  /**
   * 递归求一个组件的折价（原文的 `n`）：
   * 背包里有（且未被占用）→ 计入折扣并标记消耗；没有 → 递归进它自己的组件，**只算钱不消耗**。
   * 匹配条件 `d === m || (m === "2420" && d === "2421")` —— 造秒表时可以吃掉破损的秒表。
   *
   * 原文的 `Ht(m)?.price || hr[m]?.price || 0` 里那张 `hr` 在 bundle 里就是一句
   * `hr={}`（空对象字面量），所以这层兜底等价于没有，这里直接省掉。
   */
  function heldPrice(m: string): number {
    const idx = ctx.items.findIndex((d, i) => (d === m || (m === '2420' && d === '2421')) && !used.has(i));
    if (idx >= 0) {
      used.add(idx);
      return itemById(m)?.price || 0;
    }
    return (itemById(m)?.from ?? []).reduce((sum, sub) => sum + heldPrice(sub), 0);
  }

  const discount = t.from.reduce((sum, p) => sum + heldPrice(p), 0);
  const cost = Math.max(0, t.price - discount);
  const remaining = ctx.items.filter((_, i) => !used.has(i));

  let reason = '';
  if (t.transformedOnly) reason = '该装备只能由已有装备转化获得';
  else if (ctx.winner !== null) reason = '对局已经结束';
  else if (canShopAt(ctx)) {
    // 上游自己就把消耗品砍了：非 2003 的 consumable 一律拒绝（源站行为，照抄）
    if (t.tier === 'consumable' && t.id !== '2003') reason = '该消耗品的特殊效果尚未实现';
  } else reason = '仅出生点或阵亡时可购买';

  // 药水叠到已有瓶上时不占新格（原文的 `c`）
  const stack = t.id === '2003' && remaining.includes(t.id);
  // 装备栏 6 格（shop.md §1：`ItemSlotUiData.slice(0,6)`）
  if (!reason && stack && (ctx.itemStacks[t.id] || 1) >= 5) reason = '最多携带五瓶生命药水';
  if (!reason && remaining.length + (stack ? 0 : 1) > 6) reason = '装备栏已满';
  if (!reason && ctx.gold < cost) reason = `还需要 ${Math.ceil(cost - ctx.gold)} 金币`;

  return { ok: !reason, reason, item: t, cost, discount, consumed: [...used], remaining, stack };
}
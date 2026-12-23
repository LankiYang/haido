/**
 * `SimUnit` → 规则层 `RulesUnit` 的视图适配
 *
 * 规则层（`src/sim/rules/`）是从客户端主包逐字移植的，它读的单位字段是**客户端那套**：
 *   - `unit.hero.id`     英雄 id 字符串（原包 `Ka[i.hero.id]`）
 *   - `unit.hero.hp`     英雄目录里的**基础生命**（`nativeStat` 的生命基线用它，不是 `unit.maxHp`）
 *   - `unit.hero.damage` 英雄目录里的**基础 AD**（`bonusDamageAboveBaseline` 用它）
 *   - `unit.hero.mp` / `unit.hero.mpGrowth`
 *                        英雄目录里的**基础法力 / 每级成长**（「额外法力」的基线用它，
 *                        `AbilityResourceByCoefficientCalculationPart` 的 `mStatFormula:2`）
 *   - `unit.classic` / `unit.supportState`  per-unit 草稿袋（原 `Ne` / `Q9` 惰性初始化后往里挂东西）
 *
 * 而 `SimUnit` 的 `hero` 是 wire 形状 `{ $hero: 'Ashe' }`（客户端读这个键渲染头像），
 * 且不应往线上多塞字段。所以这里做一层**只读视图**，不改 `SimUnit` 的形状、不动 wire：
 *
 *   - `Object.create(u)`：所有字段**实时**透传（hp/ap/damage 每帧在变，不能拷贝快照）；
 *   - `hero` 覆写成规则层要的字段组（id / hp / damage / mp / mpGrowth）；
 *   - `classic` / `supportState` 用 getter 代理到单位自己的 `classic` / `_supportState`
 *     （`supportState` 走 `_` 前缀草稿袋 —— `wireUnit()` 会剥掉 `_` 字段，不外泄；
 *      `classic` **直接代理真对象**：源站规则层读的就是 wire 上那个 `classic`
 *     （`Ne = i => i.classic ??= {}`，@3243777），世界层写的持久字段规则层必须看得见）。
 *
 * 视图**按需创建、不要缓存**：它透传实时字段，缓存就等于冻结了属性。
 */

import { heroStats, statsAtLevel } from './heroes.ts';
import type { RulesUnit } from './rules/index.ts';

/** 视图要读的最小单位形状（结构化声明，避免与 world.ts 互相 import） */
export interface RulesViewSource {
  id: number;
  kind?: string;
  team?: number;
  x: number;
  y: number;
  radius?: number;
  alive?: boolean;
  hp?: number;
  maxHp?: number;
  level?: number;
  speed?: number;
  baseMoveSpeed?: number;
  damage?: number;
  ap?: number;
  armor?: number;
  mr?: number;
  crit?: number;
  abilityHaste?: number;
  attackSpeedGrowth?: number;
  itemAttackSpeed?: number;
  noMana?: boolean;
  spellRanks?: number[];
  /** wire 形状：`{ $hero: 'Ashe' }` */
  hero?: { $hero?: string } | null;
  _supportState?: Record<string, unknown>;
  [k: string]: unknown;
}

/** 从单位上取英雄 id（`hero.$hero`）；非英雄返回 null */
export function heroIdOf(u: RulesViewSource | null | undefined): string | null {
  const id = u?.hero?.$hero;
  return typeof id === 'string' && id ? id : null;
}

/**
 * 包装成规则层可读的单位。英雄 id 缺失时 `hero` 留空对象 ——
 * 规则层查不到表时的行为就是原包「`Ka[heroId]` 为 undefined」，会走 fallback / 0，
 * 不会抛错（见 `rules/deps.ts` 的契约要点）。
 */
export function rulesUnit(u: RulesViewSource): RulesUnit {
  const view = Object.create(u) as RulesUnit & RulesViewSource;
  const id = heroIdOf(u);
  if (id) {
    const h = heroStats(id);
    // Evaluate bonus stats against the natural level value, before gear,
    // buffs and augment bonuses. Raw legacy rule fixtures use their own base.
    const natural=statsAtLevel(h,u.level??1)
    view.hero = { id, hp:h.hp, damage:h.damage, mp:h.mp, mpGrowth:h.mpGrowth, natural,
      scaled:h.attackSpeedRatio!=null }
  } else {
    view.hero = { id: '', hp: 0, damage: 0 };
  }
  // 草稿袋：写到真实单位上（跨调用要保留），但用 `_` 前缀避免上 wire
  // ⚠ 惰性初始化的**初值必须与源站的两个初始化式同形**，否则规则层读到的壳是错的：
  //   `Ne = i => i.classic ??= {}`（@3243777）
  //   `Q9 = i => i.supportState ??= {buffs:{},timers:{},crits:{},near:[],shieldParts:[]}`（@2306271）
  //   之前两个都按 `{}` 初始化 ⇒ `supportMoveMultiplier()`（`L1`）读 `n.buffs` 直接
  //   `Object.values(undefined)` 抛错。规则层的 `supportState()` 也用 `??=`，
  //   拿到真值位的 `{}` 就不会再补壳 —— 所以壳只能由这里给对。
  proxyBag(view, u, 'classic', 'classic', () => ({}));
  proxyBag(view, u, 'supportState', '_supportState', () => ({
    buffs: {},
    timers: {},
    crits: {},
    near: [],
    shieldParts: [],
  }));
  return view;
}

function proxyBag(
  view: RulesUnit & RulesViewSource,
  host: RulesViewSource,
  name: 'classic' | 'supportState',
  slot: 'classic' | '_supportState',
  init: () => Record<string, unknown>,
): void {
  Object.defineProperty(view, name, {
    enumerable: true,
    configurable: true,
    get: () => (host[slot] ??= init()),
    set: (v: Record<string, unknown>) => {
      host[slot] = v;
    },
  });
}
/**
 * 强化牌（augment）目录 + 绑定/禁用规则 —— 客户端 `yr()` / `G9()` / `P1()` / `Dr()` 的忠实移植。
 *
 * ## 数据来源（唯一真源）
 * - `data/augments.json`（145 条目录，由 `tools/extract-augments.ts` 从镜像 bundle 抽取）
 * - `data/augment-bindings.json`（`V1`/`O9`/`Xe` roster/`W9`/`pg`/稀有度名 五张表）
 * - `data/heroes.json`（`P1()` 的冷却一跳：`heroes[h].skills[e].data.Cooldown.values` / `.cooldownTime`）
 * 本模块**不读客户端 bundle**，也不依赖 `world.ts`（输入是「单位快照对象 + augment id」）。
 *
 * ## 移植口径
 * `legalBindingSlots` = `yr()` 逐字移植（含入口守卫顺序、`flatMap` 的短路顺序）；
 * `disableReason` = `Dr()` 逐字移植（11 条规则 + `pg` 表）；
 * `p1` = `P1()` 逐字移植，但把 `Xe[hero].spells[abilityNames[e]].data` 换成
 * `heroes.json` 的 `skills[e].data`（两边都有值的槽上逐字相等，`conflict = 0`），并**先过 roster 门禁**
* （⚠ 该门禁覆盖全部 51 英雄 ⇒ **从不触发**；真正的过滤在 `yr()` 查 `O9`，见 `p1` 的注释）。
 *
 * ⚠ 见 `data/augment-bindings.json` 的 `meta.notes`：运行时 `Xe` 实测是 **51** 人
 * （= `heroes.json` 的全部英雄），不是施工图 §1.5 写的「23 人」。
 *
 * ## 只有「发牌」是推测
 * 目录/绑定/禁用全是证据移植；**发牌时机、张数、稀有度权重、重抽额度**无证据，
 * 集中在本文件底部的常量里，每条都标了「推测」。见 README §4.9 的缺口清单。
 */
import {gameData} from './data-source.ts'


/* ------------------------------------------------------------------ *
 * 类型
 * ------------------------------------------------------------------ */

export interface AugmentDef {
  id: string;
  platformId: number;
  name: string;
  description: string;
  tooltip: string;
  /** 0=白银/silver，1=黄金/gold，2=棱彩/prismatic */
  rarity: number;
  icon: string;
  values: Record<string, number>;
  sourceKey?: string;
  rootSpell?: string;
  /** 是否需要绑定到某个技能槽（`id in V1`，由抽取脚本派生） */
  needsBinding: boolean;
}

/** 纯函数只需要单位上的这几个字段（不依赖 `world.ts` 的 `SimUnit`） */
export interface AugmentUnit {
  /**
   * ⚠ **两种形态都要收**：客户端的 `i.hero?.id` 是 `{id:"Ashe"}`，
   * 而服务端 `SimUnit` 上发的是 `{"$hero":"Ashe"}`（`rules-view.ts` 就是这么解析的）。
   * 只认 `.id` 会让**所有英雄相关规则静默失效**（实测踩过：Ashe×Overloaded 不返回禁用文案）。
   */
  hero?: { id?: string; $hero?: string } | null;
  spellRanks?: number[];
  unrestrictedAugments?: boolean;
  augments?: unknown[];
  augmentOffers?: unknown[];
  summoners?: string[];
  noMana?: boolean;
  maxMp?: number;
}

/** 取英雄 id：兼容客户端形态 `.id` 与服务端形态 `.$hero` */
function heroId(unit: AugmentUnit): string | undefined {
  return unit.hero?.id ?? unit.hero?.$hero;
}

interface BindingData {
  meta: Record<string, unknown>;
  rarityNames: { cn: string[]; en: string[] };
  kinds: Record<string, string>;
  heroAbilityTags: Record<string, string[][]>;
  activeBuffSlots: Record<string, { slots: number[]; predicates: string[] }>;
  softDisable: Record<string, { heroes?: string[]; mana?: boolean; mobility?: boolean; reason: string }>;
  p1Sources: {
    roster: string[];
    /** `Xe` 运行时成员的构造账（`var Xe` 字面量 / `var Ka` 字面量 / `Object.assign(Ka,·)` 净新增 / 3 个单键） */
    construction: { xeLiteral: number; kaLiteral: number; kaAssigned: number; xeAssignedKa: boolean; singleKeys: string[] };
    notes: string[];
  };
  /** `P1()` 的冷却权威表（从 bundle 的 `Xe` 抽）：每英雄 4 槽，取 `Cooldown.values` / `cooldownTime` */
  p1Cooldowns: Record<string, ({ values?: number[]; cooldownTime?: number[] } | null)[]>;
}

interface AugmentsFile {
  meta: Record<string, unknown>;
  augments: AugmentDef[];
}

/* ------------------------------------------------------------------ *
 * 装载
 * ------------------------------------------------------------------ */

function readJson<T>(file: string): T {
  return JSON.parse(gameData(file)) as T;
}

let cache: {
  defs: AugmentDef[];
  byId: Map<string, AugmentDef>;
  ids: string[];
  bindings: BindingData;
  roster: Set<string>;
  kinds: Record<string, string>;
  abilityTags: Record<string, string[][]>;
  activeBuff: Record<string, { slots: number[]; predicates: string[] }>;
  softDisable: BindingData['softDisable'];
  p1Cooldowns: BindingData['p1Cooldowns'];
} | null = null;

function data() {
  if (cache) return cache;
  const file = readJson<AugmentsFile>('augments.json');
  const bindings = readJson<BindingData>('augment-bindings.json');
  const defs = file.augments;
  const byId = new Map(defs.map((d) => [d.id, d]));
  cache = {
    defs,
    byId,
    ids: defs.map((d) => d.id),
    bindings,
    roster: new Set(bindings.p1Sources.roster),
    kinds: bindings.kinds,
    abilityTags: bindings.heroAbilityTags,
    activeBuff: bindings.activeBuffSlots,
    softDisable: bindings.softDisable,
    p1Cooldowns: bindings.p1Cooldowns,
  };
  return cache;
}

/** 显式初始化（可选；任何访问器都会惰性触发）。返回目录条数，便于启动日志。 */
export function loadAugmentData(): number {
  return data().defs.length;
}

/* ------------------------------------------------------------------ *
 * 目录访问器
 * ------------------------------------------------------------------ */

export const RARITY_CN: readonly string[] = ['白银', '黄金', '棱彩'];
export const RARITY_EN: readonly string[] = ['silver', 'gold', 'prismatic'];

/** 145 条目录（id -> 定义） */
export function AUGMENTS(): Map<string, AugmentDef> {
  return data().byId;
}

/** 145 条 id，顺序 = bundle 里字面量顺序 + push 顺序 */
export function AUGMENT_IDS(): string[] {
  return data().ids.slice();
}

export function augmentOf(id: string): AugmentDef | undefined {
  return data().byId.get(id);
}

/** `V1[id]`：需求绑定的牌的种类；未绑定牌返回 `undefined` */
export function kindOf(id: string): string | undefined {
  return data().kinds[id];
}

/** `P0(id)`：该牌是否需要绑定技能槽 */
export function needsBinding(id: string): boolean {
  return Object.prototype.hasOwnProperty.call(data().kinds, id);
}

/** `heroAbilityTags`（`O9`）里某英雄的 4 槽标签；不在表里返回 `undefined` */
export function abilityTagsOf(hero: string | undefined): string[][] | undefined {
  return hero ? data().abilityTags[hero] : undefined;
}

/** 稀有度名（中文），index = rarity */
export function rarityNameCn(rarity: number): string {
  return RARITY_CN[rarity] ?? '';
}

/* ------------------------------------------------------------------ *
 * P1 —— 技能冷却（`P1()` 的移植）
 * ------------------------------------------------------------------ */

/**
 * `P1(unit, slot)` —— 该英雄该槽在**当前技能等级**下的冷却秒数。
 *
 * 逐字对应客户端：
 * `let t=Xe[hero.id], a=t?.spells?.[t.abilityNames[e]]?.data;
 *  return a?.Cooldown?.values?.[spellRanks[e]||1] ?? a?.cooldownTime?.[spellRanks[e]||1]
 *        ?? (hero.id==="Lux" && e===0 ? 10 : 0)`
 *
 * 落地点：`Xe[hero]` 换成 **roster 门禁**（实测 roster = 全部 51 英雄），
 * `spells[abilityNames[e]].data` 换成 `heroes.json` 的 `skills[e].data`（两边都有值的槽上逐字相等）。
 * ⚠ **这道 roster 门禁在实战里从不触发**：`p1Sources.roster` 抽自 bundle 里 `Xe` 的
 * **运行时**成员表，实测 **51 人 = `heroes.json` 的全部英雄**（也含 `Karthus`/`BaronNashor`），
 * 所以「不在 `Xe`」这个分支**永远进不去**，它只是 `P1()` 的逐字保真（原式确实是
 * `Xe[hero]` 查表，查不到才走兜底）。**真正筛人的是 `yr()` 查 `O9` 那一步**
 * （`O9` = `heroAbilityTags`，只有 **23** 人）：不在 `O9` 的英雄对**非 `activeBuff` 类**
 * 强化**恒 0 槽**（`O9 \ Xe = []`、`Xe \ O9` = 28 人；见 README §4.9.3）。
 */
export function p1(unit: AugmentUnit, slot: number): number {
  const hero = heroId(unit);
  if (hero && data().roster.has(hero)) {
    const d = data().p1Cooldowns[hero]?.[slot];
    const rank = unit.spellRanks?.[slot] || 1;
    const v = d?.values?.[rank] ?? d?.cooldownTime?.[rank];
    if (v !== undefined) return v;
  }
  // 不在 Xe（或该槽没有 Cooldown）⇒ 与原式同样的兜底；`Lux` 槽 0 是唯一特例
  return hero === 'Lux' && slot === 0 ? 10 : 0;
}

/* ------------------------------------------------------------------ *
 * G9 / yr —— 合法绑定槽
 * ------------------------------------------------------------------ */

/**
 * `G9(unit)` —— `activeBuff` 类牌用的槽位表。
 * `hero==="Sylas" ? [3] : Object.keys(W9[hero]||{}).map(Number)`
 * （`Sylas` 不在 `W9` 里，所以是硬编码的特例；`Malphite`/`RiftHerald` 在 `W9` 不在 `O9`，照样能绑。）
 */
export function activeBuffSlotsOf(unit: AugmentUnit): number[] {
  const hero = heroId(unit);
  if (hero === 'Sylas') return [3];
  const entry = hero ? data().activeBuff[hero] : undefined;
  if (!entry) return [];
  return [...entry.slots].sort((a, b) => a - b);
}

/**
 * `yr(unit, id)` —— 该牌在当前单位上的**合法绑定槽**（空数组 = 无可绑定技能槽）。
 *
 * 逐字移植（守卫顺序与条件短路顺序都照抄）：
 * ```js
 * if (i.unrestrictedAugments && P0(e)) return [0,1,2,3];
 * if (i.hero?.id==="Karthus" && e==="Overloaded") return [0,1,2,3];
 * let t=V1[e], a=O9[i.hero?.id];
 * return t==="activeBuff" ? G9(i)
 *   : !t||!a ? []
 *   : a.flatMap((n,l) =>
 *       t==="damageHaste" && n.includes("damage") && P1(i,l)>0 && !(i.hero?.id==="Yasuo"&&[0,2].includes(l))
 *       || t==="cooldown" && P1(i,l)>0
 *       || t==="any"
 *       || t==="noDash" && !n.includes("dash")
 *       || t==="nonTrueDamage" && n.includes("damage") && !n.includes("true")
 *       || n.includes(t) ? [l] : []);
 * ```
 */
export function legalBindingSlots(unit: AugmentUnit, id: string): number[] {
  const hero = heroId(unit);
  if (unit.unrestrictedAugments && needsBinding(id)) return [0, 1, 2, 3];
  if (hero === 'Karthus' && id === 'Overloaded') return [0, 1, 2, 3];
  const kind = kindOf(id);
  if (kind === 'activeBuff') return activeBuffSlotsOf(unit);
  const tags = abilityTagsOf(hero);
  if (!kind || !tags) return [];
  const out: number[] = [];
  tags.forEach((n, l) => {
    const hit =
      (kind === 'damageHaste' && n.includes('damage') && p1(unit, l) > 0 && !(hero === 'Yasuo' && [0, 2].includes(l))) ||
      (kind === 'cooldown' && p1(unit, l) > 0) ||
      kind === 'any' ||
      (kind === 'noDash' && !n.includes('dash')) ||
      (kind === 'nonTrueDamage' && n.includes('damage') && !n.includes('true')) ||
      n.includes(kind);
    if (hit) out.push(l);
  });
  return out;
}

/* ------------------------------------------------------------------ *
 * Dr —— 禁用原因
 * ------------------------------------------------------------------ */

/** 真服单位带 `["flash","heal"]`；`undefined` 时才兜底（原式是 `i.summoners||[…]`） */
const DEFAULT_SUMMONERS = ['flash', 'heal'];

/**
 * `Dr(unit, id)` —— 该牌**为什么不能选**；可选的牌返回 `""`。
 *
 * 逐字移植（11 条规则顺序照抄 + `pg` 表）。用到单位字段：`augments`、`summoners`、
 * `hero.id`、`noMana`、`maxMp`。
 */
export function disableReason(unit: AugmentUnit, id: string): string {
  const hero = heroId(unit);
  const augments = unit.augments as string[] | undefined;
  const summoners = unit.summoners || DEFAULT_SUMMONERS;

  if (
    id === 'ARAM_FeyMagic' &&
    (['Ryze', 'DrMundo', 'MasterYi', 'Tryndamere'].includes(hero ?? '') || Boolean(augments?.includes('ARAM_BacktoBasics')))
  ) {
    return '需要可造成伤害的终极技能。';
  }
  if (id === 'ARAM_BacktoBasics' && augments?.includes('ARAM_FeyMagic')) return '精怪魔法需要保留终极技能。';
  if (id === 'ARAM_Flashbang' && !summoners.some((a) => a === 'flash' || a === 'flash2')) {
    return '闪光弹需要携带闪现或第二个闪现。';
  }
  if (hero === 'Ashe' && id === 'Overloaded') return '寒冰射手不能选择超负荷。';
  if (needsBinding(id) && !legalBindingSlots(unit, id).length) return '当前英雄没有可绑定的兼容技能。';
  if (
    (id === 'ARAM_ADAPt' && augments?.includes('ARAM_escAPADe')) ||
    (id === 'ARAM_escAPADe' && augments?.includes('ARAM_ADAPt'))
  ) {
    return '两种属性转换不能同时选择。';
  }
  if (id === 'ARAM_Juiced' && unit.noMana) return '注魔需要法力资源。';
  if (id === 'ARAM_Flashy' && !summoners.includes('flash')) return '闪现向前需要携带闪现。';
  if (hero === 'Ashe' && ['ARAM_SoulSiphon', 'CriticalRhythm', 'CriticalMissile'].includes(id)) {
    return '寒冰的暴击已转换为冰霜效果，当前不触发这项伤害暴击强化。';
  }
  if (hero === 'Yasuo' && ['ARAM_BreadAndButter', 'ARAM_BreadAndCheese'].includes(id)) {
    return '亚索Q不受技能急速缩减，E使用固定施放间隔。';
  }
  const t = data().softDisable[id];
  if (
    t &&
    ((t.heroes && !t.heroes.includes(hero ?? '')) ||
      (t.mana && (Boolean(unit.noMana) || !((unit.maxMp ?? 0) > 0))) ||
      (t.mobility && !['Ahri', 'Ezreal'].includes(hero ?? '') && !summoners.includes('flash')))
  ) {
    return t.reason;
  }
  return '';
}

/**
 * 客户端 `Wu(player, id)` 的等价物：**该牌是否不可选**（`unrestrictedAugments` 为真时恒可选）。
 * 不可选时客户端会把 `reason + " 请刷新此卡。"` 显示成横幅并拒绝；服务端在 `chooseAugment` 里用同一文案。
 */
export function cardRejectReason(unit: AugmentUnit, id: string): string {
  if (!data().byId.has(id)) return '该强化未接入当前版本。';
  if (unit.unrestrictedAugments) return '';
  return disableReason(unit, id);
}

/* ------------------------------------------------------------------ *
 * 发牌（本文件里**唯一**的推测区）
 * ------------------------------------------------------------------ */

/**
 * ⚠ 推测：每次发几张。实测 2/2 次发牌都是 **3 张**（`_recon2` 三包里的 `augmentOffers` 样例：
 * `["SnapBack","ARAM_MagicMissile","ARAM_CelestialBody"]` 与
 * `["ARAM_Goredrink","ARAM_BreadAndJam","SnowballUpgrade"]`），但「规则」无证据。
 */
export const CARDS_PER_DEAL = 3;

/**
 * ⚠ 推测：**不做**稀有度加权（`null` = 在合法池里**均匀**取 3 张、不重复）。
 * 原版几乎肯定按白银/黄金/棱彩加权（`_recon3` 报告里 153 处 `rarity` 全是展示用，468 处 `weight`
 * 全是 three.js `CubicInterpolant` 的插值权重），**bundle 与抓包里没有任何权重表** ⇒ 无证据故不编。
 */
export const DEAL_RARITY_WEIGHTS: null = null;

/**
 * ⚠ 推测：重抽后 `augmentRerolls` 直接落到 `0`（一次即耗尽）。实测只观测到 `-1`（真人待选）
 * 与 `0`（AI / 已用完）两个值，**递减步长与上限无证据**。
 */
export const REROLL_EXHAUSTS = true;

/**
 * 本批可发的牌 = 全部 145 条 − `unit.augments` 里已有的 − 已经在 `unit.augmentOffers` 里的。
 *
 * **刻意不按 `disableReason()` 过滤**：客户端 `choose()` 专门有「`Wu` 非空 → 横幅
 * 『…请刷新此卡。』」这条路径，说明原版**会**放出当时不可选的卡。
 */
export function dealPool(unit: AugmentUnit): string[] {
  const owned = new Set<string>((unit.augments ?? []).filter((x): x is string => typeof x === 'string'));
  const offered = new Set<string>((unit.augmentOffers ?? []).filter((x): x is string => typeof x === 'string'));
  return AUGMENT_IDS().filter((id) => !owned.has(id) && !offered.has(id));
}

/** 从池里等概率抽 `count` 张（不重复）。`rng` 默认 `Math.random`，测试可注入。 */
export function drawOffers(pool: string[], count: number, rng: () => number = Math.random): string[] {
  const rest = pool.slice();
  const out: string[] = [];
  const n = Math.min(count, rest.length);
  for (let i = 0; i < n; i++) {
    const k = Math.min(rest.length - 1, Math.floor(rng() * rest.length));
    out.push(rest.splice(k, 1)[0]!);
  }
  return out;
}

/** 仅供自测/调试：把整包数据原样给出（含 `meta`） */
export function rawBindingData(): BindingData {
  return data().bindings;
}
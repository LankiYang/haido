/**
 * 物品属性（`data/items.json` 的 `stats`）→ 单位数值
 *
 * 语义出处：**实机**（真服下发的单位快照 `_recon2/tmp/liveheroes.json`，9 个 bot × 5 条可验通道）。
 * 每个 bot 都同时有 `inventoryItems`（装备 id 数组）与完整数值，所以「基线（`heroes.json` + 等级）
 * + Σ 装备 stats」这条等式可以逐格核对：43/45 格**精确命中**，剩 2 格是纯文本物品被动（见下）。
 * 复核方式见 `test/itemstats.check.ts` 的 fixture 表（那张表就是本文件的口径清单）。
 *
 * **本表只实现被实机证过的键**。表中没有的键（哪怕是 LoL 端游常识里「显然」的）一律不做 ——
 * `UNVERIFIED_ITEM_STAT_KEYS` 显式列出来当 no-op，宁缺毋滥（见 `tools/server/README.md` 缺口清单）。
 *
 * 明确的**不实现**（都只存在于物品描述文字里，`items.json` 没有任何可机读字段，本轮不碰）：
 *   - `3078 三相之力` 的神话被动（每件传说装备 +6 AD / +6 技能急速 / +6 移速 native）
 *     → 实机 Jax `damage 214`（模型 208）、`abilityHaste 26`（模型 20）、`speed 84.549`（模型 83.284）。
 *   - `3084 心之钢` 的永久叠层生命 → 实机 DrMundo `maxHp 4003.438`（模型 3650，差 353.438）。
 *   - `3053 斯特拉克的挑战护手`、`3031 无尽之刃` 的 +45% 暴击伤害
 *     → 实机 Jinx `critDamageMultiplier 2.2`（基线恒为 1.75，本文件不碰该字段）。
 *   - 主动装备效果 / `useItem` / augment —— 完全另一件事（`augmentAttackSpeed` 等是独立字段）。
 */
import { itemById } from './items.ts';
import { attackPeriod } from './attack-period.ts';
import { heroStats, statsAtLevel } from './heroes.ts';
import { nativeToMap } from './spells.ts';
import { heroIdOf } from './rules-view.ts';
import {iceStats} from './toy/draft.ts'
import { AUGMENTS } from './augments.ts';
import type { SimUnit } from './world.ts';

/**
 * 「键 → 单位字段」的**直接相加**通道，12 个键全部有实机证据 —— 其中 5 个字段在
 * `statsAtLevel()` 里有基线（英雄自带），另 6 个字段**基线恒 0**（`heroes.json` 里没有这些属性，
 * 只有装备给），所以下面拆成两张表，别指望 `statsAtLevel()` 能给出 `crit` / `lifesteal`。
 *
 * | `items.json` 的键 | 单位字段 | 实机命中 |
 * |---|---|---|
 * | `FlatHPPoolMod`        | `maxHp`           | 8/9（差的那 1 格是心之钢被动） |
 * | `FlatPhysicalDamageMod`| `damage`          | 8/9（差的那 1 格是三相被动） |
 * | `FlatArmorMod`         | `armor`           | 9/9 |
 * | `FlatSpellBlockMod`    | `mr`              | 9/9 |
 * | `FlatMPPoolMod`        | `maxMp`           | 3/3（无蓝英雄不受影响，见 `applyItemStats`） |
 * | `FlatMagicDamageMod`   | `ap`              | 2/2 |
 * | `FlatCritChanceMod`    | `crit`            | 1/1 |
 * | `PercentAttackSpeedMod`| `itemAttackSpeed` | 6/6 —— **原样相加，不做任何换算**（实机 Jax 0.58 = 0.33+0.25） |
 * | `PercentLifeStealMod`  | `lifesteal`       | 3/3 |
 * | `MagicPenetration`     | `magicPen`        | 2/2 |
 * | `AbilityHaste`         | `abilityHaste`    | 8/9（差的那 1 格是三相被动）；`haste` 由它派生，单独处理 |
 * | `FlatMovementSpeedMod` | `speed`           | 8/8 —— 但**要过 `nativeToMap()`**，单独处理 |
 *
 * `itemAttackSpeed` 而不是 `attackSpeed`：`rules/formula.ts` 的 `bonusAttackSpeed()` 读的是
 * `itemAttackSpeed + augmentAttackSpeed + 攻速成长`，写成 `attackSpeed` 规则层读不到。
 * 它**同时**喂 `period`（见 `attack-period.ts`）：实机 Jax `itemAttackSpeed 0.58`、`period 0.992`，
 * 而 `0.992 = 1 / (0.638 × (1 + 0.58))` 正是**死亡分支**（那条样本当时是死的）；
 * 存活样本走另一支（多一项等级成长，Jax 18 级应是 `0.726`）。
 * 早先「源站攻击间隔不吃物品攻速」的结论，是拿死亡样本去读存活公式读出来的，**已被证伪**。
 */
const BASELINE_FIELDS: ReadonlyArray<readonly [string, string]> = [
  ['FlatHPPoolMod', 'maxHp'],
  ['FlatPhysicalDamageMod', 'damage'],
  ['FlatArmorMod', 'armor'],
  ['FlatSpellBlockMod', 'mr'],
  ['FlatMPPoolMod', 'maxMp'],
];

/** 基线恒 0 的通道：单位字段 = Σ 装备（这些字段英雄本身没有，`statsAtLevel()` 里根本没有） */
const ZERO_BASELINE_FIELDS: ReadonlyArray<readonly [string, string]> = [
  ['FlatMagicDamageMod', 'ap'],
  ['FlatCritChanceMod', 'crit'],
  ['PercentAttackSpeedMod', 'itemAttackSpeed'],
  ['PercentLifeStealMod', 'lifesteal'],
  ['MagicPenetration', 'magicPen'],
];

/** 移速：`speed = baseMoveSpeed + v × nativeToMap()`，单独一条（要过单位换算） */
const FLAT_MOVE_SPEED_KEY = 'FlatMovementSpeedMod';

/**
 * **实机零样本**的 4 个键 —— 9 个 bot 的装备一件都没覆盖到，落点未知，本轮**不实现**。
 * 2026-10-18 的实机局里没出现过带这 4 个键的装备（`_recon2/tmp/liveheroes.json`），
 * 所以连「加到哪个字段」都没有证据。另一个 agent 正在补取证；在拿到证据之前它们是 no-op。
 *
 * 注意 `PercentMovementSpeedMod` 与 `FlatMovementSpeedMod` 不是一回事：
 * 后者已证（加 `speed`），前者是百分比、多半作用在 `baseMoveSpeed` 上，**未验证**。
 */
export const UNVERIFIED_ITEM_STAT_KEYS: ReadonlySet<string> = new Set([
  'PercentMovementSpeedMod',
  'Lethality',
  'FlatHPRegenMod',
  'HealShieldPower',
]);

/**
 * 汇总一组装备 id 的全部 `stats`（**原始键、原始值，不叠加到任何基线**）。
 *
 * 宽容口径（服务端每帧都在跑，宁可少算也不要抛）：
 *   - 表里没有的 id → 跳过；
 *   - 有 id 但 `stats` 缺失/不是对象 → 跳过（`2003 生命药水` 就是 `{}`，贡献恒 0）；
 *   - 值不是有限数 → 跳过。
 *
 * 返回**含未验证键**（原样求和，供自测断言「汇总里有、但没落到单位上」）；
 * 「哪些键会真的生效」由 `applyItemStats` 决定。
 */
export function itemStatTotals(itemIds: readonly string[]): Record<string, number> {
  const totals: Record<string, number> = {};
  if (!Array.isArray(itemIds)) return totals;
  for (const id of itemIds) {
    if (typeof id !== 'string' || !id) continue;
    const stats = itemById(id)?.stats;
    if (!stats || typeof stats !== 'object') continue;
    for (const [key, value] of Object.entries(stats)) {
      if (typeof value !== 'number' || !Number.isFinite(value)) continue;
      totals[key] = (totals[key] ?? 0) + value;
    }
  }
  return totals;
}

/** 求和里取某个键（缺失即 0）；只有有限数才采纳 */
function add(totals: Record<string, number>, key: string): number {
  const v = totals[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

/**
 * augment 贡献的**绝对值**（不是增量）—— `writeStats()` 每次都从它重算，所以整体是幂等的。
 * 字段名是内部通道名，不是单位字段名。
 */
interface AugmentStats {
  ap: number;
  crit: number;
  abilityHaste: number;
  moveSpeed: number;
  attackSpeed: number;
}

/** 无 augment 时的贡献：与 R12-B 之前的行为逐位相同（物品单测用的就是这一支） */
const NO_AUGMENT_STATS: AugmentStats = Object.freeze({
  ap: 0,
  crit: 0,
  abilityHaste: 0,
  moveSpeed: 0,
  attackSpeed: 0,
});

/**
 * 【augment 通道】`[牌 id, values 的键, 通道]` —— **逐牌**列，不是按键。
 *
 * 为什么不能像物品那样「按键→字段」一把抓：`values` 的键名在 augment 目录里**不是全局语义**，
 * 同一个键在不同牌上含义不同，下面两条都有逐条目录证据：
 *   - `MovementSpeed`：`ARAM_LegDay` 是**平加** 50（文案「获得50移动速度」），
 *     而 `ARAM_Homeguard`(1) / `ARAM_Firefox`(0.25) / `KillSecured`(0.6) 是**比例**
 *     （文案「获得100%/25%/60%移动速度」）。按键一把抓会把 +1 / +0.25 / +0.6 当成平加单位。
 *   - `AbilityHaste`：`SnowballUpgrade` 的 50 是**雪球**的急速（文案「雪球获得 50 技能急速」），
 *     不是英雄的 `abilityHaste`；只有 `ARAM_Recursion` 的 60 才是「获得60技能急速」。
 * ⇒ 只有这 5 条有「键名 + 文案 + 落点字段」三者对齐的证据。**键名不足以定位落点。**
 *
 * 逐条的落点依据：
 * | 牌 | 键 = 值 | 落点字段 | 依据 |
 * |---|---|---|---|
 * | `ARAM_Deft` | `AttackSpeed = 0.6` | `augmentAttackSpeed` | 字段名即 augment 攻速，消费点 `Tg`@2565276 / `gA`@3244561 / `lf`@3245250 / `vA`@3247851，式同 `rules/formula.ts:112` |
 * | `ARAM_WitchfulThinking` | `APFlat = 70` | `ap` | 平加法强，与物品 `FlatMagicDamageMod→ap`（实机 2/2）同义 |
 * | `ARAM_ItsCritical` | `CritChance = 0.5` | `crit` | 平加暴击，与物品 `FlatCritChanceMod→crit`（实机 1/1）同义；0.5 ↔ 文案「50%暴击几率」 |
 * | `ARAM_Recursion` | `AbilityHaste = 60` | `abilityHaste`(+派生 `haste`) | 与物品 `AbilityHaste`（实机 8/9）同键同义 |
 * | `ARAM_LegDay` | `MovementSpeed = 50` | `speed`(+`nativeToMap()`) | 平加移速，与物品 `FlatMovementSpeedMod→speed`（实机 8/8）同义；native→逻辑单位同一条换算 |
 *
 * ⚠ 与 `ARAM_LegDay` 的另一半 `SlowResist = 0.4` 无关：那一半走**减速抗性乘区**
 * （`rules/movement.ts` 的 `slowResistMultiplier`，读目录），不是平加字段。
 *
 * ⚠ **刻意不做**（证据不足，宁可留缺口也不编公式）：
 *   - `ARAM_BluntForce` `{ADAmp: 0.2}`（文案「获得20%攻击力」）。`ADAmp` 是**比例**，
 *     但「基础 AD 的 20%」还是「总 AD 的 20%」**没有任何证据**：同一份数据里 Aatrox 的 R
 *     用的是 `RTotalADAmp`（带 Total 前缀）⇒ 源站会区分这两者，我们不能替它选。
 *   - 其余 (b)/(c)/(d) 各档：见 `tmp-deploy/R12-L3-augment-effects.md` §6.1–§6.3。
 */
const AUGMENT_STAT_CHANNELS: ReadonlyArray<readonly [string, string, keyof AugmentStats]> = [
  ['ARAM_Deft', 'AttackSpeed', 'attackSpeed'],
  ['ARAM_WitchfulThinking', 'APFlat', 'ap'],
  ['ARAM_ItsCritical', 'CritChance', 'crit'],
  ['ARAM_Recursion', 'AbilityHaste', 'abilityHaste'],
  ['ARAM_LegDay', 'MovementSpeed', 'moveSpeed'],
];

/**
 * 从单位已选的牌（`u.augments`）+ `data/augments.json` 目录算出 augment 贡献。
 *
 * 宽容口径与 `itemStatTotals()` 一致：目录里查不到的 id、值不是有限数 —— 一律跳过（服务端每帧在跑）。
 * 目录里**缺**这张牌 ⇒ 恒 0，不是错。
 */
export function augmentStatTotals(u: SimUnit): AugmentStats {
  const out: AugmentStats = { ...NO_AUGMENT_STATS };
  const ids = Array.isArray(u.augments) ? (u.augments as string[]) : [];
  if (ids.length === 0) return out;
  const catalog = AUGMENTS();
  for (const [id, key, channel] of AUGMENT_STAT_CHANNELS) {
    if (!ids.includes(id)) continue;
    const v = catalog.get(id)?.values?.[key];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    out[channel] += v;
  }
  return out;
}

/**
 * 幂等：把单位数值重算成「`heroes.json` 基线（按当前等级）+ 当前装备加成」并写回 `u`。
 *
 * ⚠ **只写物品那一半** —— 生产路径（`world.ts` 的 `syncItemStats`）请调 `applyAugmentStats()`，
 * 它是本函数的超集（同一实现 + 5 条 augment 平加通道）。本函数留给「物品单独作用」的对照，
 * 例如 `test/itemstats.check.ts` 的 fixture 表就是按这一支算出来的。
 *
 * **为什么每次都从基线重取**：装备会买、会卖、会撤销，增量累加（`+=`）一定漂移 ——
 * 卖一件时不知道该减多少、`undo` 又回滚一次就翻倍。所以本函数**只读**入参 `itemIds` 与
 * `u.level`，从 `statsAtLevel()` 重新取基线再整体覆盖，连调 N 次结果不变
 * （自测里有幂等 + 买→卖→撤销回头两条）。
 *
 * **装备从入参传进来，不从单位上读**：玩家真正携带的装备在 `PlayerSlot.items`
 * （`world.ts` 的 `buy`/`sell`/`undo` 改的就是它）。单位上的 `inventoryItems` 只是**下发给客户端的
 * 镜像**（实机快照里就是 id 数组，客户端只对**别的玩家**读它：bundle 原文
 * `items: e === i.player ? i.items : e.inventoryItems || []`），把它当输入会让属性依赖一个
 * 「谁先写谁后写」的隐式约定 —— 所以这里要显式传参。
 *
 * 写回的字段：
 *   - **有基线的**：`maxHp` / `maxMp` / `damage` / `armor` / `mr` / `speed` / `baseMoveSpeed`
 *   - **基线为 0、只有装备给**：`ap` / `crit` / `lifesteal` / `magicPen` / `itemAttackSpeed` / `abilityHaste`
 *   - **augment 给**（只在 `applyAugmentStats` 那一支非零）：`ap` / `crit` / `speed` / `abilityHaste`
 *     / `augmentAttackSpeed`（见 `AUGMENT_STAT_CHANNELS`）
 *   - **派生的**：`haste = 1 / (1 + abilityHaste / 100)`、`period = attackPeriod(u)`
 *
 * 几个刻意的选择（都有实机依据或明确的推断标注）：
 *   - **`speed` 是总数、`baseMoveSpeed` 是基线**：实机 Jax 快照同时有
 *     `baseMoveSpeed 73.796`（= `heroes.json` 基线）与 `speed 84.549`（= 基线 + 45 × `nativeToMap()`），
 *     系数**必须**走 `spells.ts` 的 `nativeToMap()`（= `heroes.json` 的 `meta.units.nativeUnitsMultiplier`），
 *     不要写死 0.211 / 4.7428。
 *   - **`hp` / `mp` 是当前值，不是上限**：买装备**不回血**（只把上限抬高、当前值原地不动），
 *     卖装备把超出新上限的部分**夹到上限**（否则 wire 上会出现 `hp > maxHp`）。
 *     「买到超过上限」在源站无证据，取最小惊讶的夹取；夹取本身幂等，不影响本函数的幂等性。
 *   - 无蓝和能量英雄忽略装备法力加成，分别维持 0 和原始能量上限。
 *   - **零样本键是 no-op**：`UNVERIFIED_ITEM_STAT_KEYS` 里的 4 个键即使出现在装备上也**不写任何字段**。
 *   - **不碰 `critDamageMultiplier`**（保持基线 1.75）与物品被动、主动效果。
 */
export function applyItemStats(u: SimUnit, itemIds: readonly string[]): void {
  writeStats(u, itemStatTotals(itemIds), NO_AUGMENT_STATS);
}

/**
 * 【R12-B 新增】装备 + **augment** 的合并重算 —— `world.ts` 的生产调用点用这个。
 *
 * 它是 `applyItemStats()` 的**超集**（同一套字段、同一条「从基线重算」的幂等路径），
 * 多出来的只有 `AUGMENT_STAT_CHANNELS` 那 5 条平加通道。
 * `itemIds` 必须传参（理由同 `applyItemStats` 的文档：不要去读单位上的 `inventoryItems` 镜像）。
 *
 * **为什么要独立一个函数而不是塞进 `applyItemStats`**：选牌（`world.ts` 的 `chooseAugment`）
 * 也是一次「数值重算」的触发点，而它不改装备栏 —— 两条路径共用同一个写者，
 * 才不会出现「牌加了、买装备丢了」这种各自写一半的情况。
 *
 * ⚠ **本函数是这些字段的唯一写者**：装备与 augment 都改 `ap`/`crit`/`speed`/`abilityHaste`，
 * 所以两边的贡献必须在**同一次** `writeStats()` 里一起算（`applyItemStats` 只写物品那部分，
 * 单跑它会把 augment 的加成抹掉）——生产路径请调本函数。
 */
export function applyAugmentStats(u: SimUnit, itemIds: readonly string[]): void {
  writeStats(u, itemStatTotals(itemIds), augmentStatTotals(u));
}

/** `applyItemStats` / `applyAugmentStats` 的公共实现：基线 + 物品 + augment，一次写全 */
function writeStats(u: SimUnit, totals: Record<string, number>, aug: AugmentStats): void {
  const heroId = heroIdOf(u);
  if (!heroId) return; // 小兵 / 建筑没有英雄基线，整体跳过
  const h = heroStats(heroId);
  const level = typeof u.level === 'number' && Number.isFinite(u.level) ? u.level : 1;
  const st = statsAtLevel(h, level);
  const host = u as unknown as Record<string, number>;

  // 有基线的通道：基线 + Σ 装备
  for (const [key, field] of BASELINE_FIELDS) {
    let value = add(totals, key);
    // 无蓝英雄的蓝量上限恒 0（`statsAtLevel` 已按 `noMana` 处理基线），物品也不能给它加
    if (field === 'maxMp' && (h.noMana||u.classicEnergy)) value = 0;
    const baseline = (st as unknown as Record<string, number>)[field];
    if (typeof baseline !== 'number' || !Number.isFinite(baseline)) continue;
    const buff=u._stance && (field==='maxHp'||field==='armor'||field==='mr') ? u._stance[field] : 0;
    const courage=field==='armor'||field==='mr'?u._courage??0:0;
    host[field] = baseline + value + buff + courage;
  }

  // 基线恒 0 的通道：只有装备给（augment 的平加部分在下一段叠加）
  for (const [key, field] of ZERO_BASELINE_FIELDS) {
    host[field] = add(totals, key);
  }

  // augment 的平加通道。`ap` / `crit` 这两个字段上一步已写死（`ZERO_BASELINE_FIELDS` 无条件赋值），
  // 直接加。`augmentAttackSpeed` 是**独立字段**（物品不写它，见 `rules/formula.ts:112`
  // 的 `itemAttackSpeed + augmentAttackSpeed + 攻速成长`）——不要写成 `itemAttackSpeed`，
  // 那会被下一轮装备重算抹掉。
  host.ap = (host.ap ?? 0) + aug.ap + (u._evil??0);
  if(heroId==='Ryze')host.maxMp=(host.maxMp??0)*(1+.001*host.ap);
  host.crit = (host.crit ?? 0) + aug.crit;
  if(heroId==='Yasuo'){
    const crit=host.crit*2
    host.damage=(host.damage??0)+50*Math.max(0,crit-1)
    host.crit=Math.min(1,crit)
  }
  u.augmentAttackSpeed = aug.attackSpeed;

  // 移速：native → 逻辑地图单位（装备与 augment 走同一条换算）
  const moveBaseline = st.moveSpeed;
  u.baseMoveSpeed = moveBaseline;
  u.speed = moveBaseline + (add(totals, FLAT_MOVE_SPEED_KEY) + aug.moveSpeed) * nativeToMap();

  // `period` 走源站的两分支公式（`attack-period.ts`）—— 买 / 卖 / 撤销 / 升级 / 选牌五条路径由此
  // **立刻**写下正确值，而不是等下一个 tick（源站那种变化在 33ms 内就上线了）。
  // 它读的是**刚写好的** `u.itemAttackSpeed` 与单位上的 `baseAttackSpeed` / `attackSpeedGrowth` / `level`：
  // 所以这一行必须排在 `ZERO_BASELINE_FIELDS` 之后（物品攻速先落地，再算周期）。
  // 基线的 `st.period`（= `1 / baseAttackSpeed`）只在**创建帧**用，写在 `world.ts` 的 `addPlayer()` 里。
  // 装备、强化牌和临时技能攻速分别计入，不重复写回装备属性。
  u.period = attackPeriod(u, u._haste?.bonus) / (1 - (u._rockets?.penalty ?? 0));

  // 技能急速：`haste` 是冷却乘数，实机 10/10 精确（Camille AH 300 → 0.25、Jax 26 → 0.794、Jinx 0 → 1）
  const abilityHaste = add(totals, 'AbilityHaste') + aug.abilityHaste;
  u.abilityHaste = abilityHaste;
  u.haste = 1 / (1 + abilityHaste / 100);

  if(u._ice)iceStats(u);

  // 当前值只夹不填（买装备不回血 / 不回蓝）
  u.hp = Math.max(0, Math.min(u.hp ?? 0, u.maxHp ?? 0));
  u.mp = Math.max(0, Math.min(u.mp ?? 0, u.maxMp ?? 0));

  // 只消费 `BASELINE_FIELDS` / `ZERO_BASELINE_FIELDS` / `AbilityHaste` / `FLAT_MOVE_SPEED_KEY`
  // 与 `AUGMENT_STAT_CHANNELS` 列出的键 —— `totals` 里其余键（即 `UNVERIFIED_ITEM_STAT_KEYS`
  // 那 4 个零样本键）在这里被静默丢弃：落点未取证，不做。
  // `UNVERIFIED_ITEM_STAT_KEYS` 就是这个「待接清单」。
}

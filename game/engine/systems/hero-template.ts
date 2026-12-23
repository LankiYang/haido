/**
 * 英雄单位模板（R53 从 `GameWorld` 抽离）。
 *
 * `baseHeroUnit` 是**纯数据模板**：初始 wire 字段、恒发槽位、每单位独立对象容器。
 * 它不读任何世界状态，因此可以完全离开 `GameWorld`。
 *
 * 三条硬规矩（沿用 R5/R6 的裁定）：
 *  1. 恒发槽位在创建处初始化，**禁止条件赋值**（`castUntil` 的教训）；
 *  2. `itemEffects` / `augmentCore` / `newR6Bags()` / `classicMoonlight` 必须**每单位一份新对象**，
 *     绝不能共享模块级常量（会串味）；
 *  3. 不改 wire 形状：本文件只是把原 `world.ts` 的字面量逐字搬出来。
 */
import type { AugmentCore, ItemEffects, Team } from '../../shared/network.ts';
import type { SimUnit } from '../world.ts';
import {nativeToMap} from '../spells.ts'
import {spear} from '../live-spells.ts'

/** 单位级 `itemEffects` 的初值。每次调用都新建对象。 */
export function newItemEffects(): ItemEffects {
  return { cooldowns: {}, castTokens: {}, refunds: {}, bladeUntil: 0, borkHits: {} };
}

/** 单位级 `augmentCore` 的初值（实测全量形态）。每次调用都新建对象。 */
function newAugmentCore(): AugmentCore {
  return {
    timers: {},
    shields: [],
    stacks: { grit: 0, adamant: 0, slap: 0, shrink: 0 },
    lastDashStart: null,
    finalUntil: 0,
    escapeUntil: 0,
    shadowUntil: 0,
    gritUntil: 0,
    adamantUntil: 0,
    brainPending: true,
  };
}

/** R6 A 组 14 个对象/数组键的初值。每次调用都新建对象。 */
function newR6Bags(): Record<string, unknown> {
  return {
    classicPlasma: {},
    heartsteelCharge: {},
    heartsteelCooldowns: {},
    itemActiveShields: [],
    boundState: { timers: {}, resists: [] },
    classicMagicShields: [],
    dariusBleeds: {},
    feyCooldowns: {},
    itemBurns: [],
    luxIllumination: {},
    searingDawnCooldowns: {},
    searingDawnMarks: {},
    sonataSpeedSources: {},
    supportState: { buffs: {}, timers: {}, crits: {}, near: [], shieldParts: [], ambulanceUntil: 0 },
  };
}

/**
 * R6 B 组：16 个英雄专属键，只写在对应英雄的单位上。
 * 8 个非空值是实测常驻值，产生它们的技能未实现 ⇒ 恒等于实测值，不按玩法逻辑算。
 */
function newR6HeroKeys(hero: string): Record<string, unknown> {
  switch (hero) {
    case 'XinZhao': {
      const unit=nativeToMap()
      return {xinW:[
        {range:spear.sweep*unit,width:Math.sin(spear.halfAngle)*spear.sweep*unit,
         inner:spear.inner*unit,halfAngle:spear.halfAngle},
        {range:spear.range*unit,width:spear.width*unit/2,speed:spear.speed*unit,windup:spear.windup},
      ]}
    }
    case 'MasterYi':
      return { yiMeditateDR: 0.55, yiRMove: 0.6, yiRSpeed: 0.65 };
    case 'Ahri':
      return { ahriPassiveSouls: 4 };
    case 'Ashe':
      return { classicMoonlight: {} };
    case 'Garen':
      return { damageReduction: 0.41, garenSpinAnimationRate: 1 };
    case 'Darius':
      return {
        dariusArmorPen: 0.4,
        dariusBonusAD: 0,
        dariusMightUntil: 0,
        dariusRRecastUntil: 0,
        dariusW: false,
      };
    case 'DrMundo':
      return { mundoRSpeed: 0.35 };
    case 'Jax':
      return { jaxRArmor: 0, jaxWUntil: 0 };
    case 'Lux':
      return { luxZone: null };
    default:
      return {};
  }
}

/** R6 C 组：bundle 英雄模板表里 `classicEnergy:!0` 的只有这三个。 */
const CLASSIC_ENERGY_HEROES = new Set(['LeeSin', 'Akali', 'Zed']);

/** 英雄单位的基础模板。纯函数，不读世界状态。 */
export function baseHeroUnit(team: Team, x: number, y: number, hero: string): SimUnit {
  return {
    id: 0,
    kind: 'hero',
    team,
    x,
    y,
    hp: 1,
    maxHp: 1,
    alive: true,
    radius: 22,
    speed: 71,
    period: 1.6,
    shield: 0,
    shieldTime: 0,
    slow: 0,
    stun: 0,
    root: 0,
    // ── R5：恒发槽位初始化。真服把这些槽位**在单位创建时就带上**、无状态时发默认值，
    //    缺口的成因是「没初始化这些槽位」，不是「没实现 CC 机制」（见 tmp-deploy/r5-evidence/a-cc.md）。
    //    一律写在创建处、**禁止条件赋值** —— 条件赋值会让字段时有时无（`castUntil` 的教训）。
    // 全单位档（`n=26997` / 93.76%）：
    airborne: 0,
    silence: 0,
    charm: 0,
    asheFrost: 0,
    // 英雄档（`grounded n=8887`，其余 `n=8001`）：
    grounded: 0,
    slowPercent: 0,
    fearUntil: 0,
    fearSourceId: null,
    polymorphUntil: 0,
    dash: null,
    airborneAbility: null,
    airborneSourceId: null,
    // ⚠ `airborneTotal` **不在这里初始化** —— 它不做全量恒发，只在**击飞落地时**写
    // （见 `cast()` 的 control 消费）。依据（R7 实测，`_recon2` 原始抓包）：
    //   · `_unit-keys-union.json`：`airborne` 是全单位档（n=26997），
    //     `airborneTotal` 只有 **n=4435**（与 `charmSource` 同档）⇒ 真服**只在击飞过的单位上发它**；
    //   · `_probe-room.json` / `_probe-long.json` / `_ws/live-capture3.json` 的**真实单位对象**里
    //     实测值 `airborneTotal: 0.5`，且伴随 `airborneSourceId: 9` / `airborneAbility: "e"`；
    //   · 同一个单位身上 `airborneSourceId` 已回到 `null` 时 `airborneTotal` **仍是 0.5**
    //     ⇒ 它是**粘滞**的（击飞结束后不清），本实现照此「只增不清」。
    // 客户端唯一读点 @2567776 / @2567832：
    //   `i.airborne>0 ? Math.sin(Math.PI*oy(1-i.airborne/(i.airborneTotal||1),0,1))*85 : 0`
    // 它被 `airborne>0` 门控，所以「没有这个键」与「键为 0」在客户端等价（`0||1 === 1`）；
    // 但**击飞期间必须有它**且必须 ≥ `airborne`，否则 `1-airborne/airborneTotal` 为负被 clamp 到 0、弧高恒 0。
    forcedMove: null,
    hit: 0,
    killer: null,
    animation: 'idle',
    animationSerial: 0,
    animUntil: 0,
    facing: 0,
    netX: x,
    netY: y,
    netPositionTime: 0,
    order: 'idle',
    cd: 0,
    dest: null,
    target: null,
    autoAttack: true,
    spin: 0,
    potionTime: 0,
    player: true,
    slot: 0,
    ap: 0,
    crit: 0,
    lifesteal: 0,
    haste: 0,
    abilityHaste: 0,
    power: 1,
    nativeCombat: true,
    nativeUnitsMultiplier: 0.211,
    nativeRange: 150,
    masteryLevel: 10,
    augmentSize: 1,
    augmentCoreBaseSize: 1,
    // ⚠ 这是**状态字段**：`tickAugments()` 每 tick 按 `mg()` 的阈值覆写它（team1 x>=2990 /
    //   team0 x<=210，22/22 实测吻合）。模板值只在 tick 跑到之前有效（真服实测 `true`×5
    //   `false`×17，全是站着不动的单位，与 `mg()` 逐单位吻合）。
    augmentSpawnWindow: true,
    augmentRound: 0,
    augmentRerolls: -1,
    augmentOffers: [],
    augments: [],
    augmentBindings: {},
    // 强化牌状态容器：**每个单位一份新对象**，理由同下面的 `itemEffects`（默认值共享会串味）。
    // 形状取实测的**全量形态**（18/20；另有精简形态 `{timers:{},shields:[],stacks:{}}` 2/20）。
    augmentCore: newAugmentCore(),
    unrestrictedAugments: true,
    augmentHealthMultiplier: 1,
    augmentEurekaHaste: 0,
    augmentUltimateHaste: 0,
    augmentSnowballHaste: 0,
    augmentPercentPen: 0,
    augmentOmnivamp: 0,
    augmentHealShieldPower: 0,
    augmentRangeBonus: 0,
    augmentHasteMoveNative: 0,
    augmentMoveStatMultiplier: 1,
    augmentAttackSpeed: 0,
    augmentBurns: {},
    augmentCombatUntil: 0,
    augmentCriticalStacks: 0,
    augmentCriticalUntil: 0,
    augmentCurrentTime: 0,
    augmentDawnHealPerSecond: 0,
    augmentDawnRemaining: 0,
    augmentErosionStacks: 0,
    augmentErosionUntil: 0,
    augmentExcitedUntil: 0,
    augmentLastCombat: 0,
    augmentLastDamaged: 0,
    augmentMoveMultiplier: 1,
    augmentTakedowns: 0,
    spellAugments: { snap: {}, quests: {} },
    // 实测 `{"initialized":true}`×2（只有这一个键）。⛔ 不发 `classicADMultiplier` /
    //   `classicBonusAD` / `classicGalioShield`（README 记缺口；§7.4 维持不发）。
    //   （`classicEnergy` 已由 R6 拿下并写在上面 —— 它不在 `classic` 里，是**顶层**键。）
    classic: { initialized: true },
    // 物品效果容器：**每个单位一份新对象**（字面量在每次调用时重新求值）。
    // 这里绝不能用共享的常量对象 —— 默认值共享会让所有单位串味（cooldowns 互相污染）。
    itemEffects: newItemEffects(),
    // 炮台：真服英雄恒带这两个键（`cannonState: null` / `cannonLift: 0`，`n=7983`）
    cannonState: null,
    cannonLift: 0,
    // 进化：**不发任何键**。
    // ⚠ 客户端的**读点在 `unit.classic` 上，不在单位顶层** —— 原文（bundle 偏移 2576278）：
    //   `let t = e.player, a = t?.classic || {}; l.hidden = !!a.evolved?.[o] || !a.evolutionEligible?.[o];`
    //   所以平铺顶层 `evolved` / `evolutionEligible` 客户端**永远读不到**（删掉行为零差异：
    //   两条路径都是 `a` 为 `{}` → 三键 undefined → 按钮 hidden）。
    // ⚠ 真服 `_recon2/_unit-keys-union.json`（**288** 个顶层单位键并集，见 README §4.9.2）
    //   顶层 `evolved`/`evolutionEligible` **一个都不在**，真服唯一一条 `classic` 样本是
    //   Camille 的 `{"initialized":true}`（里面既没有 `evolved` 也没有 `evolutionEligible`）。
    //   → 顶层不发、`classic` 里也不塞（塞了就是编），`evolve()` 因此**恒返 `false`**。
    inventoryItems: [],
    itemStacksState: {},
    modernItems: {},
    critDamageMultiplier: 1.75,
    percentArmorPen: 0,
    percentMagicPen: 0,
    magicPen: 0,
    lethality: 0,
    itemHealthMultiplier: 1,
    creepScore: 0,
    // ⚠ 实测真服英雄单位是 `["flash","heal"]`（`live-state-snapshot.json` 5/5 个单位都是它，
    //   `_unit-keys-union.json` 的 `summoners` 样本也是它）；客户端也一律带 `['flash','heal']`。
    //   R4a 之前发的是 `[]` —— 那会让 `Dr()` 的 `i.summoners||[…]` 兜底**不生效**（空数组是
    //   truthy！），于是 `ARAM_Flashbang` / `ARAM_Flashy` / `ARAM_Dashing` 会被无条件禁掉。
    // addPlayer 会按房间选择覆盖默认值。
    summoners: ['flash', 'heal'],
    fountain: false,
    // ── R6：非战斗字段落地（A 组 86 键 + C 组 `classicEnergy`；裁定见 `tmp-deploy/R6-ruling.md`
    //    §5.1 / §5.3，逐键写入清单见 `tmp-deploy/R6-impl-spec.json`，值一律**照实测空态/众数抄**）。
    //    这些键**只补不接**（§8）：在本服务端生命周期内**恒定**，没有任何代码读或写它们；
    //    落地的目的是让线上 schema 与原站一致（§11 第 5 条：其中 54 键在客户端 0 读点）。
    //    ⚠ 下面这 14 个对象/数组键走 `newR6Bags()` —— **每单位一份新对象**，理由同 `itemEffects`。
    ...newR6Bags(),
    asheEAmmo: 2,
    asheFocus: 0,
    asheQ: 0,
    jinxRockets: false,
    jinxStacks: 0,
    itemAnathema: null,
    itemConvertedCrit: 0,
    itemManaRegen: 0,
    itemRangeBonus: 0,
    itemRegen: 0,
    modeHasteGrant: 0,
    modernBloodmailAD: 0,
    modernBloodmailConverted: false,
    modernBloodmailHealth: 0,
    puristHasteApplied: 0,
    tryndStatAdjustment: 0,
    ahriSpeed: 0,
    boundRangeBonus: 0,
    brushPowerUntil: 0,
    camilleShield: 0,
    expansionBerserk: null,
    garenDR: 0,
    garenQ: 0,
    garenSpeed: 0,
    mfMoveSpeed: 0,
    nasusCripple: 0,
    natureLastRegion: 0,
    sonataSpeed: null,
    summonerSpeed: 0,
    attackWindup: null,
    channelShieldState: null,
    classicTaunt: null,
    desertRUntil: 0,
    divineInvulnerableUntil: 0,
    ezrealPassiveStacks: 0,
    ezrealPassiveUntil: 0,
    heraldGazeUntil: 0,
    itemStasisUntil: 0,
    lightEmUpHits: 0,
    malphiteSpeedUntil: 0,
    malphiteWUntil: 0,
    melOverwhelmStacks: 0,
    melOverwhelmUntil: 0,
    mfLastTarget: null,
    mfWUntil: 0,
    mundoEUntil: 0,
    mundoRHealPerSecond: 0,
    mundoRUntil: 0,
    mundoWStored: 0,
    mundoWUntil: 0,
    nasusQUntil: 0,
    nasusWither: null,
    renDash: null,
    renEUntil: 0,
    renFury: 0,
    renWUntil: 0,
    ryzeFlux: null,
    ryzePortal: null,
    ryzeSpeedUntil: 0,
    shrinkRayUntil: 0,
    sylasBorrowedR: null,
    sylasStolenHero: null,
    teemoStealth: false,
    tryndFury: 0,
    tryndRUntil: 0,
    tryndSpin: null,
    tryndWUntil: 0,
    yiEUntil: 0,
    yiHits: 0,
    yiMeditateUntil: 0,
    yiPassiveUntil: 0,
    yiRUntil: 0,
    // B 组（16 键，§5.2）：**只写在对应英雄的单位上**。表里那 8 个非空值
    //   （`0.55 0.6 0.65 4 0.41 1 0.4 0.35`）是**实测常驻值** —— 证据只有「两帧一致」，
    //   产生它们的技能本服务端**未实现**，所以恒等于该值。这是「照实测值写」，
    //   不是「照玩法逻辑算」（§5.2 告警 + §6.3 缺口登记）。
    ...newR6HeroKeys(hero),
    // C 组（§5.3，推翻 R5 的「不发送」结论）：bundle 的英雄模板表 `ma` 显式给出
    //   `classicEnergy`，客户端拿它决定 HUD 资源条显示「法力」还是「能量」（3 个读点）。
    //   无条件写 —— 原站 24 个英雄不写该键（falsy），这里统一写 `false`。
    classicEnergy: CLASSIC_ENERGY_HEROES.has(hero),
    // R34：Yuumi 被动开局就是「就绪」（客户端 @2034 `s.yuumiPReady&&n(…"Yuumi_Base_P_buf"…)`），
    // 消耗后由 `tickPassiveStates` 在 `PassiveCooldown` 到期时翻回 true。
    ...(hero === 'Yuumi' ? { yuumiPReady: true } : {}),
    _atkCd: 0,
  } as SimUnit;
}
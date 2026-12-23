import { decisiveStrike } from '../../heroes/garen.ts';
/**
 * 施法当帧的持久状态系统（R50 从 `GameWorld` 抽离）。
 *
 * 负责 `hero:slot` 的「施法型持久字段」：护盾片、不可选中窗口、加速窗口、
 * `classic.*` 连招/灵魂/叠层，以及辛吉德药剂属性。
 *
 * 只依赖 `time` 与单位自身字段，不需要位移/伤害/事件能力 —— 这正是它可以独立成模块的原因。
 * 逐字搬移、零行为变化；`test/r43-movement-parity.check.ts` 与 R38/R39/R40 的
 * 护盾/窗口/重施法用例覆盖此路径。
 */
import { classicBag } from '../classic.ts';
import { evalSpellCalculation, passiveDataValue } from '../rules/index.ts';
import { rulesUnit } from '../rules-view.ts';
import { spellDeps, nativeToMap, type SpellSpec } from '../spells.ts';
import type { SimUnit } from '../world.ts';
import { singedRemoveR } from './abilities.ts';

/** `supportState.shieldParts` 的一片（客户端的读法固定是 `key/remaining/until` 三字段） */
export interface ShieldPart {
  key: string;
  /** 剩余护盾量（>0 客户端才显示） */
  remaining: number;
  /** **绝对**到期时刻（不是剩余秒） */
  until: number;
}

interface SupportStateBag {
  buffs?: Record<string, unknown>;
  timers?: Record<string, unknown>;
  crits?: Record<string, unknown>;
  near?: unknown[];
  shieldParts: ShieldPart[];
  ambulanceUntil?: number;
}

/**
 * R33：往 `supportState.shieldParts` 里放一片护盾。
 *
 * 必须写在**真单位**的顶层 `supportState` 上 —— 写进规则视图会落到 `_supportState`
 * 被 `wireUnit` 的 `_` 前缀剥掉，客户端永远读不到。
 * 同名刷新前先 filter 同 key，避免重复施法把数组无限堆大（客户端用 `.some()` 读，堆了也不报错）。
 */
export function pushShieldPart(u: SimUnit, part: ShieldPart, stackCap?:number): void {
  const holder = u as unknown as { supportState?: SupportStateBag };
  const ss = (holder.supportState ??= { buffs: {}, timers: {}, crits: {}, near: [], shieldParts: [] });
  const parts = ss.shieldParts ??= [];
  const old = parts.find(p => p.key === part.key);
  if (old) {
    old.remaining = stackCap==null?Math.max(old.remaining,part.remaining):Math.min(stackCap,old.remaining+part.remaining);
    old.until = Math.max(old.until, part.until);
  } else if (part.remaining > 0) {
    parts.push({ ...part });
  }
  parts.sort((a, b) => a.until - b.until);
  u.shield = parts.reduce((sum, p) => sum + p.remaining, 0);
  u._shieldUntil = parts[0]?.until;
}

export interface PersistentContext {
  readonly time: number;
}

/**
 * 施法当帧的持久状态（自身 buff / 施法型字段）。**只在 `plan.ok` 之后调用**。
 *
 * DataValue 读法与 `spawnZoneForCast` 同一口径：按 `name` 匹配、`values[rank]` 是 1 基。
 * 取不到时用 `dur()` 的兜底常数（= 该 DataValue 全等级同值，证据报告 §1 的各行）；
 * 护盾量走既有的 `evalSpellCalculation`（与 `movement.ts` 的 `BonusMS` 同一函数），
 * 计算项缺失时退回该技能 DataValues 的基础值（R33 §2）。
 */
export function writeCastPersistent(
  ctx: PersistentContext,
  u: SimUnit,
  heroId: string,
  slot: number,
  rank: number,
  spec: SpellSpec,
  aim: { x: number; y: number },
): void {
  const t = ctx.time;
  const c = classicBag(u);
  const dv = (name: string): number | null => {
    const hit = spec.resource?.DataValues?.find((d) => d.name.toLowerCase() === name.toLowerCase());
    const v = hit?.values?.[rank];
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };
  const dur = (name: string, fallback: number): number => dv(name) ?? fallback;
  const shieldOf = (spellIndex: number, calcKey: string, fallback: number): number => {
    try {
      const v = evalSpellCalculation(rulesUnit(u), spellIndex, calcKey, spellDeps());
      return Number.isFinite(v) && v > 0 ? v : fallback;
    } catch {
      // 计算项缺失 / 公式环 ⇒ 退回基础值：只取该技能 DataValues 的基础护盾、未含 AP/HP 加成
      return fallback;
    }
  };

  // R34-G4/G5：Riven / LeeSin 的「施法后叠层」被动。客户端读点在
  // @4448036 / @4448285，作用域是 `let l=n.classic||{}` ⇒ 必须写进 `classic`。
  //  - Riven：充能上限来自被动 DataValue `Charges=3`；**时长在被动 DataValues 里没有**
  //    （客户端只判 `passiveUntil>time`）⇒ 按「不掉层」写远期限（体验优先）。
  //  - LeeSin：层数/窗口在数据里也没有（只有 `PassiveAS` / `FirstHitEnergyMult`）
  //    ⇒ 取 LoL 口径 2 次普攻 / 3 秒（体验优先，已在 README 记为偏离）。
  if (heroId === 'Riven') {
    const max = passiveDataValue(rulesUnit(u), 'Charges', spellDeps(), 3) || 3;
    c.passiveCharges = Math.min(max, (Number(c.passiveCharges) || 0) + 1);
    c.passiveUntil = t + 3600;
  } else if (heroId === 'LeeSin') {
    c.flurry = 2;
    c.flurryUntil = t + 3;
  }

  switch (`${heroId}.${slot}`) {
    case 'Jinx.0':
      if (u._rockets) {
        u.range = (u.range ?? 0) - u._rockets.range;
        delete u._rockets;
        u.jinxRockets = false;
      } else if ((u.mp ?? 0) >= 20) {
        u._rockets = { range: (dv('RocketBonusRange') ?? 100) * nativeToMap(),
          radius: (dv('RocketAoERadius') ?? 250) * nativeToMap(),
          multiplier: dv('RocketTAD') ?? 1.1, penalty: dv('RocketASPDPenalty') ?? 0.1 };
        u.range = (u.range ?? 0) + u._rockets.range;
        u.jinxRockets = true;
      }
      break;
    case 'Garen.0': {
      const skill = decisiveStrike(rank);
      if (skill.cleanseSlow) {
        u.slow = 0;
        u.slowPercent = 0;
        delete u._slows;
        if(u._pain)u._pain.slow=0
      }
      u._atkCd = 0;
      u._strike = { until:t + skill.window/1000, skill };
      u.garenSpeed = skill.speedDuration/1000;
      u._speedBuffUntil = t + u.garenSpeed;
      u._speedBuffMult = 1 + skill.speed;
      break;
    }
    case 'Sett.0':
      u._atkCd = 0;
      u._empower = { until: t + dur('Duration', 4), count: 2, damage: dv('BaseDamage') ?? 10,
        ratio: (dv('EnemyMaxHealthDamage') ?? 0.01) + (u.damage ?? 0) * (dv('MaxHealthTADRatio') ?? 0.0001) };
      u._speedBuffUntil = t + dur('MSDuration', 1.5);
      u._speedBuffMult = 1 + (dv('MSAmount') ?? 0.3);
      break;
    case 'Vayne.3':
      u._empower = { until: t + dur('BaseDuration', 8), count: Infinity, ratio: 0, damage: dv('BonusAttackDamage') ?? 35 };
      break;
    case 'Mel.1':
      u._reflectUntil = t + dur('Duration', 0.75);
      pushShieldPart(u, { key: 'melW', remaining: shieldOf(1, 'ShieldAmount', dv('BaseShieldAmount') ?? 80),
        until: t + dur('Duration', 0.75) });
      u._speedBuffUntil = t + dur('MoveSpeedDuration', 0.75);
      u._speedBuffMult = 1 + (dv('MoveSpeed') ?? 0.4);
      break;
    case 'TahmKench.2':
      if (u._greyHealth) {
        pushShieldPart(u, { key: 'tahmE', remaining: Math.min(u._greyHealth, u.maxHp - u.hp) * (dv('GreyHealthRatio') ?? 0.15),
          until: t + dur('ShieldDuration', 2.5) });
        delete u._greyHealth;
      }
      break;
    case 'Akali.1':
      u.mp = Math.min(u.maxMp ?? 0, (u.mp ?? 0) + (dv('EnergyRestore') ?? 100));
      u._speedBuffUntil = t + dur('MovementSpeedDuration', 2);
      u._speedBuffMult = 1 + (dv('MovementSpeed') ?? 30) / 100;
      break;
    case 'MissFortune.1':
      u._haste = { until: t + dur('ActiveDuration', 4), bonus: dv('ActiveAS') ?? 0.4 };
      break;
    case 'Tristana.0':
      u._haste = { until: t + dur('BuffDuration', 7), bonus: dv('AttackSpeedMod') ?? 0.6 };
      break;
    case 'Ashe.0':
      u._haste = { until: t + dur('BuffDuration', 6), bonus: (dv('BonusAS') ?? 20) / 100 };
      break;
    case 'Kaisa.2':
      u._speedBuffUntil = t + shieldOf(2, 'TotalCastTime', 1);
      u._speedBuffMult = 1 + shieldOf(2, 'TotalMovespeed', 0.55);
      break;
    case 'Jax.2': // E：DodgeDuration 全等级 2
      u.jaxEUntil = t + dur('DodgeDuration', 2);
      // ⚠ R33-G1 体验优先：`jaxERecastAt` **没有任何 DataValue**（LoL 口径约 1s）。
      //   不写它客户端二段永远不可用（重施法门要求 `jaxERecastAt <= time`）。
      u.jaxERecastAt = t + 1;
      break;
    case 'Alistar.3': // R：RDuration
      u.alistarRUntil = t + dur('RDuration', 7);
      u._resistBuff = { until: u.alistarRUntil, reduction: dur('RDamageReduction', 55) / 100 };
      break;
    case 'Alistar.2': // E：Duration / MaxStacks
      u.alistarEUntil = t + dur('Duration', 5);
      u.alistarEStacks = 0;
      break;
    case 'MasterYi.3': // R：RDuration（击杀与助攻延长在 yiTakedown 里结算）
      u.yiRUntil = t + dur('RDuration', 7);
      // R38：R 的移速加成（`RMSBonus` 是百分数 30..90）
      u._haste = { until: u.yiRUntil, bonus: (dv('RASBonus') ?? 25) / 100 };
      u._speedBuffUntil = u.yiRUntil;
      u._speedBuffMult = 1 + (dv('RMSBonus') ?? 0) / 100;
      break;
    case 'XinZhao.3': // R
      c.rUntil = t + dur('MissileDefenseBaseDuration', 4);
      break;
    case 'Riven.3': // R：激活型 buff（不等弹道落点）
      c.rUntil = t + dur('Duration', 15);
      break;
    case 'LeeSin.1': // W：铁布衫的吸血/法术吸血窗口
      c.vampUntil = t + dur('LifestealAndSpellVampTime', 4);
      // R38：W 的护盾（`ShieldValue` / `ShieldDuration`），客户端 key `leeSinW`
      pushShieldPart(u, {
        key: 'leeSinW',
        remaining: dv('ShieldValue') ?? shieldOf(1, 'ShieldAmount', 0),
        until: t + dur('ShieldDuration', 2),
      });
      break;
    case 'Aatrox.3': // R：两个键写两套 —— 客户端要 `rSpeedUntil`，规则层要 `rSpeedAt`
      c.rUntil = t + dur('RDuration', 10);
      u._empower = { until: t + dur('RDuration', 10), count: Infinity, ratio: 0, damage: (u.damage ?? 0) * (dv('RTotalADAmp') ?? 0.2) };
      u._speedBuffUntil = t + dur('RSpeedMinDuration', 3);
      u._speedBuffMult = 1 + (dv('RMovementSpeedBonus') ?? 0.6);
      c.rSpeedAt = t;
      c.rSpeedUntil = t + dur('RSpeedMinDuration', 3);
      break;
    case 'Diana.1': {
      const until = t + dur('ShieldDuration', 5);
      c.wUntil = until;
      c.orbAlive = [true, true, true]; // 客户端硬编码 3 个球（`s<3`）
      c.orbAngle = 0; // 自转速度在 bundle/DataValue 里都没有常量 ⇒ 不推演
      pushShieldPart(u, {
        key: 'dianaW',
        remaining: shieldOf(1, 'ShieldValue', dv('ShieldBase') ?? 0),
        until,
      });
      break;
    }
    case 'Mordekaiser.1': {
      // ⚠ R33-G5：W 的 `Duration=5` 是**重施法窗口**、不是护盾时长（源站无护盾专属时长）
      //   ⇒ 用它当护盾到期时刻。
      const until = t + dur('Duration', 5);
      c.wUntil = until;
      // `BaseShield=0.05` 是**最大生命比例**（证据报告 §1.15），不是绝对量；W 没有
      // `TotalShield` 计算项 ⇒ 只取这一项基础值，**未含** DamageConversion 的伤害累积。
      pushShieldPart(u, { key: 'mordeW', remaining: (u.maxHp || 0) * (dv('BaseShield') ?? 0.05), until });
      break;
    }
    case 'Yone.2': {
      // `RecastLockout=0.5` 是 `readyAt` 的唯一候选（按字段名取用，语义未直接取证）
      c.soul = { start: t, readyAt: t + dur('RecastLockout', 0.5), returning: false, anchor: { x: u.x, y: u.y } };
      // ⚠ R33-G9：本服务端没有「到时传送回锚点」的通道 ⇒ **只写 `soul`、不自动返回**。
      //   客户端会一直显示灵魂状态（`soul.returning=false`）直到玩家重施法 —— README 记缺口。
      break;
    }
    case 'Yone.0': {
      // 层数在**施法当帧**写（不依赖是否命中）；两层上限（Q3 就绪）
      const alive = Number(c.qUntil) > t;
      const prev = alive ? Number(c.qStacks) || 0 : 0;
      c.qStacks = Math.min(2, prev + 1);
      c.qUntil = t + dur('BuffDuration', 6);
      break;
    }
    case 'Yone.1': {
      pushShieldPart(u, {
        key: 'yoneW',
        remaining: shieldOf(1, 'WShield', dv('BaseShield') ?? 0),
        until: t + dur('ShieldDuration', 1.5),
      });
      break;
    }
    case 'Ekko.2': // E
      c.eUntil = t + dur('BuffDuration', 3);
      break;
    case 'Zed.3': // R：闪现期间不可选中（客户端 canHit 读 `classicUntargetableUntil`）
      u.classicUntargetableUntil = t + 0.5;
      break;
    case 'Karthus.2':
      // R34：E「污染」是**开关**（`heroes.json` 该槽 `mSpellTags` 含 `Trait_Toggle`，
      // cnDesc「切换周围魔法伤害光环」；数据里没有任何 `Duration`）。
      // 客户端三个读点都按真值用：@2559555 `e.karthusDefile?"已开启":""`、
      // @4147585 `(a.alive||n)&&a.karthusDefile`（音频）、
      // @4428456 `s.karthusDefile&&n(...Karthus_Base_P_Defile...)`（VFX）。
      u.karthusDefile = u.karthusDefile !== true;
      break;
    // ── R38：此前只有视觉、没有真实护盾池的技能 ─────────────────────────────
    case 'Nasus.0':
      u._atkCd = 0; // Q：下一次普攻附加 BonusDamage
      u.nasusQUntil = t + dur('BuffDuration', 10);
      u._nasusQBonus = dv('BonusDamage') ?? 0;
      break;
    case 'Teemo.1': // W：主动移速窗口；客户端读 `teemoWUntil`
      u.teemoWUntil = t + dur('ActiveMoveSpeedBuffDuration', 3);
      u._speedBuffUntil = u.teemoWUntil;
      u._speedBuffMult = 1 + (dv('ActiveMoveSpeedBonus') ?? 0.16);
      break;
    case 'Tryndamere.3': // R：不死窗口；客户端读 `tryndRUntil`
      u.tryndRUntil = t + dur('TryndRDuration', 5);
      break;
    case 'Singed.3': { // R：药剂窗口 + AP/双抗加成（到期逐项减回）
      const until = t + dur('Duration', 25);
      const stat = dv('StatAmount') ?? 0;
      singedRemoveR(u);
      u.singedRUntil = until;
      if (stat > 0) {
        u.ap = (u.ap ?? 0) + stat;
        u.armor = (u.armor ?? 0) + stat;
        u.mr = (u.mr ?? 0) + stat;
        u._singedRBonus = { ap: stat, armor: stat, mr: stat, until };
      }
      break;
    }
    case 'Singed.0': // Q：开关毒雾（客户端读 `singedPoisonOn` / `singedClouds`）
      u.singedPoisonOn = !u.singedPoisonOn;
      u.singedClouds ??= [];
      u._singedDps = (dv('BaseDamagePerSecond') ?? 0) + (u.ap ?? 0) * (dv('APRatioPerSecond') ?? 0);
      u._singedTickAt = t;
      break;
    case 'Singed.1': // W：胶池位置（客户端读 `singedGlue`；规则层已出 slow）
      u.singedGlue = { x: aim.x, y: aim.y, ready: t, until: t + dur('WDuration', 3) };
      break;
    case 'Teemo.3': // 占位：R 的蘑菇由 zone 处理，这里不写额外字段
      break;
    case 'Riven.2': // E：ShieldAmount；客户端 key `rivenE`（读点 @4448144）
      pushShieldPart(u, {
        key: 'rivenE',
        remaining: dv('ShieldAmount') ?? dv('BaseShieldAmount') ?? 0,
        until: t + dur('ShieldDuration', 1.5),
      });
      break;
    case 'JarvanIV.1': // W：TotalShield；客户端 key `jarvanW`（读点 @4447819）
      pushShieldPart(u, {
        key: 'jarvanW',
        remaining: shieldOf(1, 'TotalShield', dv('BaseShield') ?? 0),
        until: t + dur('ShieldDuration', 3),
      });
      break;
    case 'Kaisa.3': // R：RCalculatedShieldValue；客户端 key `kaisaR`（读点 @4438569）
      pushShieldPart(u, {
        key: 'kaisaR',
        remaining: shieldOf(3, 'RCalculatedShieldValue', 0),
        until: t + dur('RShieldDuration', 2),
      });
      break;
    default:
      break;
  }
}
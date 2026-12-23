import {storeGrey} from '../kits/mundo.ts'
import {armorWithGranite,delayGranite} from '../kits/stone.ts'
import {teemoDamaged} from '../kits/stealth.ts'
import {shieldFromFlow} from '../kits/wind.ts'
import {heroStats,statsAtLevel} from '../heroes.ts'
import {interruptPerseverance} from '../kits/garen.ts'
/**
 * 战斗结算层（R46 从 `GameWorld` 抽离）。
 *
 * 只负责**伤害入账后的统一结算**：类型减伤 → 按目标汇总 → 扣护盾 → 扣血 →
 * Tryndamere R 不死窗口 → 判定死亡并回调。
 *
 * 击杀本身的记账（金币/连杀/killEvent/枢纽判定）仍在世界层 —— 它要读 `PlayerSlot`、
 * `score`、`firstBloodTaken` 等世界状态，属于「死亡后的世界后果」，不是伤害公式。
 *
 * 与前面几刀同一原则：逐字搬移、零行为变化。`test/r43-movement-parity.check.ts` 的
 * lane/basic/linear/aoe 场景会把单位血量、存活与特效纳入逐帧基线。
 */
import { updateShields } from './status.ts';
import type { DamageType, SimUnit } from '../world.ts';

/** 挂到本帧的命中事件，结算时回填实际扣血与吸收，帧末才发送快照。 */
export interface AttackImpact {
  fromX: number;
  fromY: number;
  health: number;
  absorbed: number;
  ranged: boolean;
}

/** 一条待结算伤害。 */
export interface DamageInstance {
  target: SimUnit;
  amount: number;
  type: DamageType;
  src?: SimUnit;
  basic?: boolean;
  drain?: number;
  periodic?:boolean;
  critical?: boolean;
  impact?: AttackImpact;
}

export interface CombatWorld {
  readonly units: readonly SimUnit[];
  readonly time: number;
}

export interface CombatHooks {
  /** 目标血量归零；由世界层执行击杀记账与单位状态清理。 */
  onHeroDamage?(target: SimUnit, src: SimUnit): void;
  onKill(target: SimUnit, src?: SimUnit): void;
}

/** 建筑前置规则：只有「当前最靠前」的阶段可被伤害（外塔→内塔→水晶→门牙→枢纽） */
export function isInvulnerable(world: CombatWorld, target: SimUnit): boolean {
  if (target.kind === 'hero' || target.kind === 'minion' || target.kind === 'clone') return false;
  if (target._invulnerable) return true;
  if (target.kind === 'nexus' || target.kind === 'inhibitor' || target.kind === 'tower') {
    const stage = target.stage ?? 0;
    const blockers = world.units.filter(
      (u) => u.alive && u.team === target.team && u.id !== target.id && typeof u.stage === 'number' && u.stage < stage,
    );
    return blockers.length > 0;
  }
  return false;
}

/** 击杀归属：总伤害最高的来源；并列时优先有归属的一方，再按 id 取小，保证确定性 */
export function topDamageSource(dealt: Map<SimUnit | undefined, number>): SimUnit | undefined {
  let best: SimUnit | undefined;
  let bestDmg = -1;
  for (const [src, dmg] of dealt) {
    const better = dmg > bestDmg || (dmg === bestDmg && src !== undefined && (best === undefined || src.id < best.id));
    if (!better) continue;
    best = src;
    bestDmg = dmg;
  }
  return best;
}

/**
 * 帧末统一结算：各自按类型减伤 → 按目标汇总 → 扣护盾 → 扣血 → 判死。
 * 关键是「先汇总再扣血」：同帧的多次伤害对每个目标只落一次，谁先谁后都不影响结果，
 * 因此同帧互殴是真正对等的（两边都照打，该死的一起死）。
 *
 * `pending` 会在汇总后被清空（与原实现同一位置），调用方直接复用同一个数组即可。
 */
export function flushDamage(pending: DamageInstance[], world: CombatWorld, hooks: CombatHooks): void {
  if (!pending.length) return;
  const byTarget = new Map<number, {
    target: SimUnit;
    total: number;
    dealt: Map<SimUnit | undefined, number>;
    drain: Map<SimUnit, number>;
    impacts?: { event: AttackImpact; damage: number }[];
  }>();
  const recover = new Map<SimUnit, number>();
  for (const p of pending) {
    const t = p.target;
    // 前面的伤害可能已经把目标打死了；invulnerable 在帧内是静态的，此处再判一次无副作用
    if (!t.alive || isInvulnerable(world, t)) continue;
    let dmg = p.amount;
    if (p.type !== 'true') {
      const physical = p.type === 'physical';
      const shred=physical?(t._shred&&t._shred.until>world.time?t._shred.amount:0):
        (t._pain&&t._pain.until>world.time?t._pain.reduction:0);
      const base = ((physical ? armorWithGranite(t) : t.mr) ?? 0)*(1-shred);
      const percent = (physical ? p.src?.percentArmorPen : p.src?.percentMagicPen) ?? 0;
      let afterPercent=base*(1-Math.min(1,percent))
      if(physical&&p.critical&&t.hero&&(p.src?._ignoreArmorUntil??0)>world.time){
        // 狂风绝息斩只忽略额外护甲。与百分比穿甲相加，上限是目标全部额外护甲。
        const initial=statsAtLevel(heroStats(t.hero.$hero),t.level??1).armor*(1-shred)
        afterPercent-=Math.max(0,base-initial)*Math.min(.6,Math.max(0,1-percent))
      }
      const extra = p.src?.augmentPercentPen ?? 0;
      const flat = (physical ? p.src?.lethality : p.src?.magicPen) ?? 0;
      const resistance = Math.max(0, afterPercent * (1 - Math.min(1, extra)) - flat);
      dmg *= 100 / (100 + resistance);
      const m=t._meditation;
      if (m) dmg*=1-(m.reduction+(m.earlyUntil>world.time?m.early:0))*(p.src?.kind==='tower'?m.tower:1);
      if(!m&&t._meditateLinger&&world.time<t._meditateLinger.until)
        dmg*=1-t._meditateLinger.reduction*(p.src?.kind==='tower'?t._meditateLinger.tower:1)
      if (t._resistBuff && t._resistBuff.until > world.time) dmg *= 1 - t._resistBuff.reduction;
    }
    if (dmg <= 0) continue;
    if(!p.periodic&&p.src&&p.src.team!==t.team&&t.hero?.$hero==='Teemo')teemoDamaged(t,world.time,p.src)
    if(t.hero?.$hero==='Yasuo'&&p.src&&t.team!==p.src.team&&['hero','clone','monster'].includes(p.src.kind))
      shieldFromFlow(t,world.time)
    if (t.kind === 'hero' && p.src?.kind === 'hero' && p.src.team !== t.team) {
      (t._contributors ??= new Map()).set(p.src.id, world.time);
      hooks.onHeroDamage?.(t, p.src);
    }
    let e = byTarget.get(t.id);
    if (!e) byTarget.set(t.id, (e = { target: t, total: 0, dealt: new Map(), drain: new Map() }));
    e.total += dmg;
    if(p.impact){
      const impacts=e.impacts??=[]
      const last=impacts.at(-1)
      if(last?.event===p.impact)last.damage+=dmg
      else impacts.push({event:p.impact,damage:dmg})
    }
    if (p.src?._ice?.omnivamp && (t.kind==='hero'||t.kind==='minion'||t.kind==='clone'))
      e.drain.set(p.src,(e.drain.get(p.src)??0)+dmg*p.src._ice.omnivamp);
    if ((p.basic||p.drain) && p.src && ['hero','minion','clone','monster'].includes(t.kind)) {
      const lv=p.src.level??1
      const steal=(p.src.lifesteal??0)+(p.src.hero?.$hero==='Nasus'?(lv<7?.1:lv<13?.15:.2):0)
      if(steal>0)e.drain.set(p.src, (e.drain.get(p.src) ?? 0) + dmg * steal * (p.basic?1:p.drain!));
    }
    e.dealt.set(p.src, (e.dealt.get(p.src) ?? 0) + dmg);
  }
  pending.length = 0;
  for (const e of byTarget.values()) {
    const target = e.target;
    let dmg = e.total;
    if (target.shield > 0) {
      const absorbed = updateShields(target, world.time, dmg);
      dmg -= absorbed;
      target.shieldTime = world.time;
    }
    // 同一帧按实际损失生命值分摊，护盾和过量伤害不提供吸血。
    const immortal = (target.tryndRUntil ?? 0) > world.time;
    const lost = Math.min(dmg, Math.max(0, target.hp - (immortal ? 1 : 0)));
    if(target._zap)storeGrey(target,world.time,lost)
    if(target.hero?.$hero==='Malphite'&&e.total>0)delayGranite(target,world.time,lost)
    const fraction = lost / e.total;
    // 与吸血使用相同的比例，避免多次同帧命中时重复显示同一笔护盾或过量伤害。
    if (e.impacts) for (const { event, damage } of e.impacts) {
      event.health = Math.round(damage * fraction * 100) / 100;
      event.absorbed = Math.round(damage * (e.total - dmg) / e.total * 100) / 100;
    }
    if (dmg <= 0) continue;
    if(lost>0&&target.hero?.$hero==='Garen'&&[...e.dealt.keys()].some(src=>src&&src.team!==target.team&&
      (src.kind==='hero'||src.kind==='clone'||src.kind==='tower')))interruptPerseverance(target,world.time);
    if (target.hero?.$hero === 'Sett') {
      const stored = target._grit && target._grit.until > world.time ? target._grit.amount : 0;
      target._grit = { amount: Math.min(target.maxHp * .5, stored + lost), until: world.time + 4 };
    }
    for (const [src, value] of e.drain) recover.set(src, (recover.get(src) ?? 0) + value * fraction);
    if (target.hero?.$hero === 'TahmKench') {
      target._greyHealth = Math.min(target.maxHp, (target._greyHealth ?? 0) + Math.min(dmg, target.hp));
    }
    if(target.hero?.$hero==='Ekko'&&lost>0)(target._healthLost??=[]).push({time:world.time,amount:lost})
    target.hp -= dmg;
    if (lost > 0) target.hit = 1;
    // R38：Tryndamere R 的不死窗口 —— 致死伤害把血量钉在 1，不进入 kill 流程
    if (immortal && target.hp <= 0) {
      target.hp = 1;
      continue;
    }
    if (target.hp > 0) continue;
    target.hp = 0;
    hooks.onKill(target, topDamageSource(e.dealt));
  }
  // 先完成整帧伤害与死亡判定，避免遍历顺序影响互殴结果。
  for (const [src, heal] of recover) {
    if (src.alive&&heal>0&&src.hp<src.maxHp) {
      if(src.hero?.$hero==='Nasus')src._sustainAt=world.time
      src.hp = Math.min(src.maxHp, src.hp + heal);
    }
  }
}

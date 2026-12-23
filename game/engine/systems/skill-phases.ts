import {detonateZap} from '../kits/mundo.ts'
import { spinDamage } from '../kits/garen.ts';
import type { AbilityHost, AbilityInfo } from './abilities.ts';
import type { SimUnit } from '../world.ts';
import { evalSpellCalculation } from '../rules/index.ts';
import {spellContact} from '../spell-contact.ts'
import { rulesUnit } from '../rules-view.ts';
import { classicBag } from '../classic.ts';
import { spellDeps, nativeToMap } from '../spells.ts';
import { spellVfx } from '../vfx.ts';
import { isTargetable } from './status.ts';
import { pushShieldPart } from './persistent.ts';

function enemy(host: AbilityHost, src: SimUnit, t: SimUnit) {
  return t.alive && t.team !== src.team && (t.kind === 'hero' || t.kind === 'minion' || t.kind === 'clone') && isTargetable(host, t);
}

export function finishCounter(host: AbilityHost, u: SimUnit) {
  const counter = u._counter;
  if (!counter) return;
  delete u._counter;
  u.jaxEUntil = u.jaxERecastAt = 0;
  host.pushCombatEvent({phase:'release',hero:'Jax',state:'e',source:{$unit:u.id},x:u.x,y:u.y,radius:counter.radius});
  const bonus = 1 + Math.min(counter.dodged, counter.limit) * counter.bonus;
  const targets = host.units.filter(t => enemy(host, u, t) &&
    Math.hypot(t.x-u.x, t.y-u.y) <= counter.radius + t.radius);
  host.applyPlannedHits(u, targets.map(t => ({
    id:t.id, damage:(counter.base + counter.percent * t.maxHp) * bonus,
    damageType:'magic', control:{kind:'stun', duration:counter.stun},
  })), 'e', 'Jax', 2, spellVfx('Jax', 2).hit);
}

export function startSkillPhase(host: AbilityHost, u: SimUnit, info: AbilityInfo) {
  const { spec, rank, plan, aim } = info;
  if (!plan) return;
  const target = info.targetId == null ? undefined : host.unit(info.targetId);
  const dv = (name: string, fallback: number) =>
    spec.resource?.DataValues?.find(d => d.name === name)?.values?.[rank] ?? fallback;
  const calc = (name: string) => evalSpellCalculation(rulesUnit(u), spec.slot, name, spellDeps());
  const now = host.time;
  switch (spec.heroId + '.' + spec.key) {
    case 'Vayne.W':
      // 银弩只在命中时累计，按键不产生范围伤害。
      plan.hits = [];
      break;
    case 'Jax.E':
      plan.hits = [];
      plan.effects = plan.effects.filter(e => e.nativeName === info.vfx.cast);
      u._counter = {
        reduction:dv('AoEDamageReduction',25)/100, dodged:0, radius:spec.radiusByRank?.[rank-1] ?? 79,
        base:dv('BaseDamage',40) + (u.ap ?? 0) * dv('APRatio',.7),
        percent:dv('PercentHealthDamage',4) / 100, bonus:dv('PercentIncreasedPerDodge',.2),
        limit:dv('MaxDodgesForDamageIncrease',5), stun:dv('StunDuration',1),
      };
      break;
    case 'Sett.W': {
      const dx = aim.x-u.x, dy = aim.y-u.y;
      const length = Math.hypot(dx,dy);
      const grit = u._grit && u._grit.until > now ? u._grit.amount : 0;
      delete u._grit;
      if (grit) pushShieldPart(u, {key:'settW', remaining:grit * dv('ShieldConversion',1),
        until:now + dv('ShieldMaxDuration',3)});
      u._punch = {
        dx:length ? dx/length : 1, dy:length ? dy/length : 0,
        at:now + spec.castTime, range:spec.castRangeByRank[rank-1] ?? 170,
        damage:dv('BaseDamage',80) + grit * dv('DamageConversionBase',.25),
      };
      plan.hits = [];
      plan.effects = plan.effects.filter(e => e.nativeName === info.vfx.cast);
      break;
    }
    case 'MonkeyKing.Q': {
      // 强化下一棍，不能在开 Q 时直接对附近单位造成伤害。
      plan.hits = [];
      plan.effects = plan.effects.filter(e => e.nativeName === info.vfx.cast);
      const until = now + dv('BuffDuration', 6);
      const range = dv('AttackRangeBonus', 135) * nativeToMap();
      const bonus = calc('TotalDamage');
      for (const actor of host.units) {
        if (!actor.alive || (actor !== u && actor._clone?.owner !== u.id)) continue;
        actor.range = (actor.range ?? 0) + range - (actor._staff?.range ?? 0);
        actor._staff = { until, range, bonus: bonus * (actor._clone?.factor ?? 1) };
        actor._atkCd = 0;
        if (actor === u) classicBag(u).qUntil = until;
        else actor.cloneQUntil = until;
      }
      break;
    }
    case 'MonkeyKing.W': {
      const dx = aim.x - u.x, dy = aim.y - u.y;
      const length = Math.hypot(dx, dy) || 1;
      const distance = Math.min(length, spec.castRangeByRank[rank - 1] ?? 63);
      plan.movement = { mode: 'dash', from: { x:u.x, y:u.y },
        to: { x:u.x + distance * dx / length, y:u.y + distance * dy / length },
        speed: 190, duration: distance / 190, start: now, hits: [], trackTarget: null,
        clientKind: null, reason: 'MonkeyKing.W' };
      u.classicUntargetableUntil = now + dv('StealthDuration', 1);
      const clone = host.spawnClone(u, u.x, u.y, dv('CloneDuration', 4), dv('CloneDamageMod', 0.4));
      if (u._staff) {
        clone.cloneQUntil = u._staff.until;
        clone._staff = { ...u._staff, bonus: u._staff.bonus * clone._clone!.factor };
      }
      break;
    }
    case 'Zed.Q':
    case 'Zed.E': {
      const missile = plan.projectiles[0];
      const range = spec.castRangeByRank[rank - 1] ?? 0;
      for (const z of host.zones) {
        if (z.kind !== 'zedShadow' || z.source?.$unit !== u.id || z.age >= z.duration || (z.readyAt ?? 0) > now) continue;
        if (spec.slot === 0 && missile) {
          const angle = Math.atan2(aim.y - z.y, aim.x - z.x);
          plan.projectiles.push({ ...missile, fromX: z.x, fromY: z.y,
            toX: z.x + Math.cos(angle) * range, toY: z.y + Math.sin(angle) * range });
        } else if (spec.slot === 2) {
          const damage = calc('TotalDamage');
          for (const t of host.units) {
            if (!enemy(host, u, t) || Math.hypot(t.x - z.x, t.y - z.y) > range + t.radius) continue;
            const hit = plan.hits.find(h => h.id === t.id);
            const control = { kind: 'slow' as const, duration: 1.5, percent: hit ? 0.4 : 0.25 };
            if (hit) hit.control = control;
            else plan.hits.push({ id: t.id, damage, damageType: 'physical', control });
          }
        }
      }
      break;
    }
    case 'Fiora.R':
      if (target) {
        u._challenge = { id: target.id, heal: calc('HealPerSecondCalc'), sides: new Set() };
        u.fioraRUntil = now + dv('MarkDuration', 8);
        u.fioraRHits = 0;
        u._speedBuffUntil = u.fioraRUntil;
        u._speedBuffMult = 1 + dv('PercentMS', 0.3);
      }
      break;
    case 'Mel.R':
      plan.hits = [];
      u._detonate = { at: now + dv('DisintegrateDelay', 0.9), base: calc('UltFlatDamage'), perStack: calc('UltStackDamage') };
      break;
    case 'Garen.E':
    case 'MonkeyKing.R':
    case 'DrMundo.W':
    case 'Karthus.E':
    case 'Galio.W': {
      // 部分自我范围技能的 radius 是特效尺寸，伤害范围使用地图单位的施法距离。
      const radius = spec.castRangeByRank[rank - 1] ?? 68;
      const pulse = (left: number, interval: number, damage: number) => {
        u._pulse = { hero: spec.heroId, next: now + interval, interval, left, radius, damage, slot: spec.slot, knocked: new Set() };
        return u._pulse;
      };
      plan.hits = [];
      plan.projectiles = [];
      if (spec.heroId === 'Garen') {
        const ticks = Math.max(1, Math.round(dv('NumTicks', 7)));
        pulse(ticks, dv('Duration', 3) / ticks, calc(spec.calcKeys[0]!));
      } else if (spec.heroId === 'MonkeyKing') {
        const step = dv('SecondsPerTick', 0.25);
        const spin = pulse(Math.round(dv('SpinDuration', 2) / step), step, calc('DamagePerSecondTotal') * step);
        spin.knockup = dv('KnockupDuration', 0.6);
        spin.healthRatio = dv('BasePercentMaxHPDmgPerSec', 0.04) * step;
        for (const clone of host.units) {
          if (!clone.alive || clone._clone?.owner !== u.id) continue;
          const factor = clone._clone.factor;
          clone.cloneSpin = { until: now + spin.left * step };
          clone._pulse = { ...spin, damage: spin.damage * factor, healthRatio: spin.healthRatio * factor };
          host.playAnimation(clone, 'r', spin.left * step);
        }
      } else if (spec.heroId === 'Karthus') {
        // 原表只提供回蓝量，持续蓝耗按本地每秒 20/30/40/50/60 计算。
        if (u.karthusDefile) pulse(Infinity, 0.25, calc('TotalDPS') / 4).manaPerTick = (10 + 10 * rank) / 4;
        else delete u._pulse;
      } else if (spec.heroId === 'Galio') {
        pulse(1, dv('MaxChargeDuration', 2), calc('MaxTotalDamage'));
      } else {
        pulse(Math.round(dv('Duration', 3) * 4), 0.25, dv('DamagePerTick', 5));
      }
      break;
    }
    case 'LeeSin.W':
      if (target && target !== u && target.team === u.team)
        pushShieldPart(target, { key: 'leeSinW', remaining: dv('ShieldValue', 0), until: now + dv('ShieldDuration', 2) });
      break;
    case 'Galio.R':
      if (!target) return;
      u.castUntil = now + 2.717;
      u._landing = { at: u.castUntil, x: target.x, y: target.y, damage: calc('TotalDamage'),
        radius: spec.radiusByRank?.[rank - 1] ?? 68, duration: dv('StunDurationOuter', 0.75) };
      break;
    case 'TahmKench.R': {
      if (!target) return;
      const ally = target.team === u.team;
      const until = now + (ally ? dv('AllyDuration', 3) : dv('EnemyDuration', 3));
      if (!ally) {
        target.tahmTasteStacks = 0;
        delete target.tahmTasteTeam;
        delete target._tahmTasteDecayAt;
      }
      target._swallowed = { source: u.id, until, shield: ally ? calc('TotalShield') : 0, shieldDuration: 2.5,
        damage: ally ? 0 : dv('BaseDamage', 100) + calc('PercentHPDamage') * target.maxHp };
      target.tahmDevouredBy = u.id;
      target.classicUntargetableUntil = until;
      target.castUntil = until;
      host.cancelDash(target);
      host.teleport(target, u.x, u.y);
      break;
    }
    case 'Lux.R': {
      const dx = aim.x - u.x, dy = aim.y - u.y;
      const length = Math.hypot(dx, dy) || 1;
      const range = spec.castRangeByRank[rank - 1] ?? 704;
      const to = { x: u.x + dx * range / length, y: u.y + dy * range / length };
      u._beam = { from: { x: u.x, y: u.y }, to, at: now + spec.castTime,
        damage: calc(spec.calcKeys[0]!), radius: (spec.lineWidth ?? 40) / 2 };
      plan.hits = [];
      plan.projectiles = [];
      plan.effects = plan.effects.filter(e => e.nativeName === info.vfx.cast);
      break;
    }
    case 'Kaisa.Q': {
      const range = spec.castRangeByRank[rank - 1] ?? 126;
      const targets = host.units.filter(t => enemy(host, u, t) && Math.hypot(t.x-u.x, t.y-u.y) <= range + t.radius)
        .sort((a,b) => Math.hypot(a.x-u.x,a.y-u.y) - Math.hypot(b.x-u.x,b.y-u.y));
      plan.hits = [];
      plan.projectiles = [];
      plan.effects = plan.effects.filter(e => e.nativeName === info.vfx.cast);
      const damage = calc('TotalIndividualMissileDamage');
      for (let i = 0; i < 6 && targets.length; i++) {
        const t = targets[i % targets.length]!;
        plan.projectiles.push({ fromX: u.x, fromY: u.y, toX: t.x, toY: t.y, targetId: t.id,
          radius: 0, speed: spec.missileSpeed ?? 527, damageType: 'physical',
          damage: damage * (i < targets.length ? 1 : dv('ExtraHitReduction', 0.25)) });
      }
      break;
    }
  }
}

export function tickSkillPhase(host: AbilityHost, u: SimUnit) {
  const swallowed = u._swallowed;
  if (swallowed) {
    const src = host.unit(swallowed.source);
    if (src?.alive && u.alive && host.time < swallowed.until) {
      host.teleport(u, src.x, src.y);
      return true;
    }
    delete u._swallowed;
    delete u.tahmDevouredBy;
    u.castUntil = u.classicUntargetableUntil = 0;
    if (src && u.alive) {
      if (swallowed.shield) pushShieldPart(u, { key: 'tahmR', remaining: swallowed.shield, until: host.time + swallowed.shieldDuration });
      if (swallowed.damage) host.applyPlannedHits(src, [{ id: u.id, damage: swallowed.damage, damageType: 'magic' }], 'r', 'TahmKench', 3);
    }
  }
  if (u._detonate && host.time >= u._detonate.at) {
    const detonate = u._detonate;
    delete u._detonate;
    for (const t of host.units) {
      if (t.kind !== 'hero' || !enemy(host, u, t) || t.melOverwhelmTeam !== u.team ||
          (t.melOverwhelmUntil ?? 0) <= host.time || !t.melOverwhelmStacks) continue;
      const damage = detonate.base + detonate.perStack * t.melOverwhelmStacks;
      host.applyPlannedHits(u, [{ id: t.id, damage, damageType: 'magic' }], 'r', 'Mel', 3, spellVfx('Mel', 3).hit);
      t.melOverwhelmStacks = t.melOverwhelmUntil = 0;
    }
  }
  const challenge = u._challenge;
  if (challenge) {
    const t = host.unit(challenge.id);
    if (!t || (u.fioraRUntil ?? 0) <= host.time || !t.alive || challenge.sides.size >= 4) {
      if (t && challenge.sides.size && (!t.alive || challenge.sides.size >= 4)) {
        u._healingField = { x:t.x, y:t.y, next:host.time, left:1 + challenge.sides.size, heal:challenge.heal };
      }
      delete u._challenge;
      u.fioraRUntil = 0;
    }
  }
  const field = u._healingField;
  if (field && host.time >= field.next) {
    for (const t of host.units) {
      if (t.kind === 'hero' && t.alive && t.team === u.team && Math.hypot(t.x-field.x,t.y-field.y) <= 126)
        t.hp = Math.min(t.maxHp, t.hp + field.heal);
    }
    field.next += 1;
    if (--field.left <= 0) delete u._healingField;
  }
  if (u._counter && host.time >= (u.jaxEUntil ?? 0)) finishCounter(host,u);
  const punch = u._punch;
  if (punch && host.time + 1e-8 >= punch.at) {
    delete u._punch;
    const center = 80 * nativeToMap();
    const edge = punch.range * Math.tan(13.5 * Math.PI/180);
    for (const t of host.units) {
      if (!enemy(host,u,t)) continue;
      const dx = t.x-u.x, dy = t.y-u.y;
      const distance = dx*punch.dx + dy*punch.dy;
      const side = Math.abs(dx*punch.dy - dy*punch.dx);
      if (distance < 0 || distance > punch.range + t.radius ||
          side > center + (edge-center) * distance/punch.range + t.radius) continue;
      host.applyPlannedHits(u, [{ id:t.id, damage:punch.damage,
        damageType:side <= center ? 'true' : 'physical' }], 'w','Sett',1,spellVfx('Sett',1).hit);
    }
  }
  const pulse = u._pulse;
  if (pulse && !u.alive && !(u.karthusSpiritUntil&&u.karthusSpiritUntil>=host.time-1e-8)) {
    delete u._pulse;
    if (u.karthusDefile) u.karthusDefile = false;
  } else if (pulse && host.time + 1e-8 >= pulse.next) {
    if (pulse.manaPerTick) {
      if (u.mp == null || u.mp < pulse.manaPerTick) {
        delete u._pulse;
        u.karthusDefile = false;
        return false;
      }
      u.mp -= pulse.manaPerTick;
    }
    const hero = pulse.hero;
    pulse.next += pulse.interval;
    if (--pulse.left <= 0) delete u._pulse;
    const victims = host.units.filter(t => enemy(host,u,t) && Math.hypot(t.x-u.x,t.y-u.y)<=pulse.radius+t.radius);
    if (hero==='Garen') victims.sort((a,b)=>Math.hypot(a.x-u.x,a.y-u.y)-Math.hypot(b.x-u.x,b.y-u.y)||a.id-b.id);
    for (const t of victims) {
      const knock = pulse.knockup && !pulse.knocked.has(t.id);
      if (knock) pulse.knocked.add(t.id);
      const base = hero==='Garen' ? spinDamage(host.time,u,t,t===victims[0],pulse.damage) : pulse.damage;
      const damage = base + (pulse.healthRatio ?? 0) * t.maxHp +
        (pulse.left === 0 ? pulse.finalBonus ?? 0 : 0);
      host.applyPlannedHits(u, [{ id: t.id, damage,
        damageType: hero === 'Garen' || hero === 'MonkeyKing' ? 'physical' : 'magic',
        control: knock ? { kind: 'airborne', duration: pulse.knockup! } :
          hero === 'Galio' ? { kind: 'charm', duration: 1.5 } : undefined }],
        'qwer'[pulse.slot]!, hero, pulse.slot, spellVfx(hero, pulse.slot).hit);
    }
    if(hero==='DrMundo'&&pulse.left===0)detonateZap(host,u)
  }
  const landing = u._landing, beam = u._beam;
  const effect = landing ?? beam;
  if (effect && (!u.alive || host.time >= effect.at)) {
    delete u._landing;
    delete u._beam;
    if (!u.alive) return false;
    if (landing) host.teleport(u, landing.x, landing.y);
    const hero = landing ? 'Galio' : 'Lux';
    const hits = host.units.filter(t => enemy(host, u, t) && (landing
      ? Math.hypot(landing.x-t.x, landing.y-t.y) <= landing.radius + t.radius
      : spellContact(beam!.from, beam!.to, t, beam!.radius + t.radius) !== null));
    host.applyPlannedHits(u, hits.map(t => ({ id: t.id, damage: effect.damage, damageType: 'magic',
      control: landing ? { kind: 'airborne', duration: landing.duration } : undefined })),
      'r', hero, 3, spellVfx(hero, 3).hit);
  }
  return false;
}

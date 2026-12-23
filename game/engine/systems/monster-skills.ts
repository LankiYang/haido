import type { AbilityHost, AbilityInfo } from './abilities.ts';
import type { SimUnit } from '../world.ts';
import { isTargetable } from './status.ts';
import { pushShieldPart } from './persistent.ts';

// 特殊角色的效果取自项目内技能说明。缺少对应公式时使用以下本地平衡参数，距离均为地图单位。
const monsters = new Set(['ElderDragon', 'RiftHerald', 'BaronNashor']);
const slow = { kind: 'slow', duration: 1.5, percent: 0.35 } as const;
const stun = { kind: 'stun', duration: 0.8 } as const;
function nearby(host: AbilityHost, u: SimUnit, center: {x:number; y:number}, radius: number, structures = false) {
  return host.units.filter(t => t.team !== u.team && t.alive && isTargetable(host,t) &&
    (t.kind === 'hero' || t.kind === 'minion' || (structures && ['tower','inhibitor','nexus'].includes(t.kind))) &&
    Math.hypot(t.x - center.x, t.y - center.y) <= radius + t.radius);
}

export function castMonster(host: AbilityHost, u: SimUnit, info: AbilityInfo) {
  const { spec, rank, plan, aim, targetId } = info;
  if (!plan || !monsters.has(spec.heroId)) return false;
  plan.hits = [];
  plan.projectiles = [];
  const range = spec.castRangeByRank[rank - 1] ?? 100;
  const angle = Math.atan2(aim.y - u.y, aim.x - u.x);
  const point = (distance: number) => ({ x: u.x + distance * Math.cos(angle), y: u.y + distance * Math.sin(angle) });
  const power = 55 + rank * 35 + 0.45 * (u.damage ?? 0);
  const key = spec.heroId + '.' + spec.key;
  const shield = (ratio: number, duration: number) =>
    pushShieldPart(u, { key, remaining: u.maxHp * ratio, until: host.time + duration });
  switch (key) {
    case 'ElderDragon.Q':
      for (const t of nearby(host, u, u, range)) {
        const dx = t.x - u.x, dy = t.y - u.y;
        if (dx * Math.cos(angle) + dy * Math.sin(angle) < Math.cos(26.5 * Math.PI / 180) * Math.hypot(dx,dy)) continue;
        plan.hits.push({ id: t.id, damage: power, damageType: 'magic' });
        t._burn = { source: u.id, next: host.time + 0.5, left: 4, damage: power * 0.12 };
      }
      break;
    case 'ElderDragon.W':
      shield(0.12, 3);
      for (const t of nearby(host, u, u, range)) {
        const a = Math.atan2(t.y - u.y, t.x - u.x);
        (plan.forcedMoves ??= []).push({ kind: 'knockback', targetId: t.id, holderId: u.id,
          start: host.time, duration: 0.3, reason: key, from: { x: t.x, y: t.y },
          to: { x: t.x + 70 * Math.cos(a), y: t.y + 70 * Math.sin(a) } });
      }
      break;
    case 'ElderDragon.R':
      if (targetId != null) u._blast = { hero: spec.heroId, at: host.time + 0.45, slot: 3, damage: power * 2, targetId };
      break;
    case 'ElderDragon.E':
    case 'RiftHerald.Q':
    case 'RiftHerald.R': {
      const d = Math.min(range, Math.hypot(aim.x-u.x, aim.y-u.y));
      const duration = Math.max(0.1, d / 340);
      plan.movement = { mode: 'dash', from: { x:u.x, y:u.y }, to: point(d), speed: 340, duration,
        start: host.time, reason: key, trackTarget: null, clientKind: null, hits: [] };
      u._blast = { hero: spec.heroId, at: host.time + duration, slot: spec.slot, damage: power * (spec.slot === 3 ? 2 : 1) };
      break;
    }
    case 'RiftHerald.W':
    case 'BaronNashor.W':
      for (const t of nearby(host, u, u, range)) {
        const herald = spec.heroId === 'RiftHerald';
        plan.hits.push({ id:t.id, damage:power, damageType:herald ? 'physical' : 'magic', control:herald ? slow : stun });
      }
      break;
    case 'RiftHerald.E':
    case 'BaronNashor.E':
      shield(0.18, 4);
      break;
    case 'BaronNashor.Q': {
      const to = point(range);
      plan.projectiles.push({ fromX:u.x, fromY:u.y, toX:to.x, toY:to.y, targetId:null,
        radius:0, speed:295, damage:power, damageType:'magic', collideEnemies:true, collisionRadius:10,
        onContact:{ maxHits:1, control:slow } });
      break;
    }
    case 'BaronNashor.R': {
      const center = point(Math.min(range, Math.hypot(aim.x-u.x, aim.y-u.y)));
      u._blast = { hero: spec.heroId, at: host.time + 1, slot: 3, damage: power * 2, center };
      break;
    }
  }
  return true;
}

export function tickMonster(host: AbilityHost, u: SimUnit) {
  const burn = u._burn;
  if (burn && host.time >= burn.next) {
    const src = host.unit(burn.source);
    if (src && u.alive && isTargetable(host, u)) host.applyDamage(u, burn.damage, 'magic', src);
    burn.next += 0.5;
    if (--burn.left <= 0 || !u.alive) delete u._burn;
  }
  const blast = u._blast;
  if (!blast || host.time < blast.at || u.dash) return;
  delete u._blast;
  if (!u.alive) return;
  const hero = blast.hero;
  if (blast.targetId != null) {
    const t = host.unit(blast.targetId);
    if (!t?.alive || !isTargetable(host,t)) return;
    const execute = t.hp < 0.2 * t.maxHp;
    host.applyPlannedHits(u, [{ id:t.id, damage:execute ? t.hp + t.shield : blast.damage,
      damageType:execute ? 'true' : 'magic' }], 'r', hero, 3);
    return;
  }
  const herald = hero === 'RiftHerald';
  const targets = nearby(host, u, blast.center ?? u, blast.center ? 68 : 56, herald && blast.slot === 3);
  host.applyPlannedHits(u, targets.map(t => ({ id:t.id, damage:blast.damage,
    damageType:herald ? 'physical' : 'magic', control:herald ? undefined : blast.center ? stun : slow })),
    'qwer'[blast.slot]!, hero, blast.slot);
}

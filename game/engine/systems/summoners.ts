import type { AbilityHost } from './abilities.ts';
import { isTargetable, movementLocked } from './status.ts';
import type { SimUnit } from '../world.ts';

/**
 * 召唤师技能表（D/F 槽位 = `index` 4/5）。
 *
 * 出处：客户端包 `game-fiora-fix-20261017.js` 的 `Dn` 表 **@3268598**
 * （旧包 `game-r20261010-tahmkench-1.js` 的同名表 @2741051 逐字一致，跨包复现过）。
 * 原始条目：`flash:{baseCooldown:300,range:400}` / `heal:{baseCooldown:240,range:850}` /
 * `flash2:{baseCooldown:60,range:400}` / `mark:{baseCooldown:80,range:1600}`。
 *
 * `range` 是 **native 单位**，须 × `nativeUnitsMultiplier` 才是地图单位 ——
 * 客户端正是这么画射程指示器的（`@3277777`：`{shape:"range",range:s.range*o}`，
 * `o = i.nativeUnitsMultiplier||.5`）。
 *
 * 治疗量按描述的两端线性插值，队友选择和雪球参数采用本项目规则。
 */
const SUMMONER_SPELLS: Readonly<Record<string, { baseCooldown: number; range: number }>> = {
  flash: { baseCooldown: 300, range: 400 },
  flash2: { baseCooldown: 60, range: 400 },
  heal: { baseCooldown: 240, range: 850 },
  mark: { baseCooldown: 80, range: 1600 },
};

/**
 * 召唤师急速。恒 0（`Flash2` augment 的 `SummonerHaste:70` 我们不产出）
 * ⇒ 现在没用到，留着是为了标出「急速缩放未实现」这个缺口。
 */
const SUMMONER_HASTE = 0;

export function resolveSummoners(keys?: string[]): string[] {
  return Array.isArray(keys) && keys.length === 2 && keys[0] !== keys[1] &&
    keys.every(key => typeof key === 'string' && Object.hasOwn(SUMMONER_SPELLS, key))
    ? [...keys] : ['flash', 'heal'];
}

export function castSummoner(
  host: AbilityHost,
  u: SimUnit,
  slot: number,
  x?: number,
  y?: number,
): void {
  // 槽位 → 技能键。客户端 `li=(i,e)=>i.summoners?.[e-4]||["flash","heal"][e-4]` @3269652
  const key = u.summoners?.[slot - 4] ?? (slot === 4 ? 'flash' : 'heal');
  const def = SUMMONER_SPELLS[key];
  if (!def) return; // 未知召唤师技能：不猜，直接忽略
  const locked = movementLocked(u);
  const level = Math.max(1, Math.min(18, u.level ?? 1));
  const damage = 15 + 5 * level;
  const mark = u.snowballMark;
  if (key === 'mark' && mark && mark.until > host.time) {
    const target = host.unit(mark.target.$unit);
    if (locked || !target?.alive || target.team === u.team || target._swallowed || !isTargetable(host, target)) return;
    delete u.snowballMark;
    const speed = 420;
    host.startMovement(u, {
      mode: 'dash', from: { x: u.x, y: u.y }, to: { x: target.x, y: target.y },
      start: host.time, duration: Math.max(.12, Math.hypot(target.x - u.x, target.y - u.y) / speed),
      speed, trackTarget: target.id, clientKind: null, reason: '雪球追击',
      hits: [{ id: target.id, damage, damageType: 'true' }],
    }, 'mark', 'Summoner', slot, null);
    return;
  }
  if ((u.skills?.[slot] ?? 0) > 0) return; // 冷却中（服务端独占冷却）

  // wire 口径：直接写 `baseCooldown` 秒（不缩放）。为什么不能用 `EA` 的 ÷400 见常量注释。
  const cd = (def.baseCooldown * 100) / (100 + SUMMONER_HASTE);
  const source = { $unit: u.id };

  if (key === 'flash' || key === 'flash2') {
    if (locked) return;
    // 位移。**钳制语义有明文**：`to = from + dir × min(dist, max)` —— 近点不会强制闪满。
    const mult = u.nativeUnitsMultiplier ?? 0.5; // 照客户端 `@3277777` 的 `i.nativeUnitsMultiplier||.5`
    const maxDist = def.range * mult;
    const from = { x: u.x, y: u.y };
    const to = host.landing(u, x ?? u.x, y ?? u.y, maxDist);
    if (to.x === u.x && to.y === u.y) return;
    host.teleport(u, to.x, to.y);
    u.skills![slot] = cd;
    // 客户端 @4501419：`summonerBlink` 在 from 与 to **两端各放一个特效**
    host.pushCombatEvent({ hero: 'Summoner', state: key, phase: 'summonerBlink', from, to: { x: u.x, y: u.y }, source });
    return;
  }

  if (key === 'heal') {
    const range = def.range * (u.nativeUnitsMultiplier ?? .5);
    const ally = host.units.filter(t => t !== u && t.team === u.team && t.kind === 'hero' &&
      t.alive && !t._swallowed && Math.hypot(t.x - u.x, t.y - u.y) <= range)
      .sort((a,b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
    u.skills![slot] = cd;
    for (const t of ally ? [u, ally] : [u]) {
      t.hp = Math.min(t.maxHp, t.hp + 80 + 14 * (level - 1));
      t._healSpeedUntil = host.time + 1;
      host.pushCombatEvent({ hero: 'Summoner', state: key, phase: 'summonerHeal',
        x: t.x, y: t.y, target: t === u ? source : { $unit: t.id }, source });
    }
    return;
  }

  const dx = (x ?? u.x) - u.x;
  const dy = (y ?? u.y) - u.y;
  const length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || length < 1e-6) return;
  const scale = def.range * (u.nativeUnitsMultiplier ?? .5) / length;
  host.spawnSpellProjectile(u, {
    fromX: u.x, fromY: u.y, toX: u.x + dx * scale, toY: u.y + dy * scale,
    targetId: null, speed: 250, radius: 0, damage, damageType: 'true',
    collideEnemies: true, collisionRadius: 7, pierce: false, onContact: { maxHits: 1 },
  }, 'Snowball', 'mark', null, null);
  u.skills![slot] = cd;

}
import {tristanaBonusRange} from '../rules/targeting.ts'
import {nativeToMap} from '../spells.ts'
import { practice, type Economy } from '../economy.ts';
import { resolveSummoners } from './summoners.ts';
/**
 * 开局生成与玩家入场离场（R71 从 `GameWorld` 抽离）。
 *
 * - `spawnBuildings`：按布局生成建筑/防御塔单位（构造时调用一次）；
 * - `addPlayer`：玩家入场，生成英雄单位、登记玩家槽、同步装备与技能点；
 * - `removePlayer`：玩家离场，删除槽位与对应单位。
 *
 * 只读写宿主给的 `units` / `players` / `ids`，不依赖 `GameWorld`。
 */
import { heroStats, statsAtLevel } from '../heroes.ts';
import { baseHeroUnit } from './hero-template.ts';
import type { Layout } from '../layout.ts';
import type { PlayerSlot, SimUnit } from '../world.ts';

/** 入场金币：源站开局初值（R12 订正：不是 500 也不是 0） */
export const START_GOLD = practice.startGold;
/** 数值基准等级，与 `progression.ts` 的 `HERO_START_LEVEL` 同值（`heroes.json` base 即这一级） */
export const HERO_START_LEVEL = 3;

export interface SpawnHost {
  readonly economy: Economy;
  readonly layout: Layout;
  readonly units: SimUnit[];
  readonly players: Map<number, PlayerSlot>;
  allocId(): number;
  autoLevelBotSkills(u: SimUnit): void;
  syncSkillPoints(u: SimUnit): void;
  syncItemStats(slot: PlayerSlot): void;
}

/** 建筑/防御塔单位。字段清单与 wire 形状一一对应，新增字段必须在这里写全 */
export function spawnBuildings(host: SpawnHost): void {
  for (const b of host.layout.buildings) {
    const u: SimUnit = {
      id: host.allocId(),
      kind: b.kind,
      team: b.team,
      x: b.x,
      y: b.y,
      hp: b.hp,
      maxHp: b.hp,
      alive: true,
      radius: b.radius,
      speed: 0,
      period: b.period,
      shield: 0,
      slow: 0,
      stun: 0,
      root: 0,
      // R5：恒发槽位初始化（全单位档）。真服每单位每帧都发这 4 个（`n=26997` / 93.76%，
      // 含建筑），无状态时就是 `0`。**必须写在创建处、不用条件赋值**，否则字段会时有时无。
      airborne: 0,
      silence: 0,
      charm: 0,
      asheFrost: 0,
      hit: 0,
      animation: 'idle',
      animationSerial: 0,
      animUntil: 0,
      facing: b.team === 0 ? 0 : Math.PI,
      netX: b.x,
      netY: b.y,
      netPositionTime: 0,
      order: b.order,
      model: b.model,
      label: b.label,
      worldY: b.worldY,
      stage: b.stage,
      fountain: b.fountain,
      nativeTransform: b.nativeTransform,
      _atkCd: 0,
      _invulnerable: b.stage === undefined,
    };
    host.units.push(u);
  }
}

/**
 * 玩家入场。
 *
 * 匹配预学 QWE，自定义额外预学 R，机器人按相同点数预算自动加点。
 *
 * 首发英雄创建帧就使用含等级成长的攻击间隔，旧模板保留初始基础攻速。
 */
export function addPlayer(
  host: SpawnHost,
  slot: Omit<PlayerSlot, 'unitId' | 'gold' | 'items' | 'itemStacks' | 'shopHistory' | 'kills' | 'deaths' | 'assists' | 'killStreak' | 'lastKillAt' | 'level'>,
  level = HERO_START_LEVEL,
): PlayerSlot {
  const spawn = host.layout.heroSpawn[slot.team];
  const h = heroStats(slot.hero);
  const st = statsAtLevel(h, level);
  const unit: SimUnit = {
    ...baseHeroUnit(slot.team, spawn.x, spawn.y, slot.hero),
    id: host.allocId(),
    hero: { $hero: slot.hero },
    summoners: resolveSummoners(slot.summoners),
    playerName: slot.name,
    netPeerId: slot.peerId,
    level,
    maxHp: st.maxHp,
    hp: st.maxHp,
    maxMp: h.noMana ? 0 : st.maxMp,
    mp: h.noMana ? 0 : st.maxMp,
    noMana: Boolean(h.noMana),
    damage: st.damage,
    armor: st.armor,
    mr: st.mr,
    range: st.range+(slot.hero==='Tristana'?nativeToMap()*tristanaBonusRange({level}):0),
    baseMoveSpeed: st.moveSpeed,
    speed: st.moveSpeed,
    baseAttackSpeed: h.baseAttackSpeed,
    attackSpeedRatio:h.attackSpeedRatio,
    attackSpeedGrowth: h.attackSpeedGrowth,
    period: st.period,
    radius: h.radius,
    skills: [0, 0, 0, 0, 0, 0],
    respawn: 0,
    _bot: slot.bot,
    _startingUltimate: host.economy.startingUltimate,
    _botCd: 0,
  };
  if (slot.bot) {
    host.autoLevelBotSkills(unit);
  } else {
    unit.spellRanks = [1, 1, 1, host.economy.startingUltimate];
    host.syncSkillPoints(unit);
  }
  host.units.push(unit);
  const full: PlayerSlot = {
    ...slot,
    level,
    unitId: unit.id,
    gold: host.economy.startGold,
    items: [],
    itemStacks: {},
    shopHistory: [],
    kills: 0,
    deaths: 0,
    assists: 0,
    killStreak: 0,
    lastKillAt: 0,
  };
  host.players.set(slot.peerId, full);
  // 开局无装备 ⇒ 这次调用是恒等的，但必须留着：它是「物品属性只有一条落地路径」的保证。
  host.syncItemStats(full);
  if(h.attackSpeedRatio===undefined)unit.period = 1 / h.baseAttackSpeed;
  return full;
}

/** 玩家离场：删除槽位与对应英雄单位 */
export function removePlayer(host: Pick<SpawnHost, 'players' | 'units'>, peerId: number): void {
  const slot = host.players.get(peerId);
  if (!slot) return;
  host.players.delete(peerId);
  const idx = host.units.findIndex((u) => u.id === slot.unitId);
  if (idx >= 0) host.units.splice(idx, 1);
}

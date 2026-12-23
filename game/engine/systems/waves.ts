/**
 * 兵线 / 小兵生成（R54 从 `GameWorld` 抽离）。
 *
 * 负责波次计时和编队，兵种属性由 minion-stats 提供。只读写传入的状态视图，
 * 不反向依赖 `GameWorld`。`contMinionDamage` 仍由 `world.ts` re-export，
 * 保持 `test/contmin.check.ts` 的导入路径不变。
 */
import { MINION_SLOT_SPACING, minionStats, type MinionKind } from './minion-stats.ts';
export { contMinionDamage, type MinionKind } from './minion-stats.ts';
import type { Layout } from '../layout.ts';
import type { Team } from '../../shared/network.ts';
import type { SimUnit } from '../world.ts';

/** 来源：客户端帮助弹窗原文「正常兵线每 12 秒刷新」（site/index.html 第 30 行） */
export const WAVE_INTERVAL = 12;
export const FIRST_WAVE_AT = 20;

export const CONT_WAVE_INTERVAL = 30;
export const CONT_FIRST_WAVE_AT = 1;
// 两排沿相同的弧线过塔，直道相隔约两只兵，转弯时仍能留出一个身位。
const CONT_ROW_GAP = 56;
const ROW_GAP = 48;

export interface WaveSpawnState {
  readonly layout: Layout;
  readonly units: SimUnit[];
  readonly allocId: () => number;
}

export interface WaveState extends WaveSpawnState {
  readonly time: number;
  readonly continuous: boolean;
  readonly wave: number;
  readonly nextWave: number;
  readonly nextWaveAt: number;
}

export interface WaveStep {
  wave: number;
  nextWave: number;
  nextWaveAt: number;
}

export function spawnMinion(
  state: WaveSpawnState,
  team: Team,
  x: number,
  y: number,
  waveNo: number,
  dir: number,
  kind: MinionKind,
  laneOffset = 0,
): void {
  const spec = minionStats(kind, waveNo);
  const { caster, continuous } = spec;
  // 小兵的主目标：敌方水晶枢纽（沿走廊推进）
  const goal = state.layout.buildings.find((b) => b.kind === 'nexus' && b.team !== team);
  state.units.push({
    id: state.allocId(),
    kind: 'minion',
    team,
    x,
    y,
    hp: spec.hp,
    maxHp: spec.hp,
    alive: true,
    radius: spec.radius,
    speed: spec.speed,
    period: spec.period,
    shield: 0,
    slow: 0,
    stun: 0,
    root: 0,
    // R5：恒发槽位初始化（全单位档），同 `spawnBuildings`。
    airborne: 0,
    silence: 0,
    charm: 0,
    asheFrost: 0,
    // R5：`caster` 是**小兵专属**分流键。我们这里已经知道 kind ⇒ 直接写死，不用条件赋值。
    // ⚠ 炮车取 `false` 是**推断**（实测抓包 100% 近战兵），见 `src/types.ts` 的注释。
    caster,
    hit: 0,
    animation: 'idle',
    animationSerial: 0,
    animUntil: 0,
    facing: dir > 0 ? 0 : Math.PI,
    netX: x,
    netY: y,
    netPositionTime: 0,
    order: 'move',
    damage: spec.damage,
    range: spec.range,
    armor: 0,
    mr: 0,
    level: 1,
    model: caster ? 'CasterMinion' : kind === 'cannon' ? 'CannonMinion' : 'MeleeMinion',
    label: caster ? '远程兵' : kind === 'cannon' ? '炮车' : '近战兵',
    dest: null,
    _goal: goal ? { x: goal.x, y: goal.y } : null,
    target: null,
    _atkCd: 0,
    _laneOffset: laneOffset,
    _waveNo: waveNo,
    _splitLane: !continuous,
    _laneDamage: spec.laneDamage,
    _siegeDamage: spec.siegeDamage,
    _aggro: spec.aggro,
    _attackProjectileSpeed: caster ? 380 : undefined,
    _attackWindup: caster ? 0.18 : undefined,
  } as SimUnit);
}

function spawnWave(state: WaveState, n: number): void {
  for (const team of [0, 1] as Team[]) {
    const spawn = state.layout.minionSpawn[team];
    const center = state.continuous ? 0 : spawn.y;
    const dir = team === 0 ? 1 : -1;
    const row = (kind: MinionKind, count: number, depth: number) => {
      for (let i = 0; i < count; i++) {
        const off = (i - (count - 1) / 2) * MINION_SLOT_SPACING;
        spawnMinion(state, team, spawn.x - dir * depth, center + off, n, dir, kind, off);
      }
    };
    if (state.continuous) {
      row('continuous', 3, 0);
      row('continuousCaster', 2, CONT_ROW_GAP);
    } else {
      row('melee', 3 + Math.min(3, Math.floor(n / 2)), 0);
      row('caster', 3, ROW_GAP);
      if (n % 3 === 0) row('cannon', 1, ROW_GAP * 2);
    }
  }
}

/**
 * 推进波次。返回新的 `wave/nextWave/nextWaveAt`，由调用方写回世界。
 * `spawnWave` 内部按 `continuous` 选择两套数值。
 */
export function tickWaves(state: WaveState): WaveStep {
  // 浮点累加误差不足一帧时仍按计划出兵。
  if (state.time + 1e-8 < state.nextWaveAt) {
    return { wave: state.wave, nextWave: state.nextWave, nextWaveAt: state.nextWaveAt };
  }
  const interval = state.continuous ? CONT_WAVE_INTERVAL : WAVE_INTERVAL;
  const wave = state.wave + 1;
  spawnWave(state, wave);
  const nextWave = wave + 1;
  let nextWaveAt = state.nextWaveAt + interval;
  // 若一帧跨过多个周期（服务端卡顿），补齐时间基准，避免连喷
  if (nextWaveAt <= state.time) nextWaveAt = state.time + interval;
  return { wave, nextWave, nextWaveAt };
}

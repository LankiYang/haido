/**
 * 嚎哭深渊静态布局
 *
 * 数值来源：实测真机首帧快照 `_recon2/live-state-snapshot.json`（真实服务端 time=0 时下发的
 * 全部 16 个单位），以及 4 个治疗圣物。这些是**实测值，不是推断**。
 *
 * 若 `data/layout-live.json`（从同一份快照导出，含每栋建筑的 nativeTransform）存在则优先使用，
 * 缺失时退回本文件内的常量表 —— 两者载入后都过一遍 `symmetrize()`。
 *
 * ⚠ `data/map.json`（mapdata 任务从主包提取）**不由本文件读取**：它的建筑/圣物数值与快照重合，
 * 而真正独有的部分（`walkRules` 夹取与滑动回退、`navgrid` 二进制布局、`coordinateSystem`
 * 逻辑↔原生换算、`minions.lanes[].waypoints` 兵线路径点）由 `navgrid.ts` 消费。
 * 早前这里写着「存在则以 map.json 为准」，与实际实现不符。
 *
 * 坐标系：逻辑平面 (x, y)，y 是窄走廊（约 ±70），x 从 0 到 3200。
 * 建筑另有 worldY（3D 高度）与 nativeTransform（4×4，世界坐标约 7000~11000 量级）。
 * 逻辑单位 = native 单位 × 0.211（实测 hero 字段 `nativeUnitsMultiplier: 0.211`）。
 */

import {gameData,hasData} from './data-source.ts'

export interface BuildingSpec {
  kind: 'tower' | 'inhibitor' | 'nexus';
  team: 0 | 1;
  x: number;
  y: number;
  worldY?: number;
  stage?: number;
  /** 泉水防御塔：实测真机上带 `fountain: true`，且**没有** stage/worldY/order */
  fountain?: boolean;
  model: string;
  label: string;
  hp: number;
  radius: number;
  period: number;
  order?: number;
  nativeTransform?: number[][];
}

export interface RelicSpec { x: number; y: number; worldY: number }

export interface Layout {
  buildings: BuildingSpec[];
  relics: RelicSpec[];
  /** 双方英雄出生点（实测 x/y） */
  heroSpawn: [ { x: number; y: number }, { x: number; y: number } ];
  /** 小兵出生点（推断：泉水/兵营外沿，坐标取自实测建筑外推） */
  minionSpawn: [ { x: number; y: number }, { x: number; y: number } ];
  /** 逻辑平面可行走范围（走廊 + 圣物壁龛） */
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  source: string;
}

/** 实测布局 —— 逐条对应 live-state-snapshot.json 的 game.units */
export const LAYOUT_LIVE: Layout = {
  buildings: [
    // ── 蓝方 (team 0) ────────────────────────────────
    { kind: 'nexus',     team: 0, x: 276.097, y: 3.501,  worldY: -180, stage: 4, model: 'Nexus',        label: '水晶枢纽', hp: 30000, radius: 65, period: 1.2, order: -1 },
    { kind: 'inhibitor', team: 0, x: 640.907, y: 7.562,  worldY: -190, stage: 2, model: 'Inhibitor',    label: '召唤水晶', hp: 12000, radius: 38, period: 1.2, order: -1 },
    { kind: 'tower',     team: 0, x: 392.145, y: -70.378, worldY: -159, stage: 3, model: 'Turret',       label: '门牙塔',   hp: 24000, radius: 35, period: 1.2, order: -1 },
    { kind: 'tower',     team: 0, x: 392.695, y: 65.278,  worldY: -159, stage: 3, model: 'Turret',       label: '门牙塔',   hp: 24000, radius: 35, period: 1.2, order: -1 },
    { kind: 'tower',     team: 0, x: 845.847, y: -1.144,  worldY: -159, stage: 1, model: 'Turret',       label: '内塔',     hp: 34000, radius: 35, period: 1.2, order: 0 },
    { kind: 'tower',     team: 0, x: 1174.415, y: 0.656,  worldY: -159, stage: 0, model: 'Turret',       label: '外塔',     hp: 34000, radius: 35, period: 1.2, order: 1 },
    // 泉水防御塔：实测 hp 1/1、radius 28、period 0.25，仅在 fountainDefense 开启时攻击进入的敌方英雄
    { kind: 'tower',     team: 0, x: 60, y: 60,           worldY: -159, stage: undefined, model: 'Turret', label: '泉水防御塔', hp: 1, radius: 28, period: 0.25, order: -1 },

    // ── 红方 (team 1) ────────────────────────────────
    { kind: 'nexus',     team: 1, x: 2931.694, y: 2.451,  worldY: -180, stage: 4, model: 'RedNexus',     label: '水晶枢纽', hp: 30000, radius: 65, period: 1.2, order: -1 },
    { kind: 'inhibitor', team: 1, x: 2571.402, y: 5.422,  worldY: -190, stage: 2, model: 'RedInhibitor', label: '召唤水晶', hp: 12000, radius: 38, period: 1.2, order: -1 },
    { kind: 'tower',     team: 1, x: 2819.429, y: 67.747,  worldY: -159, stage: 3, model: 'RedTurret',    label: '门牙塔',   hp: 24000, radius: 35, period: 1.2, order: -1 },
    { kind: 'tower',     team: 1, x: 2819.174, y: -68.105, worldY: -159, stage: 3, model: 'RedTurret',    label: '门牙塔',   hp: 24000, radius: 35, period: 1.2, order: -1 },
    { kind: 'tower',     team: 1, x: 2364.567, y: 1.644,  worldY: -159, stage: 1, model: 'RedTurret',    label: '内塔',     hp: 34000, radius: 35, period: 1.2, order: 0 },
    { kind: 'tower',     team: 1, x: 2037.327, y: 1.758,  worldY: -159, stage: 0, model: 'RedTurret',    label: '外塔',     hp: 34000, radius: 35, period: 1.2, order: 1 },
    { kind: 'tower',     team: 1, x: 3140, y: 60,          worldY: -159, stage: undefined, model: 'RedTurret', label: '泉水防御塔', hp: 1, radius: 28, period: 0.25, order: -1 },
  ],
  relics: [
    { x: 1362.492, y: -104.022, worldY: -194 },
    { x: 1005.631, y: -127.935, worldY: -188.5 },
    { x: 2207.265, y: -128.428, worldY: -187.7 },
    { x: 1849.066, y: -102.376, worldY: -193.8 },
  ],
  heroSpawn: [ { x: 40, y: -56 }, { x: 3160, y: -56 } ],
  minionSpawn: [ { x: 120, y: -20 }, { x: 3080, y: -20 } ],
  bounds: { minX: 0, maxX: 3200, minY: -140, maxY: 100 },
  source: 'live-state-snapshot.json (实测)',
};

let cached: Layout | null = null;

/** 精确布局（含每栋建筑的 nativeTransform 4×4 矩阵），从真机首帧快照导出 */
const LAYOUT_FILE = 'layout-live.json';

/** 逻辑平面的镜像轴：地图宽 3200，走廊中点 1600 */
const MID_X = 1600;

/**
 * 把红方（team 1）的建筑、圣物、出兵点**逐件镜像对齐**到蓝方的对应件上。
 *
 * 实测原始数据两侧并不镜像：红方基地整体偏 x +7.8~12.9、y ±2.8
 * （水晶枢纽 2931.69 vs 蓝方镜像 2923.90；圣物 2207.27 vs 2194.37）。
 * 这对小兵是致命的 —— 小兵朝敌方枢纽行军，两侧方向向量天生不同，阵型 y 每帧
 * 分叉约 2.5e-3，约 55 秒后足以翻转一次「最近敌人」的近似并列，兵线随即单边
 * 雪球：无玩家时实测 t=401s 已是 20 只 vs 99 只，房间会自己打完。对齐后
 * 无头实验 150s 内两侧严格镜像（test/sym.layout.check.ts）。
 *
 * 只改 x/y 这两个逻辑坐标，`nativeTransform` 原样保留 —— 客户端按矩阵摆放模型，
 * 所以视觉几乎不动，最大位移 12.9 ≈ 地图宽度的 0.4%。
 */
function symmetrize(layout: Layout): Layout {
  const mirrorX = (x: number) => 2 * MID_X - x;

  // 建筑：同 kind、同 stage 的红蓝件就近配对（门牙塔/圣物各有两件，不能只按 kind 配）
  const blues = layout.buildings.filter((b) => b.team === 0);
  const usedBlue = new Set<BuildingSpec>();
  for (const red of layout.buildings) {
    if (red.team !== 1) continue;
    let best: BuildingSpec | undefined;
    let bestD = Infinity;
    for (const blue of blues) {
      if (usedBlue.has(blue) || blue.kind !== red.kind || (blue.stage ?? -1) !== (red.stage ?? -1)) continue;
      const d = Math.hypot(red.x - mirrorX(blue.x), red.y - blue.y);
      if (d < bestD) {
        bestD = d;
        best = blue;
      }
    }
    if (!best) continue;
    usedBlue.add(best);
    red.x = mirrorX(best.x);
    red.y = best.y;
  }

  // 圣物：按 x 分左右两半，右半逐件镜像到左半的最近件
  if (layout.relics.length % 2 === 0) {
    const sorted = [...layout.relics].sort((a, b) => a.x - b.x);
    const half = sorted.length / 2;
    const usedRelic = new Set<RelicSpec>();
    for (const left of sorted.slice(0, half)) {
      let best: RelicSpec | undefined;
      let bestD = Infinity;
      for (const right of sorted.slice(half)) {
        if (usedRelic.has(right)) continue;
        const d = Math.hypot(mirrorX(left.x) - right.x, left.y - right.y);
        if (d < bestD) {
          bestD = d;
          best = right;
        }
      }
      if (!best) continue;
      usedRelic.add(best);
      best.x = mirrorX(left.x);
      best.y = left.y;
    }
  }

  for (const key of ['heroSpawn', 'minionSpawn'] as const) {
    const [a, b] = layout[key];
    b.x = mirrorX(a.x);
    b.y = a.y;
  }
  return layout;
}

/**
 * 优先用从实测快照导出的 data/layout-live.json（带 nativeTransform，
 * 建筑没有它客户端渲染不出模型），缺失时退回本文件内的常量表。
 * 载入后统一走 symmetrize()；`override` 由调用方负责，不做改动。
 */
export function loadLayout(override?: Layout): Layout {
  if (override) return (cached = override);
  if (cached) return cached;
  try {
    if (hasData(LAYOUT_FILE)) {
      const raw = JSON.parse(gameData(LAYOUT_FILE)) as {
        buildings: BuildingSpec[];
        relics: RelicSpec[];
        heroSpawn: [{ x: number; y: number }, { x: number; y: number }];
        bounds: Layout['bounds'];
      };
      cached = symmetrize({
        buildings: raw.buildings,
        relics: raw.relics,
        heroSpawn: raw.heroSpawn,
        minionSpawn: LAYOUT_LIVE.minionSpawn.map((p) => ({ ...p })) as Layout['minionSpawn'],
        bounds: raw.bounds ?? LAYOUT_LIVE.bounds,
        source: 'data/layout-live.json (真机首帧实测导出，已镜像对齐)',
      });
      return cached;
    }
  } catch (e) {
    console.warn(`[layout] ${LAYOUT_FILE} 载入失败，退回内置常量表: ${(e as Error).message}`);
  }
  cached = symmetrize(structuredClone(LAYOUT_LIVE));
  return cached;
}

/** 塔的射程（逻辑单位）。实测未下发，按原版 LoL 塔射程 775 native × 0.211 折算 */
export const TOWER_RANGE = 775 * 0.211;
/** 塔的攻击间隔（秒）—— 实测 period 字段为 1.2 */
export const TOWER_PERIOD = 1.2;
/** 塔的基础伤害（逻辑化前 native 值，按 LoL 一塔 152 / 二塔 172 折算） */
export const TOWER_DAMAGE = 152;
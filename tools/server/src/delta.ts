/**
 * 房间级差量器：把「本帧的共享 body」与「上一帧**实际发出去**的那一份」逐键差分。
 *
 * 语义全部由客户端 `z5(fullState, patch)` 反推（bundle @3828989–3829318，329 B，逐字原文与
 * 六条不变量见 `tmp-deploy/R24-delta-protocol.md` §1），要点：
 *
 *  1. `ids` 是重建后数组的**完整、有序** id 列表 ⇒ 消失的单位只需从 `ids` 里去掉。
 *  2. **新 id 必须在 `changes` 里带齐它的全部字段** —— `z5` 对新 id 没有可合并的基线
 *     （`{...undefined, ...set}`），少一个字段客户端就少一个键。
 *  3. **`ids` 里不得出现「上一帧没有、`changes` 里也没有」的 id** —— `z5` 的
 *     `l.get(id)` 返回 `undefined`，客户端数组里会留一个空洞。
 *  4. 不在 `changes` 里的 id = 沿用**客户端上一帧**的值 ⇒ 基线必须是「该连接真的收到过的那一帧」。
 *  5. 字段上一帧在、这一帧不在时（`wireUnit` 会跳过 `undefined`，例如 `castUntil`）
 *     **必须发 `remove`**，否则客户端永久留着陈旧值。
 *  6. 没进 `set` 又没进 `records` 的顶层键 = 沿用上一帧 ⇒ 省略的前提是**逐字节相同**。
 *
 * 基线为什么按「值/JSON 串」存而不是存上一帧的对象：`combatEvents`/`killEvents`/`events`/
 * `relics`/`floaters` 在 `snapshotShared()` 里是 world 的**活引用**（其余数组是新对象），
 * 留着上一帧的对象再按引用/字段比较，读到的会是**本帧**的已变异内容 ⇒ 恒判「没变」。
 *
 */
import type { DeltaPatch, RecordsPatch, UnitChange, GameSnapshot } from './types.ts';

type Rec = Record<string, unknown>;

// Most rows have the same ordered keys for many frames. Keep values in
// that order instead of building and scanning two dictionaries per row.
// Nested live objects are compared by JSON. Prefix literal strings so a
// string containing JSON can't compare equal to an object or array.
interface UnitCells {
  keys: string[];
  values: unknown[];
}
type Stream = 'effects' | 'projectiles' | 'zones';
type Tables = Partial<Record<Stream, Map<number, UnitCells>>>;

export interface DeltaState {
  /** 顶层键（不含 `units`）→ 该帧的 wire 值（同上：标量原值 / 对象 JSON 串） */
  top: Map<string, unknown>;
  /** 单位 id → 有序字段及其快照值 */
  units: Map<number, UnitCells>;
  /** 顺序即客户端事件顺序。按值保存，不能引用世界中滚动的数组。 */
  combat?: Map<number, string>;
  streams?: Tables;
}

/** 只比 `units` 之外的顶层键；`units` 走 `records` */
export type SharedBody = Omit<GameSnapshot, 'local'>;

/**
 * 客户端侧补丁应用 —— `z5(fullState, patch)` 的等价实现（bundle @3829049，逐字原文见
 * `tmp-deploy/R24-delta-protocol.md` §1）。**故意不与被测的那份共用**：
 * `test/state-delta.check.ts` 里另有一份逐字照抄的 `z5` 当参考实现，两者互为独立实现。
 *
 * 谁在用：`test/*-wire.check.ts`、`test/smoke.ts`、`test/observe.ts` 这些**真 WebSocket 探针**
 * 原来只认全量 `state` 帧（30 Hz 增量上线后它们会一直等不到帧而超时）——
 * 它们必须像真客户端一样自己维护 `fullState`，否则测的就不是真线上跑的那条路径了。
 */
export function applyDelta(fullState: unknown, patch: DeltaPatch): Record<string, unknown> {
  const base = fullState as Rec | null;
  const out: Rec = { ...(base ?? {}), ...(patch.set ?? {}) };
  for (const [key, rec] of Object.entries(patch.records ?? {})) {
    const byId = new Map<number, Rec>(((base?.[key] as Rec[] | undefined) ?? []).map((o) => [o.id as number, o]));
    for (const ch of rec.changes) {
      const merged: Rec = { ...byId.get(ch.id), ...(ch.set ?? {}) };
      for (const f of ch.remove ?? []) delete merged[f];
      byId.set(ch.id, merged);
    }
    out[key] = rec.ids.map((id) => byId.get(id));
  }
  return out;
}

/**
 * 一个连接的客户端视角：维护 `fullState` 与 `stateSequence`，语义与 bundle 的
 * `case "state"` / `case "stateDelta"` 一致（`e.base !== this.stateSequence` ⇒ 整帧丢弃 + 请求全量）。
 */
export class DeltaClient {
  view: Record<string, unknown> | null = null;
  stateSequence = 0;

  /**
   * 返回 `null` = 这一帧不可用（没有基线 / `base` 不匹配）⇒ 调用方应发 `stateResync`；
   * 否则返回补全后的完整 `game`（`state` 帧原样、`stateDelta` 帧合成）。
   */
  absorb(msg: any): Record<string, unknown> | null {
    if (msg.type === 'state') {
      this.view = msg.game as Record<string, unknown>;
      this.stateSequence = msg.seq as number;
      return this.view;
    }
    if (msg.type !== 'stateDelta') return null;
    if (this.view === null || msg.base !== this.stateSequence) return null;
    this.view = applyDelta(this.view, msg.patch ?? {});
    this.stateSequence = msg.seq as number;
    return this.view;
  }
}

const isObj = (v: unknown): boolean => v !== null && typeof v === 'object';

/** 首次构建（`prev === null`）：patch 里带齐全部内容，等价于一帧全量 */
export function buildPatch(prev: DeltaState | null, body: SharedBody, streamsEnabled = false): { patch: DeltaPatch; next: DeltaState } {
  const top = new Map<string, unknown>();
  const set: Rec = {};
  const records: Record<string, RecordsPatch> = {};
  const streams: Tables = {};
  let combat: Map<number, string> | undefined;
  for (const [k, v] of Object.entries(body)) {
    if (k === 'units') continue;
    // Moving missiles and timed areas typically change only x/y/life or
    // age. Reuse the unit field delta instead of replaying full definitions.
    if (streamsEnabled && (k === 'effects' || k === 'projectiles' || k === 'zones')) {
      const rows = body[k];
      const old = prev?.streams?.[k];
      const { cells, rec } = diffRows(old, rows);
      if (cells.size === rows.length && rec.ids.every(Number.isSafeInteger)) {
        streams[k] = cells;
        if (!old || !old.size && rows.length) set[k] = rows;
        else if (rec.changes.length || old.size !== rows.length ||
          [...old.keys()].some((id,i) => id !== rec.ids[i])) records[k] = rec;
        continue;
      }
    }
    // Ordered history rolls at 64 events. Only transmit new entries and
    // the new order. A changed payload for an existing ID, or duplicate
    // IDs, requires complete replacement to avoid keeping stale fields.
    if (streamsEnabled && k === 'combatEvents' && Array.isArray(v)) {
      const old = prev?.combat;
      const current = new Map<number, string>();
      const inserted: UnitChange[] = [];
      let replace = false;
      for (const event of body.combatEvents) {
        const id = event.id;
        if (!Number.isSafeInteger(id) || current.has(id)) break;
        const value = JSON.stringify(event);
        current.set(id, value);
        const prior = old?.get(id);
        if (prior === undefined) inserted.push({ id, set: event, remove: [] });
        else if (prior !== value) replace = true;
      }
      if (current.size === v.length) {
        combat = current;
        if (!old || replace) set[k] = v;
        else if (inserted.length || old.size !== current.size || [...old.keys()].some((id,i) => id !== body.combatEvents[i]!.id)) {
          if (inserted.length === current.size) set[k] = v;
          else records[k] = { ids: [...current.keys()], changes: inserted };
        }
        continue;
      }
    }
    if (isObj(v)) {
      const j = JSON.stringify(v);
      top.set(k, j);
      if (!prev || prev.top.get(k) !== j) set[k] = v;
    } else {
      top.set(k, v);
      if (!prev || prev.top.get(k) !== v) set[k] = v;
    }
  }

  const { cells: units, rec } = diffRows(prev?.units, body.units);
  records.units = rec;
  const patch: DeltaPatch = { records };
  if (Object.keys(set).length > 0) patch.set = set;
  return { patch, next: { top, units, combat, streams } };
}

function diffRows(previous: Map<number, UnitCells> | undefined, rows: readonly {id:number}[]) {
  const cells = new Map<number, UnitCells>();
  const changes: UnitChange[] = [];
  const ids: number[] = [];
  for (const u of rows) {
    const id = u.id;
    ids.push(id);
    const old = previous?.get(id);
    const row = u as unknown as Rec;
    const keys = Object.keys(row);
    const values: unknown[] = [];
    let changeset: Rec | undefined;
    let lookup: Map<string, number> | undefined;
    let count = 0;
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i]!;
      const v = row[k];
      if (v === undefined) continue;
      const value = isObj(v) ? JSON.stringify(v) : typeof v === 'string' ? 's' + v : v;
      let index: number | undefined = count;
      if (old && old.keys[count] !== k) {
        // A buff, target or other optional field changed the row shape.
        lookup ??= new Map(old.keys.map((key, pos) => [key, pos]));
        index = lookup.get(k);
      }
      if (!old || index === undefined || value !== old.values[index]) {
        (changeset ??= {})[k] = v;
      }
      keys[count++] = k;
      values.push(value);
    }
    keys.length = count;
    const remove = old && (lookup || count !== old.keys.length)
      ? old.keys.filter(k => !Object.hasOwn(row, k) || row[k] === undefined) : [];
    if (!old || changeset || remove.length) {
      cells.set(id, { keys, values });
      changes.push({ id, set: changeset ?? {}, remove });
    } else {
      cells.set(id, old);
    }
  }

  const rec: RecordsPatch = { ids, changes };
  return { cells, rec };
}

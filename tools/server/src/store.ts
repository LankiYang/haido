import { launchPool } from '../../../game/engine/roster.ts';
/**
 * 大厅、房间、连接的生命周期管理
 *
 * 全部字段形状依据实测（_recon2/reports/lobby.json、protocol.json）。
 * 最容易踩的点（实测清单）：
 *  1. welcome.id 必须稳定且等于 room.players[].id（0 也是合法 id）
 *  2. join.id 是裸房号（不带 "hangzhou:" 前缀）
 *  3. HTTP /api/rooms 不会被自动轮询，实时性必须靠 WS 的 lobby 推送
 *  4. room.players[].hero 必须是字符串，否则客户端视该玩家为无英雄
 *  5. chat/chatHistory/chatError 必须带 roomId，否则客户端静默丢弃
 *  6. room: null 是"已离开房间"的合法推送，不是错误
 */
import { newRoomId, newToken, sanitizeName, IdPool } from './ids.ts';
import { buildPatch, type DeltaState } from './delta.ts';
import { matchmaking,practice } from '../../../game/engine/economy.ts';
import { ChallengeSession } from '../../../game/engine/toy/session.ts';
import { Session, FRAME_MS, SNAPSHOTS_PER_SECOND } from '../../../game/engine/session.ts';
import { CUSTOM_ROOM_START_LEVEL, PING_SIGNAL_SECONDS } from '../../../game/engine/world.ts';
import { resolveSummoners } from '../../../game/engine/systems/summoners.ts';
import { heroIds, loadHeroes } from '../../../game/engine/heroes.ts';
import type {
  BotPolicy, ChatMessage, ClientMessage, PingKind, Player, Room, RoomId, RoomPhase, RoomSummary, ServerMessage, Team,
} from './types.ts';
import { MAX_BOTS, PING_KINDS } from './types.ts';

/**
 * 随机选人每人的重随机次数。
 *
 * ⚠ **存储与对外必须是同一个来源**：客户端按房间快照里的 `heroRerollsRemaining` 显示
 * 「剩余 N 次」，并把同一个 N 作为 `expectedRemaining` 发回来；服务端若只在对外的
 * `toRoom()` 里兜底、不写进玩家对象，`rerollHero()` 读到 `undefined` 就会静默拒绝
 *（R42 修的就是这个：客户端 pending 5 秒后提示「重随机结果未确认」）。
 */
export const HERO_REROLLS = 3;

export interface Peer {
  id: number;
  name: string;
  token: string;
  visitorId: string | null;
  roomId: RoomId | null;
  /**
   * ⚠ 只有明确的 `false` 才算「这一帧没发出去」（`Sender.send` 的返回值）。
   * 测试桩要么返回 `void`、要么返回 `Array.push` 的长度，都按「已发」处理。
   */
  send: (msg: ServerMessage) => boolean | void;
  close: (code?: number, reason?: string) => void;
  connected: boolean;
  /**
   * 该连接**确实收到过**的最后一帧的 `seq`；`null` = 下一帧必须发全量。
   * 只有 `state` / `stateDelta` 两种帧会更新它；被丢弃（`send` 返回 `false`）就置 `null`。
   * ⇒ `stateDelta` 的 `base` 永远等于客户端 `stateSequence`。
   */
  lastStateSeq: number | null;
}

interface RoomState {
  id: RoomId;
  name: string;
  customPool: boolean;
  custom: boolean;
  continuous: boolean;
  matchmaking: boolean;
  maxPlayers: number;
  fountainDefense: boolean;
  createdAt: number;
  phase: RoomPhase;
  round: number;
  hostPeerId: number;
  winner: number | null;
  heroSelection?: 'random';
  nextQuickBotTeam: Team;
  botsBlocked: boolean;
  players: Map<number, Player>;
  chat: ChatMessage[];
  world: Session | null;
  botIds: IdPool;
  seq: number;
  /** 上一帧的下发时刻（用于按固定间隔推 state） */
  lastPushAt: number;
  /** 本局结束时刻（ms），用于连续房自动开下一局 */
  endedAt: number | null;
}

/**
 * 房间级差量基线（`stateDelta` 的 `records.units`/`set` 要跟谁比）。
 *
 * ⚠ 用 `WeakMap` 而不是 `RoomState` 字段：房对象在**三处字面量**里就地构造
 * （`createRoom` / `matchmake` / `joinCustomPool`），加字段就得每一处都补 ——
 * 漏一处就是「基线 undefined」这种静默缺陷，而且是只有多人才走得出来的路径。
 */
interface RoomBase {
  /** 上一帧**实际推出去**的共享 body；`null` ⇒ 下一帧只能发全量 */
  base: DeltaState | null;
  /** `base` 对应的 seq；`-1` = 还没有任何基线 */
  seq: number;
  /** 上一帧带出去的房载荷 JSON，用于 delta 里「按需带 `room`」（相同则省略） */
  roomJson: string | null;
}
const roomBases = new WeakMap<RoomState, RoomBase>();

function baseOf(room: RoomState): RoomBase {
  let b = roomBases.get(room);
  if (!b) {
    b = { base: null, seq: -1, roomJson: null };
    roomBases.set(room, b);
  }
  return b;
}

const BOT_NAMES = [
  'Peanut', 'Faker', 'Chovy', 'Ruler', 'Keria', 'Zeus', 'Oner', 'Gumayusi',
  'Knight', 'Bin', 'Elk', 'Kanavi', 'Doinb', 'TheShy', 'Rookie', 'Uzi',
  'Bdd', 'Canyon', 'ShowMaker', 'Deft', 'Viper', 'Scout', '369', 'JackeyLove',
];

/** HX_DEBUG 下的兵线诊断节流（世界秒） */
let lastLaneLog = -1;

/** 速率计取样窗：最近这么多次推送 */
const RATE_WINDOW = 60;
/** 每这么多毫秒打一行（≈30 s） */
const RATE_LOG_MS = 30_000;
/** HX_DEBUG 速率计：上次打印时刻 + 那一刻的世界时间 */
const rateState = new WeakMap<RoomState, { at: number[]; loggedAt: number; worldTime: number; total: number }>();

/**
 * 速率计（**只加日志，不改行为**）：近 `RATE_WINDOW` 次推送的墙钟间隔均值 ⇒ 真实推送 Hz，
 * 以及「世界时间增速 / 墙钟增速」比。
 *
 * 为什么需要它：`GAP-INDEX:325` 记过一条「线上负载下 7.5 Hz」的补充实测，而那个测法**没有
 * 留下脚本**、无法复现；同时 `store.ts` 又是**全仓库唯一的 `.tick()` 调用点**、传的是固定步长
 * （没有任何 elapsed 累加器）⇒ 循环掉到 7.5 Hz 时世界每墙秒只推进 0.75 秒（**慢动作**，
 * 不是那条注释说的「仍与墙钟同步」）。这一行日志让「真实推送速率」以后可以现跑现量。
 */
function logPushRate(room: RoomState, now: number, worldTime: number): void {
  let r = rateState.get(room);
  if (!r) {
    r = { at: [], loggedAt: now, worldTime, total: 0 };
    rateState.set(room, r);
  }
  r.at.push(now);
  r.total += 1;
  if (r.at.length > RATE_WINDOW) r.at.splice(0, r.at.length - RATE_WINDOW);
  const elapsed = now - r.loggedAt;
  if (elapsed < RATE_LOG_MS) return;
  const gaps: number[] = [];
  for (let i = 1; i < r.at.length; i++) gaps.push(r.at[i]! - r.at[i - 1]!);
  const mean = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : NaN;
  const hz = mean > 0 ? 1000 / mean : NaN;
  const ratio = (worldTime - r.worldTime) / (elapsed / 1000);
  console.log(
    `[rate] 房${room.id} 推送 ${hz.toFixed(1)}Hz（近 ${gaps.length} 帧间隔均值 ${mean.toFixed(1)}ms）` +
      ` 世界时间增速/墙钟 = ${ratio.toFixed(2)}（本窗共推 ${r.total} 帧 / ${(elapsed / 1000).toFixed(1)}s）`,
  );
  r.loggedAt = now;
  r.worldTime = worldTime;
  r.total = 0;
}

export class Store {
  peers = new Map<number, Peer>();
  private tokens = new Map<string, number>();
  rooms = new Map<RoomId, RoomState>();
  private peerIds = new IdPool(1);
  private chatIds = new IdPool(1);
  readonly tickMs = FRAME_MS;
  readonly stepSec = FRAME_MS / 1000;
  private snapshotCredit = 0;


  // ───────────────────────────────────── 连接

  /**
   * 建立/恢复会话身份。
   * - 带旧 token 且该身份仍在 → 复用同一 peerId，`resumed=true`，并把旧连接按 4001 踢掉
   *   （实测语义：本会话已在另一页面连接，客户端收到 4001 不再重连）
   * - 否则分配新 peerId 与新 token
   */
  login(hello: ClientMessage & { type: 'hello' }, send: Peer['send'], close: Peer['close']): { peer: Peer; resumed: boolean } {
    let resumed = false;
    let peerId: number | undefined;
    let token = '';

    if (typeof hello.token === 'string' && hello.token) {
      const existing = this.tokens.get(hello.token);
      if (existing !== undefined) {
        peerId = existing;
        token = hello.token;
        resumed = true;
        const old = this.peers.get(existing);
        if (old?.connected) old.close(4001, 'Session already connected');
      }
    }
    if (peerId === undefined) {
      peerId = this.peerIds.alloc();
      token = newToken();
      this.tokens.set(token, peerId);
    }

    const name = sanitizeName(hello.name) || `玩家${peerId}`;
    const peer: Peer = {
      id: peerId,
      name,
      token,
      visitorId: typeof hello.visitorId === 'string' ? hello.visitorId : null,
      roomId: null,
      send,
      close,
      connected: true,
      // 新连接（含重连续同一 peerId）：客户端的 `fullState` 是 null、`stateSequence` 是 0
      // ⇒ 第一帧必须全量（bundle @3843300 的复位点）
      lastStateSeq: null,
    };

    // 断线重连：把旧会话的房间归属继承过来，否则用户回到大厅
    const old = this.peers.get(peerId);
    if (old?.roomId) peer.roomId = old.roomId;

    this.peers.set(peerId, peer);
    return { peer, resumed };
  }

  // Dedicated practice sockets have no account or reconnect token.
  // Retire their login records when a queue entry is cancelled.
  forgetQueued(peer:Peer):void {
    if(peer.roomId||this.peers.get(peer.id)!==peer)return;
    this.logout(peer);
    this.tokens.delete(peer.token);
    this.peers.delete(peer.id);
  }

  logout(peer: Peer, retainMatch = false): void {
    // 若该 peer 已被新连接顶替（4001），旧连接的 close 不应影响新会话
    if (this.peers.get(peer.id) !== peer) return;
    peer.connected = false;
    // 释放对已死连接的引用。这条 peer 记录**故意留在 this.peers 里**（下面 login 靠它把 roomId
    // 继承给重连的新会话）；但 `send`/`close` 是闭包，捕获着 ws 与其监听器 —— 留着就把
    // 每条断开的连接永久钉在 peers 表上（连带 ws 的收发缓冲）。主循环 tick 推帧时 peer.send
    // 也不能再走（否则是往一个死 socket 写）。
    // 替换成空实现是**等价**的：logout 只从 main.ts 的 ws close/error 回调调用，
    // 那两个回调都先把 `closed = true`，此时原 `send` 已早退、原 `close` 已早退。
    peer.send = () => { };
    peer.close = () => { };
    const room = peer.roomId ? this.rooms.get(peer.roomId) : undefined;
    if (room) {
      const player = room.players.get(peer.id);
      if (player) {
        player.connected = false;
        player.presence = { state: 'selecting' };
      }
      this.pushRoom(room);
      // The dedicated PvP host owns the deadline of a suspended match.
      // Without this, a simultaneous network loss deletes the last room
      // before the first returning player can reclaim their seat.
      if (!retainMatch) this.reapRoom(room);
    }
    this.broadcastLobby();
  }

  // ───────────────────────────────────── 消息入口

  handle(peer: Peer, msg: ClientMessage): void {
    switch (msg.type) {
      case 'ping':
        peer.send({ type: 'pong', at: msg.at });
        return;
      case 'stateAck':
        // 全量广播，无需 ack 处理
        return;
      case 'stateResync':
        this.pushStateNow(peer);
        return;
      case 'rename': {
        const name = sanitizeName(msg.name);
        if (!name) return;
        peer.name = name;
        const room = peer.roomId ? this.rooms.get(peer.roomId) : undefined;
        const p = room?.players.get(peer.id);
        if (p) p.name = name;
        peer.send({ type: 'name', name });
        if (room) this.pushRoom(room);
        return;
      }
      case 'match':
        this.matchmake(peer, msg.summoners);
        return;
      case 'create':
        this.createRoom(peer, msg);
        return;
      case 'join':
        this.joinRoom(peer, msg.id, msg.hero, msg.summoners);
        return;
      case 'entryMode':
        this.joinCustomPool(peer, msg.hero, msg.summoners, msg.mode);
        return;
      case 'leave':
        this.leaveRoom(peer);
        return;
      case 'team': {
        const room = this.roomOf(peer);
        const p = room?.players.get(peer.id);
        if (!room || !p) return;
        if (room.phase === 'playing' && room.custom === false) return;
        p.team = msg.team === 1 ? 1 : 0;
        this.pushRoom(room);
        return;
      }
      case 'ready': {
        const room = this.roomOf(peer);
        const p = room?.players.get(peer.id);
        if (!room || !p) return;
        if (typeof msg.hero === 'string' && msg.hero) p.hero = msg.hero;
        if (Array.isArray(msg.summoners) && msg.summoners.length === 2) {
          p.summoners = [String(msg.summoners[0]), String(msg.summoners[1])];
        }
        p.ready = true;
        this.pushRoom(room);
        return;
      }
      case 'start':
        this.startMatch(peer);
        return;
      case 'enter':
        this.enterBattle(peer, msg.hero, msg.summoners);
        return;
      case 'battleReady':
        return; // 资源就绪里程碑，无需应答
      case 'entryMetrics':
        return; // 遥测，忽略
      case 'addBot':
        this.addBot(peer, msg.team === 1 ? 1 : 0);
        return;
      case 'removeBot':
        this.removeBot(peer, msg.team === 1 ? 1 : 0);
        return;
      case 'quickAddBot': {
        const room = this.roomOf(peer);
        if (!room) return;
        this.addBot(peer, room.nextQuickBotTeam);
        return;
      }
      case 'rerollHero':
        this.rerollHero(peer, msg);
        return;
      case 'customLoadout': {
        const room = this.roomOf(peer);
        const target = room?.players.get(msg.targetId ?? peer.id);
        if (!room || !target) return;
        target.customLoadout = { items: msg.items ?? [], augments: msg.augments ?? [], stats: msg.stats ?? {}, summoners: msg.summoners };
        if (typeof msg.hero === 'string' && msg.hero) target.hero = msg.hero;
        this.pushRoom(room);
        return;
      }
      case 'chat':
        this.chat(peer, msg.channel, msg.text);
        return;
      // ── 战斗楼层：全部转给世界 ──
      case 'steer':
      case 'move':
      case 'stop':
      case 'attack':
      case 'attackMove':
      case 'cast':
        this.worldOf(peer)?.enqueue(peer.id, msg);
        return;
      // ── 小地图信号（ping）与成就徽章（mastery）：都走 `world.pushSignal()`，
      //    `id`/`time`/`_until` 由 world 分配（`id` 必须从 1 起严格递增，`id:0` 客户端永远不渲染）。
      case 'mapPing': {
        const w = this.worldOf(peer);
        const u = w?.heroOf(peer.id);
        if (w && u) {
          // ⚠ 客户端渲染循环读的是 **`s.type`**（`Oo[s.type]` → fx/sound/label），**不是** `ping`
          //   —— 字段名错了的话 `p` 为 undefined，`p.fx` 在 `n?.ready` 时直接抛 TypeError，
          //   也就是说这个 ping 从来就没渲染成功过（A4）。
          // `type` 必须是 `Oo` 的键之一（= `PING_KINDS`，两边逐个相同、都是 13 个）：
          // 服务端必须自己挡，否则一条脏 ping 会让**所有**客户端的渲染循环抛异常。
          if (PING_KINDS.includes(msg.ping as PingKind)) {
            w.pushSignal({
              kind: 'ping',
              sourceId: u.id,
              x: msg.x,
              y: msg.y,
              duration: PING_SIGNAL_SECONDS,
              // `Z_` 里 ping 按 `t.team === player.team` 过滤 → 必须是**发送者所在队伍**
              team: u.team,
              // 小地图分支的静音判定 `this.isMuted(n.peerId)`
              peerId: peer.id,
              // 文字行 `` `${s.name}：${p.label}` `` → 发送者玩家名
              name: peer.name,
              type: msg.ping,
              targetId: msg.targetId,
            });
          }
        }
        return;
      }
      // ── 成就徽章（Ctrl + 6）：`{type:'mastery'}`，无 payload、无回执 ──
      case 'mastery': {
        const w = this.worldOf(peer);
        w?.mastery(peer.id);
        return;
      }
      // ── 主动物品：`{type:'useItem', index, x, y, targetId}`（index 是装备栏下标）──
      // 协议里**没有** useItem 的应答（与 undo 同类）→ 被拒绝只能静默，
      // 「拒绝」与「成功但没有冷却可写」在客户端表现完全相同（README 记了）。
      case 'useItem': {
        const w = this.worldOf(peer);
        w?.useItem(peer.id, msg.index, msg.x, msg.y, msg.targetId);
        return;
      }
      // ── 强化牌：`{type:'augment', id, binding}`。⚠ 字段名是 `id`；`binding` 可以缺
      //    （`JSON.stringify` 把 undefined 整个丢掉）。客户端靠 `augmentOffers` 变化更新卡片。
      //    被拒时**必须回话**：文案就是客户端的 `Wu(player,id) + " 请刷新此卡。"`
      //    （客户端自己也会弹同样的横幅 —— `choose()` 里 `banner(t+" 请刷新此卡。")`）。
      case 'augment': {
        const w = this.worldOf(peer);
        if (!w) return;
        const err = w.augmentChoiceError(peer.id, msg.id, msg.binding);
        if (err) {
          peer.send({ type: 'error', message: err });
          return;
        }
        w.chooseAugment(peer.id, msg.id, msg.binding);
        return;
      }
      // ── 重随：`{type:'augmentReroll', index}`，index 是 offers 的**数组下标** ──
      case 'augmentReroll': {
        const w = this.worldOf(peer);
        w?.rerollAugment(peer.id, msg.index);
        return;
      }
      // ── 进化（Kaisa）：`{type:'evolve', index}`，index ↔ `"qwe"[index]`。
      //    客户端**没有**越界校验，服务端必须自己挡；且门槛无证据 → world 恒拒。
      case 'evolve': {
        const w = this.worldOf(peer);
        w?.evolve(peer.id, msg.index);
        return;
      }
      // ── 炮台：`cannonEnter` → 进瞄准；`cannonLaunch` → 发射；`cannonCancel` → 取消 ──
      case 'cannonEnter': {
        const w = this.worldOf(peer);
        w?.cannonEnter(peer.id, msg.team);
        return;
      }
      case 'cannonCancel': {
        const w = this.worldOf(peer);
        w?.cannonCancel(peer.id);
        return;
      }
      case 'cannonLaunch': {
        const w = this.worldOf(peer);
        // 非法落点（超出射程）**必须回话**：客户端 `cannonState` 非空时会拿 `message` 弹横幅
        // （`M.type==="error" && M.game().player.cannonState && banner(M.message)`），静默丢弃等于没反馈。
        const err = w?.cannonLaunch(peer.id, msg.x, msg.y);
        if (err) peer.send({ type: 'error', message: err });
        return;
      }
      // ── 商店：客户端发 `{type:'buy', id}` / `{type:'sell', index}` / `{type:'undo'}` ──
      // 结算全在 world（`quoteItem` 是客户端 `N1` 的移植）。buy/sell 客户端靠下一帧的
      // items/gold 变化判定成败（`syncPurchase` / `syncSale`，超时 5 秒），这里不回包；
      // undo 连返回值都不看（一按就弹「已撤销上一次交易」），所以门禁必须由 world 自己把。
      case 'buy': {
        const w = this.worldOf(peer);
        w?.buy(peer.id, msg.id);
        return;
      }
      case 'sell': {
        const w = this.worldOf(peer);
        w?.sell(peer.id, msg.index);
        return;
      }
      case 'undo': {
        const w = this.worldOf(peer);
        w?.undo(peer.id);
        return;
      }
      // ── 加点：客户端发 `{type:'upgrade', index:0..3}`（锚点 `Pn.upgrade`）。
      // 门禁（rankCap + skillPoints>0）全在 world 里把关，也没有回执 —— 客户端靠下一帧
      // `skillPoints` / `spellRanks` 的变化判定成败，这里不回包。
      case 'upgrade': {
        const w = this.worldOf(peer);
        w?.upgrade(peer.id, msg.index);
        return;
      }
      default:
        // 尚未实现的意图：静默忽略，不报错。
        // R4a 已接住 mastery/useItem/augment/augmentReroll/evolve/cannonEnter/cannonCancel/cannonLaunch
        // 八个；剩下的上行帧（hello/customMode 等握手类）本就不走这个 switch。
        return;
    }
  }

  // ───────────────────────────────────── 房间操作

  private roomOf(peer: Peer): RoomState | undefined {
    return peer.roomId ? this.rooms.get(peer.roomId) : undefined;
  }

  private worldOf(peer: Peer): Session | undefined {
    return this.roomOf(peer)?.world ?? undefined;
  }

  /**
   * 让某个连接**下一帧退回全量 `state`**（`lastStateSeq = null`）。
   * 必须置 `null` 的时机（`tmp-deploy/R24-计划.md` §1.5）：新连接、`enter`/换英雄/换房、
   * `restartRound`、局末 winner 帧之后，以及**任何一次没发出去的帧**。
   * 机器人的 peerId 在 `peers` 里没有条目 ⇒ 静默跳过。
   */
  private resetStateBase(peerId: number): void {
    const peer = this.peers.get(peerId);
    if (peer) peer.lastStateSeq = null;
  }

  /** 本局结束/重开：所有连接与房基线全部复位（世界是新的） */
  private resetRoomState(room: RoomState): void {
    for (const p of room.players.values()) this.resetStateBase(p.id);
    roomBases.set(room, { base: null, seq: -1, roomJson: null });
  }

  scatter(peer: Peer): void {
    const room = this.roomOf(peer);
    if (!room) return;
    room.world?.removePlayer(peer.id);
    room.players.delete(peer.id);
    peer.roomId = null;
    // 换房必须清基线：`base` 是**按房间**的 seq 定的，而两个房各自从 0 起递增
    // ⇒ 换房后 `lastStateSeq` 有可能恰好等于新房 `seq - 1`（撞号），差分就会基于
    // 一个客户端从没收过的帧算出来。
    peer.lastStateSeq = null;
    peer.send({ type: 'room', room: null }); // 合法推送，表示"已离开"
    this.pushRoom(room);
    this.reapRoom(room);
    this.broadcastLobby();
  }

  private leaveRoom(peer: Peer): void {
    this.scatter(peer);
  }

  private createRoom(peer: Peer, msg: { name?: string; maxPlayers?: number; fountainDefense?: boolean; hero?: string; summoners?: [string, string] }, silent=false): void {
    if (peer.roomId) this.scatter(peer);
    const id = newRoomId(new Set(this.rooms.keys()));
    const room: RoomState = {
      id,
      name: sanitizeName(msg.name ?? '') || '',
      customPool: false,
      custom: true,
      continuous: false,
      matchmaking: false,
      maxPlayers: clampMaxPlayers(msg.maxPlayers),
      fountainDefense: msg.fountainDefense !== false,
      createdAt: Date.now(),
      phase: 'waiting',
      round: 0,
      hostPeerId: peer.id,
      winner: null,
      nextQuickBotTeam: 0,
      botsBlocked: false,
      players: new Map(),
      chat: [],
      world: null,
      botIds: new IdPool(1),
      seq: 0,
      lastPushAt: 0,
      endedAt: null,
    };
    this.rooms.set(id, room);
    peer.roomId = id;
    room.players.set(peer.id, this.makePlayer(peer, msg.hero, msg.summoners, undefined, room));
    if (silent) return;
    this.pushRoom(room);
    this.broadcastLobby();
  }

  /** 自定义池同样是常驻房。快速匹配只进入匹配池。 */
  // Local Toy worker only. Never exposed as a network client message.
  startChallenge(peer: Peer, hero: string, summoners: [string, string], bots: readonly string[]): void {
    if (peer.roomId || this.rooms.size || (bots.length !== 5 && bots.length !== 9) ||
        ![hero, ...bots].every(id => launchPool.includes(id))) throw new Error('Invalid challenge lineup');
    this.matchmake(peer, summoners, {hero, bots});
  }

  // Dedicated 5v5 queue only. The generic WS router never accepts this call.
  startFive(seats:readonly {peer:Peer,hero:string,team?:Team}[],fill=false): Session {
    const teams=seats.map((s,i)=>fill&&s.team!==undefined?s.team:i%2)
    const blue=teams.filter(t=>t===0).length
    const red=teams.filter(t=>t===1).length
    if (this.rooms.size || seats.length<(fill?2:10) || blue+red!==seats.length || blue>5 || red>5 ||
        new Set(seats.map(s=>s.peer.id)).size!==seats.length ||
        seats.some(({peer,hero})=>this.peers.get(peer.id)!==peer || !peer.connected || peer.roomId || !launchPool.includes(hero)))
      throw Error('Invalid 5v5 seats');
    const first=seats[0]!.peer;
    this.createRoom(first,{maxPlayers:10,hero:seats[0]!.hero},true);
    const room=this.roomOf(first)!;
    Object.assign(room,{custom:false,matchmaking:true,maxPlayers:10,phase:'playing',round:1,hostPeerId:0,botsBlocked:true});
    const world=this.startWorld(room,ChallengeSession);
    for(const [index,{peer,hero}] of seats.entries()){
      peer.roomId=room.id;
      const player=this.makePlayer(peer,hero,['flash','heal']);
      player.team=teams[index]===0?0:1;
      player.inGame=player.ready=true;
      player.presence={state:'playing'};
      room.players.set(peer.id,player);
      this.attachPlayerToWorld(room,peer.id);
    }
    if(fill){
      const pool=launchPool.filter(id=>!seats.some(s=>s.hero===id)&&id!=='Yuumi')
      const missing=[5-blue,5-red] as const
      let count=0
      for(let i=0;i<5;i++)for(const team of [0,1] as const){
        if(i>=missing[team])continue
        const id=this.allocBotId(room)
        const hero=pool.splice(Math.floor(Math.random()*pool.length),1)[0]!
        const bot=this.makePlayer({...first,id,name:'陪练'+(++count)},hero,['flash','heal'])
        bot.team=team
        bot.inGame=bot.bot=bot.ready=true
        bot.presence={state:'playing'}
        room.players.set(id,bot)
        this.attachPlayerToWorld(room,id,true)
      }
    }
    this.pushRoom(room);
    for(const {peer} of seats)this.pushStateNow(peer);
    return world;
  }

  private matchmake(peer: Peer, summoners?: [string, string], solo?: {hero: string, bots: readonly string[]}): void {
    if (peer.roomId) this.scatter(peer);
    let room = [...this.rooms.values()].find(
      (r) => r.matchmaking && r.phase === 'playing' && r.players.size < r.maxPlayers,
    );
    if (!room) {
      const id = newRoomId(new Set(this.rooms.keys()));
      room = {
        id,
        name: '',
        customPool: false,
        custom: false,
        continuous: !solo,
        matchmaking: true,
        maxPlayers: solo ? solo.bots.length + 1 : 50,
        fountainDefense: true,
        createdAt: Date.now(),
        phase: 'playing',
        round: 1,
        hostPeerId: 0, // 0 = 服务端托管，无房主控制
        winner: null,
        heroSelection: 'random',
        nextQuickBotTeam: 0,
        botsBlocked: false,
        players: new Map(),
        chat: [],
        world: null,
        botIds: new IdPool(1),
        seq: 0,
        lastPushAt: 0,
      endedAt: null,
      };
      this.rooms.set(id, room);
      this.startWorld(room, solo ? ChallengeSession : Session);
    }
    peer.roomId = room.id;
    const human = this.makePlayer(peer, solo?.hero, summoners, "random", room);
    room.players.set(peer.id, human);
    if (solo) {
      human.inGame = human.ready = true;
      human.presence = {state:'playing'};
      human.team = 0;
      for (const [index, hero] of solo.bots.entries()) {
        const id = this.allocBotId(room);
        const bot = this.makePlayer({...peer, id, name: ['逐浪','星港','北岸','霜叶','潮汐','远帆','暮雪','南风','明月'][index]!}, hero, ['flash','heal']);
        bot.bot = bot.ready = bot.inGame = true;
        bot.team = index < room.maxPlayers / 2 - 1 ? 0 : 1;
        bot.presence = {state:'playing'};
        room.players.set(id, bot);
        this.attachPlayerToWorld(room, id, true);
      }
    }
    // 该房总是有对局：进来即视为已入场
    this.attachPlayerToWorld(room, peer.id);
    this.pushRoom(room);
    this.broadcastLobby();
  }

  private joinCustomPool(peer: Peer, hero: string | undefined, summoners: [string, string] | undefined, mode: string): void {
    let room = [...this.rooms.values()].find(r => r.customPool && r.phase === 'playing' && (r.players.has(peer.id) || r.players.size < r.maxPlayers));
    if (!room) {
      const id = newRoomId(new Set(this.rooms.keys()));
      room = {
        id,
        name: '自定义对局',
        customPool: true,
        custom: false,
        continuous: true,
        matchmaking: false,
        maxPlayers: 50,
        fountainDefense: true,
        createdAt: Date.now(),
        phase: 'playing',
        round: 1,
        hostPeerId: 0,
        winner: null,
        nextQuickBotTeam: 0,
        botsBlocked: false,
        players: new Map(),
        chat: [],
        world: null,
        botIds: new IdPool(1),
        seq: 0,
        lastPushAt: 0,
      endedAt: null,
      };
      this.rooms.set(id, room);
      this.ensureWorld(room);
    }
    if (peer.roomId && peer.roomId !== room.id) this.scatter(peer);
    peer.roomId = room.id;
    room.players.set(peer.id, this.makePlayer(peer, hero, summoners, mode === "random" ? "random" : "custom", room));
    this.attachPlayerToWorld(room, peer.id);
    this.pushRoom(room);
    this.broadcastLobby();
  }

  private joinRoom(peer: Peer, idRaw: string, hero?: string, summoners?: [string, string]): void {
    const id = String(idRaw ?? '').trim().toUpperCase();
    if (!/^[0-9A-Z]{4,8}$/.test(id)) {
      peer.send({ type: 'error', message: '请输入正确的房间号' });
      return;
    }
    const room = this.rooms.get(id);
    if (!room) {
      peer.send({ type: 'error', message: '房间不存在或已解散' });
      return;
    }
    if (room.phase === 'ended') {
      peer.send({ type: 'error', message: '该房间本局已结束' });
      return;
    }
    if (room.players.size >= room.maxPlayers) {
      peer.send({ type: 'error', message: '房间已满' });
      return;
    }
    if (peer.roomId && peer.roomId !== id) this.scatter(peer);
    peer.roomId = id;
    if (!room.players.has(peer.id)) room.players.set(peer.id, this.makePlayer(peer, hero, summoners, undefined, room));
    if (room.phase === 'playing') this.attachPlayerToWorld(room, peer.id);
    this.pushRoom(room);
    if (room.chat.length) peer.send({ type: 'chatHistory', roomId: room.id, messages: room.chat.slice(-50) });
    this.broadcastLobby();
  }

  private startMatch(peer: Peer): void {
    const room = this.roomOf(peer);
    if (!room) return;
    if (room.phase === 'playing') {
      this.enterBattle(peer, '', room.players.get(peer.id)?.summoners ?? ['flash', 'heal']);
      return;
    }
    if (!room.custom && !room.matchmaking) return;
    room.phase = 'playing';
    room.round += 1;
    room.winner = null;
    this.ensureWorld(room);
    for (const p of room.players.values()) {
      p.inGame = true;
      p.ready = true;
      p.presence = { state: 'playing' };
      this.attachPlayerToWorld(room, p.id);
    }
    this.pushRoom(room);
    this.broadcastLobby();
  }

  private enterBattle(peer: Peer, hero: string, summoners: [string, string]): void {
    const room = this.roomOf(peer);
    const p = room?.players.get(peer.id);
    if (!room || !p) return;
    if (typeof hero === 'string' && hero) p.hero = hero;
    const selected = resolveSummoners(summoners ?? p.customLoadout?.summoners ?? p.summoners);
    p.summoners = [selected[0]!, selected[1]!];
    if (p.customLoadout) p.customLoadout.summoners = [...selected];
    p.inGame = true;
    p.presence = { state: 'playing' };
    this.attachPlayerToWorld(room, peer.id);
    this.pushRoom(room);
  }

  /**
   * 人机 id 的来源：**恒取负**（-1, -2, -3 …）。
   *
   * 源站实测（`_recon2` 的 92 个抓包产物）：人机的 `players[].id` 与 wire 上的
   * `netPeerId` **全部是负数** —— `-1, -2, -41, -52…-58`（`-1` 与 `-2` 连号 ⇒ 逐次递减），
   * 而真人恒为正（`1, 80, 83, 84, 85, 87, 88, 89, 93, 95`）。「人机恒负、真人恒正」
   * 是源站的可观测不变式。
   *
   * 这里必须配合 `peerIds`（从 1 起递增）往下走：房间池若从 -1 起**向上**分配，
   * 序列就是 -1, 0, 1, 2 …，第 3 个人机就拿到 1 —— 与第一个真人同号，
   * `room.players.set(id, botPlayer)` 会把那位真人整条记录覆盖掉，
   * `attachPlayerToWorld(…, true)` 再把他在世界里的英雄降级成机器人驱动。
   */
  private allocBotId(room: RoomState): number {
    return -room.botIds.alloc();
  }

  private addBot(peer: Peer, team: Team): void {
    const room = this.roomOf(peer);
    if (!room) return;
    const botCount = [...room.players.values()].filter((p) => p.bot).length;
    if (botCount >= MAX_BOTS) {
      peer.send({ type: 'error', message: '房间已达到人机限制' });
      return;
    }
    if (room.players.size >= room.maxPlayers) {
      peer.send({ type: 'error', message: '阵营已满' });
      return;
    }
    const id = this.allocBotId(room);
    const pool = launchPool;
    const hero = pool.length ? pool[Math.floor(Math.random() * pool.length)]! : 'Galio';
    const player = this.makePlayer(
      { ...peer, id, name: BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)]! },
      hero,
      ['flash', 'heal'],
    );
    player.bot = true;
    player.team = team;
    player.ready = true;
    player.presence = { state: room.phase === 'playing' ? 'playing' : 'selecting' };
    // 先入表再挂世界：attachPlayerToWorld 会从 room.players 取人
    room.players.set(id, player);
    if (room.phase === 'playing') {
      player.inGame = true;
      this.attachPlayerToWorld(room, id, true);
    }
    // quickAddBot 的落队轮换，与实测 nextQuickBotTeam 语义一致
    room.nextQuickBotTeam = team === 0 ? 1 : 0;
    this.pushRoom(room);
    this.broadcastLobby();
  }

  private removeBot(peer: Peer, team: Team): void {
    const room = this.roomOf(peer);
    if (!room) return;
    const bots = [...room.players.values()].filter((p) => p.bot && p.team === team);
    const victim = bots[bots.length - 1];
    if (!victim) return;
    room.players.delete(victim.id);
    room.world?.removePlayer(victim.id);
    this.pushRoom(room);
    this.broadcastLobby();
  }

  private rerollHero(peer: Peer, msg: { expectedRemaining?: number }): void {
    const room = this.roomOf(peer);
    const p = room?.players.get(peer.id);
    if (!room || !p || room.heroSelection !== 'random') return;
    // 已入场后客户端自己会禁用按钮；服务端同样挡掉，否则房间里的 hero 会变而世界单位不变。
    if (p.inGame) return;
    // 旧玩家对象可能没有这个字段（修复前建的人），按同一个默认值补齐。
    if (p.heroRerollsRemaining === undefined) p.heroRerollsRemaining = HERO_REROLLS;
    const remaining = p.heroRerollsRemaining;
    if (remaining <= 0) return;
    if (typeof msg.expectedRemaining === 'number' && msg.expectedRemaining !== remaining) return;
    const pool = launchPool.filter((h) => h !== p.hero);
    if (pool.length) p.hero = pool[Math.floor(Math.random() * pool.length)]!;
    p.heroRerollsRemaining = remaining - 1;
    this.pushRoom(room); // 字段变化本身即"确认"（客户端 5s 超时）
  }

  private chat(peer: Peer, channel: 'team' | 'all', text: string): void {
    const room = this.roomOf(peer);
    const p = room?.players.get(peer.id);
    if (!room || !p) return;
    const clean = sanitizeName(text ?? '').slice(0, 200);
    if (!clean) return;
    const msg: ChatMessage = {
      id: this.chatIds.alloc(),
      roomId: room.id, // 必须带，否则客户端丢弃
      peerId: peer.id,
      name: peer.name,
      team: p.team,
      channel,
      text: clean,
      time: Date.now() / 1000,
    };
    room.chat.push(msg);
    if (room.chat.length > 200) room.chat.splice(0, room.chat.length - 200);
    for (const member of room.players.values()) {
      if (channel === 'team' && member.team !== p.team) continue;
      const mp = this.peers.get(member.id);
      if (mp?.connected) mp.send({ type: 'chat', roomId: room.id, message: msg });
    }
  }

  // ───────────────────────────────────── 世界挂接

  private startWorld(room: RoomState, World: typeof Session = Session): Session {
    const rules = room.matchmaking ? matchmaking : practice;
    room.world = new World(room.id, undefined, room.continuous, Math.floor(Math.random() * 2**32), rules);
    room.seq = 0;
    return room.world;
  }

  private ensureWorld(room: RoomState): Session {
    return room.world ?? this.startWorld(room);
  }

  private entryLevelOf(room: RoomState): number | undefined {
    return room.matchmaking ? undefined : CUSTOM_ROOM_START_LEVEL;
  }

  private attachPlayerToWorld(room: RoomState, peerId: number, bot = false): void {
    const p = room.players.get(peerId);
    if (!p) return;
    // 换英雄/进场都会改这一位玩家在 world 里的单位，而共享 body 的基线是按「上一帧推出去的
    // 那一份」存的 ⇒ 让他下一帧退回全量（新 id 必须带齐全部字段这条不变量也没了把握）。
    this.resetStateBase(peerId);
    const world = this.ensureWorld(room);
    if (world.players.has(peerId)) {
      // 换英雄：先移除旧单位再重建，避免残留
      const existing = world.players.get(peerId)!;
      if (existing.hero !== p.hero) world.removePlayer(peerId);
      else {
        // 选人池会预先创建单位。确认入场时同步最终选择，保留原单位、装备和冷却。
        const unit = world.heroOf(peerId);
        const keys = resolveSummoners(p.customLoadout?.summoners ?? p.summoners);
        if (unit && keys.some((key, i) => key !== unit.summoners?.[i])) {
          const old = unit.summoners ?? [];
          const cds = unit.skills!.slice(4, 6);
          const swapped = keys[0] === old[1] && keys[1] === old[0];
          unit.skills!.splice(4, 2, ...(swapped ? cds.reverse() : cds));
          if (!keys.includes('mark')) delete unit.snowballMark;
          unit.summoners = keys;
          existing.summoners = [...keys];
        }
        return;
      }
    }
    const slot: Parameters<Session['addPlayer']>[0] = {
      peerId,
      summoners: p.customLoadout?.summoners ?? p.summoners,
      name: p.name,
      hero: p.hero || heroIds()[0] || 'Galio',
      team: p.team,
      bot,
    };
    // 自定义房入场等级 = 18（原站实测，见 world.ts 的 CUSTOM_ROOM_START_LEVEL 注释）。
    // 非自定义路径没有证据，仍走 `HERO_START_LEVEL`（3）。
    world.addPlayer(slot, this.entryLevelOf(room));
    // 机器人：立刻让它在世界里活动
    const u = world.heroOf(peerId);
    if (u) u.player = !bot;
  }

  private reapRoom(room: RoomState): void {
    const humans = [...room.players.values()].filter((p) => !p.bot && this.peers.get(p.id)?.connected);
    if (humans.length > 0) return;
    // 连续房/自定义池是常驻的，不回收
    if (room.continuous || room.customPool) {
      for (const p of [...room.players.values()]) {
        if (p.bot) continue;
        // 玩家记录删了，世界里的英雄单位也必须一起删 —— 否则每次断线都会在泉水
        // 留下一个不动的幽灵英雄，units 只增不减（目标搜索是 O(n)）。
        room.world?.removePlayer(p.id);
        room.players.delete(p.id);
      }
      this.pushRoom(room);
      return;
    }
    this.rooms.delete(room.id);
  }

  // ───────────────────────────────────── 广播

  private makePlayer(peer: Peer, hero?: string, summoners?: [string, string], entryMode?: 'random' | 'custom', room?: RoomState): Player {
    const pool = launchPool;
    const assigned = typeof hero === 'string' && hero
      ? hero
      : pool.length ? pool[Math.floor(Math.random() * pool.length)]! : 'Galio';
    const player: Player = {
      bot: false,
      id: peer.id,
      name: peer.name,
      team: room ? this.balanceTeam(room, 0) : 0,
      hero: assigned,
      ready: false,
      inGame: false,
      connected: peer.connected,
      kills: 0,
      deaths: 0,
      assists: 0,
      presence: { state: 'selecting' },
      summoners: summoners && summoners.length === 2 ? [String(summoners[0]), String(summoners[1])] : ['flash', 'heal'],
    };
    if (entryMode) player.entryMode = entryMode;
    // 随机选人房从建立玩家对象那一刻就带上次数：对外快照与存储必须同源，见 HERO_REROLLS。
    if (room?.heroSelection === 'random') player.heroRerollsRemaining = HERO_REROLLS;
    return player;
  }

  /** 队友尽量分到人少的一边 */
  balanceTeam(room: RoomState, team: Team): Team {
    const c0 = [...room.players.values()].filter((p) => p.team === 0).length;
    const c1 = [...room.players.values()].filter((p) => p.team === 1).length;
    if (team === 0 && c0 - c1 >= 1) return 1;
    if (team === 1 && c1 - c0 >= 1) return 0;
    return team;
  }

  toSummary(room: RoomState): RoomSummary {
    const players = [...room.players.values()];
    const bots = players.filter((p) => p.bot);
    const removableByTeam: [number, number] = [
      bots.filter((p) => p.team === 0).length,
      bots.filter((p) => p.team === 1).length,
    ];
    const connectedCount = players.filter((p) => p.bot || this.peers.get(p.id)?.connected).length;
    const summary: RoomSummary = {
      id: room.id,
      name: room.name,
      customPool: room.customPool,
      hostId: room.hostPeerId,
      count: players.length,
      botCount: bots.length,
      removableBotCount: bots.length,
      nextQuickBotTeam: room.nextQuickBotTeam,
      removableBotCounts: removableByTeam,
      roomBotsBlocked: room.botsBlocked,
      connectedCount,
      phase: room.phase,
      maxPlayers: room.maxPlayers,
      createdAt: room.createdAt,
      fountainDefense: room.fountainDefense,
      continuous: room.continuous,
      matchmaking: room.matchmaking,
      round: room.round,
    };
    if (room.heroSelection === 'random') summary.heroSelection = 'random';
    if (room.custom || room.customPool) summary.custom = true;
    return summary;
  }

  toRoom(room: RoomState): Room {
    const players = [...room.players.values()].map((p) => {
      const out: Player = { ...p };
      if (room.heroSelection === 'random') {
        out.heroRerollsRemaining = out.heroRerollsRemaining ?? HERO_REROLLS;
      }
      return out;
    });
    return { ...this.toSummary(room), players, winner: room.winner };
  }

  botPolicy(): BotPolicy {
    return { allowed: true, humans: this.peers.size, bots: MAX_BOTS, maxPerRoom: MAX_BOTS };
  }

  roomsForList(): RoomSummary[] {
    return [...this.rooms.values()]
      .filter((r) => !r.customPool)
      .map((r) => this.toSummary(r))
      .sort((a, b) => (b.connectedCount - a.connectedCount) || (a.createdAt - b.createdAt));
  }

  broadcastLobby(): void {
    for (const peer of this.peers.values()) {
      if (peer.connected && !peer.roomId) this.sendLobby(peer);
    }
  }

  sendLobby(peer: Peer): void {
    peer.send({ type: 'lobby', rooms: this.roomsForList(), botPolicy: this.botPolicy() });
  }

  pushRoom(room: RoomState): void {
    const payload = this.toRoom(room);
    for (const p of room.players.values()) {
      const peer = this.peers.get(p.id);
      if (peer?.connected) peer.send({ type: 'room', room: payload });
    }
  }

  /**
   * 给单个连接补一帧全量 `state`（`stateResync` 的应答）。
   *
   * ⚠ **不许再 `room.seq += 1`**（2026-10 前的写法）：递增会让**其它连接**的 `lastStateSeq`
   * 与它们实际收到的帧错位 ⇒ 它们下发的 `base` 指向一个自己从没收过的 seq
   * ⇒ 全体 `base` 不匹配 ⇒ 全体 `stateResync`，把一次单人重同步放大成全房抖动。
   * 用不递增的 `room.seq` 广播，`stateSequence` 仍等于 `room.seq`，下一帧的 `base` 天然正确。
   */
  pushStateNow(peer: Peer): void {
    const room = this.roomOf(peer);
    if (!room?.world || room.phase !== 'playing') return;
    const p = room.players.get(peer.id);
    if (!p?.inGame) return;
    const sent = peer.send({
      type: 'state',
      room: this.toRoom(room),
      seq: room.seq,
      game: { ...room.world.snapshotShared(), local: room.world.localFor(peer.id) },
    });
    // 这一帧的共享 body 就是当前基线内容（同一个 seq、世界没推进）⇒ 房间基线不动
    peer.lastStateSeq = sent === false ? null : room.seq;
  }

  // ───────────────────────────────────── 主循环

  /** 房间里有在线真人吗（机器人不算）。连接断开即视为不在线 ⇒ 世界暂停。 */
  private roomHasHuman(room: RoomState): boolean {
    for (const p of room.players.values()) {
      if (p.bot) continue;
      if (this.peers.get(p.id)?.connected) return true;
    }
    return false;
  }

  // 模拟与广播独立计时，补帧时只广播最新状态。最多追赶 200ms，避免长时间暂停后挤占服务。
  advance(now = performance.now()): void {
    if (!Number.isFinite(now)) return;
    if (this.lastAdvanceAt === null) { this.lastAdvanceAt = now; return; }
    const dt = Math.max(0, now - this.lastAdvanceAt);
    this.lastAdvanceAt = now;
    this.stepAccumMs += Math.min(200, dt);
    while (this.stepAccumMs >= FRAME_MS) {
      this.stepAccumMs -= FRAME_MS;
      this.snapshotCredit += FRAME_MS * SNAPSHOTS_PER_SECOND;
      const publish = this.stepAccumMs < FRAME_MS && this.snapshotCredit >= 1000;
      if (publish) this.snapshotCredit %= 1000;
      this.step(publish);
    }
  }

  /** 主循环累加器：已累积但还没跑完的墙钟毫秒 */
  private stepAccumMs = 0;
  /** 上一帧的墙钟时刻（首次调用只记时间，不补步） */
  private lastAdvanceAt: number | null = null;

  /** 推进**一步**固定步长并广播（测试直接调它；线上由 `advance()` 按墙钟补步） */
  step(publish = true): void {
    const now = Date.now();
    for (const room of this.rooms.values()) {
      // ★ 没有真人在线的房间**一帧都不推进**。
      //   线上实测（R25）：matchmaking 连续房在 0 人时仍一直模拟，小兵双方僵持不死、
      //   逐波累积（空房 1 小时世界时间就攒到 290 个），而目标搜索是 O(n²) ⇒ 单帧从
      //   4 ms 涨到数百 ms ⇒ 事件循环被吃满（CPU 94%、HTTP 1.4 s），所有真人房间一起
      //   被拖到 8.4% 实时速度（世界每 370 ms 才走 1/30 秒）。
      //   世界状态原样保留：真人重连回来直接接着跑。机器人不算「在线的人」。
      if (!this.roomHasHuman(room)) continue;
      // 连续房：一局结束后自动开下一局（`round` 递增会让客户端重新进场，实测语义）
      if (room.phase === 'ended' && room.continuous) {
        if (room.endedAt === null) room.endedAt = now;
        else if (now - room.endedAt > 10_000) this.restartRound(room);
        continue;
      }
      if (room.phase !== 'playing' || !room.world) continue;
      room.world.advanceFrame();
      if (room.world.winner !== null && room.phase === 'playing') {
        room.phase = 'ended';
        room.winner = room.world.winner;
        room.endedAt = null;
        // 客户端的结果框只认 state.game.winner（不读 room.winner），而进入 ended 后
        // 这个分支每 tick 都会 continue，不再推 state，所以带 winner 的这一帧必须在这里发，
        // 否则客户端 q.winner 恒为 null，结算界面永不弹出。
        // ⚠ 这一帧**一律走全量 `state`**（`stateDelta` 永不带 winner）；发完把所有连接的基线
        // 复位（本局不会再有下一帧，谁收到过什么已无所谓，复位是为了下一局的确定性）。
        room.seq += 1;
        const payload = this.toRoom(room);
        const shared = room.world.snapshotShared();
        for (const p of room.players.values()) {
          const peer = this.peers.get(p.id);
          if (peer?.connected && p.inGame) {
            const sent = peer.send({
              type: 'state',
              room: payload,
              seq: room.seq,
              game: { ...shared, local: room.world.localFor(p.id) },
            });
            peer.lastStateSeq = sent === false ? null : room.seq;
          }
        }
        this.resetRoomState(room);
        this.pushRoom(room);
        this.broadcastLobby();
        continue;
      }
      if (!publish) continue;
      room.lastPushAt = now;
      if (process.env.HX_DEBUG && room.world.time - lastLaneLog >= 20) {
        lastLaneLog = room.world.time;
        const m = room.world.units.filter((u) => u.kind === 'minion' && u.alive);
        const side = (t: number) => {
          const a = m.filter((u) => u.team === t);
          if (!a.length) return `兵${t}=0`;
          const xs = a.map((u) => u.x);
          return `兵${t}=${a.length}[${Math.round(Math.min(...xs))}~${Math.round(Math.max(...xs))}]`;
        };
        console.log(`[lane] 房${room.id} t=${room.world.time.toFixed(0)}s wave=${room.world.wave} ${side(0)} ${side(1)}`);
      }
      // 每 tick **只构建一次**共享 body（原先给每个在局玩家各调一次 `snapshot`，
      // 10 人房就是 10 倍构建 + 10 倍序列化）。
      this.pushState(room, now);
    }
  }

  /**
   * 一帧广播：共享 body 差一次量，再按连接各拼一份 `local`。
   *
   * 差分基线取**上一帧实际推出去的那一份**（`roomBases`）；每个连接只要
   * `lastStateSeq === room.seq - 1`（它确实收到了上一帧）就发 `stateDelta`，否则发全量 `state`。
   * `base` 恒等于客户端 `stateSequence`（客户端不匹配就整帧丢弃 + `stateResync`）。
   */
  private pushState(room: RoomState, now: number): void {
    const world = room.world;
    if (!world) return;
    room.seq += 1;
    const shared = world.snapshotShared();
    const b = baseOf(room);
    const usable = b.seq === room.seq - 1 ? b.base : null;
    const { patch, next } = buildPatch(usable, shared, true);
    b.base = next;
    b.seq = room.seq;

    // 房载荷对所有人相同，只在**变了**才随 delta 带（客户端 `e.room ?? this.room`）
    const roomPayload = this.toRoom(room);
    const roomJson = JSON.stringify(roomPayload);
    const includeRoom = roomJson !== b.roomJson;
    b.roomJson = roomJson;

    for (const p of room.players.values()) {
      const peer = this.peers.get(p.id);
      if (!peer?.connected || !p.inGame) continue;
      let sent: boolean | void;
      if (usable && peer.lastStateSeq === room.seq - 1) {
        // ⚠ `patch.set` 不能就地改：它是全房共用的一份，`local` 必须逐连接拼
        const delta = {
          type: 'stateDelta' as const,
          seq: room.seq,
          base: room.seq - 1,
          patch: { ...patch, set: { ...patch.set, local: world.localFor(p.id) } },
        };
        sent = peer.send(includeRoom ? { ...delta, room: roomPayload } : delta);
      } else {
        sent = peer.send({
          type: 'state',
          room: roomPayload,
          seq: room.seq,
          game: { ...shared, local: world.localFor(p.id) },
        });
      }
      // `false` = 没发出去（背压丢弃/连接已关/越硬阈）⇒ 基线置 `null`，下一帧退回全量。
      // 老测试桩返回 `void`/数字 ⇒ 按「已发」处理。
      peer.lastStateSeq = sent === false ? null : room.seq;
    }
    if (process.env.HX_DEBUG) logPushRate(room, now, world.time);
  }

  /** 连续房开下一局：重建世界，round 递增（客户端据此重新进场） */
  private restartRound(room: RoomState): void {
    room.round += 1;
    room.winner = null;
    room.endedAt = null;
    room.phase = 'playing';
    const world = this.startWorld(room);
    // 新世界 + seq 归零：基线必须一起清（否则新世界的第一帧会被拿旧世界的内容做差分）
    this.resetRoomState(room);
    for (const p of room.players.values()) {
      if (!p.inGame) continue;
      world.addPlayer(
        { peerId: p.id, summoners: p.customLoadout?.summoners ?? p.summoners, name: p.name, hero: p.hero || heroIds()[0] || 'Galio', team: p.team, bot: p.bot },
        this.entryLevelOf(room),
      );
      const u = world.heroOf(p.id);
      if (u) u.player = !p.bot;
    }
    this.pushRoom(room);
    this.broadcastLobby();
  }

  /** 供测试/调试：把某个 peer 直接放进已开局的自定义房 */
  debugSoloRoom(peer: Peer, hero: string): RoomState {
    this.createRoom(peer, { name: 'debug', maxPlayers: 2, fountainDefense: true, hero });
    const room = this.roomOf(peer)!;
    this.startMatch(peer);
    this.attachPlayerToWorld(room, peer.id);
    return room;
  }
}

function clampMaxPlayers(v: unknown): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : 50;
  return Math.max(2, Math.min(50, n));
}

export { loadHeroes };

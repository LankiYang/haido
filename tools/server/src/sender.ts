/**
 * 一个连接的发送侧：背压丢弃 + 水位看护 + 关闭。
 *
 * ⚠ 为什么单独一个模块（而不是留在 `main.ts` 里）：`main.ts` 是**会启动服务**的入口脚本，
 *   任何 import 它的人都会顺带起一个监听端口；把发送侧抽到这里，`test/bp-winner.check.ts`
 *   才能用真 WebSocket 对 + 真积压直接驱动这段逻辑而不触发副作用。
 *
 * ── 发送侧背压
 * 背压失控会导致内存持续增长，
 * 机器 3.9GB / 无 swap，连带把同机其它服务拖垮。根因是原先这里无条件 `ws.send()`：
 * 服务端每 tick 给每个在局玩家推一帧快照，客户端一旦停止读取（后台标签页被节流、
 * 笔记本休眠、掉线的移动网络），这些帧就全积在**本进程内存里**，无上界。
 * 实测停读后 RSS 194MB → 409MB / 90 秒（约 2.4MB/s，线性）。
 * 帧体量（R24 实测 `tmp-deploy/R24-frame-budget.ts`，86 单位 / 10 英雄 5v5）：全量帧
 * **114,510 B**（不是早期估的 ~41KB），10 Hz 即 1.1 MB/s/客户端，30 Hz 为 3.3 MB/s。
 *
 * 丢帧是安全的（已对 bundle 取证）：不动的单位靠 `stateDelta` 差分、每帧都是「上一帧的超集」
 * 已不再成立，但**丢帧后的退化路径是明确的** —— 客户端的序号校验只在 `stateDelta` 分支
 * （`e.base !== this.stateSequence` ⇒ 整帧丢弃 + `stateResync`），所以服务端一丢帧就把该连接的
 * 基线置 `null`、下一帧直接发全量 `state`（`store.ts` 的 `peer.lastStateSeq`），
 * 少一次往返且不会状态错乱。`case "state"` 本身只做 `this.stateSequence = e.seq` + 回 ack，
 * 不校验连续性。
 *
 * ⚠ **例外：局末那一帧**（`game.winner !== null`）。它是本局**最后一帧** —— 推完就
 * `phase = 'ended'`，到 `restartRound` 之间一帧 state 都不再推（`store.ts` 的 ended 分支每 tick
 * `continue`），所以「下一帧就是超集」在这里**根本没有下一帧**；而客户端那边的补救路径也是关的
 * （resync 看门狗 `watchStateGap` 的守卫是 `this.room?.phase !== "playing"` 就 return，
 * 结算窗口里它不会发 `stateResync`）。丢了它 ⇒ 客户端 `q.winner` 恒为 null ⇒
 * **这一局的结算框永远不弹，10 秒后直接进下一局**（R12-E2E #92「3 次局末里 1 次不弹」，
 * 详见 README §4.20）。⇒ `Sender.droppable()` 对它恒返回 false。
 *
 * 阈值口径参考**客户端自己的上行背压**（bundle @3284606：
 * `this.ws.bufferedAmount > 64e3 && e.type !== "battleReady" ? false : send(...)`）——
 * 同样是「丢弃 + 白名单豁免」。但下行单帧 ~114KB 比上行报文大两个量级，64KB 只够装半帧，
 * 故按「积压 ≈ 帧数」定软阈。
 */
import type { WebSocket } from 'ws';
import type { ServerMessage } from './types.ts';

const SEND_BACKLOG_SOFT = 1 << 20; // 1MB：超过就丢（全量帧 ≈ 9 帧，delta 帧 ≈ 230 帧 ≈ 7.5 秒）
const SEND_BACKLOG_HARD = 8 << 20; // 8MB：超过即认定客户端不可救，直接断开
/** 积压期间只要「水位比峰值回落这么多」就算客户端还在读 ⇒ 判活续期（≈3 个全量帧，抗抖动） */
const SEND_PROGRESS_BYTES = 128 * 1024;
/** 判活轮询间隔 */
const SEND_STALL_POLL_MS = 1_000;
/**
 * 这么久**一点进展都没有**（水位从峰值回落不足 SEND_PROGRESS_BYTES）⇒ 认定客户端已死，断开。
 * ⚠ 判据是「无进展」而不是「超软阈已满此时长」：后者会误杀**慢但在读**的链路
 *   （例如 200KB/s 的手机：跑不动 410KB/s 的推流，但比赛还在动，不该踢）。
 *   慢客户端只被限流（退化成「按自身读取速率拿帧」），只有真·停读（后台标签页、
 *   笔记本休眠、掉线的移动网络）才吃到这个宽限。
 */
const SEND_STALL_GRACE_MS = 30_000;

/** 每丢这么多帧打一行日志（首帧必打） */
const SEND_DROP_LOG_EVERY = 300;

export { SEND_BACKLOG_SOFT };

export class Sender {
  /** 累计丢弃的帧数（自测读它来确认「真的走了丢弃分支」，否则整条自测是空跑） */
  dropped = 0;
  private readonly ws: WebSocket;
  private closed = false;
  /** 积压期间的水位看护；null = 未在积压 */
  private stallWatch: ReturnType<typeof setInterval> | null = null;
  /** 水位峰值，与 `lastProgressAt` 一起判定「客户端还在不在读」 */
  private stallPeak = 0;
  private lastProgressAt = 0;

  // ⚠ 不写 `constructor(private readonly ws)` —— node 24 的 strip-only 模式不支持
  //   参数属性（`ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`），本仓库只用可擦除语法。
  constructor(ws: WebSocket) {
    this.ws = ws;
  }

  /** 当前积压字节数（自测用来确认积压真的越过了软阈） */
  get backlog(): number {
    return this.ws.bufferedAmount;
  }

  /**
   * 背压期间能不能丢这一帧？
   *
   * `stateDelta` **恒可丢**：它永不带 `winner`（局末一律走全量 `state`，见 `store.ts` 的
   * winner 分支），而丢帧的退化路径是「该连接下一帧收全量」（调用方把基线置 `null`）。
   * ⚠ 这里**必须**放行 `stateDelta` —— 原先的 `msg.type !== 'state'` 会把它判成不可丢，
   * 背压时不再丢帧而是继续积压 ⇒ 直接复现 R17 那次线上 OOM。
   *
   * 原论证「全量帧 ⇒ 下一帧即超集」对**除局末帧之外**的所有 state 帧仍然成立。
   * 局末帧（带 `winner`）**不可丢**：它是本局最后一帧，没有下一帧；客户端的 resync 看门狗
   * 在结算窗口里又不会发 `stateResync` ⇒ 丢了它，这一局的结算框就永远不弹。
   */
  private droppable(msg: ServerMessage): boolean {
    if (msg.type === 'stateDelta') return true;
    if (msg.type !== 'state') return false; // welcome/room/chat/error… 体量小，丢了会错乱状态机
    return msg.game.winner === null;
  }

  private clearStall(): void {
    if (this.stallWatch) {
      clearInterval(this.stallWatch);
      this.stallWatch = null;
    }
  }

  private watchStall(): void {
    if (this.closed || this.stallWatch) return;
    this.stallPeak = this.ws.bufferedAmount;
    this.lastProgressAt = Date.now();
    this.stallWatch = setInterval(() => {
      if (this.closed) return;
      const b = this.ws.bufferedAmount;
      if (b <= SEND_BACKLOG_SOFT) {
        this.clearStall();
        return;
      }
      if (b > this.stallPeak) {
        this.stallPeak = b; // 水位还在涨：客户端肯定没在读
      } else if (b <= this.stallPeak - SEND_PROGRESS_BYTES) {
        this.stallPeak = b; // 回落了 ⇒ 客户端在读，续期
        this.lastProgressAt = Date.now();
      }
      if (Date.now() - this.lastProgressAt > SEND_STALL_GRACE_MS) this.dropStalled();
    }, SEND_STALL_POLL_MS);
  }

  /**
   * 判定为「不再读取」后的收尾。用 `terminate()` 而不是 `close()`：
   * ws 的 `close()` 会**先把已排队的数据发完**再发关闭帧，那正是要避免的；
   * `terminate()` 直接销毁 socket 并丢掉发送队列，内存立刻释放。
   */
  private dropStalled(): void {
    if (this.closed) return;
    this.closed = true;
    this.clearStall();
    const mb = (this.ws.bufferedAmount / 1048576).toFixed(1);
    console.warn(
      `[ws] 客户端停止读取 ${SEND_STALL_GRACE_MS / 1000}s，断开（已丢弃 state ${this.dropped} 帧，积压 ${mb}MB）`,
    );
    try {
      this.ws.terminate();
    } catch {
      /* 已断 */
    }
  }

  /**
   * 返回 `true` = 这一帧真的交给了 socket；`false` = 没发出去（连接已关/非 OPEN、积压越过硬阈、
   * 或被背压丢弃）。
   *
   * ⚠ 调用方约定（`store.ts` 推帧处）：**只有明确的 `false` 才算「没发出去」**
   * （判 `peer.send(frame) !== false`）—— 老自测里 `void`/返回数字的测试桩仍算已发。
   * 这个返回值是增量广播的命门：丢了帧就必须把该连接的差分基线置 `null`。
   */
  send(msg: ServerMessage): boolean {
    if (this.closed || this.ws.readyState !== this.ws.OPEN) return false;

    const backlog = this.ws.bufferedAmount;
    if (backlog > SEND_BACKLOG_HARD) {
      this.dropStalled();
      return false;
    }
    if (backlog > SEND_BACKLOG_SOFT) {
      if (this.droppable(msg)) {
        this.dropped += 1;
        if (this.dropped === 1 || this.dropped % SEND_DROP_LOG_EVERY === 0) {
          console.warn(`[ws] 背压：丢弃 state/stateDelta ${this.dropped} 帧（积压 ${(backlog / 1048576).toFixed(1)}MB）`);
        }
        // 开启水位看护：客户端只要还在读就续期（限流），真·停读才在宽限后断开
        this.watchStall();
        return false;
      }
      this.ws.send(JSON.stringify(msg), {compress: msg.type === 'state' || msg.type === 'stateDelta'});
      this.watchStall();
      return true;
    }
    this.clearStall();
    this.ws.send(JSON.stringify(msg), {compress: msg.type === 'state' || msg.type === 'stateDelta'});
    return true;
  }

  close(code?: number, reason?: string): void {
    if (this.closed) return;
    this.closed = true;
    this.clearStall();
    try {
      this.ws.close(code, reason);
    } catch {
      this.ws.terminate();
    }
  }

  /** `ws` 自己关了（在 `onclose`/`onerror` 回调里调）：停下看护并置位即可 */
  detached(): void {
    this.closed = true;
    this.clearStall();
  }
}
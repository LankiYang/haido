const maxPending = 6;

// Acknowledgements cover earlier snapshots on this ordered WebSocket.
// Allow ~200 ms at 30 Hz. A stalled client gets one fresh probe per
// second in case an ACK was lost during a scene change.
export class SnapshotWindow {
  private pending: number[] = [];
  private lastSent = 0;

  available(now: number): boolean {
    return this.pending.length < maxPending || now - this.lastSent >= 1000;
  }

  sent(seq: number, now: number): void {
    this.lastSent = now;
    if (this.pending.length === maxPending) this.pending.shift();
    this.pending.push(seq);
  }

  ack(seq: number): void {
    const index = this.pending.indexOf(seq);
    if (index >= 0) this.pending.splice(0, index + 1);
  }

  reset(): void {
    this.pending.length = 0;
  }
}

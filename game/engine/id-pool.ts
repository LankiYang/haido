/**
 * 单调 id 分配器。单位 id 必须全局唯一且永不复用——
 * 客户端用 id 在 Map 里索引实体，复用会导致残留引用指向新单位。
 */
export class IdPool {
  private next: number;
  constructor(start = 1) {
    this.next = start;
  }
  alloc(): number {
    return this.next++;
  }
  peek(): number {
    return this.next;
  }
}


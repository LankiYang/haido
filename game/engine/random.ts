// 对局独占的伪随机序列。种子由房间创建者提供，同种子可复现强化选项。
export function matchRandom(seed:number) {
  let state=seed>>>0
  return ()=>{
    state=(Math.imul(1664525,state)+1013904223)>>>0
    return state/4294967296
  }
}

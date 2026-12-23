// 同一来源、技能和类型只保留最新实例。不同来源的时钟相互独立。
export type Effect = {duration:number, dispellable?:boolean} & (
  | {kind:'slow'|'haste', fraction:number}
  | {kind:'shield', amount:number}
  | {kind:'silence'|'stun'|'immune'}
)
export type ActiveEffect = Effect & {source:number, key:string, until:number}
export class Effects {
  private entries:ActiveEffect[]=[]

  apply(now:number, source:number, key:string, spec:Effect, tenacity=0) {
    const negative=['slow','silence','stun'].includes(spec.kind)
    const duration=Math.round(spec.duration*(negative ? 1-Math.min(1,Math.max(0,tenacity)) : 1))
    if (!Number.isFinite(duration) || duration<=0) return
    if ('fraction' in spec && (!Number.isFinite(spec.fraction) || spec.fraction<0)) return
    if ('amount' in spec && (!Number.isFinite(spec.amount) || spec.amount<=0)) return
    this.entries=this.entries.filter(e=>e.until>now && !(e.source===source && e.key===key && e.kind===spec.kind))
    this.entries.push({...spec,source,key,until:now+duration})
    this.entries.sort((a,b)=>a.until-b.until)
  }

  expire(now:number) {
    while (this.entries.length && this.entries[0]!.until<=now) this.entries.shift()
  }

  clear() { this.entries=[] }

  dispel(kind:Effect['kind']) {
    this.entries=this.entries.filter(e=>e.kind!==kind || e.dispellable===false)
  }

  until(kind:Effect['kind']) {
    let end=0
    for (const e of this.entries) if (e.kind===kind) end=Math.max(end,e.until)
    return end
  }

  speedFactor(now:number) {
    let slow=0, haste=0
    for (const e of this.entries) {
      if (e.until<=now) continue
      if (e.kind==='stun') return 0
      if (e.kind==='slow') slow=Math.max(slow,e.fraction)
      if (e.kind==='haste') haste=Math.max(haste,e.fraction)
    }
    return (1+haste)*Math.max(0,1-slow)
  }

  absorb(now:number, damage:number) {
    let remaining=damage
    for (const e of this.entries) {
      if (remaining===0) break
      if (e.kind!=='shield' || e.until<=now) continue
      const used=Math.min(remaining,e.amount)
      remaining-=used
      e.amount-=used
    }
    if (remaining!==damage) this.entries=this.entries.filter(e=>e.kind!=='shield' || e.amount>0)
    return remaining
  }

  snapshot(now:number) {
    return this.entries.filter(e=>e.until>now).map(e=>({...e}))
  }
}

import { Effects, type Effect } from './effects.ts'
import { resolveDamage, type Impact } from './damage.ts'

// 时间均为模拟时钟的整数毫秒。不可取消的强化攻击在起手时锁定技能。
export type Strike = Readonly<{
  id: string
  cooldown: number
  locked?: boolean
  windup?: number
  lunge?: number
  cleanseSlow: boolean
  speed: number
  speedDuration: number
  window: number
  flatDamage: number
  attackRatio: number
  silence: number
}>

export type Stats = {
  attack: number
  armor?: number
  magicResist?: number
  tenacity?: number
  reach: number
  windup: number
  period: number
  speed: number
}

export class Fighter {
  readonly stats: Readonly<Stats>
  readonly team: number
  hp: number
  x = 0
  y = 0
  readonly effects=new Effects()
  readonly id:number
  get silentUntil() { return this.effects.until('silence') }
  attackReady = 0
  private cooldowns = new Map<string, number>()
  private strike?: { skill: Strike, until: number }
  private swing?: { target: Fighter, at: number, committed?: Strike }

  constructor(team: number, hp: number, stats: Stats, id=0) {
    this.id=id
    this.team = team
    this.hp = hp
    this.stats = { ...stats }
  }

  speed(now: number) {
    return this.stats.speed*this.effects.speedFactor(now)
  }

  applyEffect(now:number,source:number,key:string,effect:Effect) {
    if (!this.hp) return
    this.effects.apply(now,source,key,effect,this.stats.tenacity)
    if (this.effects.until('stun')>now) this.cancel()
  }

  onDeath() {
    this.swing=undefined
    this.attackReady=0
    this.strike=undefined
    this.effects.clear()
  }

  ready(now:number, id:string) {
    return this.hp > 0 && now >= this.effects.until("stun") && now >= this.silentUntil && now >= (this.cooldowns.get(id) ?? 0)
  }

  spend(now:number, skill:{id:string, cooldown:number}) {
    if (!this.ready(now,skill.id)) return false
    this.cooldowns.set(skill.id, now + skill.cooldown)
    return true
  }

  get pendingTarget() { return this.swing?.target }

  empower(now: number, skill: Strike) {
    if (!this.spend(now,skill)) return false
    if (skill.cleanseSlow) this.effects.dispel('slow')
    this.applyEffect(now,this.id,skill.id,{kind:'haste',fraction:skill.speed,duration:skill.speedDuration})
    this.strike = { skill, until: now + skill.window }
    this.cancel()
    this.attackReady = now
    return true
  }

  private inReach(target: Fighter) {
    return this.hp > 0 && target.hp > 0 && target.team !== this.team &&
      Math.hypot(this.x - target.x, this.y - target.y) <= this.stats.reach
  }

  attack(now: number, target: Fighter) {
    if (this.effects.until("stun")>now || this.swing || now < this.attackReady || !this.inReach(target)) return false
    const committed=this.strike?.skill.locked && now<this.strike.until ? this.strike.skill : undefined
    this.swing = { target, at: now + this.stats.windup, committed }
    this.attackReady = now + this.stats.period
    return true
  }

  cancel() {
    if(this.swing?.committed)return
    if (this.swing) this.attackReady = 0
    this.swing = undefined
  }

  collect(now:number): (Impact & {at:number}) | undefined {
    if (!this.swing || now < this.swing.at) return
    const { target, at, committed } = this.swing
    this.swing = undefined
    if (!this.hp || !target.hp || target.team===this.team || (!committed && !this.inReach(target))) {
      this.attackReady = now
      return
    }
    const skill = committed ?? (this.strike && !this.strike.skill.locked && at < this.strike.until ? this.strike.skill : undefined)
    if(skill===this.strike?.skill)this.strike=undefined
    const damage = skill ? skill.flatDamage + this.stats.attack * skill.attackRatio : this.stats.attack
    return {at,actor:this.id,target,damage,damageType:'physical',skill:skill?.id,
      effects:skill?.silence ? [{kind:'silence',duration:skill.silence}] : []}
  }

  // 独立决斗测试共用对局结算器。
  tick(now:number) {
    const hit=this.collect(now)
    if (!hit) return
    const result=resolveDamage(hit.at,hit)
    if (result) return {at:hit.at,damage:result.damage,skill:hit.skill}
  }
}

import { applyControl } from '../systems/control.ts'
import {type Actor,type Host,enemy} from './context.ts'
import {spellVfx} from '../vfx.ts'

// 只在近战接触并通过闪避和免疫判断后，才消耗强化并触发控制。
export function empoweredHit(h:Host,src:Actor,target:Actor,damage:number,strike?:Actor['_strike'],critical=false) {
  const active=enemy(h,src,target)
  if(strike){
    if(src._strike===strike){
      delete src._strike
      src.garenQ=0
    }
    const hit=spellVfx('Garen',0).hit
    if(hit)h.addEffect({nativeName:hit,x:target.x,y:target.y,follow:{$unit:target.id}},'Garen')
    const {skill}=strike
    damage+=skill.flatDamage+(src.damage??0)*(skill.attackRatio-1)
    // 已锁定的强化普攻可以命中起手后进入不可选中的单位。建筑只吃伤害。
    if(['hero','minion','clone','monster'].includes(target.kind))
      applyControl(h.time,src.id,target,{kind:'silence',duration:skill.silence/1000})
  }
  const q=src._xinQ
  if(q&&q.until>h.time){
    damage+=q.bonus*(critical?(src.critDamageMultiplier??1.75):1)
    const hit=spellVfx('XinZhao',0).hit
    if(hit)h.addEffect({nativeName:hit,x:target.x,y:target.y,follow:{$unit:target.id}},'XinZhao')
    q.until=h.time+5
    if(src.skills) for(let i=1;i<=3;i++) src.skills[i]=Math.max(0,(src.skills[i]??0)-1)
    if(--q.left===0){
      delete src._xinQ
      if(active) h.applyPlannedHits(src,[{id:target.id,control:{kind:'airborne',duration:q.knockup}}],'q','XinZhao',0)
    }
  }
  return damage
}

import {bonusAD} from './stats.ts'
import {nativeToMap} from '../spells.ts'
import {spellVfx} from '../vfx.ts'
import {circle,stat,type Actor,type Host} from './context.ts'
import {removeStance} from './stance.ts'


// 连续攻击在前摇兑现时计数。R 的计数独立，必须实际命中。
export function attackCommitted(u:Actor,now:number){
  u._relentless={count:Math.min(8,(u._relentless?.count??0)+1),until:now+2.5}
}
export function relentlessSpeed(u:Actor){
  const stacks=u._relentless?.count??0
  return stacks*(.05+.015*Math.floor(((u.level??1)-1)/3))
}
export function lampReady(u:Actor,now:number){
  return !!u._lamp&&u._lamp.until>now&&u._lamp.count>=((u._stance?.until??0)>now?1:2)
}
export function tickJax(h:Host,u:Actor){
  const p=u._relentless
  if(p&&h.time+1e-8>=p.until){
    const lost=1+Math.floor((h.time+1e-8-p.until)/.25)
    p.count-=lost
    p.until+=.25*lost
    if(p.count<=0)delete u._relentless
  }
  if(u._lamp&&h.time>=u._lamp.until)delete u._lamp
  if(u._swingAt!==undefined&&h.time+1e-8>=u._swingAt){
    delete u._swingAt
    const radius=stat(u,3,'AoESize',375)*nativeToMap()
    const targets=circle(h,u,u,radius)
    const vfx=spellVfx('Jax',3)
    if(vfx.cast)h.addEffect({nativeName:vfx.cast,x:u.x,y:u.y,nativeGround:true},'Jax')
    h.applyPlannedHits(u,targets.map(t=>({id:t.id,damage:stat(u,3,'SwingDamageBase',100)+(u.ap??0),
      damageType:'magic'})),'r','Jax',3,vfx.hit)
    const count=targets.filter(t=>t.kind==='hero').length
    if(!count)return
    const ad=bonusAD(u)
    const armor=stat(u,3,'BaseResists',45)+.4*ad+(count-1)*(stat(u,3,'ResistsPerExtraTarget',20)+.1*ad)
    const mr=armor*stat(u,3,'MRMult',.6)
    removeStance(u)
    u._stance={until:h.time+stat(u,3,'Duration',8),maxHp:0,range:0,armor,mr,targets:count}
    u.armor=(u.armor??0)+armor
    u.mr=(u.mr??0)+mr
  }
}

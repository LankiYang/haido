import type {BotHost} from '../systems/bots.ts'
import {TOWER_RANGE} from '../layout.ts'
import type {SimUnit} from '../world-types.ts'

export type Tactic={attack:SimUnit,noDive?:boolean}|{move:{x:number,y:number},threat?:SimUnit}

const safe=TOWER_RANGE+38
const health=(u:SimUnit)=>(u.hp+u.shield)/u.maxHp

// 只读已结算的伤害，避免同帧先决策的队友影响后决策者。每名敌人最多五个英雄来源。
function underFire(v:SimUnit,now:number){
 if(v._contributors)for(const at of v._contributors.values())if(now-at<1.6)return true
 return false
}

// 冰桥每轮先选英雄、威胁和当前可拆建筑。只有需要清线或判断塔下掩护时才看小兵。
// 普通房仍用 bots.ts 的最近目标策略。
export function siege(host:BotHost,u:SimUnit):Tactic|undefined{
 const dir=u.team?-1:1
 const pos=host.posFrozen(u)
 const base=(u.range??0)+u.radius
 const hp=health(u)
 const current=u.target?.$unit,windup=u.attackWindup?.targetId
 const attackers=u._contributors
 let objective:SimUnit|undefined,home:SimUnit|undefined
 let hero:SimUnit|undefined,threat:SimUnit|undefined
 let score=Infinity,gap=Infinity,pressure=Infinity,heroX=0
 for(const v of host.units){
  if(!v.alive)continue
  if(v.stage!=null){
   if(v.team===u.team){
    if(v.kind==='tower'&&(!home||v.stage<home.stage!))home=v
   }else if(!v._invulnerable&&(!objective||v.stage<objective.stage!||
     v.stage===objective.stage&&host.distFrozen(v,u)<host.distFrozen(objective,u)))objective=v
   continue
  }
  if(v.team===u.team||v.kind!=='hero'||v.teemoStealth||v._invulnerable||v._swallowed||v._rewind)continue
  const p=host.posFrozen(v)
  const dx=(p.x-pos.x)*dir,dy=p.y-pos.y
  if(Math.abs(dx)>370)continue
  const d=Math.sqrt(dx*dx+dy*dy)
  const reach=base+v.radius
  const margin=d-((v.range??0)+v.radius+u.radius)
  const recent=attackers&&host.time-(attackers.get(v.id)??-Infinity)<2.2
  const danger=margin<pressure&&(margin<24||recent||v.attackWindup?.targetId===u.id)
  // 普通追击只追几步，残血可多追一段。落在身后的远敌不把整队拉回去。
  const weak=health(v)<.32
  const chase=d<=reach+(weak?165:105)&&(dx>=-reach-50||recent)
  if(!chase&&!danger)continue
  // 按距离折算优先级。能直接打的目标先于追击，近期受击及低有效血量会拉高优先级。
  let cost=Infinity
  if(chase){
   cost=d+(d>reach?40:0)-(weak?65:0)-(underFire(v,host.time)?40:0)
   if(v.id===current)cost-=18
   if(v.id===windup)cost-=90
  }
  const better=cost<score-1e-9||Math.abs(cost-score)<=1e-9&&(p.x-heroX)*dir<0
  if((!danger&&!better)||!host.targetable(v))continue
  if(danger){
   threat=v
   pressure=margin
  }
  if(better){
   hero=v
   heroX=p.x
   gap=d
   score=cost
  }
 }

 const d=objective?host.distFrozen(u,objective):Infinity
 const tower=objective?.kind==='tower'&&d<=370?objective:undefined
 // 撤退与选中的攻击目标分开判断。追兵短暂隐身、丢失或治疗后仍走完这一段。
 const wounded=hp<(tower ? .45 : .30)
 const retreat=wounded&&(!!threat||tower?._towerFocus===u.id)
 if((u._botRetreatUntil??0)>host.time||retreat){
  const shelter=home?home.x-dir*36:u.team?3160:40
  if((pos.x-shelter)*dir>20){
   if(retreat)u._botRetreatUntil=host.time+1.8
   return {move:{x:shelter,y:home?.y??0},threat}
  }
 }
 const close=hero&&gap<=base+hero.radius+24
 if(objective&&d<=370&&!tower){
  if(!close||health(objective)<.18)return {attack:objective}
 }
 if(!tower&&hero&&(close||threat===hero||health(hero)<.32)){
  // 长手对近战仅在后摇期间拉开一步，不打断前摇或放弃残血目标。
  if(threat===hero&&pressure<28&&windup==null&&u._atkCd>.48&&
     (heroX-pos.x)*dir>0&&(u.range??0)>(hero.range??0)+45&&health(hero)>=.32)
   return {move:{x:pos.x-dir*36,y:pos.y},threat:hero}
  return {attack:hero}
 }

 let covered=false,wave:SimUnit|undefined,best=Infinity
 for(const v of host.units){
  if(!v.alive||v.kind!=='minion'&&v.kind!=='clone')continue
  if(v.team===u.team){
   if(tower&&!covered&&v.kind==='minion'&&Math.abs(v.x-tower.x)<=TOWER_RANGE+8&&
      host.distFrozen(tower,v)<=TOWER_RANGE&&host.targetable(v))covered=true
   continue
  }
  const reach=base+v.radius
  const search=reach+(tower?115:65)
  if(Math.abs(v.x-pos.x)>search+8||v._invulnerable||v.teemoStealth)continue
  const p=host.posFrozen(v)
  const dx=p.x-pos.x,dy=p.y-pos.y
  if(dx*dir < -reach-35||tower&&(tower.x-p.x)*dir+reach<safe+8)continue
  const distance=Math.sqrt(dx*dx+dy*dy)
  if(distance>search)continue
  // 射程内优先补刀，避免为了远处的残兵穿过前排。
  const cost=distance+(distance>reach?90:v.hp<=(u.damage??0)?-80:0)-(v.id===current?12:0)
  if(cost<best&&host.targetable(v)){wave=v;best=cost}
 }
 if(!tower){
  if(wave)return {attack:wave}
  if(hero)return {attack:hero}
  return
 }

 const laneY=tower.y+(u.id%3-1)*38
 const back=(enemy?:SimUnit):Tactic=>{
  const retreat=enemy?Math.max(safe,(tower.x-host.posFrozen(enemy).x)*dir+
    (enemy.range??0)+enemy.radius+u.radius+58):safe
  return {move:{x:tower.x-dir*retreat,y:laneY},threat:enemy}
 }
 if(tower._towerFocus===u.id||(!covered&&d<=TOWER_RANGE+6))return back(threat??hero)
 const critical=tower.hp<Math.max(100,u.damage??0)
 if(critical&&(covered||d<=base+tower.radius))return {attack:tower}
 if(covered){
  if(hero&&close&&(threat===hero||health(hero)<.32)&&health(tower)>=.15)
   return {attack:hero,noDive:true}
  return {attack:tower}
 }
 if(hero){
  const reach=base+hero.radius
  const depth=(tower.x-heroX)*dir
  if(gap<=reach&&(u.attackWindup||u._atkCd<.32||!threat)||
     depth+reach>safe+22&&(!threat||gap>reach&&hp>=.45))
   return {attack:hero,noDive:depth<safe}
 }
 if(threat)return back(threat)
 if(wave)return {attack:wave,noDive:true}
 // 部分长手的普攻加上塔身半径后足以在圈外拆塔，留足走位和碰撞余量。
 if(!hero&&base+tower.radius>=TOWER_RANGE+14)return {attack:tower}
 // 无兵遮挡不越塔，仍可用非位移技能消耗守方。
 return back(hero)
}

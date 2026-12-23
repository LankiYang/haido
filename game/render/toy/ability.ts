import type {Player} from './client.ts'

type Readout={badge:string,reason?:string,ready?:boolean,recast?:boolean}
export function abilityState(p:Player,index:number,time:number):Readout|undefined{
 if(index>=4||!p.spellRanks[index])return
 const id=p.hero.id
 if(id==='Teemo'&&index===2)return {badge:'被动',reason:'毒性射击会随普攻自动生效'}
 if(id==='Vayne'&&index===1)return {badge:'被动',reason:'同一目标累计三次命中触发圣银弩箭'}
 if(id==='Ashe'&&index===0){
  const count=p.asheFocus??0
  if((p.asheQ??0)>0)return {badge:'专注',reason:'射手专注已开启',ready:true}
  return {badge:Math.min(count,4)+'/4',ready:count>=4,reason:count<4?'还需普攻 '+(4-count)+' 次积攒专注':undefined}
 }
 if(id==='Yasuo'&&index===3&&!p.skills[3]){
  return p.windTargets?.length?{badge:'可接',ready:true}:{badge:'击飞',reason:'先击飞范围内的敌方英雄'}
 }
 if(id==='Teemo'&&index===3&&p.teemoAmmo!=null)return {badge:String(p.teemoAmmo),ready:p.teemoAmmo>0}
 if(id==='Ahri'&&index===3&&p.rushCount)return {badge:'余 '+p.rushCount,ready:!p.skills[3]}
 if(id==='Lux'&&index===2&&p.luxZone)return {badge:'引爆',ready:true,recast:true}
 if(id==='Jax'&&index===2&&(p.jaxEUntil??0)>time){
  const remaining=(p.jaxERecastAt??0)-time
  return {badge:remaining>0?remaining.toFixed(1):'反击',ready:remaining<=0,recast:true}
 }
 if(id==='DrMundo'&&index===1&&(p.mundoWUntil??0)>time)return {badge:'引爆',ready:true,recast:true}
 if(id==='Yuumi'&&index===1&&p.yuumiAttachedTo!=null)return {badge:'脱离',ready:true,recast:true}
}

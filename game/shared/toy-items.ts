// The first two choices fit the 1400-gold spawn. Each list has one boot
// upgrade and one mythic. Both teams draw from the same shop and prices.
export const purchases:Record<string,readonly string[]>={
 Garen:['3177','1001','3006','6631','3742','3053','3033'],
 XinZhao:['3184','1001','3047','3078','3153','3053','3071'],
 Jax:['3184','1001','3111','3078','3153','3053','3091'],
 Nasus:['2051','1001','3111','6632','3110','3065','3075'],
 Yasuo:['3184','1001','3006','6673','3031','3072','3026'],
 MasterYi:['3184','1001','3006','3124','3153','3091','3026'],
 Ahri:['3112','1001','3020','6655','3157','3089','3135'],
 Ekko:['3112','1001','3020','3152','3100','3089','3157'],
 Ryze:['3112','1001','3158','6657','3003','3089','3135'],
 Veigar:['3112','1001','3020','6656','3089','3157','3135'],
 Karthus:['3112','1001','3020','6653','3089','3157','3135'],
 Lux:['3112','1001','3020','6655','3089','3157','3135'],
 Ashe:['3184','1001','3006','6672','3085','3153','3036'],
 Vayne:['3184','1001','3006','3124','3153','3091','3046'],
 Tristana:['3184','1001','3006','6672','3094','3072','3036'],
 Teemo:['3112','1001','3020','6653','3115','3135','3089'],
 Malphite:['2051','1001','3047','6665','3075','3068','3110'],
 DrMundo:['2051','1001','3111','3084','3065','3075','3083'],
 Alistar:['2051','1001','3111','3190','3050','3075','3065'],
 Yuumi:['3112','1001','3158','6617','3504','6616','3107']
}


/** 冰桥模式的主动装备。距离用素材表的原生码数，倒计时用对局秒。 */
export type ItemAction={
  cd:number
  mode:'self'|'ring'|'cone'|'dash'|'ground'|'ally'
  range:number
  radius?:number
  detail:string
}
export const itemActions:Readonly<Record<string,ItemAction>>={
  '2003':{cd:15,mode:'self',range:0,detail:'消耗一瓶，15 秒内回复 120 生命。'},
  '2065':{cd:65,mode:'ring',range:1000,detail:'附近友方英雄移速提高 30%，持续 4 秒。'},
  '2420':{cd:0,mode:'self',range:0,detail:'凝滞 2.5 秒，使用后变为破损的秒表。'},
  '3050':{cd:15,mode:'ally',range:1250,detail:'绑定队友。定身敌方英雄后，4 秒内该队友命中目标时附加魔法伤害。'},
  '3107':{cd:75,mode:'ground',range:3050,radius:550,detail:'2.5 秒后治疗范围内友方英雄，对敌方英雄造成其最大生命值 10% 的真实伤害。阵亡时可用。'},
  '3109':{cd:20,mode:'ally',range:1250,detail:'绑定队友。相距 1250 码内分担 10% 伤害，并获得相当于队友对英雄伤害 10% 的治疗。'},
  '3139':{cd:70,mode:'self',range:0,detail:'解除控制（击飞除外），移速提高 50%，持续 1.5 秒。'},
  '3140':{cd:70,mode:'self',range:0,detail:'解除控制（击飞除外）。'},
  '3142':{cd:40,mode:'self',range:0,detail:'移速提高 25%，持续 6 秒。'},
  '3143':{cd:55,mode:'ring',range:500,detail:'附近敌人减速 55%，持续 2 秒。'},
  '3152':{cd:40,mode:'dash',range:275,radius:600,detail:'朝选定方向突进，向前发射扇形火箭，造成魔法伤害并加速。'},
  '3157':{cd:90,mode:'self',range:0,detail:'凝滞 2.5 秒。期间无法行动，免疫伤害，不能被选取。'},
  '3190':{cd:60,mode:'ring',range:850,detail:'为附近友方英雄施加持续 3 秒的衰减护盾。'},
  '3193':{cd:70,mode:'self',range:0,detail:'获得相当于自身最大生命值 30% 的护盾，2.5 秒内衰减。'},
  '3222':{cd:70,mode:'ally',range:750,detail:'净化选定队友（击飞除外）并回复生命。'},
  '6029':{cd:16,mode:'ring',range:450,detail:'对附近敌人造成 75% 攻击力的物理伤害。'},
  '6035':{cd:70,mode:'self',range:0,detail:'解除控制（击飞除外），并获得 50% 韧性，持续 3 秒。'},
  '6630':{cd:15,mode:'ring',range:450,detail:'近身斩击，每命中一名敌方英雄，回复部分已损失生命。'},
  '6631':{cd:15,mode:'ring',range:450,detail:'近身斩击，造成物理伤害并减速 40%，持续 3 秒。'},
  '6656':{cd:25,mode:'cone',range:850,detail:'冰锥造成魔法伤害，中心禁锢、两侧减速，持续 1.5 秒。'},
  '6664':{cd:60,mode:'self',range:0,radius:500,detail:'加速 4 秒，接近敌方英雄或加速结束时释放减速波。'},
  '6671':{cd:65,mode:'dash',range:425,radius:750,detail:'突进并对落点附近生命比例最低的敌人发射三枚弹体，目标血量越低伤害越高。'},
  '6698':{cd:10,mode:'ring',range:450,detail:'对附近敌人造成 80% 攻击力的物理伤害。'}
}
export const unavailableItems=new Set(['2031','2138','2139','2140','2522','443064','447122','4016','8001'])
export const itemKey=(id:string)=>['3140','3139','6035'].includes(id)?'3140':id
export type ItemMark={id:string,at:number,x:number,y:number,tx:number,ty:number,until:number,r:number,targetId?:number}
export function itemText(id:string,original:string){
 const action=itemActions[id]
 if(!action)return original
 const stats=original.split(/主动/)[0]?.trim()
 return (stats?stats+'\n\n':'')+'冰桥主动'+(action.cd?' · '+action.cd+' 秒':'')+'\n'+action.detail
}

// Match one inventory entry per recipe slot. Two rods in a recipe are two
// distinct purchases, and the same component cannot be counted twice.
type Recipe={from:readonly string[],price:number,tier?:string}
type Lookup=(id:string)=>Recipe|undefined
export function missingParts(item:Recipe,owned:readonly string[],lookup:Lookup){
 const missing=[...item.from]
 for(const id of owned){
  const index=missing.indexOf(id)
  if(index!==-1)missing.splice(index,1)
 }
 return missing.sort((a,b)=>(lookup(b)?.price??0)-(lookup(a)?.price??0))
}

// Quick buy is advisory. Only the normal shop quote can authorize a purchase.
export function suggestPurchase(path:readonly string[],owned:readonly string[],lookup:Lookup,canBuy:(id:string)=>boolean){
 const upgraded=owned.some(id=>id!=='1001'&&lookup(id)?.tier==='boots')
 for(const [index,id] of path.entries()){
  if(owned.includes(id)||upgraded&&lookup(id)?.tier==='boots')continue
  if(canBuy(id))return id
  const item=lookup(id)
  if(index>=3&&upgraded&&item){
   const part=missingParts(item,owned,lookup).find(canBuy)
   if(part)return part
   // Do not fill slots with ingredients for a second unfinished item.
   break
  }
 }
}

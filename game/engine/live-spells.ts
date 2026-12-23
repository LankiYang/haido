import {nativeToMap,spellSpec,type SpellSpec} from './spells.ts'

// 端游 Wiki 的 WIDTH 表示两条边缘的间距。原始资源有些填半宽，有些填全宽。
// 这里全部记为原生单位的全宽，只有构造碰撞体时才除以二。条目链接见 skill-review.md。
type Line={range:number,width:number,speed?:number}
export const skillLines={
  Ahri0:{range:900,width:200,speed:1550},
  Ahri2:{range:1000,width:120,speed:1550},
  Ekko0:{range:700,width:120,speed:1650},
  Ryze0:{range:1000,width:110,speed:1700},
  Veigar0:{range:1050,width:140,speed:2200},
  DrMundo0:{range:1050,width:120,speed:2000},
  Lux0:{range:1300,width:140,speed:1200},
  Lux1:{range:1175,width:220,speed:2400},
  Lux3:{range:3400,width:200},
  Ashe3:{range:25000,width:260,speed:1500},
} as const satisfies Record<string,Line>
import {spear} from '../shared/skill-pose.ts'
export {spear}
export const grenade={distance:190,startRadius:160,endRadius:210,returnWidth:200,returnSpeed:2300}
const profiles:Readonly<Record<string,Line>>=skillLines

// Wiki 给出了起止速度和方向，未指定每帧曲线。用匀变速近似，两程均按实际路程结算。
export const wand={slowest:500,fastest:skillLines.Lux1.speed}
export const orbReturn={slowest:60,fastest:2600}
export function speedChange(from:number,to:number,range:number){
  const scale=nativeToMap()
  return {rate:(to*to-from*from)/(2*range)*scale,cap:to*scale}
}

// 对局、机器人和指示器走同一份规格。资源解析和版本对比继续保留原始 spellSpec。
export function liveSpell(id:string,slot:number):SpellSpec|null{
  const original=spellSpec(id,slot)
  if(!original)return null
  const unit=nativeToMap()
  if(id==='Ryze'&&slot===2)return {...original,manaByRank:[40,50,60,70,80]}
  if(id==='Yasuo'&&slot===2)return {...original,castTime:0}
  if(id==='XinZhao'&&slot===1)return {...original,castTime:spear.windup}
  if(id==='Lux'&&slot===2)return {...original,radiusByRank:original.castRangeByRank.map(()=>310*unit)}
  const line=profiles[id+slot]
  if(!line)return original
  return {...original,
    castRangeByRank:original.castRangeByRank.map(()=>line.range*unit),
    lineWidth:line.width*unit,
    missileWidth:line.width*unit,
    missileSpeed:line.speed==null?original.missileSpeed:line.speed*unit}
}

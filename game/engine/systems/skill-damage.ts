import type {SimUnit,DamageType} from '../world.ts'

// 伤害分类与本次实际命中的人数无关。普攻、指向飞弹、攻击附伤不走这里。
const areas:Record<string,string>={
  Garen:'e',XinZhao:'wer',Jax:'er',Nasus:'er',Yasuo:'qr',MasterYi:'q',Ahri:'q',Ekko:'qwr',Ryze:'',
  Veigar:'qw',Karthus:'qer',Lux:'qer',Ashe:'w',Tristana:'we',Teemo:'r',
  Malphite:'wer',DrMundo:'w',Alistar:'qe',Yuumi:'r'
}
export function areaAmount(t:SimUnit,u:SimUnit,amount:number,type:DamageType){
  return t._counter&&u.kind==='hero'&&type!=='true'?amount*(1-t._counter.reduction):amount
}
export function skillAmount(t:SimUnit,u:SimUnit,amount:number,type:DamageType,state?:string,hero?:string){
  if(!t._counter||!state||!areas[hero??u.hero?.$hero??'']?.includes(state))return amount
  return areaAmount(t,u,amount,type)
}

// 命中由服务器判断。收招帧可以随下一指令切走，不能延长技能锁或普攻锁。
export const spear={sweep:275,halfAngle:80*Math.PI/180,inner:125,range:1000,width:80,speed:6250,windup:.5}
export const spearTravel=spear.range/spear.speed
export const thrustRecovery=.11
export const whirlRecovery=.32

// 提供的赵信 W 片段在末帧伸枪，亚索两段直刺在第 9 帧（30 fps）接触。
// 按对局时钟采样，首包迟到、屏幕外重现或渲染丢帧时仍能与判定对齐。
export function poseTime(hero:string,clip:string,remaining:number,duration:number):number|undefined{
  let t:number
  if(hero==='XinZhao'&&clip==='w'){
    t=duration*(1-(remaining-spearTravel)/spear.windup)
  }else if(hero==='Yasuo'&&(clip==='q'||clip==='q2'||clip==='q3')){
    t=.3+thrustRecovery-remaining
  }else if(hero==='Yasuo'&&clip==='qdash'){
    t=.18+whirlRecovery-remaining
  }else return
  return Math.max(0,Math.min(duration,t))
}


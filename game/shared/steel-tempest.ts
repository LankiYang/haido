// 端游斩钢闪参数。站立刺击、旋风和冲刺环斩分别使用宽、直径和半径。
// https://wiki.leagueoflegends.com/en-us/Yasuo#Steel_Tempest
export const steelTempest={
  thrust:{range:450,width:80},
  tornado:{range:1150,width:180,speed:1200},
  spin:{radius:215,attackLock:.5},
  airborne:.9,
} as const

export function thrustTime(bonusSpeed:number,tornado:boolean){
  // 客户端按固定帧采样，攻速档之间用两端的前摇线性插值。
  const progress=Math.max(0,Math.min(1,bonusSpeed*.9))
  return .35-(tornado?.07:.175)*progress
}

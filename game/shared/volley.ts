// 英雄资料的 castConeAngle 没有区分技能等级。扇面角与横向发射点由预览和碰撞共用。
// https://wiki.leagueoflegends.com/en-us/Ashe#Volley
export function volleyRays(rank:number){
  const n=6+Math.max(1,Math.min(5,rank))
  const half=(Math.floor(n/2)*4.625)*Math.PI/180
  const offsets=Array.from({length:n},(_,i)=>{
    const j=i-(n-1)/2,k=Math.abs(j)
    const x=n%2===0?(k===.5?10:12.5*(k+.5)):12.5*k
    return Math.sign(j)*Math.min(x,61.5)
  })
  return {angle:2*half,offsets,angles:offsets.map(x=>half*x/offsets[n-1]!)}
}

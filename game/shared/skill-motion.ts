// 客户端会复用渲染对象。快照已还原为完整对象，缺失键表示状态结束。
// 仅清理由 wireUnit 投影的短期技能字段，保留本地插值、骨骼和移动预测。
const phases=[
  'sustainAt','guiding','yuumiQ','yuumiR','bestFriend','friendPoints','yuumiQBuffUntil','yuumiEUntil',
  'triumph','headbutt','pulverize','resistReady','canister','granite','slamAt','clapUntil','stoneRush','teemoStealth','hunting','surpriseEnd','evilStacks','essenceCount','essenceAt','rushCount','doubleCount','windShield','windTargets','yasuoStackUntil','breath','sweepCount','yasuoFlow','witherEnd','sandEnd','crescentRadius',
  'jaxAura','jaxStacks','jaxLampUntil','jaxRUntil','empowerEnd','pulseRadius','toxic','blindEnd','spearStrikes','counterRadius',
  'jaxWUntil','alphaPath','foxOrbit','realmWarp','fluxUntil','silverMark','bombMark',
  'runeMark','requiemEnd','nextHitEnd',
]
export function syncPhases(kind:string,current:Record<string,unknown>,next:Record<string,unknown>){
  if(kind!=='units')return
  for(const field of phases){
    if(field in current&&!(field in next))delete current[field]
  }
}

// 飞行物的发射点和客户端环绕点共用同一条轨迹，按对局时间采样。
export type Point={x:number,y:number}
export type FoxOrbit={start:number,radius:number,left:number,mask:number}
export const foxFire={turn:75.92*Math.PI/180,speed:1400}
export function foxPoint(center:Point,orbit:FoxOrbit,now:number,index:number){
  // 地图的 +Y 投影朝左上，屏幕顺时针对应地图负角速度。
  const angle=index*Math.PI*2/3-(now-orbit.start)*foxFire.turn
  return {x:center.x+Math.cos(angle)*orbit.radius,y:center.y+Math.sin(angle)*orbit.radius}
}
export type RealmWarp=Point & {origin:Point,start:number,at:number,radius:number}
export type AlphaPath={start:number,at:number,targets:number[],exitRadius:number,followRange:number}
export function alphaDirection(t:Point,cursor:Point):Point|undefined{
  const dx=cursor.x-t.x,dy=cursor.y-t.y,d=Math.hypot(dx,dy)
  if(!(d>1e-5)||!Number.isFinite(d))return
  return {x:dx/d,y:dy/d}
}

// 首期对战池。自定义房仍可显式选取其他已加载的英雄。
export const launchRoles = {
  fighter:['Garen','XinZhao','Jax','Nasus'],
  skirmisher:['Yasuo','MasterYi'],
  assassin:['Ahri','Ekko'],
  mage:['Ryze','Veigar','Karthus','Lux'],
  marksman:['Ashe','Vayne','Tristana','Teemo'],
  tank:['Malphite','DrMundo'],
  support:['Alistar','Yuumi'],
} as const
export const launchPool:readonly string[] = Object.values(launchRoles).flat()

// Bots need independent lane movement. Exclude attachment-only roles here.
const manualOnly=new Set<string>(['Yuumi'])
export const botPool=launchPool.filter(id=>!manualOnly.has(id))

// A solo pick screen can predict exactly which files its worker will
// need. The worker still constructs the teams and enforces the role pool.
export function lineup(hero:string,random=Math.random,size:6|10=6,draws?:readonly number[]){
 if(!launchPool.includes(hero))throw new Error('英雄未在本期开放')
 const taken=new Set([hero])
 const fill=(candidates:readonly string[])=>{
  const open=candidates.filter(h=>!taken.has(h))
  const draw=draws?.[taken.size-1]
  const roll=draw!==undefined&&draw>=0&&draw<1?draw:random()
  const pick=open[Math.floor(roll*open.length)]!
  taken.add(pick)
  return pick
 }
 const front=[...launchRoles.fighter,...launchRoles.tank]
 const carry=[...launchRoles.marksman,...launchRoles.mage]
 const flex=[...launchRoles.assassin,...launchRoles.skirmisher,...launchRoles.support.filter(h=>!manualOnly.has(h))]
 if(size===10){
  // Two frontline slots, one marksman, one mage and one flexible pick per
  // team. The player's pick replaces a matching slot, including supports.
  const roles:readonly (readonly string[])[]=[front,front,launchRoles.marksman,launchRoles.mage,flex]
  const player=roles.findIndex(role=>role.includes(hero))
  return [...roles.filter((_,i)=>i!==(player<0?4:player)).map(fill),...roles.map(fill)]
 }
 const allies=front.includes(hero as typeof front[number])?[fill(carry),fill(flex)]:
   carry.includes(hero as typeof carry[number])?[fill(front),fill(flex)]:[fill(front),fill(carry)]
 return [...allies,fill(front),fill(carry),fill(flex)]
}

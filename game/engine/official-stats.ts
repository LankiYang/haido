import {championStats} from './champion-stats.ts'

// First level-up grants 72% of the growth stat. Each step adds 3.5
// percentage points, reaching 17 full growth increments at level 18.
export function growthFactor(level:number){
 const n=Math.min(18,Math.max(1,level))-1
 return n*(.7025+.0175*n)
}

export function officialStats(id:string,scale:number){
 const stats=championStats[id]
 if(!stats)return
 const {hp,hpGrowth,mp,mpGrowth,damage,damageGrowth,armor,armorGrowth,mr,mrGrowth,
  baseAttackSpeed,attackSpeedRatio,attackSpeedGrowth,hpRegen,hpRegenGrowth,mpRegen,mpRegenGrowth}=stats
 return {baseLevel:1,hp,hpGrowth,mp,mpGrowth,damage,damageGrowth,armor,armorGrowth,mr,mrGrowth,
  baseAttackSpeed,attackSpeedRatio,attackSpeedGrowth,hpRegen,hpRegenGrowth,mpRegen,mpRegenGrowth,
  moveSpeed:stats.moveSpeed*scale,range:stats.range*scale,noMana:mp===0}
}

import {lockAttachment} from '../kits/friendship.ts'
import {resistControl} from '../kits/mundo.ts'
import type {SimUnit} from '../world-types.ts'
import type {CastHit} from '../cast-api.ts'

export function applyControl(now:number,source:number,t:SimUnit,c:NonNullable<CastHit['control']>){
  if(c.kind==='airborne'&&t.hero?.$hero==='Malphite'&&t.dash&&t._dashPlan?.slot===3)return
  if(!Number.isFinite(c.duration)||c.duration<=0) return
  const tenacity=t._tenacity&&t._tenacity.until>now?t._tenacity.amount:0
  const d=c.kind==='airborne'?c.duration:c.duration*Math.max(0,1-tenacity)
  if(d<=0) return
  if(c.kind!=='slow'&&c.kind!=='silence'&&resistControl(now,source,t))return
  if(c.kind!=='slow'&&c.kind!=='silence'){
    lockAttachment(t)
    if(t.kind==='hero')t._pinnedBy={id:source,at:now}
  }
  switch(c.kind){
    case 'slow': {
      if((t.yiRUntil??0)>now) return
      const slows=t._slows??=new Map()
      if(t.slow>0&&!slows.size) slows.set(t.slowPercent||.45,t.slow)
      const pct=Math.min(1,Math.max(0,c.percent??.45))
      if(!pct) return
      slows.set(pct,Math.max(slows.get(pct)??0,d))
      t.slow=Math.max(t.slow,d)
      t.slowPercent=Math.max(...slows.keys())
      break
    }
    case 'root': case 'silence': case 'stun':
      t[c.kind]=Math.max(t[c.kind]??0,d)
      break
    case 'charm':
      if(d>=t.charm) t._charmSource=source
      t.charm=Math.max(t.charm,d)
      break
    case 'airborne':
      if(t.kind==='hero' && d>=t.airborne){
        t.airborneTotal=d
        t.airborneSourceId=source
      }
      t.airborne=Math.max(t.airborne,d)
      break
    case 'fear':
      if((t.fearUntil??0)<=now+d){t._fearSource=source;t.fearUntil=now+d}
      break
  }
}

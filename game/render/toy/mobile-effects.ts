import {pruneRestTracks} from './hero-animation.ts'
import type {BufferGeometry,Camera,Material,Mesh,Object3D,Scene,SkinnedMesh,Sprite,Texture,WebGLRenderer} from 'three'
import {trackActor,cullBridge,cullDecorations} from './mobile-scene.ts'

type Emitter={
 emitterName?:string,childEffectNames?:string[]
 primitive?:{__type?:string},textureUrl?:string,meshUrl?:string,skinnedMeshUrl?:string
 blendMode?:number,isGroundLayer?:boolean,alphaRef?:number,disabled?:boolean
 paletteUrl?:string,nativePaletteUrl?:string,multUrl?:string,erosionUrl?:string,distortionNormalUrl?:string,uvScrollClamp?:boolean
}
type View={
 renderer:WebGLRenderer,camera:Camera,scene:Scene
 templates:Map<string,{scene:Object3D}>
 vfx:{data?:{effects?:Record<string,{emitters:Emitter[]}>,mapping?:Record<string,Record<string,string[]>>},textures:Map<string,Texture>,meshes:Map<string,BufferGeometry>}
}
const meaningful=/signal|warn|indicator|timer|target|team|range|outline|marker|core|arrow|bolt|missile|ring|impact|beam|shield|telegraph|decal|ground_\d/i

// Keep a small set of shader variants in the renderer's program cache for
// the lifetime of this arena. The temporary group never enters the scene.
// A real particle can still use any other variant on demand.
export class MobileEffects{
 pruneRestTracks=pruneRestTracks
 private mobile:boolean
 constructor(mobile=false){this.mobile=mobile}
 // Apply the offset to the shared projection so picking and aiming use
 // the same camera. Leave overview and manually panned views unchanged.
 followTeam:number|null=null
 viewOffset(overview:boolean){
  if(!this.mobile||overview||this.followTeam===null)return .05
  return this.followTeam===0?-.09:.13
 }
 trackActor=trackActor
 cullBridge=cullBridge
 cullDecorations=cullDecorations
 private copies=new WeakMap<object,Map<Emitter,number>>()
 private accents=new WeakMap<object,number>()
 private accentType=new WeakMap<Emitter,boolean>()
 private accent(e:Emitter){
  const known=this.accentType.get(e)
  if(known!==undefined)return known
  const name=e.emitterName??''
  const extra=!e.childEffectNames?.length&&!e.skinnedMeshUrl&&
   !meaningful.test(name)&&
   !/Beam|Ray|Attached/.test(e.primitive?.__type??'')&&
   /smoke|spark|flash|glow|bokeh|snow|dust|flare|projectedlight|refraction|prettiness|overlay|groundlight|inner_light|trail[2-9]/i.test(name)
  this.accentType.set(e,extra)
  return extra
 }
 skip(instance:object,e:Emitter,total:number,essential=false){
  if(essential||e.childEffectNames?.length||e.skinnedMeshUrl||/Beam|Attached/.test(e.primitive?.__type??''))return false
  const active=this.copies.get(instance)
  if(!active?.size||e.primitive?.__type?.includes('Trail'))return false
  const count=active.get(e)??0
  if(this.mobile){
   // Keep a distinct first layer for every missile and impact. A crowd of
   // unrelated spells must never exhaust a shared quota for new missiles.
   if(count>=(total>=34?1:2))return true
   if(e.primitive?.__type?.includes('Ray')||meaningful.test(e.emitterName??''))return false
   if(total>=18&&this.accent(e))return true
   if(total>=30&&!e.isGroundLayer&&!e.meshUrl){
    if(active.size>=(total>=50?2:3))return true
   }
  }
  // Every spell instance (including every arrow) gets its own first
  // layer. Shed only secondary accents when several spells overlap.
  if(total>=48&&this.accent(e)){
   const limit=total>=130?0:total>=85?1:2
   if((this.accents.get(instance)??0)>=limit)return true
  }
  return count>=(total>=72?1:total>=40?2:4)
 }
 // Three's clone marks the shared image dirty even when only UVs differ.
 // Keep the new texture's version but preserve the immutable source revision.
 clone(base:Texture){
  const revision=base.source.version
  const copy=base.clone()
  if(copy.source===base.source)base.source.version=revision
  return copy
 }
 add(instance:object,e:Emitter){
  let active=this.copies.get(instance)
  if(!active)this.copies.set(instance,active=new Map())
  active.set(e,(active.get(e)??0)+1)
  if(this.accent(e))this.accents.set(instance,(this.accents.get(instance)??0)+1)
 }
 release(instance:object,e:Emitter){
  const active=this.copies.get(instance)
  const count=active?.get(e)
  if(!active||!count)return
  if(count===1)active.delete(e)
  else active.set(e,count-1)
  if(this.accent(e))this.accents.set(instance,(this.accents.get(instance)??1)-1)
 }
 private warmScene?:Scene
 private idle=new Map<Emitter,Texture>()
 private warmed=false
 // Pay for the most common base textures while the match is loading.
 // Cycle through heroes and abilities instead of filling the pool with
 // one ultimate. Warm copies share the same bounded pool as released FX.
 async prime(view:View,heroes:string[]){
  const {renderer,vfx}=view
  const {effects,mapping}=vfx.data??{}
  if(!this.mobile||this.warmed||!effects||!mapping||!renderer.initTexture)return
  this.warmed=true
  const queues:Emitter[][]=[]
  const keys=new Set<string>()
  for(const hero of heroes)for(const slot of ['attack','q','w','e','r']){
   const names=mapping[hero]?.[slot]
   if(!Array.isArray(names))continue
   for(const key of names)if(effects[key]&&!keys.has(key)){
    keys.add(key)
    queues.push(effects[key]!.emitters)
   }
  }
  const seen=new Set<Texture>()
  for(let i=0;queues.some(q=>i<q.length);i++)for(const queue of queues){
   const e=queue[i]
   if(!e?.textureUrl||e.disabled||e.uvScrollClamp||e.skinnedMeshUrl||e.distortionNormalUrl||this.accent(e))continue
   const base=vfx.textures.get(e.textureUrl)
   if(!base||seen.has(base)||this.pixels+area(base)>2*1048576)continue
   const tex=this.clone(base)
   if(!this.recycle(e,tex)){tex.dispose();continue}
   seen.add(base)
   renderer.initTexture(tex)
   if(seen.size>=156)return
   if(seen.size%24===0)await new Promise<void>(resolve=>setTimeout(resolve,0))
   if(!this.warmed)return
  }
 }
 private pendingTime=0
 private phase=0
 // Keep input on RAF. Only decimate very fast displays, carrying elapsed
 // animation time forward separately from the fractional refresh phase.
 sceneStep(dt:number){
  if(!this.mobile||dt<=0){
   this.pendingTime=this.phase=0
   return dt
  }
  this.pendingTime+=dt
  this.phase+=dt
  if(dt<.012&&this.phase<1/60-.0006)return null
  this.phase=dt>=.012?0:Math.max(-.0006,this.phase-1/60)
  const step=this.pendingTime
  this.pendingTime=0
  return step
 }
 private pixels=0
 private level=0
 private previous=0
 private interval=0
 // Only age effects which were already on screen. The first frame and
 // emission rate still use the animation step, avoiding catch-up bursts.
 lifetimeStep(dt:number){
  return dt>=.05?Math.max(dt,Math.min(.25,this.interval)):dt
 }
 private elapsed=0
 private samples=0
 private slow=0
 private recovery=0
 get dpr(){return this.level===0?1.25:this.level===1?1:.9}
 get budget(){return this.level===0?144:this.level===1?112:84}

 // Measure actual frame intervals, independent of game speed. A single
 // decode, a pause or a background tab must not cause a resolution drop.
 // Drop one step at a time, recover only after five smooth windows.
 frame(now:number){
  const delta=now-this.previous
  const fresh=!this.previous
  this.previous=now
  this.interval=0
  if(fresh||!now||delta>500||delta<=0){
   this.samples=this.slow=this.elapsed=this.recovery=0
   return
  }
  this.interval=delta/1000
  this.samples++
  this.elapsed+=delta
  if(delta>(this.level===0?25:37))this.slow++
  if(this.elapsed<800||this.samples<5)return
  if(this.slow*2>=this.samples){
   this.level=Math.min(2,this.level+1)
   this.recovery=0
  }else if(this.level>0&&this.elapsed/this.samples<(this.level===2?27:19)&&this.slow*10<this.samples){
   if(++this.recovery>=5){
    this.level--
    this.recovery=0
   }
  }else this.recovery=0
  this.samples=this.slow=this.elapsed=0
 }
 // Each live particle needs its own UV transform. Reusing a released
 // clone avoids invalidating a shared image and regenerating mipmaps.
 take(e:Emitter,base:Texture){
  const tex=this.idle.get(e)
  if(tex?.source===base.source){
   this.drop(e,tex)
   tex.offset.copy(base.offset)
   tex.repeat.copy(base.repeat)
   tex.center.copy(base.center)
   tex.rotation=base.rotation
   tex.matrixAutoUpdate=base.matrixAutoUpdate
   tex.matrix.copy(base.matrix)
   return tex
  }
 }
 private drop(e:Emitter,tex:Texture){
  this.idle.delete(e)
  this.pixels-=area(tex)
 }
 recycle(e:Emitter,tex:Texture){
  const size=area(tex)
  // Only one idle clone per emitter. Keeping every copy of a burst would
  // evict the whole texture set just before the next cast.
  if(!e.textureUrl||!size||size>262144||this.idle.has(e))return false
  this.idle.set(e,tex)
  this.pixels+=size
  while(this.pixels>3*1048576||this.idle.size>192){
   const [owner,oldest]=this.idle.entries().next().value!
   this.drop(owner,oldest)
   oldest.dispose()
  }
  return true
 }
 clear(){
  this.warmed=false
  this.copies=new WeakMap()
  this.accents=new WeakMap()
  this.level=0
  this.frame(0)
  for(const tex of this.idle.values())tex.dispose()
  this.idle.clear()
  this.pixels=0
 }
 async prepare(view:View,independent:(name:string)=>boolean,create:(e:Emitter,texture:Texture,sprite:boolean,colors:number,name:string)=>Mesh|Sprite,outline?:Material){
  const {renderer,camera,scene,vfx}=view
  if(this.warmScene||!vfx.data?.effects||!renderer.compileAsync)return
  // A rare shader on an ability's primary missile or target can otherwise
  // lose its place to variants used only by ambient / secondary effects.
  const primary=new Set<string>()
  for(const slots of Object.values(vfx.data.mapping??{})){
   for(const slot of ['attack','q','w','e','r']){
    const names=slots[slot]
    if(Array.isArray(names))for(const key of names)if(key)primary.add(key)
   }
  }
  const choices=new Map<string,{e:Emitter,tex:Texture,sprite:boolean,colors:number,name:string,n:number,primary:boolean}>()
  for(const [name,effect] of Object.entries(vfx.data.effects)){
   const main=primary.has(name)
   for(const e of effect.emitters){
    if(!e.textureUrl||e.disabled||e.skinnedMeshUrl||e.distortionNormalUrl)continue
    const tex=vfx.textures.get(e.textureUrl)
    if(!tex)continue
    const shape=e.primitive?.__type??'VfxPrimitiveCameraQuad'
    if(/Attached/.test(shape))continue
    const sprite=!(e.meshUrl&&vfx.meshes.has(e.meshUrl))&&!e.isGroundLayer&&!/Beam|Ray|ArbitraryQuad|Trail/.test(shape)
    const colors=shape.includes('Trail')?4:(e.meshUrl&&vfx.meshes.get(e.meshUrl)?.getAttribute('color')?.itemSize)||0
    const opaque=e.blendMode===3&&(!!e.meshUrl||shape.includes('Mesh'))
    const alpha=!!e.alphaRef||e.blendMode===3&&!opaque
    const mult=!!e.multUrl&&vfx.textures.has(e.multUrl)
    const key=[sprite,colors,premultiply(e.blendMode),opaque,alpha,!!e.paletteUrl&&vfx.textures.has(e.paletteUrl),
     !!e.nativePaletteUrl&&vfx.textures.has(e.nativePaletteUrl),mult,!!e.erosionUrl&&vfx.textures.has(e.erosionUrl),mult&&independent(name)].join('/')
    const old=choices.get(key)
    if(old){old.n++;old.primary||=main}
    else choices.set(key,{e,tex,sprite,colors,name,n:1,primary:main})
   }
  }
  const group=scene.clone(false)
  const sorted=[...choices.values()].sort((a,b)=>Number(b.primary)-Number(a.primary)||b.n-a.n)
  for(const {e,tex,sprite,colors,name} of sorted.slice(0,56)){
   const item=create(e,tex,sprite,colors,name)
   item.frustumCulled=false
   group.add(item)
  }
  // The two common on-hit overlays use the skinned vertex shader even
  // though they share the same fragment code as a regular mesh.
  const model=[...view.templates.values()].map(t=>t.scene.getObjectByProperty('isSkinnedMesh',true))
   .find(m=>m!==undefined) as SkinnedMesh|undefined
  const tex=sorted[0]?.tex
  // Use the same skinned material that target selection will reuse in play.
  if(model&&outline){
   const skin=model.clone(false)
   skin.material=outline
   skin.frustumCulled=false
   group.add(skin)
  }
  if(model&&tex){
   for(const multUrl of [undefined,sorted[0]!.e.textureUrl]){
    const material=create({blendMode:1,multUrl},tex,false,0,'').material
    const skin=model.clone(false)
    skin.material=material
    skin.frustumCulled=false
    group.add(skin)
   }
  }
  await renderer.compileAsync(group,camera)
  // The renderer discovers uniforms lazily at first draw, even after
  // compileAsync. Render only one pixel before the arena becomes visible.
  if(!renderer.getScissorTest()){
   renderer.setScissor(0,0,1,1)
   renderer.setScissorTest(true)
   try{renderer.render(group,camera)}
   finally{
    renderer.setScissorTest(false)
    renderer.setScissor(0,0,renderer.domElement.width/renderer.getPixelRatio(),renderer.domElement.height/renderer.getPixelRatio())
   }
  }
  this.warmScene=group
 }
 premultiply=premultiply
}

function premultiply(mode=0){
 return mode===0||mode===2||mode===5||mode===6||mode===7
}

function area(tex:Texture){
 const img=tex.image as {width:number,height:number}|undefined
 return img?img.width*img.height:0
}

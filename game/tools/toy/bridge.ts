// Isolate the original desktop bundle. These guards deliberately fail the
// build if an upstream change alters the input, camera or socket interface.
export function toyBridge(source:string,art:Record<string,[number,number]>){
 let js=source
 const once=(before:string,after:string)=>{
  if(js.split(before).length!==2)throw Error('Toy 客户端接口变动，需核对 '+before)
  js=js.replace(before,()=>after)
 }
 // The simulation already runs off the main thread. Synchronous message
 // delivery here keeps welcome, the final snapshot and rematches ordered.
 // A death hand is valid at the place of death and at the respawn point.
 // Only the server decides when another milestone can be redeemed.
 once('e.alive!==!1&&i.winner==null&&e.augmentSpawnWindow!==!1&&mg(i,e)',
      'i.winner==null&&e.augmentSpawnWindow===!0&&!!e.augmentOffers?.length')
 once('onOpen:()=>{m0||(rt=!0),Yt.stop()},onClose:()=>{m0||(rt=!1),fl=performance.now(),Yt.setEnabled(_l)}',
      'onOpen:()=>{it.cancel()},onClose:()=>{}')
 once('function L5(i,e=globalThis)','function L5(i,e={})')
 // Match the rate used by the simulation, including growth and item passives.
 once('(2+(t.itemRegen||0))','(t.hpRegenPerSecond??0)')
 once('(9+(t.itemManaRegen||0))','(t.mpRegenPerSecond??0)')
 once('Math.floor(t.mp)+" / "+t.maxMp','Math.round(t.mp)+" / "+Math.round(t.maxMp)')
 once('${Math.ceil(i.hp)} / ${i.maxHp}','${Math.ceil(i.hp)} / ${Math.ceil(i.maxHp)}')
 once('${Math.floor(i.mp)} / ${i.maxMp}','${Math.round(i.mp)} / ${Math.round(i.maxMp)}')
 once('this.send({type:"ping",at:Date.now()}),3e3','this.send({type:"ping",at:Date.now()}),1e3')
 once('new WebSocket(t6(t.origin))','globalThis.Sea.socket()')
 // Resolve wire references without building a list of [key, value] pairs
 // or recursively calling the decoder for every number on every unit.
 once('let n={};for(let[l,s]of Object.entries(i))n[l]=er(s,e,t,a+1);return n',
      'let n={};for(const l in i){const s=i[l];n[l]=s!==null&&typeof s==="object"?er(s,e,t,a+1):s}return n')
 // The private wire snapshot has a single owner. Ef creates separate
 // objects for the interpolated scene, so unit patches can update the
 // wire row in place instead of copying hundreds of unchanged fields.
 once('let o={...l.get(s.id),...s.set};for(let r of s.remove)',
      'let o=a==="units"?Object.assign(l.get(s.id)??{},s.set):{...l.get(s.id),...s.set};for(let r of s.remove)')
 // Unchanged combat events survive in the rolling wire history. Resolve
 // them again if a referenced actor despawns or is replaced. Events with
 // arbitrary nested references always take the normal decoder.
 once('function Ef(i,e,t){let a=a6(t)',
      `const seaEvents=new WeakMap;
       function seaEvent(raw,refs,heroes){
        const cached=seaEvents.get(raw)
        if(cached&&cached.source===(refs.units.get(raw.source.$unit)??null)&&
           (!raw.target||cached.target===(refs.units.get(raw.target.$unit)??null)))return cached
        const event=er(raw,refs,heroes,1)
        if(!raw.source?.$unit||raw.target&&!raw.target.$unit)return event
        for(const k in raw)if(k!=="source"&&k!=="target"&&raw[k]&&typeof raw[k]==="object")return event
        seaEvents.set(raw,event)
        return event
       }
       function Ef(i,e,t){let a=a6(t)`)
 once('i[o]=er(e[o]??[],n,a);for(let o of["time","wave"',
      'i[o]=o==="combatEvents"?(e[o]??[]).map(raw=>seaEvent(raw,n,a)):er(e[o]??[],n,a);for(let o of["time","wave"')
 // The Toy hero selector owns its portraits. The hidden legacy lobby
 // would fetch the entire desktop roster when a network room arrives.
 once('function b9(){if(v9())','function b9(){if(!globalThis.Sea&&v9())')
 // Both generations of combat audio use player distance, independently
 // of camera visibility. Share one mobile mixer across the two paths.
 once('this.createAudio=t||(l=>new Audio(l))',
      'this.createAudio=t||(l=>globalThis.Sea.combatAudio?.create(l)??new Audio(l))')
 once('let l=new Audio(e);if(l.volume=',
      'let l=(!a&&n==="fx"?globalThis.Sea.combatAudio?.create(e):null)??new Audio(e);if(l.volume=')
 once('stop(){this.classic.stop(),this.mfUltSounds',
      'stop(){globalThis.Sea.combatAudio?.stop(),this.classic.stop(),this.mfUltSounds')
 // Cannon aiming is drawn in the world. Its old transparent overlay
 // does nothing except clear the entire viewport on every frame.
 once('let a=document.createElement("canvas");a.style.cssText="position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:21",document.body.append(a);let n=a.getContext("2d"),l=document.createElement("div")',
      'let l=document.createElement("div")')
 once('a.hidden=!i.playing()||i.blocked(),(a.width!==innerWidth||a.height!==innerHeight)&&(a.width=innerWidth,a.height=innerHeight),n?.clearRect(0,0,a.width,a.height),m){for(let de of r)',
      'm){for(let de of r)')
 // Use the authoritative roster for rooms too. Transfer ahead of the
 // model/texture queues, without turning up simultaneous GLB parsing.
 once('!await $6([$i.id])','!await $6([...new Set([$i.id,...i.scoreboard.map(row=>row.hero)])])')
 once('async load(e=Qf){if(this.initialize()', 'async load(e=Qf){if(!this.ready)globalThis.Sea.stageBattle(e);if(this.initialize()')
 // Read packed meshes in place instead of creating an object URL and
 // asking fetch to read our own bytes back hundreds of times per match.
 once('let s=SS(e,l),o=URL.createObjectURL',
      'if(e.endsWith(".json")||e.endsWith(".glb"))return{bytes:l,release(){}};let s=SS(e,l),o=URL.createObjectURL')
 once('this.animatedMeshes.set(m,await new v0().loadAsync(u))',
      'this.animatedMeshes.set(m,p.bytes?await new v0().parseAsync(p.bytes.slice().buffer,""):await new v0().loadAsync(u))')
 once('let d=await fetch(u);if(!d.ok)throw new Error("Native particle mesh unavailable");let _=await d.json(),h=new qt',
      'let _;if(p.bytes)_=globalThis.Sea.decodeMesh(p.bytes);else{let d=await fetch(u);if(!d.ok)throw new Error("Native particle mesh unavailable");_=await d.json()}let h=new qt')
 once('new v0().loadAsync("assets/vfx/jinxmine.glb")',
      'fetch("assets/vfx/jinxmine.glb").then(r=>{if(!r.ok)throw Error("Trap unavailable");return r.arrayBuffer()}).then(bytes=>new v0().parseAsync(bytes,""))')
 // Running the legacy DOM progress renderer for each texture floods the
 // main thread with identical updates. Keep model progress and final events.
 once('o++,globalThis.AramLoadProgress?.progress("vfx",o,s),o%5===0&&this.onStatus',
      'o++,o%24===0&&globalThis.AramLoadProgress?.progress("vfx",o,s),o%24===0&&this.onStatus')
 // Pointer taps still use explicit hitTest. The hover loop alone could
 // force a whole scene update and CPU skinning for every actor in a pile.
 once('function iD(){if(!ze)return;','function iD(){if(!ze||globalThis.Sea.touch)return;')
 once('Pn.animate(q.time),cD.update()','globalThis.Sea.touch||Pn.animate(q.time),cD.update()')
 // This HUD is hidden on touch. Keep respawn/announcer and skill upgrades,
 // but avoid rebuilding the desktop target panel and status bars.
 once('Jf.game!==q&&(Mn=null,c0=null),Jf.update(q,c0?.alive?c0:Mn,ze),re("shopDialog")',
      'globalThis.Sea.touch||(Jf.game!==q&&(Mn=null,c0=null),Jf.update(q,c0?.alive?c0:Mn,ze),re("shopDialog")')
 once('),re("respawn").textContent=i.alive?', ')),re("respawn").textContent=i.alive?')
 once('Pn.update(),Eu.update(q),Eu.updateConnection(m0?nt:null),g9.update(q,ze)',
      'globalThis.Sea.touch||(Pn.update(),Eu.update(q),Eu.updateConnection(m0?nt:null)),g9.update(q,ze)')
 // The stick streams destinations while held. Suppress only its click VFX,
 // keeping navigation, prediction, wire messages and discrete clicks intact.
 once('i.move=(t,a)=>{if(!Number.isFinite(t)', 'i.move=(t,a,source)=>{if(!Number.isFinite(t)')
 once('if(n){af(i,t,a);let l=i.navigation?', 'if(n){if(source!=="joystick")af(i,t,a);let l=i.navigation?')
 // A tower can push the authoritative destination away from every stick
 // sample. Each refresh starts a fresh prediction, so waiting for a matching
 // destination (or the 500 ms timeout) can let the model walk through it.
 // Apply the existing position correction on these samples as well.
 once('i.predictedMove={...l,age:0,confirmed:!1}',
      'i.predictedMove={...l,age:0,confirmed:!1,joystick:source==="joystick"}')
 once('if(i.walk(a,c,Math.min(e,.05)),c.confirmed){',
      'if(i.walk(a,c,Math.min(e,.05)),c.confirmed||c.joystick){')
 // Use a continuous stride across short gaps between position samples.
 once('let b=c===0?!!d.moving:S;', 'let b=c===0?!!d.moving:p.kind==="hero"?globalThis.Sea.movingPose(d,S,c):S;')
 once('let o=a?0:n?1/20:1/30;', 'let o=a?0:n?1/20:globalThis.blockCharacters?.has(i.name)?1/75:1/30;')
 const fade='e.current!==o?(e.current&&e.current.fadeOut(t==="attack"||e.state==="attack" ? .055 : .12),o.reset().fadeIn(t==="attack"||e.state==="attack" ? .055 : .12).play()):r||o.reset().play()'
 once(fade,'globalThis.blockCharacters?.has(e.name)?o=globalThis.Sea.beginPose(e,o,s,r):('+fade+')')
 once('o.setEffectiveWeight(1);let c=o.getClip()', 'globalThis.blockCharacters?.has(e.name)||o.setEffectiveWeight(1);let c=o.getClip()')
 once('d.mixer.update(I)),d.lastX=', 'd.blend&&globalThis.Sea.advancePose(d,I),d.mixer.update(I)),d.lastX=')
 // The worker holds an ordinary attack for min(clip, period). Stretching
 // short clips over the full period cuts them off before contact. Preserve
 // alternate attacks, empowered skills and the existing mixer fade.
 once('let c=o.getClip().duration,m=hS(e.name,t)',
      'let c=o.getClip().duration;if(t==="attack"&&s==="attack"&&globalThis.blockCharacters?.has(e.name))n=Math.min(c,n);let m=hS(e.name,t)')
 // The block bridge already animates four green health crosses and hides
 // them during cooldown. Keep the actual pickup effect and heal telegraph.
 once('if(m&&!c.idle){let p={...t.host(o.x,o.y),height:0,worldY:o.worldY,sampleBirth:!0,seedParticles:!0,relic:!0};c.idle=t.emit(a.idle,p,60)}m&&c.idle&&(c.idle.duration=c.idle.age+60),','')
 // Leave room for missiles, area indicators, trails and hit confirmations.
 // Only the engine's repeating cosmetic emitters use this rate multiplier.
 once('this.cosmeticBudget=PS((e.units||[])','this.cosmeticBudget=globalThis.Sea.effects?.budget??PS((e.units||[])')
 // Retire old effects on elapsed time, without speeding up combat,
 // emitting missed frames or skipping the birth frame of a new hit.
 once('for(let l of this.instances){l.host.follow?.hero?.id==="Jhin"',
      'const seaAge=globalThis.Sea.effects?.lifetimeStep(t)??t;for(let l of this.instances){l.host.follow?.hero?.id==="Jhin"')
 once('l.age+=t,l.host.follow?.life!==void 0','l.age+=l.age>0?seaAge:t,l.host.follow?.life!==void 0')
 once('for(let l of this.particles)this.updateParticle(l,t),',
      'for(let l of this.particles)this.updateParticle(l,l.clock>0?seaAge:t),')
 // Only resize the WebGL backing buffer. HUD, pointer coordinates and
 // projection use the original CSS size on all devices.
 once('l.animations=l.animations.filter(u=>!w0(u.name)),l.scene.traverse',
      'l.animations=l.animations.filter(u=>!w0(u.name)),globalThis.Sea.effects.pruneRestTracks(l.scene,l.animations),l.scene.traverse')
 // setViewOffset updates the projection. Both calls in a frame use the
 // same view. Update the projection once before input and drawing.
 once('Be.ready&&(Be.map.updateCamera({w:Nt,h:$t,cam:ft,zoom:hl},!ze),Be.camera=Be.map.camera),eD()',
      'Be.ready&&(globalThis.Sea.effects.followTeam=ze&&!ka&&en===null&&!ci.active?q.player.team:null,Be.map.updateCamera({w:Nt,h:$t,cam:ft,zoom:hl},!ze),Be.camera=Be.map.camera),eD()')
 once('this.camera.setViewOffset(e,t,0,t*.05,e,t),this.camera.updateProjectionMatrix(),this.camera.updateMatrixWorld(!0)',
      'this.camera.setViewOffset(e,t,0,t*globalThis.Sea.effects.viewOffset(l),e,t),this.camera.updateMatrixWorld(!0)')
 once('this.map.updateCamera({w:t,h:a,cam:s,zoom:o},r),this.camera=this.map.camera',
      'this.camera=this.map.camera')
 // Prepare one distant character per scene pass to avoid cloning a
 // whole opposing team on the first frame they enter vision.
 once('let m=new Set;for(let p of e.units){if(!p.alive',
      'let seaPrepared=false,m=new Set;for(let p of e.units){if(!p.alive')
 once('p!==e.player&&Math.hypot(p.x-s.x,p.y-s.y)>900)continue;',
      'p!==e.player&&Math.hypot(p.x-s.x,p.y-s.y)>900){if(seaPrepared)continue;seaPrepared=true}')
 once('overview:!ze},ze&&!rt?e:0);Yt.classic.particles','overview:!ze},seaDt);Yt.classic.particles')
 once('let n=Be.render(q,{w:Nt,h:$t,dpr:Rn,zoom:La',
      'let seaDt=globalThis.Sea.effects.sceneStep(ze&&!rt?e:0),n=seaDt===null?Be.renderer.domElement:Be.render(q,{w:Nt,h:$t,dpr:Math.min(Rn,globalThis.Sea.effects?.dpr??Rn),zoom:La')
 // Multi-shot spells can emit hundreds of identical smoke and snow puffs.
 // Every projectile still gets its first particle unconditionally. Only
 // space out subsequent decorative repeats, never the beam or trail mesh.
 once('p.time+=t*h;let y=Math.min(3,Math.floor(p.time))',
      `if(_&&!l.host.signal&&!l.host.relic&&
       !/Beam|Ray|Mesh|Trail/.test(c.primitive?.__type||"")&&Number(kt(c.bindWeight,0,0))<=.5)
        h*=this.particles.length>130 ? .24 : .45;
       p.time+=t*h;let y=Math.min(3,Math.floor(p.time))`)
 // Limit overlapping duplicates before allocating a texture or material.
 // Emitters treat true as a consumed burst. Retrying rejected one-shots
 // each frame delays old sparks into the next volley.
 once('let r=t.primitive?.__type||"VfxPrimitiveCameraQuad",c=r==="VfxPrimitiveBeam"',
      'if(globalThis.Sea.effects?.skip(e,t,this.particles.length,e.host.signal||e.host.relic))return true;let r=t.primitive?.__type||"VfxPrimitiveCameraQuad",c=r==="VfxPrimitiveBeam"')
 once('x.frustumCulled=!1,x.renderOrder=/^(Mordekaiser',
      'x.frustumCulled=globalThis.Sea.touch&&f,x.renderOrder=/^(Mordekaiser')
 // These are small transient VFX maps. Building the entire mip chain at
 // first contact repeatedly stalls mobile GL. Map and character art keep it.
 once('d.colorSpace=ot,d.wrapS=d.wrapT=da,this.textures.set(m,d)',
      'd.colorSpace=ot,d.wrapS=d.wrapT=da,globalThis.Sea.touch&&(d.minFilter=_a,d.generateMipmaps=false),this.textures.set(m,d)')
 once('this.vfx.ensureHeroes(e)]),this.onStatus(',
      'this.vfx.ensureHeroes(e)]),await globalThis.Sea.effects.prime(this,e).catch(err=>console.warn("贴图预热失败",err)),this.onStatus(')
 once('this.renderer=new Ho({alpha:!0,antialias:!0,stencil:!0',
      'this.renderer=new Ho({alpha:!globalThis.Sea.touch,antialias:!globalThis.Sea.touch,stencil:!0')
 once('this.records.set(p.id,d),this.world.add(d.root)',
      'this.records.set(p.id,d),this.world.add(d.root),(p.kind==="hero"||p.kind==="minion")&&globalThis.Sea.effects?.trackActor(d.root)')
 once('for(let a of this.decorations)a.mixer.update(e)',
      'for(let a of this.decorations)if(a.root.visible)a.mixer.update(e)')
 once('globalThis.__hxOutline?.(this,e,At)',
      'globalThis.Sea.effects?.cullBridge(this.map.terrain,this.viewFrustum,Ut),globalThis.Sea.effects?.cullDecorations(this),globalThis.__hxOutline?.(this,e,At)')
 // A single refraction particle used to send the entire world through
 // another color target, compiling a second family of shaders mid-fight.
 // Skip pure refraction masks. Mixed emitters retain their art.
 once('t9(t)&&!this.textures.has(t.distortionNormalUrl)',
      't9(t)')
 once('this.distortion.configure(S,t,this.textures),','')
 once('this.vfx.distortion.render(this.renderer,this.scene,this.camera,this.vfx.particles)',
      'this.renderer.render(this.scene,this.camera)')
 // Keep a bounded set of unused WebGL programs per renderer. Short-lived
 // particles often reuse a program a few frames after its last release.
 once('function x(v,D){let P;for(let M=0,F=m.length;M<F;M++){let H=m[M];if(H.cacheKey===D){P=H,++P.usedTimes;break}}',
      `const seaPrograms=new Set();
       function x(v,D){let P;for(let M=0,F=m.length;M<F;M++){let H=m[M];if(H.cacheKey===D){
        if(!H.usedTimes)seaPrograms.delete(H);
        P=H,++P.usedTimes;break}}`)
 once('function C(v){if(--v.usedTimes===0){let D=m.indexOf(v);m[D]=m[m.length-1],m.pop(),v.destroy()}}',
      `function seaDiscard(v){seaPrograms.delete(v);let D=m.indexOf(v);m[D]=m[m.length-1],m.pop(),v.destroy()}
       function C(v){if(--v.usedTimes!==0)return;
        seaPrograms.add(v);
        if(seaPrograms.size>24)seaDiscard(seaPrograms.values().next().value)
       }`)
 once('function I(){r.dispose()}return{getParameters:y,getProgramCacheKey:f',
      'function I(){for(const v of seaPrograms)seaDiscard(v);r.dispose()}return{getParameters:y,getProgramCacheKey:f')
 // BLEND_* draw state is set separately. The only shader distinction for
 // these modes is whether the fragment RGB is multiplied by alpha.
 once('["native-vfx",e.blendMode||0,!!a,!!n,!!l]',
      '["native-vfx",globalThis.Sea.effects?.premultiply(e.blendMode)??(e.blendMode||0),!!a,!!n,!!l]')
 // Transparent double-sided meshes otherwise take two passes per particle.
 once('this.owner.world.add(x),this.particles.push(O)',
      'S.forceSinglePass=true,globalThis.Sea.effects.add(e,t),this.owner.world.add(x),this.particles.push(O)')
 once('_=o.clone();t.uvScrollClamp&&(_.wrapS=_.wrapT=pa),t.skinnedMeshUrl&&(_.flipY=!1),_.needsUpdate=!0;',
      `_=globalThis.Sea.effects.take(t,o);if(!_){
       _=globalThis.Sea.effects.clone(o);t.uvScrollClamp&&(_.wrapS=_.wrapT=pa),t.skinnedMeshUrl&&(_.flipY=!1)
      }`)
 once('e.material.dispose(),e.texture.dispose(),e.ribbon&&e.ribbon.geometry.dispose()',
      `globalThis.Sea.effects?.release(e.instance,e.e),e.material.dispose(),(!this.classicResetting&&!e.attached&&!e.animated&&!e.ribbon&&
       globalThis.Sea.effects?.recycle(e.e,e.texture))||e.texture.dispose(),e.ribbon&&e.ribbon.geometry.dispose()`)
 // Compile common shaders with the in-bundle Three constructors, fog and
 // VFX hooks before the worker starts. No particle or combat events fire.
 once('this.map.setupDecorations(this),this.ready=!0',`
 this.map.setupDecorations(this),
 await globalThis.Sea.effects?.prepare(this,En,(em,tex,sprite,colors,name)=>{
  const opts={map:tex,color:16777215,opacity:1,...c9(em.blendMode)}
  const mat=sprite?new _n(opts):new At({...opts,side:_t,vertexColors:!!colors})
  mat.forceSinglePass=true
  m9(mat,em,this.vfx.textures)
  a9(mat,em)
  l9(mat,em,this.vfx.textures)
  QS(mat,em,this.vfx.textures,name)
  if(sprite)return new jn(mat)
  const geometry=colors?U6.clone():U6
  if(colors)geometry.setAttribute("color",new Ut(new Float32Array(geometry.attributes.position.count*colors).fill(1),colors))
  return new xt(geometry,mat)
 },globalThis.__hxOutlineMaterial?.(At)).catch(err=>console.warn('特效预热失败',err)),this.ready=!0`)
 once('fetch(t.origin+"/api/rooms"','fetch("./rooms.json"')
 once('this.visitorReady=b1().then(o=>(this.visitor=o,o))','this.visitorReady=Promise.resolve()')
 once('localStorage.setItem(Cf,e)','void 0')
 once('localStorage.setItem(bf(this.region),e.token)','void 0')
 once('localStorage.getItem(bf(t.id))','""')
 once('this.sharedNickname.current()||e.name','e.name')
 once('this.sharedNickname.remember(n)','void 0')
 once('this.syncSharedNickname(),this.connecting=!1','this.connecting=!1')
 once('../bootstrap/vfx-on-demand-','./lol-assets/bootstrap/vfx-on-demand-')
 once('new URL("/lol-assets/cannon-r20260924-1/",location.origin)',
      'new URL("./lol-assets/cannon-r20260924-1/",document.baseURI)')
 js=js.replaceAll('"/game-static/','"./game-static/').replaceAll('"/lol-assets/','"./lol-assets/')
 once('Eu.frame(i);let e=Math.min((i-fl)/1e3,.05);','Eu.frame(i);let e=globalThis.Sea.frozen?0:Math.min((i-fl)/1e3,.05);')
 once('watchStateGap(e=performance.now()){','watchStateGap(e=performance.now()){if(globalThis.Sea.frozen)return;')
 once('re("resultDialog").showModal()','void 0')
 once('function D9(){','function D9(){return globalThis.Sea.menu()}function oldMenu(){')
 // The app synchronously owns its menu pause. A delayed desktop shop
 // close event can run while the menu is open, otherwise leaving the
 // old pause flag set until a later frame and eating the first click.
 once('rt=!!document.querySelector("dialog[open]:not(#shopDialog)")',
      'rt=!!document.querySelector("dialog[open]:not(#shopDialog):not(#sea-modal):not(#augmentDialog)")')
 once('function rr(){','function rr(){if(globalThis.Sea.shop())return;')
 // The old optional announcer pack is absent from the supplied project.
 // Reuse local short stingers. The engine still shows the actual kill text.
 once('../r20260930-kill-confirm-1/kill-confirm.mp3','./assets/audio/HUD-sfx-skill-upgrade.mp3')
 js=js.replace(/\.\.\/r20260913-kill-audio-1\/(ally|self|enemy)-[a-z0-9]+\.mp3/g,(_,side)=>
  './assets/audio/KiwiUI-augment-'+(side==='enemy'?'silver':side==='ally'?'gold':'prismatic')+'.mp3')
 if(js.includes('"../r2026'))throw Error('发现包外音频引用')
 // Preserve the original HUD sprites byte for byte. Load the always-used
 // pieces in one request. Hero-specific UI and spells stay on demand.
 const covered=new Set<string>()
 js=js.replace(/"(assets\/hud\/[\w-]+\.png)"/g,(literal,path:string)=>{
  if(!art[path])return literal
  covered.add(path)
  return 'globalThis.Sea.art['+literal+']'
 })
 if(covered.size!==Object.keys(art).length)throw Error('HUD 素材引用有变动')
 once('n.src=a.sprite+"?v=player-hud-2"','n.src=a.sprite')
 // The center of a binding card belongs to Q/W/E/R. Expose an
 // unambiguous confirm affordance on the existing native pick button.
 once('l.append(s),P0(e)){this.bindingSelections',
      'globalThis.Sea.plates&&s.append(r0("span","sea-pick-label",o?"请刷新":P0(e)?"确认绑定":"选用")),l.append(s),P0(e)){this.bindingSelections')
 // Paint the local player last without displacing other heroes.
 once('function eD(){aa.clearRect','function eD(){globalThis.Sea.plates?.reset();aa.clearRect')
 once('function aD(){j6.draw','function aD(){globalThis.Sea.paintItems(aa);globalThis.Sea.plates?.flush(aa,Nt,$t);j6.draw')
 once('function N1(i,e){let t=Ht(e);','function N1(i,e){let t=Ht(e);if(t&&globalThis.Sea.unavailable.has(t.id))return{item:t,ok:false,reason:"该装备未在冰桥开放"};')
 once('J6.draw(aa,i,{x:s.x,y:s.y-',`if(globalThis.Sea.plates){globalThis.Sea.plates.add(i,s,q.player,i===Mn,
    (point,scale,name)=>J6.draw(aa,i,point,q.time,true,q.player,scale,name));return}J6.draw(aa,i,{x:s.x,y:s.y-`)
 once('draw(e,t,a,n,l=!1,s=null){let o=Is(t,s),r=o==="self",c=l?.7:.84,m=137*c',
      'draw(e,t,a,n,l=!1,s=null,seaScale=0,seaName=true){let o=Is(t,s),r=o==="self",c=seaScale||(l?.7:.84),m=137*c')
 once('Math.round(12*c)}px Spiegel, sans-serif','Math.max(seaScale?9:0,Math.round(12*c))}px Spiegel, sans-serif')
 once('m6(e,c6(t),a.x,d-4,r)',
      'seaScale?seaName&&globalThis.Sea.plates.drawName(e,c6(t),a.x,d-4,o,m):m6(e,c6(t),a.x,d-4,r)')
 // Touch skills share desktop indicators, unit validation and queued casting.
 once('it.pending&&!a1?.mini&&(p0=E0(Ta.x,Ta.y))',
      'it.pending&&!a1?.mini&&(p0=E0(Ta.x,Ta.y)),globalThis.Sea.tick()')
 once('globalThis.__ARAM_APP_READY__=!0',`
 globalThis.Sea.bind({
   net:nt,
   prepare(id,name,summoners){
    const hero=Pt.find(h=>h.id===id)
    if(!hero)throw Error("所选英雄未加载")
    Ru(hero)
    re("summonerD").value=summoners[0]
    re("summonerF").value=summoners[1]
    re("onlineName").value=name
    nt.nicknameConfirmed=true
   },
   get game(){return q},
   get live(){return ze&&m0&&!rt},
   get view(){return Be},
   get selected(){return Mn},
   get upgrading(){return Pn},
   get input(){return it},
   get ready(){return ze&&m0&&Be?.ready&&Be?.map?.ready},
   get loadingError(){return Be?.error},
   get sound(){return _l},
   get cursor(){return p0},
   select(unit){Mn=unit},
   project:xs,unproject:E0,
   aim(point){let s=xs(point.x,point.y);Ta.x=s.x;Ta.y=s.y;p0=point},
   aimAlpha:point=>globalThis.__hxAimAlpha?.(q,point),
   skillType:index=>index<4?hs(q.player,index):li(q.player,index),
   range:index=>index===4?400*pf(q):pl(q.player,index)*pf(q),
   activeItem:id=>No.has(id),
   shop:rr,
   useItem:mD,nativeScale:()=>pf(q),
   setMuted(muted){_l=!muted;Yt.setEnabled(_l)},
   freezeAudio(paused){if(paused)Yt.setEnabled(false);else if(ze&&_l)Yt.setEnabled(true)},
   unlockAudio(){Yt.setEnabled(_l)},
   focus(){ka=false;ft={x:q.player.x,y:q.player.y}},
   // Switching transports bypasses the old room-null notification. Release
   // its active flag so that the first state of the new match calls onEnter.
   disconnect(){nt.close();nt.room=null;nt.active=false},
   leave:()=>t1(true),
   find:(x,y)=>Rs(x,y,true),
   cast:oD
 })
 globalThis.__ARAM_APP_READY__=!0`)
 return '(function(fetch){'+js+'\n}).call(globalThis,globalThis.Sea.fetch);'
}


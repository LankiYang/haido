import {build,type Plugin} from 'esbuild'
import {readFileSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
import {attackVfx,spellVfx} from '../../engine/vfx.ts'
import {launchPool} from '../../engine/roster.ts'
import {navSource} from '../../engine/data-source.ts'

// All filesystem lookups happen at build time. Only the launch roster,
// spell effect names and the precise navigation grid travel to the worker.
function bakedData(){
 const entries:Record<string,string>={}
 for(const name of ['heroes','hero-anim','items','layout-live','augments','augment-bindings','map']){
  const data=JSON.parse(readFileSync('../tools/server/data/'+name+'.json','utf8'))
  if(name==='heroes')for(const id of Object.keys(data.heroes)){
   if(!launchPool.includes(id))delete data.heroes[id]
  }
  entries[name+'.json']=JSON.stringify(data)
 }
 const nav=navSource()
 if(!nav)throw Error('缺少导航网格')
 const encode=(v:Uint8Array|string)=>gzipSync(v,{level:9}).toString('base64')
 return `
  import {gunzipSync} from 'fflate'
  const unpack=s=>gunzipSync(Uint8Array.from(atob(s),c=>c.charCodeAt(0)))
  const data=JSON.parse(new TextDecoder().decode(unpack('${encode(JSON.stringify(entries))}')))
  export const hasData=name=>Object.hasOwn(data,name)
  export const gameData=name=>data[name]
  export const navSource=()=>'lol-assets/map/navigation.bin'
  export const navigationBytes=()=>unpack('${encode(readFileSync(nav))}')
 `
}
function bakedNames(){
 const heroes=[...launchPool,'']
 const pack=Object.fromEntries(heroes.map(id=>[id,{
   spells:[0,1,2,3].map(slot=>spellVfx(id,slot)),attack:attackVfx(id)
 }]))
 return `
  const effects=${JSON.stringify(pack)}
  export const attackVfx=id=>(effects[id]??effects['']).attack
  export const spellVfx=(id,slot)=>(effects[id]??effects['']).spells[slot]??effects[''].spells[0]
 `
}
export async function simulation(plugins:Plugin[]=[]){
 const plugin:Plugin={name:'battle-data',setup(builder){
   builder.onLoad({filter:/[\\/]engine[\\/]data-source\.ts$/},()=>({contents:bakedData()}))
   builder.onLoad({filter:/[\\/]engine[\\/]vfx\.ts$/},()=>({contents:bakedNames()}))
 }}
 return (await build({entryPoints:['render/toy/worker.ts'],bundle:true,write:false,minify:true,
  platform:'browser',target:'es2022',plugins:[plugin,...plugins],define:{'process.env.HX_DEBUG':'false'}})).outputFiles[0]!.contents
}

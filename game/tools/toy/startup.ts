import {gunzipSync} from 'node:zlib'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {launchPool} from '../../engine/roster.ts'
import {files,output,packed} from './pack.ts'

// Derive download hints from the actual pack ownership table. Some
// legacy heroes reference packs registered by the common manifest.
export function startupFiles(){
 const all=[...Object.keys(packed),...files]
 const common=all.find(k=>k.endsWith('/common.json')&&k.includes('/vfx/'))!
 const manifest=(key:string)=>{
  const data=readFileSync(resolve(output,packed[key]??key))
  return JSON.parse((packed[key]?gunzipSync(data):data).toString())
 }
 const shared=manifest(common).assetPacks
 const hints:Record<string,string[]>={}
 for(const id of ['common',...launchPool]){
  const list=new Set<string>()
  const file=id==='common'?common:all.find(k=>k.includes('vfx')&&(k.endsWith('/'+id+'.json')||k.endsWith('/'+id+'/manifest.json')))
  if(file){
   list.add(file)
   const info=manifest(file)
   for(const effect of Object.values<{deferredNonCombat?:boolean,emitters:Record<string,unknown>[]}>(info.effects)){
    if(effect.deferredNonCombat)continue
    for(const emitter of effect.emitters)for(const v of Object.values(emitter)){
     if(typeof v!=='string'||!v.startsWith('assets/'))continue
     const pack=info.assetPacks?.[v]??shared[v]
     if(pack&&packed[pack])list.add(pack)
    }
   }
  }
  if(id==='common'){
   list.add('game-static/map12/bridge.bin')
   list.add('assets/models/scales.json')
   for(const k of files)if(k.endsWith('.glb.gz')&&
    (k.startsWith('game-static/map12/actors/')||k.startsWith('assets/models/entry-')))list.add(k)
  }else{
   list.add('game-static/characters/'+id+'.glb.gz')
   if(id==='Teemo')list.add('assets/vfx/jinxmine.glb')
  }
  hints[id]=[...list].filter(k=>packed[k]||files.has(k))
 }
 return hints
}

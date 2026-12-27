import {build,transform} from 'esbuild'
import {challengeCards,levels} from '../../engine/toy/draft.ts'
import {AUGMENTS} from '../../engine/augments.ts'
import {launchPool,launchRoles} from '../../engine/roster.ts'
import {simulation} from './simulation.ts'
import {toyBridge} from './bridge.ts'
import {startupFiles} from './startup.ts'
import {budget,art,atlas,packed,put,compiled,read,files,output,preview} from './pack.ts'
import type {Hero} from '../../render/toy/client.ts'
import {readFileSync,writeFileSync} from 'node:fs'
import {unzipSync,zipSync} from 'fflate'
import {resolve} from 'node:path'
const optimized=true
const release='r20260923-webp-fountain5000-1'
const assets=unzipSync(readFileSync('vendor/runtime.zip'))
for(const [name,data] of Object.entries(assets))put(name,data)
type Skill={cnName:string,cnDesc:string,cnType:string,castRangeByRank?:number[]}
const db=JSON.parse(read('../tools/server/data/heroes.json')).heroes
const heroBook:Hero[]=launchPool.map(id=>{
 const h=db[id]
 return {id,name:h.cnTitle,title:h.cn,role:h.role,desc:h.description,
  category:Object.entries(launchRoles).find(([,v])=>(v as readonly string[]).includes(id))![0],
  spells:h.skills.map((s:Skill)=>({name:s.cnName,desc:s.cnDesc,type:s.cnType,range:s.castRangeByRank?.[0]??0}))}
})

const cardBook=Object.fromEntries(challengeCards.map(id=>{
 const {name,icon,description}=AUGMENTS().get(id)!
 return [id,{name,icon,description}]
}))
const itemBook=Object.values<Record<string,unknown>>(JSON.parse(read('../tools/server/data/items.json')).items)
 .map(({id,name,tier,price,description,from,sellPrice,transformedOnly})=>({id,name,tier,price,description,from,sellPrice,transformedOnly}))
const worker=compiled('battle','js',await simulation())
const js=await build({entryPoints:['render/toy/main.ts'],bundle:true,write:false,platform:'browser',
 minify:true,target:'es2020',define:{
  __SHEET_MIME__:JSON.stringify(optimized?'image/webp':'image/png'),__ART__:JSON.stringify(art),__ATLAS__:JSON.stringify(atlas),
  __CARDS__:JSON.stringify(cardBook),__CARD_LEVELS__:JSON.stringify(levels),__ITEMS__:JSON.stringify(itemBook),
  __PACKED__:JSON.stringify(packed),__BATTLE__:JSON.stringify(worker),__GRIMOIRE__:JSON.stringify(heroBook),
  __GZIP__:JSON.stringify([...files].filter(k=>k.endsWith('.glb.gz'))),__STARTUP__:JSON.stringify(startupFiles())
 }})
const ui=compiled('sea','js',js.outputFiles[0]!.contents)
let styles=read('vendor/base.css')
styles+='\n'+read('render/toy/sea.css')
styles=styles.replaceAll('/lol-assets/'+release+'/','./').replaceAll('"/game-static/','"./game-static/')
if(optimized)styles=styles.replaceAll('assets/Irelia-loading.jpg','assets/Ashe-loading.jpg').replace(/@font-face\s*\{[^}]*\}/gi,rule=>rule.includes('-extra-')?'':rule)
const src=await transform(styles,{loader:'css',minify:true,target:'es2020'})
const link=compiled('game','css',src.code)
let html=read('vendor/base.html').replace('@css@',link)+read('render/toy/shell.html')
const staticJS=read('vendor/battle-art.js')
const fx=compiled('battle-art','js',staticJS)
const game=toyBridge(read('vendor/renderer.js'),art)
new Function(game)
const client=compiled('arena','js',game)
html=html.replace('<html ','<html data-arena="'+client+'" ')
html+=[fx,ui].map(src=>'<script src="'+src+'"></script>').join('')+'</body></html>'
// Preview rooms are isolated from active matches on the live cluster.
if(preview||process.argv.includes('--online')){
 const version=preview?'v4':'v3'
 html=html.replace('<html ','<html data-pvp="wss://nb.lwjoffer.com/toy/haido/'+version+'/pvp" ')
}
put('index.html',html)
let size=0
const entries:import('fflate').Zippable={}
for(const path of [...files].sort()){
 const data=readFileSync(resolve(output,path))
 size+=data.length
 entries[path]=[data,{level:/.(?:gz|png|webp|jpg|mp3|woff2|bin)$/.test(path)?0:8,mtime:new Date(2025,0,1)}]
}
const archive=zipSync(entries)
if(size>=budget||archive.length>=budget)throw Error('超过包体预算')
writeFileSync(preview?'blocks/toy/haido-preview.zip':'blocks/toy/haido.zip',archive)
console.log(files.size,'files',archive.length,'bytes')

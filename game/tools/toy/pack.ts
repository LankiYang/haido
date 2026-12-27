import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import {createHash} from 'node:crypto'
export const preview=process.argv.includes('--preview')
export const standard=false,budget=150000000,output=resolve(preview?'blocks/toy/preview':'blocks/toy/client')
export const {packed,art,atlas}=JSON.parse(readFileSync('vendor/assets.json','utf8'))
export const read=(file:string)=>readFileSync(file,'utf8')
export const digest=(data:Uint8Array|string)=>createHash('sha256').update(data).digest('hex').slice(0,12)
export const files=new Set<string>()
export function put(path:string,bytes:Uint8Array|string){
 if(path.startsWith('/')||path.includes('..')||path.includes('\\'))throw Error(path)
 if(files.has(path))return
 const dest=resolve(output,path)
 mkdirSync(dirname(dest),{recursive:true})
 if(!existsSync(dest)||!readFileSync(dest).equals(typeof bytes==='string'?Buffer.from(bytes):bytes))writeFileSync(dest,bytes)
 files.add(path)
}
export function compiled(name:string,ext:string,data:string|Uint8Array){
 const file=name+'-'+digest(data)+'.'+ext
 put(file,data)
 return './'+file
}

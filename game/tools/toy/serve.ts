import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {extname,resolve,sep} from 'node:path'
import {pathToFileURL} from 'node:url'
import {output} from './pack.ts'

const types:Record<string,string>={js:'text/javascript',css:'text/css',html:'text/html; charset=utf-8',
 json:'application/json',svg:'image/svg+xml',webp:'image/webp',png:'image/png',jpg:'image/jpeg',
 woff2:'font/woff2',mp3:'audio/mpeg',gltf:'model/gltf+json',glb:'model/gltf-binary'}
export const prefix='/toy/haido/'
export async function serve(port=0,root=output,pvp=false){
 const server=createServer(async(req,res)=>{
  try{
   const path=decodeURIComponent(new URL(req.url??'/','http://localhost').pathname)
   if(path==='/'||path===prefix.slice(0,-1)){res.writeHead(302,{location:prefix});res.end();return}
   if(!path.startsWith(prefix))throw Error()
   const file=resolve(root,path.slice(prefix.length)||'index.html')
   if(!file.startsWith(root+sep))throw Error()
   let data=await readFile(file)
   if(pvp&&file.endsWith("index.html")&&!data.includes("data-pvp="))data=Buffer.from(data.toString().replace("<html ","<html data-pvp "))
   res.writeHead(200,{'Content-Type':types[extname(file).slice(1)]??'application/octet-stream',
    'Content-Length':data.length,'X-Content-Type-Options':'nosniff','Cache-Control':file.endsWith('.html')?'no-store':'no-cache'})
   res.end(req.method==='HEAD'?undefined:data)
  }catch{res.writeHead(404);res.end()}
 })
 await new Promise<void>((done,reject)=>server.once('error',reject).listen(port,'127.0.0.1',done))
 const address=server.address()
 if(!address||typeof address==='string')throw Error('本地端口不可用')
 return {server,url:'http://127.0.0.1:'+address.port+prefix}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const {url}=await serve(Number(process.argv[2]||5208))
 console.log('随时随地海斗 '+url)
}


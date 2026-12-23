import {existsSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

// The simulation has exactly two data sources. Node reads versioned files,
// while the Toy worker receives a read-only snapshot from the build.
const data=fileURLToPath(new URL('../../tools/server/data/',import.meta.url))
export function hasData(file:string){return existsSync(join(data,file))}
export function gameData(file:string){return readFileSync(join(data,file),'utf8')}
export function navSource():string{return join(data,"navigation.bin")}
export function navigationBytes(file:string):Uint8Array{return readFileSync(file)}

import {readFileSync} from 'node:fs'
type Source='mapping'|'pattern'|null
type Impact={missile:string|null,hit:string|null,source:{missile:Source,hit:Source}}
export type SpellVfx=Impact&{cast:string|null,source:{cast:Source}}
const data:Record<string,{attack:Impact,spells:SpellVfx[]}>=JSON.parse(readFileSync(new URL('../vendor/effects.json',import.meta.url),'utf8'))
export function attackVfx(id:string){return (data[id]??data['']!).attack}
export function spellVfx(id:string,slot:number){return data[id]?.spells[slot]??data['']!.spells[0]!}
export function vfxStats(){return {heroesWithMapping:Object.keys(data).length-1}}

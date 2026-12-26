import type {Game} from './client.ts'

type Panel={id:string,dataset:{sheet?:string}}

// A modal owns input even when it lets the simulation run. A second,
// pausing panel must still take precedence over an open shop.
export function battleOverlay(online:boolean,hidden:boolean,orient:boolean,open:Iterable<Panel>,openingDraft=false){
 let blocked=hidden||orient
 let pause=blocked||(!online&&openingDraft)
 for(const panel of open){
  blocked=true
  if(panel.id==='shopDialog'||panel.id==='augmentDialog'||panel.id==='sea-modal'&&panel.dataset.sheet==='shop')continue
  pause=true
 }
 return {blocked,paused:!online&&pause}
}

// Gold ticks independently of purchase replies. Stacked bottles change
// quantity without changing the slot list.
export function inventoryKey(g:Pick<Game,'items'|'itemStacks'>){
 return g.items.map(id=>id+'x'+(g.itemStacks?.[id]??1)).join(',')
}

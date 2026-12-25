import type {Launch} from './toy-match.ts'
import type {Team,ClientMessage} from './network.ts'

export type PartyRules={map:string,title:string,capacity:Launch['size'],minimum:number}
export type PartyMember={id:number,team:Team,hero:string,name:string,bot?:boolean}
export type PartyBot=PartyMember&{bot:true}
export type PartyCommand=Extract<ClientMessage,{type:'team'|'start'|'addBot'|'removeBot'}>

// Public information only. Browsing the directory never reserves a seat.
export type RoomListing={
 code:string
 owner:string
 hero:string
 rules:PartyRules
 bots:number
 blue:number
 red:number
}
export type Directory={type:'rooms',rooms:RoomListing[]}

export type PartyState={
 type:'party'
 code:string
 self:number
 owner:number
 canStart:boolean
 rules:PartyRules
 members:PartyMember[]
}

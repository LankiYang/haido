import type {Team} from './network.ts'

// Public information only. Browsing the directory never reserves a seat.
export type RoomListing={
 code:string
 owner:string
 hero:string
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
 members:{id:number,team:Team,hero:string,name:string}[]
}

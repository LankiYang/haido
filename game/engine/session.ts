import {spiritCanCast} from './kits/karthus.ts'
import type { ClientMessage } from '../shared/network.ts'
import { GameWorld } from './world.ts'

export const FRAME_MS = 20
export const SNAPSHOTS_PER_SECOND = 30
export type Intent = Extract<ClientMessage,{type:'steer'|'move'|'stop'|'attack'|'attackMove'|'cast'}>
export type FrameInput = {frame:number,peer:number,command:Intent}
const coordinate = (x:unknown): x is number => typeof x==='number' && Number.isFinite(x) && Math.abs(x)<=1e6
const validId = (id:unknown): id is number => typeof id==='number' && Number.isSafeInteger(id) && id>0

// 从连接取玩家身份。每条指令只复制需要的字段，缓冲区不持有可变报文。
export function parseIntent(value:unknown): Intent | undefined {
  if(!value || typeof value!=='object') return
  const {type,x,y,targetId,index,hold}=value as Record<string,unknown>
  switch(type){
    case 'steer': case 'move': case 'attackMove':
      if(coordinate(x)&&coordinate(y)) return {type,x,y}
      break
    case 'attack':
      if(validId(targetId)) return {type,targetId}
      break
    case 'stop': return {type,hold:hold===true}
    case 'cast': {
      if(typeof index!=='number'||!Number.isInteger(index)||index<0||index>5) return
      if(targetId!=null && targetId!==0 && !validId(targetId)) return
      const target=validId(targetId)?{targetId}:{}
      if(x==null && y==null) return {type,index,...target}
      if(coordinate(x)&&coordinate(y)) return {type,index,x,y,...target}
    }
  }
}

// 权威房间和离线重放使用相同的队列与步长。仅重放对战指令，阵容、装备和种子由调用方提供。
export class Session extends GameWorld {
  private inputsForFrame:FrameInput[]=[]
  private counts=new Map<number,number>()
  private tickNumber=0
  get frame(){return this.tickNumber}

  enqueue(peer:number, value:unknown):boolean {
    const slot=this.players.get(peer)
    if(!slot||slot.bot||this.winner!==null)return false
    const actor=this.heroOf(peer),command=parseIntent(value)
    if(!command||!actor||(!actor.alive&&(command.type!=='cast'||!spiritCanCast(actor,this.time,command.index))))return false
    if(command.type==='steer'&&!actor._alpha&&(actor.hero?.$hero!=='Yuumi'||(!actor._guide&&!actor._chapter?.steer)))return false
    const count=this.counts.get(peer)??0
    if(count>=8) return false
    this.counts.set(peer,count+1)
    this.inputsForFrame.push({frame:this.frame,peer,command})
    return true
  }

  override removePlayer(peer:number) {
    this.inputsForFrame=this.inputsForFrame.filter(c=>c.peer!==peer)
    this.counts.delete(peer)
    super.removePlayer(peer)
  }

  advanceFrame(): readonly FrameInput[] {
    if(this.winner!==null) return []
    const inputs=this.inputsForFrame
    this.inputsForFrame=[]
    this.counts.clear()
    for(const {peer,command:c} of inputs){
      switch(c.type){
        case 'steer':{
          const u=this.heroOf(peer)
          if(u?._alpha){this.moveTo(peer,c.x,c.y);break}
          if(u?._guide){u._guide.x=c.x;u._guide.y=c.y}
          if(u?._chapter?.steer)u._cursor={x:c.x,y:c.y}
          break
        }
        case 'move':this.moveTo(peer,c.x,c.y);break
        case 'stop':this.stop(peer,c.hold);break
        case 'attack':this.attackTarget(peer,c.targetId);break
        case 'attackMove':this.attackMove(peer,c.x,c.y);break
        case 'cast':this.cast(peer,c.index,c.x,c.y,c.targetId);break
      }
    }
    this.tick(FRAME_MS/1000)
    this.tickNumber++
    return inputs
  }
}

export function replayFrames(session:Session, inputs:readonly FrameInput[], frames:number) {
  if(!Number.isSafeInteger(frames)||frames<0) throw RangeError('无效回放长度')
  let cursor=0
  for(let i=0;i<frames && session.winner===null;i++){
    while(inputs[cursor]?.frame===session.frame){
      const {peer,command}=inputs[cursor++]!
      if(!session.enqueue(peer,command)) throw Error('回放输入与当前对局不匹配')
    }
    session.advanceFrame()
  }
  if(cursor!==inputs.length) throw Error('指令未按帧排列或超出回放范围')
  return session.snapshotShared()
}

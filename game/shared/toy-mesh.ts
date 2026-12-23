// VFX mesh attributes are Float32 at draw time. Keep the triangle order
// and the original non-indexed normals. Only the wire representation is
// indexed, so coincident vertices on hard edges are never smoothed.
const magic=0x314d5846 // FXM1
type Mesh={position:ArrayLike<number>,uv:ArrayLike<number>,color?:ArrayLike<number>}
export function encodeMesh(mesh:Mesh){
 const count=mesh.position.length/3
 const colors=!!mesh.color
 if(!Number.isInteger(count)||!count||count>65535||mesh.uv.length!==count*2||
  (colors&&mesh.color!.length!==count*4))throw Error('非法特效网格')
 const lookup=new Map<string,number>()
 const indices=new Uint16Array(count)
 const vertices:number[]=[]
 for(let i=0;i<count;i++){
  const v=[mesh.position[i*3]!,mesh.position[i*3+1]!,mesh.position[i*3+2]!,mesh.uv[i*2]!,mesh.uv[i*2+1]!]
  if(colors)for(let k=0;k<4;k++)v.push(mesh.color![i*4+k]!)
  if(!v.every(Number.isFinite))throw Error('非法特效顶点')
  const key=v.join(',')
  let index=lookup.get(key)
  if(index===undefined){
   index=lookup.size
   lookup.set(key,index)
   vertices.push(...v)
  }
  indices[i]=index
 }
 const data=new Uint8Array(12+vertices.length*4+count*2)
 const header=new DataView(data.buffer)
 header.setUint32(0,magic,true)
 header.setUint16(4,count,true)
 header.setUint16(6,lookup.size,true)
 header.setUint32(8,colors?9:5,true)
 new Float32Array(data.buffer,12,vertices.length).set(vertices)
 new Uint16Array(data.buffer,12+vertices.length*4,count).set(indices)
 return data
}

export function decodeMesh(data:Uint8Array):Mesh{
 const header=new DataView(data.buffer,data.byteOffset,data.byteLength)
 if(data.length<4||header.getUint32(0,true)!==magic)return JSON.parse(new TextDecoder().decode(data))
 const count=header.getUint16(4,true),unique=header.getUint16(6,true),stride=header.getUint32(8,true)
 const offset=12+unique*stride*4
 if(!count||!unique||unique>count||(stride!==5&&stride!==9)||offset+count*2!==data.length)
  throw Error('特效网格长度异常')
 const position=new Float32Array(count*3),uv=new Float32Array(count*2)
 const color=stride===9?new Float32Array(count*4):undefined
 // Pack slices have arbitrary byte offsets. DataView handles unaligned
 // reads without retaining the full decompressed pack on each mesh.
 for(let i=0;i<count;i++){
  const index=header.getUint16(offset+i*2,true)
  if(index>=unique)throw Error('特效网格索引异常')
  const p=12+index*stride*4
  for(let k=0;k<3;k++)position[i*3+k]=header.getFloat32(p+k*4,true)
  uv[i*2]=header.getFloat32(p+12,true)
  uv[i*2+1]=header.getFloat32(p+16,true)
  if(color)for(let k=0;k<4;k++)color[i*4+k]=header.getFloat32(p+20+k*4,true)
 }
 return {position,uv,color}
}

import type {BufferAttribute,BufferGeometry,Frustum,Mesh,Object3D,Sphere} from 'three'

// Only unit roots created by the battle renderer opt in. Skipping a hidden
// scene-wide traversal must not block an explicit socket lookup by a spell.
export function trackActor(root:Object3D){
 const update=root.updateMatrixWorld
 let hidden=false
 root.updateMatrixWorld=function(force){
  if(!this.visible){hidden=true;return}
  update.call(this,force||hidden)
  hidden=false
 }
}

// Bridge tiles are long, narrow and rotated. Their bounding spheres often
// intersect the viewport even when the entire tile is beyond a screen edge.
// Test the oriented bounds of immutable masonry, leaving dynamic props alone.
function tile(mesh:Mesh){
 const g=mesh.geometry
 if(!g.boundingBox)g.computeBoundingBox()
 const bounds=g.boundingBox!
 const center=bounds.min.clone().lerp(bounds.max,.5).applyMatrix4(mesh.matrixWorld)
 const half=bounds.max.clone().sub(bounds.min).multiplyScalar(.5)
 const axis=(index:number,size:number)=>center.clone().setFromMatrixColumn(mesh.matrixWorld,index).multiplyScalar(size)
 return {mesh,center,x:axis(0,half.x),y:axis(1,half.y),z:axis(2,half.z)}
}
type Tile=ReturnType<typeof tile>
function inside({center,x,y,z}:Tile,frustum:Frustum){
  for(const plane of frustum.planes){
   const n=plane.normal
   const distance=plane.distanceToPoint(center)
   if(distance>=0)continue
   if(distance+Math.abs(n.dot(x))+Math.abs(n.dot(y))+Math.abs(n.dot(z))<-.001)return false
  }
  return true
}

type Strip={mesh:Mesh,sections:{bounds:Tile,start:number,end:number}[]}
type Attribute=typeof BufferAttribute
// All immutable blocks in one longitudinal strip use the same unlit atlas.
// Pack once in terrain coordinates. Keep index spans ordered along the lane
// so camera motion can change drawRange without streaming a new index buffer.
function strip(parts:Tile[],Attr:Attribute):Strip{
 const first=parts[0]!.mesh
 const sections:Strip['sections']=[]
 if(parts.length===1)return {mesh:first,sections:[{bounds:parts[0]!,start:0,end:Infinity}]}
 parts.sort((a,b)=>Number(a.mesh.name.split('_')[1])-Number(b.mesh.name.split('_')[1]))
 const count=parts.reduce((n,t)=>n+t.mesh.geometry.attributes.position!.count,0)
 const positions=new Float32Array(count*3),colors=new Uint8Array(count*3),uv=new Uint16Array(count*2)
 const Index=count>65535?Uint32Array:Uint16Array
 const indices=new Index(parts.reduce((n,t)=>n+t.mesh.geometry.index!.count,0))
 const point=first.position.clone()
 let vertex=0,cursor=0
 for(const bounds of parts){
  const {mesh}=bounds
  const {position,color,uv:tex}=mesh.geometry.attributes
  for(let i=0;i<position!.count;i++){
   const v=vertex+i
   point.fromBufferAttribute(position!,i).applyMatrix4(mesh.matrix).toArray(positions,v*3)
   colors[v*3]=Math.round(color!.getX(i)*255)
   colors[v*3+1]=Math.round(color!.getY(i)*255)
   colors[v*3+2]=Math.round(color!.getZ(i)*255)
   uv[v*2]=Math.round(tex!.getX(i)*65535)
   uv[v*2+1]=Math.round(tex!.getY(i)*65535)
  }
  const index=mesh.geometry.index!,start=cursor
  for(let i=0;i<index.count;i++)indices[cursor++]=vertex+index.getX(i)
  sections.push({bounds,start,end:cursor})
  vertex+=position!.count
 }
 const geometry=new (first.geometry.constructor as typeof BufferGeometry)()
 geometry.setAttribute('position',new Attr(positions,3))
 geometry.setAttribute('uv',new Attr(uv,2,true))
 geometry.setAttribute('color',new Attr(colors,3,true))
 geometry.setIndex(new Attr(indices,1))
 const mesh=first.clone(false)
 mesh.geometry=geometry
 mesh.name='BridgeStrip_'+first.name
 mesh.position.setScalar(0)
 mesh.quaternion.identity()
 mesh.scale.setScalar(1)
 mesh.updateMatrix()
 mesh.frustumCulled=false
 first.parent!.add(mesh)
 for(const item of parts){
  item.mesh.visible=false
  // The merged strip owns rendering. Keep source meshes for disposal,
  // but stop recomposing their immutable transforms on every scene pass.
  item.mesh.matrixAutoUpdate=false
  item.mesh.matrixWorldAutoUpdate=false
 }
 return {mesh,sections}
}
const tiles=new WeakMap<Object3D,Strip[]>()
export function cullBridge(terrain:Object3D|undefined,frustum:Frustum,Attr?:Attribute){
 if(!terrain)return
 let list=tiles.get(terrain)
 if(!list){
  const groups=new Map<string,Tile[]>()
  terrain.updateWorldMatrix(true,true)
  for(const node of terrain.children){
   const mesh=node as Mesh
   const tag=/^Stonework_-?\d+_(.+)$/.exec(node.name)
   if(!node.visible||!mesh.isMesh||!tag)continue
   const {attributes,index}=mesh.geometry
   const material=mesh.material
   const key=Attr&&index&&attributes.uv&&attributes.color&&attributes.position&&
    !Array.isArray(material)&&!material.transparent&&!mesh.children.length?tag[1]+'/'+material.uuid:mesh.uuid
   let group=groups.get(key)
   if(!group)groups.set(key,group=[])
   group.push(tile(mesh))
  }
  list=Array.from(groups.values(),parts=>strip(parts,Attr!))
  tiles.set(terrain,list)
 }
 for(const {mesh,sections} of list){
  let start=Infinity,end=0
  for(const section of sections){
   if(!inside(section.bounds,frustum))continue
   start=Math.min(start,section.start)
   end=section.end
  }
  mesh.visible=end>start
  if(mesh.visible&&sections.length>1)mesh.geometry.setDrawRange(start,end-start)
 }
}

type Decoration={decoration:{model:string},root:Object3D,model:Object3D}
const props=new WeakMap<Object3D,Tile[]|Sphere>()
// Imported decoration meshes opt out of Three's per-mesh frustum checks.
// Rigid props have exact bounds. For animated NPCs allow the same oversized
// motion envelope as the champion renderer, anchored at their fixed base.
export function cullDecorations(view:{map:{decorations:Decoration[]},viewFrustum:Frustum,cullSphere:Sphere,
 templates:Map<string,{boundRadius:number}>}){
 const {map,viewFrustum,templates}=view
 for(const {decoration,root,model} of map.decorations){
  let bounds=props.get(root)
  if(!bounds){
   root.updateWorldMatrix(true,true)
   const name=decoration.model
   if(name==='Chain'||name==='BridgeStatue'){
    const boxes:Tile[]=[]
    root.traverse(node=>{if((node as Mesh).isMesh)boxes.push(tile(node as Mesh))})
    bounds=boxes
   }else{
    const radius=templates.get(name)?.boundRadius
    if(!radius||!Number.isFinite(radius))continue
    bounds=view.cullSphere.clone()
    bounds.center.setScalar(0)
    bounds.radius=radius
    bounds.applyMatrix4(model.matrixWorld)
   }
   trackActor(root)
   props.set(root,bounds)
  }
  root.visible=Array.isArray(bounds)?bounds.some(box=>inside(box,viewFrustum)):viewFrustum.intersectsSphere(bounds)
 }
}

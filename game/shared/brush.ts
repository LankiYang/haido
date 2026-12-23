// The map and the renderer share one primitive per bed. Vertex coordinates
// are local to (x,z) in gameplay units. Each crown owns a contiguous range.
export type BrushCrown=[x:number,z:number,endVertex:number]
export type BrushBed={x:number,z:number,spans:BrushCrown[],units:number}
export const brushUnits=128

// Five faces per drifting glint, displaced leaf or ice fragment.
// Keep particles in the brush draw call, with a fixed pool at the end.
export const moteVertices=20,driftCount=4,burstCount=9


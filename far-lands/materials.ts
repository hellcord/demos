// Original 16×16 patterns. Store sRGB bytes, read linear light in WebGL.
export function materials(gl:WebGL2RenderingContext) {
  const size=16, depth=16
  const pixels=new Uint8Array(size*size*4*depth)
  let seed=903
  const next=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0) / 4294967296)
  const offset=(id:number,x:number,y:number)=>((id*16+(y&15))*16+(x&15))*4
  const dot=(id:number,x:number,y:number,c:number,b=1,a=255)=>{
    const i=offset(id,x,y)
    pixels[i]=Math.min(255,(c>>16)*b)
    pixels[i+1]=Math.min(255,((c>>8)&255)*b)
    pixels[i+2]=Math.min(255,(c&255)*b)
    pixels[i+3]=a
  }
  const base=[0,0x93c747,0x86583c,0x948892,0xffdb94,0xe5f5ff,0x259ead,0x864526,0x6da335,0,0,0x2d8363,0xf6a744,0,0,0xe7b969]
  for(let id=1;id<depth;id++){
    if(!base[id])continue
    for(let y=0;y<16;y++)for(let x=0;x<16;x++)
      dot(id,x,y,base[id],.91+.17*next())
    // Clusters are toroidal, including streaks spanning tile boundaries.
    for(let i=0;i<60;i++){
      const x=next()*16|0,y=next()*16|0
      const w=id===7?1:1+next()*(id===3?6:3)|0
      const h=id===7?3+next()*11|0:id===3?1+next()*3|0:1+next()*1.7|0
      const gain=1+(next()-.54)*(id===4||id===5?.12:id===3?.30:.46)
      for(let j=0;j<w;j++)for(let k=0;k<h;k++){
        if(j*k>1&&next()>.54)continue
        dot(id,x+j,y+k,base[id],gain*(.97+.08*next()))
      }
    }
  }
  for(let i=0;i<72;i++){
    const x=next()*16|0, y=next()*16|0
    dot(1,x,y,next()<.5?0xb5d945:0x7bae34)
    if(i<15)dot(2,x,y,0xd18c52,.68)
    if(i<9)dot(4,x,y,0xb47a3c,1.21)
  }
  for(let id of [8,11,12]) for(let i=0;i<45;i++){
    const x=next()*16|0,y=next()*16|0
    const c=next()>.35?base[id]:id===12?0xfb6722:id===11?0x36b673:0x92be28
    dot(id,x,y+1,c,1.23)
    dot(id,x,y,c,.94)
    dot(id,x+1,y,c,1.06)
    dot(id,x,y-1,c,.62)
  }
  for(let x=0;x<16;x++)for(let id of [13,14]){
    const edge=11+(next()*4|0)
    for(let y=0;y<16;y++){
      const i=offset(y>=edge?(id===13?1:5):2,x,y)
      const g=y===edge-1?.69:y>=edge&&y<15?.91:1
      dot(id,x,y,(pixels[i]<<16)+(pixels[i+1]<<8)+pixels[i+2],g)
    }
  }
  for(let x=1;x<15;x++){
    const h=3+next()*9|0
    for(let y=0;y<h;y++)dot(9,x+Math.round(.1*y*Math.sin(x)),y,0x92bf35,.66+y*.055)
  }
  for(let [x,h,c] of [[5,10,0xff6623],[10,7,0xffb521],[12,12,0xfff1de]]){
    for(let y=0;y<h;y++)dot(10,x,y,0x72a727)
    for(let j=-1;j<2;j++)for(let k=-1;k<2;k++)if(!j||!k)dot(10,x+j,h+k,c)
    dot(10,x,h,0xffdc32)
  }
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D_ARRAY,gl.createTexture())
  gl.texImage3D(gl.TEXTURE_2D_ARRAY,0,gl.SRGB8_ALPHA8,size,size,depth,0,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
  gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MIN_FILTER,gl.NEAREST_MIPMAP_LINEAR)
  gl.generateMipmap(gl.TEXTURE_2D_ARRAY)
  const noise=Uint8Array.from({length:256*256},()=>next()*256)
  gl.activeTexture(gl.TEXTURE1)
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
  gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,256,256,0,gl.RED,gl.UNSIGNED_BYTE,noise)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
  gl.generateMipmap(gl.TEXTURE_2D)
}

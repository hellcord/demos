import { Octave, Random48, SCALE, cellIndex, fade, wrap } from './noise.ts';

export const AIR=0, GRASS=1, DIRT=2, STONE=3, SAND=4, SNOW=5, WATER=6;
export const WOOD=7, LEAVES=8, TUFT=9, FLOWER=10, PINE=11, GOLD=12;
export const SEA=58;
const stride = 18 * 18;
function mix(a:number,b:number,k:number) { return a*(1-k) + b*k; }
function unit(v:number) { return Math.min(1,Math.max(0,v)); }

// Hash only for decoration. The terrain itself uses the actual noise functions.
function scatter(x:number,z:number,seed:number) {
  let n = Math.imul(x,0x1b873593) ^ Math.imul(z,0x85ebca6b) ^ seed;
  n = Math.imul(n ^ (n>>>16), 0x7feb352d);
  n = Math.imul(n ^ (n>>>15), 0x846ca68b);
  return ((n ^ (n>>>16)) >>> 0) / 4294967296;
}

export class Terrain {
  readonly seed: number;
  readonly fixed: boolean;
  readonly octaves: number;
  private bands: Octave[];
  private columns = new Map<string, Float64Array>();

  constructor(seed:number, fixed:boolean, octaves=16) {
    this.seed = Math.trunc(seed);
    this.fixed = fixed;
    this.octaves = Math.max(1, Math.min(16, Math.round(octaves)));
    const r = new Random48(this.seed);
    this.bands = Array.from({length:44}, () => new Octave(r));
  }

  probe(x:number,octave=0,axis:'x'|'z'='x',field:'low'|'high'|'selector'='low') {
    const start = field==='low' ? 0 : field==='high' ? 16 : 32;
    if (!Number.isInteger(octave) || octave<0 || octave>=(start===32 ? 8 : 16))
      throw RangeError('Недопустимый индекс октавы');
    const offset = this.bands[start+octave][axis];
    const scaled = x * (SCALE / 4 / (start===32 ? 80 : 1)) / 2**octave;
    const raw = scaled + offset;
    const used = (this.fixed ? wrap(scaled) : scaled) + offset;
    const cell = cellIndex(used), t = used - cell;
    return {x,scaled,offset,raw,used,cell,t,fade:fade(t)};
  }

  noise(x:number,y:number,z:number,octave=0) {
    return this.bands[octave].at(this.fixed?wrap(x):x, y, this.fixed?wrap(z):z);
  }

  // One unweighted low-field octave at continuous block coordinates.
  // The world generator samples these values on the density lattice.
  sample(x:number, y:number, z:number, octave=0) {
    if (!Number.isInteger(octave) || octave<0 || octave>=16)
      throw RangeError('Недопустимый индекс октавы');
    return this.octaveAt(x/4, y/8, z/4, 0, octave, 2**octave);
  }

  private octaveAt(i:number,j:number,k:number,start:number,b:number,weight:number) {
    const o = this.bands[start+b];
    const step = SCALE / (start===32 ? 80 : 1) / weight;
    const x = i * step, z = k * step;
    const sx = (this.fixed ? wrap(x) : x) + o.x;
    const sz = (this.fixed ? wrap(z) : z) + o.z;
    return o.at(sx,j*step*(start===32 ? 0.5 : 1)+o.y,sz);
  }

  // Node pitch is 4 × 8 × 4 blocks. Two fields at full scale, plus an
  // eight-band selector. Half the frequency doubles the amplitude.
  private field(i:number,j:number,k:number,start:number,count:number) {
    const first = Math.max(0, count - this.octaves);
    let sum = 0;
    for (let b=first, weight=2**first; b<count; b++,weight*=2) {
      sum += weight * this.octaveAt(i,j,k,start,b,weight);
    }
    return sum;
  }

  // The regional height bias and caves are original art direction. No edge
  // parameter or coordinate test controls the density or the materials.
  private column(i:number,k:number) {
    const key = i+','+k;
    const old = this.columns.get(key);
    if (old) return old;
    const a = new Float64Array(17);
    const uplift = this.bands[40].at(i/38,0.57,k/38);
    const ridge = 1-Math.abs(this.bands[41].at(i/22,2.38,k/22));
    const base = 62 + 39*uplift + 14*(ridge-0.7);
    for(let j=0;j<=16;j++) {
      const low = this.field(i,j,k,0,16)/512;
      const high = this.field(i,j,k,16,16)/512;
      const blend = unit(0.5 + this.field(i,j,k,32,8)/20);
      let value = mix(low,high,blend) + (base-j*8)*1.12;
      if(j>0 && j<10) {
        const cave = this.bands[42].at(i/6, j/2, k/6);
        value -= Math.max(0,Math.abs(cave)-0.47)*160;
      }
      if(j>13) value = mix(value,-10,(j-13)/3);
      a[j] = value;
    }
    if (this.columns.size >= 4096) {
      for (const id of this.columns.keys()) {
        this.columns.delete(id);
        if(this.columns.size<=3072) break;
      }
    }
    this.columns.set(key,a);
    return a;
  }

  // Expose the continuous, trilinearly interpolated field, including values
  // between the knots. It is the same field used for meshing the blocks.
  density(x:number, y:number, z:number) {
    const i=Math.floor(x/4), k=Math.floor(z/4);
    const j=Math.min(15,Math.max(0,Math.floor(y/8)));
    const tx=x/4-i, ty=unit(y/8-j), tz=z/4-k;
    const a=this.column(i,k), b=this.column(i+1,k);
    const c=this.column(i,k+1), d=this.column(i+1,k+1);
    // Keep exactly the chunk builder's operation order, even at huge weights.
    const level = (n:number) => mix(mix(a[n],b[n],tx),mix(c[n],d[n],tx),tz);
    return mix(level(j),level(j+1),ty);
  }

  grid(cx:number,cz:number) {
    const nodes = new Float32Array(256);
    for (let i=0;i<4;i++) for (let k=0;k<4;k++) {
      const a = this.column(cx*4+i,cz*4+k);
      // A diagnostic overlay only. Retain the sign past Float32 range.
      for(let j=0;j<16;j++) nodes[(i*4+k)*16+j]=Math.min(3.4e38, Math.max(-3.4e38,a[j]));
    }
    return nodes;
  }

  chunk(cx:number,cz:number) {
    const x0=cx*16,z0=cz*16;
    const out=new Uint8Array(stride*128);
    // Include all possible tree centres touching the 1-block meshing halo.
    const cols: Float64Array[] = [];
    for(let k=-1;k<=5;k++) for(let i=-1;i<=5;i++)
      cols.push(this.column(cx*4+i,cz*4+k));
    const line=new Float64Array(17);
    const trees:number[]=[];
    for (let z=-4;z<=19;z++) for(let x=-4;x<=19;x++) {
      const wx=x+x0, wz=z+z0;
      const inChunk = x>=-1 && x<=16 && z>=-1 && z<=16;
      const r=scatter(wx,wz,this.seed);
      const candidate = r<0.042;
      if(!inChunk && !candidate) continue;
      const i=Math.floor(x/4), k=Math.floor(z/4);
      const tx=x/4-i,tz=z/4-k;
      const idx=(k+1)*7+i+1;
      const a=cols[idx], b=cols[idx+1], c=cols[idx+7], d=cols[idx+8];
      for(let j=0;j<=16;j++) line[j] = mix(mix(a[j],b[j],tx),mix(c[j],d[j],tx),tz);
      let depth=0,top=-1;
      const offset=x+1+(z+1)*18;
      const snowline=96 + 9*this.bands[43].at(wx/37,1.76,wz/37) + 2*r;
      for(let y=127;y>=0;y--) {
        const j=y>>3;
        const solid=mix(line[j],line[j+1],(y%8)/8)>0;
        if(!solid) {
          depth=0;
          if(inChunk && y<SEA) out[offset+y*stride]=WATER;
          continue;
        }
        if(top===-1) top=y;
        if(!inChunk) break;
        let material=STONE;
        if(depth<3) {
          if(y+depth<=SEA+1) material=SAND;
          else if(depth===0) material=y>=snowline?SNOW:GRASS;
          else material=DIRT;
        }
        out[offset+y*stride]=material;
        depth++;
      }
      if(top<=SEA+1 || top>=111) continue;
      if(candidate) {
        const patch=this.bands[43].at(wx/44,0.32,wz/44);
        if(r<0.014+0.07*patch) trees.push(x,top+1,z);
      } else if (inChunk && top<snowline && r<0.18) {
        out[offset+(top+1)*stride]=r<0.059 ? FLOWER : TUFT;
      }
    }
    for (let i=0;i<trees.length;i+=3) {
      const x=trees[i], y=trees[i+1], z=trees[i+2];
      const t=scatter(x0+x,z0+z,this.seed+76543);
      const leaf=y>82 || t<0.27 ? PINE : t<0.42 ? GOLD : LEAVES;
      const height=(leaf===PINE?7:4)+Math.floor(4*scatter(x0+x,z0+z,this.seed+123));
      for(let dy=0;dy<=height+1;dy++) {
        const fall=height+1-dy;
        const radius=leaf===PINE ?
          (fall===0?0:fall>height-2?-1:Math.min(3,Math.floor(fall/3)+fall%2)):
          (fall===0?1:fall>3?-1:fall===1?2:3);
        for(let dz=-Math.max(0,radius);dz<=Math.max(0,radius);dz++)
          for(let dx=-Math.max(0,radius);dx<=Math.max(0,radius);dx++) {
            const X=x+dx, Z=z+dz;
            if(X< -1 || X>16 || Z< -1 || Z>16) continue;
            const index=X+1+(Z+1)*18+(y+dy)*stride;
            const block=out[index];
            if(block>0 && block<=WOOD) continue;
            if(!dx && !dz && fall>=2) out[index]=WOOD;
            else if(radius>=0 && dx*dx+dz*dz<=radius*radius+1 && (block===AIR || block===TUFT || block===FLOWER)) out[index]=leaf;
          }
      }
    }
    return out;
  }
}

// Run with Node 22.18+ from this directory. No test dependencies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { javaInt, cellIndex, wrap, fade, SCALE, MAX_INT, MIN_INT, WRAP, Random48 } from './noise.ts';
import { Terrain, WATER } from './terrain.ts';

const seed=63, broken=new Terrain(seed,false), fixed=new Terrain(seed,true);
const index=(x,y,z)=>x+1+(z+1)*18+y*324;
const close=(v,target,delta=1e-12)=>assert.ok(Math.abs(v-target)<=delta, `${v} != ${target}`);

test('d2i saturation, truncation and the separate overflowing decrement',()=>{
  assert.equal(javaInt(-1.75),-1);
  assert.equal(javaInt(-0.2),0);
  assert.equal(javaInt(NaN),0);
  assert.equal(javaInt(Infinity),MAX_INT);
  assert.equal(javaInt(-Infinity),MIN_INT);
  assert.equal(javaInt(3_000_000_000),MAX_INT);
  assert.equal(javaInt(-3_000_000_000),MIN_INT);
  assert.equal(cellIndex(-1.75),-2);
  assert.equal(cellIndex(MIN_INT),MIN_INT);
  assert.equal(cellIndex(MIN_INT-0.125),MAX_INT);
  assert.equal(cellIndex(MAX_INT+0.125),MAX_INT);
  assert.equal(cellIndex(-2),-2);
  assert.equal(3_000_000_000-cellIndex(3_000_000_000),852_516_353);
  close(fade(852_516_353)/1e45,2.701872438183404);
  assert.equal(fade(0),0);
  assert.equal(fade(0.5),0.5);
  assert.equal(fade(1),1);
});

test('java.util.Random vectors and horizontal octave scales',()=>{
  const r = new Random48(0);
  assert.equal(r.double(),0.730967787376657);
  assert.equal(r.double(),0.24053641567148587);
  assert.equal(SCALE/4,171.103);
  // Generated independently using java.util.Random(63L).
  close(broken.probe(0).offset,186.50856435894343);
  close(broken.probe(0,0,'z').offset,9.07464196411351);
  close(broken.probe(0,0,'z','high').offset,247.75190521873836);
  const x = 12550824, y = 80, z = -44;
  const ry = new Random48(seed);
  ry.double();
  const sy = y/8*SCALE + 256*ry.double();
  for(const t of [broken,fixed]){
    const sx=t.probe(x,0,'x').used, sz=t.probe(z,0,'z').used;
    assert.equal(t.sample(x,y,z),t.noise(sx,sy,sz));
  }
  for (const axis of ['x','z']) for (let b=0;b<16;b++) {
    const p=broken.probe(4,b,axis);
    assert.equal(p.scaled,684.412/2**b);
    assert.ok(p.offset>=0 && p.offset<256);
    assert.equal(p.used,p.raw);
    assert.equal(p.raw-p.cell,p.t);
    assert.equal(p.fade,fade(p.t));
  }
});

test('periodicity of a single octave, reduction and residual precision',()=>{
  assert.equal(wrap(3_000_000_000),13_655_552);
  assert.equal(wrap(WRAP+0.5),0.5);
  assert.equal(wrap(-WRAP+0.5),0.5);
  assert.equal(wrap(-WRAP-0.5),-0.5);
  assert.equal(wrap(-0.25),-0.25);
  for (let octave=0;octave<16;octave++) {
    const p=broken.noise(-19.75,10.5,31.125,octave);
    assert.equal(p,broken.noise(-19.75+256,10.5,31.125-256,octave));
    assert.equal(p,fixed.noise(-19.75+256*15000000,10.5,31.125-256*13000000,octave));
  }
  for(const x of [0,1e6,-1e6,12550828,-12550828,1e9,-1e9]) {
    const p=fixed.probe(x);
    assert.ok(0<=p.t && p.t<1);
    assert.ok(0<=p.fade && p.fade<=1);
  }
  assert.ok(Math.abs(broken.probe(-12550828).t)>2**32-1);
  assert.ok(Math.abs(broken.probe(12550828).t)>1);
});

test('first bad lattice node, then first changed solid voxel, on all four sides',()=>{
  const origin=Math.floor(2**31/(SCALE/4)/4)*4;
  for (const axis of ['x','z']) for (const sign of [1,-1]) {
    const nodes={}; let first, changed, maxDensity=0;
    for (let i=origin-16;i<=origin+12;i++) {
      const n=sign*i;
      if (i%4===0) {
        for (const field of ['low','high']) {
          const p=broken.probe(n,0,axis,field);
          if (!(p.t>=0 && p.t<1)) nodes[field]??=n;
        }
      }
      let diff=0;
      for(let y=0;y<128;y++) for(let s=-8;s<8;s++){
        const x=axis==='x'?n:s, z=axis==='z'?n:s;
        const a=broken.density(x,y,z), b=fixed.density(x,y,z);
        maxDensity=Math.max(maxDensity,Math.abs(a));
        if((a>0)!==(b>0))diff++;
      }
      if(diff && first===undefined){first=n;changed=diff}
    }
    console.log(`axis=${axis} sign=${sign} firstBadNodes=${JSON.stringify(nodes)} firstChangedBlock=${first} changes=${changed}/2048`);
    for(const field of ['low','high']) {
      const offset=broken.probe(0,0,axis,field).offset;
      // At the candidate node 2^31 - 12550824*171.103 = 9.128.
      const threshold=(2**31-sign*offset)/SCALE;
      assert.equal(nodes[field],sign*4*Math.ceil(threshold));
    }
    const nearest=sign*Math.min(Math.abs(nodes.low),Math.abs(nodes.high));
    assert.equal(first,nearest-3*sign);
    assert.equal(first,sign>0 ? 12550821 : -12550825);
    assert.ok(maxDensity>1e10);
  }
});

test('the first affected column comes from interpolation, not density resampling',()=>{
  for (const x of [12550820,-12550824,0]) {
    const step = x<0 ? -4 : 4;
    for (let y=0;y<=120;y+=8) {
      const a=broken.density(x,y,0),b=broken.density(x+step,y,0);
      assert.equal(broken.density(x+step/4,y,0),0.75*a+0.25*b);
    }
  }
  const corner=broken.density(12550900,80,12550900);
  assert.ok(Number.isFinite(corner) && Math.abs(corner)>1e12);
  assert.ok(Math.abs(fixed.density(12550900,80,12550900))<200);
  assert.deepEqual(broken.chunk(0,0),fixed.chunk(0,0));
  assert.notDeepEqual(broken.chunk(784427,0),fixed.chunk(784427,0));
  assert.notDeepEqual(broken.chunk(0,0),new Terrain(seed+1,false).chunk(0,0));
});

test('halo, meshed materials and exact interpolation across adjacent chunks',()=>{
  for (const t of [broken,fixed]) {
    for(const [cx,cz] of [[0,0],[-1,-1],[2,5],[5,-3],[784426,0],[-784427,0],[784426,784426],[3000000,-3000000]]) {
      const vox=t.chunk(cx,cz), east=t.chunk(cx+1,cz), south=t.chunk(cx,cz+1);
      const again=new Terrain(seed,t.fixed).chunk(cx,cz);
      assert.deepEqual(vox,again);
      assert.ok(t.grid(cx,cz).every(Number.isFinite));
      for(let y=0;y<128;y++) for(let s=-1;s<=16;s++) for(const edge of [15,16]) {
        assert.equal(vox[index(edge,y,s)],east[index(edge-16,y,s)]);
        assert.equal(vox[index(s,y,edge)],south[index(s,y,edge-16)]);
      }
      for(let z=0;z<16;z+=3)for(let x=0;x<16;x+=3)for(let y=0;y<128;y++) {
        const block=vox[index(x,y,z)];
        assert.equal(block>0 && block<WATER,t.density(cx*16+x,y,cz*16+z)>0);
      }
    }
  }
});

test('from broad relief to fine octaves, no switch on world coordinates',()=>{
  const p=new Terrain(seed,false,1);
  assert.notDeepEqual(p.chunk(0,0),broken.chunk(0,0));
  assert.deepEqual(p.chunk(784427,0),new Terrain(seed,true,1).chunk(784427,0));
});

test('single-threaded generation benchmark, including one-block halos',()=>{
  for (const [region,baseX,baseZ] of [['normal',0,0],['edge',784426,0],['corner',784426,784426]]) {
    const t=new Terrain(seed,false);
    for(let i=0;i<32;i++) t.chunk(baseX-1,baseZ+i);
    const ms=[];
    for (let i=0;i<144;i++) {
      const a=performance.now();
      t.chunk(baseX+i%12,baseZ+Math.floor(i/12));
      ms.push(performance.now()-a);
    }
    ms.sort((a,b)=>a-b);
    console.log(region, '144 chunks, mean/median/p95 ms', (ms.reduce((a,b)=>a+b)/144).toFixed(3),ms[72].toFixed(3),ms[136].toFixed(3));
  }
});

// The conversion and the negative floor adjustment are separate JVM operations.
export const MIN_INT = -2147483648, MAX_INT = 2147483647;
export const WRAP = 16777216;
export const SCALE = 684.412;

export function javaInt(n: number) {
  if (Number.isNaN(n)) return 0;
  if (n >= MAX_INT) return MAX_INT;
  if (n <= MIN_INT) return MIN_INT;
  return Math.trunc(n) + 0;
}

export function cellIndex(n: number) {
  const b = javaInt(n);
  if (!(n < b)) return b;
  // iinc of Integer.MIN_VALUE by -1 overflows even though d2i saturates.
  return b === MIN_INT ? MAX_INT : b - 1;
}

// Same sign as Java remainder on the integer part. Keep the subcell coordinate.
export function wrap(n: number) {
  const i = Math.floor(n);
  return i % WRAP + (n - i);
}

export function fade(t: number) {
  return t * t * t * (10 + t * (6 * t - 15));
}

// java.util.Random's 48-bit LCG is only used to construct the tables.
export class Random48 {
  private state: bigint;
  constructor(seed: number) {
    this.state = BigInt.asUintN(48, BigInt(Math.trunc(seed)) ^ 0x5deece66dn);
  }
  private draw(bits: number) {
    this.state = BigInt.asUintN(48, this.state * 0x5deece66dn + 11n);
    return Number(this.state >> BigInt(48 - bits));
  }
  double() {
    return (this.draw(26) * 134217728 + this.draw(27)) / 9007199254740992;
  }
  index(span: number) {
    let v = this.draw(31);
    if ((span & (span - 1)) === 0) return Math.floor(span * v / 2147483648);
    while (v - v % span + span > 2147483648) v = this.draw(31);
    return v % span;
  }
}

// Four groups of unit-cube diagonals. Repeating four directions lets one
// address the gradient table by the low nibble of a permutation hash.
const gx = Int8Array.of(1,-1,1,-1, 1,-1,1,-1, 0,0,0,0, 1,0,-1,0);
const gy = Int8Array.of(1,1,-1,-1, 0,0,0,0, 1,-1,1,-1, 1,-1,1,-1);
const gz = Int8Array.of(0,0,0,0, 1,1,-1,-1, 1,1,-1,-1, 0,1,0,-1);
function dot(h: number, x: number, y: number, z: number) {
  return gx[h] * x + gy[h] * y + gz[h] * z;
}

function blend(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

export class Octave {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  private p = new Uint8Array(512);
  private hashes = new Uint8Array(512);
  constructor(r: Random48) {
    this.x = 256 * r.double();
    this.y = 256 * r.double();
    this.z = 256 * r.double();
    const p = this.p;
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 0; i < 256; i++) {
      const j = i + r.index(256 - i);
      const old = p[i];
      p[i] = p[i + 256] = p[j];
      p[j] = old;
      this.hashes[i] = this.hashes[i + 256] = p[i] & 15;
    }
  }

  at(x: number, y: number, z: number) {
    // All coordinates stay doubles until the explicit saturating conversion.
    const ix = cellIndex(x), iy = cellIndex(y), iz = cellIndex(z);
    x -= ix; y -= iy; z -= iz;
    const u = fade(x), v = fade(y), w = fade(z);
    const p = this.p, h = this.hashes;
    // Mask only integer indices into a periodic lookup table.
    const left = p[ix & 255] + (iy & 255);
    const right = p[(ix & 255) + 1] + (iy & 255);
    const a = p[left] + (iz & 255), b = p[right] + (iz & 255);
    const c = p[left + 1] + (iz & 255), d = p[right + 1] + (iz & 255);
    const low = blend(dot(h[a],x,y,z),dot(h[b],x-1,y,z),u);
    const high = blend(dot(h[c],x,y-1,z),dot(h[d],x-1,y-1,z),u);
    const farLow = blend(dot(h[a+1],x,y,z-1),dot(h[b+1],x-1,y,z-1),u);
    const farHigh = blend(dot(h[c+1],x,y-1,z-1),dot(h[d+1],x-1,y-1,z-1),u);
    return blend(blend(low, high, v), blend(farLow, farHigh, v), w);
  }
}

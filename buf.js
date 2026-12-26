// 會自動變大的數字陣列：建模時共用、重複使用同一批記憶體，減少手機的記憶體高峰
const pool = [], take = n => { let k = -1; for (let i = 0; i < pool.length; i++) if (pool[i].length >= n && (k < 0 || pool[i].length < pool[k].length)) k = i; if (k >= 0 && pool[k].length <= Math.max(4096, n * 8)) return pool.splice(k, 1)[0]; return new Float32Array(n); }, give = a => { if (!a) return; if (pool.length < 14) pool.push(a); else { let k = 0; for (let i = 1; i < pool.length; i++) if (pool[i].length < pool[k].length) k = i; if (pool[k].length < a.length && a.length < 3e6) pool[k] = a; } };
export class Buf {
  constructor() { this.a = null; this.length = 0; }
  need(n) { if (this.a && this.a.length >= n) return; const b = take(Math.max(256, this.a ? this.a.length * 2 : 0, n)); if (this.a) { b.set(this.a.subarray(0, this.length)); give(this.a); } this.a = b; }
  push(...v) { const n = this.length; this.need(n + v.length); for (let i = 0; i < v.length; i++) this.a[n + i] = v[i]; return this.length = n + v.length; }
  p3(x, y, z) { const n = this.length; if (!this.a || this.a.length < n + 3) this.need(n + 3); const a = this.a; a[n] = x; a[n + 1] = y; a[n + 2] = z; this.length = n + 3; }
  p1(x) { const n = this.length; if (!this.a || this.a.length < n + 1) this.need(n + 1); this.a[n] = x; this.length = n + 1; }
  some(f) { for (let i = 0; i < this.length; i++) if (f(this.a[i])) return true; return false; }
  done() { const r = this.a ? this.a.slice(0, this.length) : new Float32Array(0); give(this.a); this.a = null; this.length = 0; return r; }
}
export const freePool = () => { pool.length = 0; };

// 小工具：在 [u, y, v] 座標堆多邊形，輸出成一個帶頂點色的網格
export const hs = (a, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); }, lerp = (a, b, t) => a + (b - a) * t, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), sm = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
// 隨機事件的間隔：每種事件預設 300 秒發生一次，從上一次開始的時間算起
export const PACE = { every: 300, gap: used => Math.max(12, PACE.every - used) };
export const FONT = '"Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif';
/* eslint-disable */
export function kit(THREE, toXD) {
  const V3 = (u, y, v) => { const [X, D] = toXD(u, v); return new THREE.Vector3(X, y, -D); }, C = new THREE.Color();
  // F：以 (u, y, v) 為原點、x 軸朝 a 方向（uv 平面的角度）的局部座標；x 前、y 上、z 左
  class K {
    constructor() { this.p = []; this.c = []; this.f(0, 0, 0, 0); }
    f(u, y, v, a) { this.o = [u, y, v]; this.ca = Math.cos(a); this.sa = Math.sin(a); return this; }
    w(x, y, z) { const [X, D] = toXD(this.o[0] + x * this.ca - z * this.sa, this.o[2] + x * this.sa + z * this.ca); return [X, this.o[1] + y, -D]; }
    tri(a, b, d, h) { C.set(h); for (const q of [a, b, d]) { this.p.push(...this.w(...q)); this.c.push(C.r, C.g, C.b); } }
    quad(a, b, c, d, h) { this.tri(a, b, c, h); this.tri(a, c, d, h); }
    box(x0, x1, y0, y1, z0, z1, h, top) { const q = this.quad.bind(this); q([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], h); q([x1, y0, z1], [x0, y0, z1], [x0, y1, z1], [x1, y1, z1], h); q([x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1], h); q([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], h); q([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], top || h); q([x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0], h); }
    rod(a, b, r, h, n = 6, r2 = r) { const d = b.map((q, i) => q - a[i]), l = Math.hypot(...d) || 1, e = d.map(q => q / l), t = Math.abs(e[1]) > .9 ? [1, 0, 0] : [0, 1, 0], x = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]; let s = x(e, t); const sl = Math.hypot(...s); s = s.map(q => q / sl); const w = x(e, s), P = (o, i, R) => { const k = i / n * 6.2832, c = Math.cos(k) * R, g = Math.sin(k) * R; return o.map((q, j) => q + s[j] * c + w[j] * g); }; for (let i = 0; i < n; i++) this.quad(P(a, i, r), P(a, i + 1, r), P(b, i + 1, r2), P(b, i, r2), h); }
    disc(x, y, z, r, h, ax = 'x', n = 10) { const P = i => { const k = i / n * 6.2832, c = Math.cos(k) * r, s = Math.sin(k) * r; return ax === 'x' ? [x, y + s, z + c] : ax === 'z' ? [x + c, y + s, z] : [x + c, y, z + s]; }; for (let i = 0; i < n; i++) this.tri([x, y, z], P(i), P(i + 1), h); }
    geo() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.computeVertexNormals(); this.p = []; this.c = []; return g; }
  }
  const mat = o => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85, side: THREE.DoubleSide, ...o });
  // 平面座標不經 toXD 的版本（給列車、實例用）：x 前、y 上、z 右
  class L extends K { w(x, y, z) { return [this.o[0] + x * this.ca + z * this.sa, this.o[1] + y, this.o[2] - x * this.sa + z * this.ca]; } }
  const tex = (W, H, draw, rep) => { const c = document.createElement('canvas'); c.width = W; c.height = H; draw(c.getContext('2d'), W, H); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
  // 招牌：中心、朝向（uv 角度，正面朝 a）、寬高
  const sign = (u, y, v, a, w, h, W, H, draw, o = {}) => { const g = new THREE.PlaneGeometry(w, h), t = tex(W, H, draw), m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: t, emissive: '#fff', emissiveMap: t, emissiveIntensity: .1, roughness: .7, ...(o.a ? { alphaTest: .4, side: THREE.DoubleSide } : {}) })); m.position.copy(V3(u, y, v)); m.lookAt(V3(u + Math.cos(a), y, v + Math.sin(a))); m.name = 'Sign_招牌'; return m; };
  return { K, L, mat, tex, sign, V3 };
}

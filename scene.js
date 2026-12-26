// 依空拍照重建的 3D 場景。單位：公尺。X 向右、Y 向上、-Z 為遠離鏡頭。
// 大多數物件以「照片像素座標」擺放：由相機模型反投影到地面或垂直面，所以從照片視角看會對得上。
import * as THREE from 'three';
import { Buf, freePool } from './buf.js';

import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { RIVER, land } from './mapdata.js';
import { setupTraffic } from './traffic.js';
import { setupRiver } from './river.js';
import { setupFestival } from './festival.js';
import { setupFoliage } from './foliage.js';
import { dress, waterReflect } from './surface.js';
import { setupSchool } from './school.js';
import { expandScene, hill, flat, V2, PARK } from './expand.js';
import { setupFarm } from './farm.js';
import { setupCity, blocked } from './city.js';
import { setupCypress } from './cypress.js';
const TK = v => globalThis.TK?.(v); // 分段建立，更新進度條
export const PHOTO = { w: 2576, h: 1449, f: 3400, horizon: 210, camH: 27 };
const pitch = Math.atan((PHOTO.h / 2 - PHOTO.horizon) / PHOTO.f), cp = Math.cos(pitch), sp = Math.sin(pitch);
export const PITCH = pitch;

// ---- 亂數（固定種子，每次結果相同）
let seed = 7;
const R = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const rr = (a, b) => a + (b - a) * R(), pick = a => a[Math.floor(R() * a.length)], lerp = (a, b, t) => a + (b - a) * t;

// ---- 照片反投影
const TH = 23 * Math.PI / 180, CT = Math.cos(TH), ST = Math.sin(TH), OX = -67, OD = 177; // 公路座標系：u 沿隔音牆、v 遠離鏡頭
const ray = (px, py) => { const x = (px - PHOTO.w / 2) / PHOTO.f, y = (PHOTO.h / 2 - py) / PHOTO.f; return { x, y: y * cp - sp, d: cp + y * sp }; };
const gnd = (px, py, lev = 0) => { const r = ray(px, py), t = (lev - PHOTO.camH) / r.y; return [r.x * t, r.d * t]; };          // → [X, D]
const toUV = (X, D) => { const a = X - OX, b = D - OD; return [a * CT + b * ST, -a * ST + b * CT]; };
const toXD = (u, v) => [OX + u * CT - v * ST, OD + u * ST + v * CT];
const at = (px, py, v) => { const r = ray(px, py), k = -r.x * ST + r.d * CT, c = OX * ST - OD * CT; // 與 v=常數 垂直面的交點
  const s = (v - c) / k; const [u] = toUV(r.x * s, r.d * s); return { u, y: PHOTO.camH + r.y * s }; };

// ---- 五張照片的相機：yaw 向右為正（度），H 高度，hor 地平線像素，X、D 位置
const P3 = toXD(-94, -189), P6 = toXD(910, -695), P9 = toXD(PARK.u, PARK.v), PT = { w: 1449, h: 2576, H: 37, X: P6[0], D: P6[1] };
export const CAMS = { 1: { yaw: 0, H: 27, hor: 210, X: 0, D: 0 }, 2: { yaw: 52, H: 27, hor: 215, X: 0, D: 0 }, 3: { yaw: -23, H: 27, hor: 678, X: P3[0], D: P3[1] }, 4: { yaw: -90, H: 37, hor: 260, X: 0, D: 0 }, 5: { yaw: -139, H: 37, hor: 655, X: 0, D: 0, f: 1600 },
  6: { ...PT, yaw: 50, hor: 1190 }, 7: { ...PT, yaw: 100, hor: 1190 }, 8: { ...PT, yaw: 157, hor: 1000 }, 9: { yaw: 157, H: PARK.y + 5, hor: -36, X: P9[0], D: P9[1], f: 1600 } };
const shot = n => { const m = CAMS[n], fl = m.f || PHOTO.f, pw = m.w || PHOTO.w, ph = m.h || PHOTO.h, q = Math.atan((ph / 2 - m.hor) / fl), c = Math.cos(q), z = Math.sin(q), yc = Math.cos(m.yaw * Math.PI / 180), ys = Math.sin(m.yaw * Math.PI / 180);
  const dir = (px, py) => { const x = (px - pw / 2) / fl, y = (ph / 2 - py) / fl, d = c + y * z; return { X: x * yc + d * ys, D: -x * ys + d * yc, y: y * c - z }; };
  return { gnd(px, py, lev = 0) { const e = dir(px, py), t = (lev - m.H) / e.y; return toUV(m.X + e.X * t, m.D + e.D * t); },
    at(px, py, v) { const e = dir(px, py), o = toUV(m.X, m.D), k = -e.X * ST + e.D * CT, t = (v - o[1]) / k; return { u: toUV(m.X + e.X * t, m.D + e.D * t)[0], y: m.H + e.y * t }; } }; };
const S2 = shot(2), S3 = shot(3), S4 = shot(4), S5 = shot(5), S6 = shot(6), S7 = shot(7), S8 = shot(8), S9 = shot(9);
const pl = (pts, u) => { if (u <= pts[0][0]) return pts[0][1]; for (let i = 0; i < pts.length - 1; i++) if (u <= pts[i + 1][0]) return lerp(pts[i][1], pts[i + 1][1], (u - pts[i][0]) / (pts[i + 1][0] - pts[i][0])); return pts[pts.length - 1][1]; };
const noise = (x, y) => Math.sin(x * .071 + y * .043) * .5 + Math.sin(x * .163 - y * .127 + 1.7) * .3 + Math.sin(x * .031 + y * .19 + .6) * .2;

// ---- 幾何累積器（頂點色、平面著色）
const col = new THREE.Color(), hsl = {};
class B {
  constructor() { this.p = new Buf(); this.c = new Buf(); this.g = 0; this.gl = new Buf(); this.yo = 0; this.frame(0, 0, 0); }
  frame(X, D, a = 0) { this.X = X; this.D = D; this.ca = Math.cos(a); this.sa = Math.sin(a); return this; }
  road() { return this.frame(OX, OD, TH); }
  P(a, y, b) { return [this.X + a * this.ca - b * this.sa, y + this.yo, -(this.D + a * this.sa + b * this.ca)]; }
  tri(a, b, c, hex) { col.set(hex).getHSL(hsl); col.setHSL(hsl.h, hsl.s * .8, hsl.l); this.v3(a); this.v3(b); this.v3(c); }
  v3(q) { const a = q[0], b = q[2]; this.p.p3(this.X + a * this.ca - b * this.sa, q[1] + this.yo, -(this.D + a * this.sa + b * this.ca)); this.c.p3(col.r, col.g, col.b); this.gl.p1(this.g); }
  // 夜間發光碼：0 不亮；0 到 1 窗戶（依數值決定亮不亮）；2 白色車頭燈；3 紅色尾燈；4 路燈
  lit(g, f) { this.g = g; f(); this.g = 0; }
  quad(a, b, c, d, hex) { this.tri(a, b, c, hex); this.tri(a, c, d, hex); }
  box(u, y, v, w, h, d, hex, top = hex) {
    const U = u + w, Y = y + h, V = v + d;
    this.quad([u, y, v], [U, y, v], [U, Y, v], [u, Y, v], hex); this.quad([U, y, v], [U, y, V], [U, Y, V], [U, Y, v], hex);
    this.quad([U, y, V], [u, y, V], [u, Y, V], [U, Y, V], hex); this.quad([u, y, V], [u, y, v], [u, Y, v], [u, Y, V], hex);
    this.quad([u, Y, v], [U, Y, v], [U, Y, V], [u, Y, V], top);
  }
  gable(u, y, v, w, h, d, hex, wall, o = .35) { // 屋脊沿 u
    const U = u + w + o, m = v + d / 2; u -= o; const a = v - o, b = v + d + o, Y = y + h;
    this.quad([u, y, a], [U, y, a], [U, Y, m], [u, Y, m], hex); this.quad([U, y, b], [u, y, b], [u, Y, m], [U, Y, m], hex);
    this.tri([u + o, y, b], [u + o, y, a], [u + o, Y, m], wall); this.tri([U - o, y, a], [U - o, y, b], [U - o, Y, m], wall);
  }
  shed(u, y, v, w, h, d, hex, wall) {
    const U = u + w, V = v + d; this.box(u, y, v, w, h * .75, d, wall);
    this.quad([u - .3, y + h * .76, v - .3], [U + .3, y + h * .76, v - .3], [U + .3, y + h, V + .3], [u - .3, y + h, V + .3], hex);
    this.tri([u, y + h * .75, V], [u, y + h * .75, v], [u, y + h, V], wall); this.tri([U, y + h * .75, v], [U, y + h * .75, V], [U, y + h, V], wall);
    this.quad([U, y + h * .75, V], [u, y + h * .75, V], [u, y + h, V], [U, y + h, V], wall);
  }
  cyl(u, y, v, r, h, hex, top = hex, n = 10, r2 = r) {
    for (let i = 0; i < n; i++) { const a = i / n * 6.2832, b = (i + 1) / n * 6.2832, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
      this.quad([u + ca * r, y, v - sa * r], [u + cb * r, y, v - sb * r], [u + cb * r2, y + h, v - sb * r2], [u + ca * r2, y + h, v - sa * r2], hex);
      this.tri([u, y + h, v], [u + ca * r2, y + h, v - sa * r2], [u + cb * r2, y + h, v - sb * r2], top); }
  }
  rod(a, b, r, hex) { // 世界座標兩點間的細桿 [X,y,D]
    const A = new THREE.Vector3(a[0], a[1], a[2]), C = new THREE.Vector3(b[0], b[1], b[2]), d = C.clone().sub(A).normalize();
    const s = new THREE.Vector3(0, 1, 0).cross(d); if (s.lengthSq() < .01) s.set(1, 0, 0); s.normalize().multiplyScalar(r); const t = d.clone().cross(s).normalize().multiplyScalar(r);
    const k = [s.clone().add(t), s.clone().negate().add(t), s.clone().negate().sub(t), s.clone().sub(t)], q = (o, e) => [o.x + e.x, o.y + e.y, o.z + e.z];
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; this.quad(q(A, k[j]), q(A, k[i]), q(C, k[i]), q(C, k[j]), hex); }
  }
  geo() { const g = new THREE.BufferGeometry(), A = (n, a, k) => g.setAttribute(n, new THREE.BufferAttribute(a, k)), lit = this.gl.some(x => x); A('position', this.p.done(), 3); A('color', this.c.done(), 3); const gl = this.gl.done(); if (lit) A('glow', gl, 1); g.computeVertexNormals(); return g; }
}

export async function buildScene(opt = {}) {
  seed = 7;
  const root = new THREE.Group(); root.name = 'Scene_場景';
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .92, side: THREE.DoubleSide }); mat.name = 'VertexColor';
  const night = { value: 0 }, lamps = []; let gs = 1; const GR = () => { gs = (gs * 16807) % 2147483647; return gs / 2147483647; }; // 燈光用獨立亂數，不影響場景配置
  mat.onBeforeCompile = sh => { sh.uniforms.uN = night; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float glow;varying float vG;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvG=glow;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uN;varying float vG;').replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if(vG>.001&&uN>.001){vec3 e=vec3(0.);if(vG<1.5){float on=step(.56,vG)*smoothstep((vG-.56)*1.6,(vG-.56)*1.6+.25,uN*1.05);float w=fract(vG*37.);e=mix(vec3(1.,.62,.27),vec3(.78,.88,1.),step(.68,w))*(.35+.75*fract(vG*91.))*on;}else if(vG<2.5)e=vec3(1.,.95,.82)*2.6*uN;else if(vG<3.5)e=vec3(1.,.06,.03)*1.6*uN;else e=vec3(1.,.8,.5)*2.8*uN;totalEmissiveRadiance+=e;diffuseColor.rgb*=1.-min(1.,dot(e,vec3(.5)))*.6;}`); };
  const env = { top: { value: new THREE.Color('#8bb0da') }, hor: { value: new THREE.Color('#b9c9da') }, q: { value: 1 } }, glowSh = mat.onBeforeCompile, matS = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .92, side: THREE.DoubleSide }), matC = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .42, side: THREE.DoubleSide }), FO = setupFoliage(THREE), smooth = (g, a = .95) => toCreasedNormals(g, a);
  await TK(.201); mat.S = matS; mat.C = matC; mat.smooth = smooth;
  matS.name = 'Surface'; matS.onBeforeCompile = dress(glowSh, env, 'static'); matS.customProgramCacheKey = () => 'surface'; matC.name = 'Car_Paint'; matC.onBeforeCompile = dress(glowSh, env, 'paint'); matC.customProgramCacheKey = () => 'paint';
  const groups = {}; const G = n => groups[n] || (groups[n] = root.add(Object.assign(new THREE.Group(), { name: n })) && root.children[root.children.length - 1]);
  const put = (g, name, b, m = matS) => { const o = new THREE.Mesh(b.geo(), m); o.name = name; o.castShadow = o.receiveShadow = true; G(g).add(o); return o; };
  const U0 = -480, U1 = 800, V0 = -640, V1 = 350, RL = 7, BL = 4.2, TL = 2, BED = -5; // RL 高速公路、BL 天橋與側車道、TL 街區、BED 河床

  // 天橋道路：br0 起點、ba 方向；ub 為沿橋距離（負值往高速公路、正值往南岸）。橋面 BL，往北下坡穿過高速公路下的涵洞，往南接上南岸道路
  const br0 = [37, 122], ba = -60 * Math.PI / 180, BE = 172, UN = -96.5, US = 224, LOW = 1.7, sm = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  const brUV = (a, b) => toUV(br0[0] + a * Math.cos(ba) - b * Math.sin(ba), br0[1] + a * Math.sin(ba) + b * Math.cos(ba)); let southY = 2;
  const roadY = a => a < -78 ? lerp(TL + .07, LOW, sm((a + 93) / 15)) : a < -2 ? lerp(LOW, BL, sm((a + 40) / 38)) : a <= BE - 4 ? BL : lerp(BL, southY, sm((a - BE + 4) / 52));
  const UC = brUV(-46, 5.5)[0], FB = u => LOW + (BL - LOW) * sm((Math.abs(u - UC) - 10) / 44); // 側車道在路口降到與天橋道路同高
  const hole = v => { const a = brUV(0, -.7), b = brUV(-60, -.7), c = brUV(0, 11.7), d = brUV(-60, 11.7), at1 = (p, q) => p[0] + (q[0] - p[0]) * (v - p[1]) / (q[1] - p[1]); return [at1(a, b), at1(c, d)]; }; // 涵洞在 v 處的左右牆
  // ================= 地形
  const topXD = [[-60, 58], [-28, 74.6], [-5, 87], [16, 104], [34, 122], [60, 146]], botXD = [[-57, 51], [-26, 69], [-2, 82.5], [20, 96.5], [39, 104], [72, 124]];
  const top = [[U0, -114], [-300, -109], [-111, -97], ...topXD.map(p => toUV(...p)), [150, -90], ...RIVER.top], bot = [[U0, -122], [-300, -117], [-111, -104], ...botXD.map(p => toUV(...p)), [150, -103], ...RIVER.bot], PRE = 2;
  const chan = [[U0, -136], [-233, -137], [-125, -119], [-60, -131], [0, -146], [75, -147], [98, -132], [156, -122], ...RIVER.chan], half = [[U0, 15], [-60, 14], [0, 9], [75, 9], [98, 14], [156, 15], ...RIVER.half], south = [[U0, -154], [-233, -154], [-125, -135], [-60, -152], [0, -172], [60, -235], ...RIVER.south]; // 水道中心、半寬、南岸線
  const T = new B().road();
  const poly = (pts, y, hex) => { const v = pts.map(p => new THREE.Vector2(p[0], p[1])); for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(v, [])) { const f = i => [v[i].x, y, v[i].y]; T.tri(f(a), f(b), f(c), hex); } };
  const topN = top.findIndex(p => p[0] === U1), topM = top.slice(0, topN + 1); poly([...topM, [U1, -64], [U0, -64]], 0, '#6b6d42');
  const bedH = (u, v) => { const e = sm((pl(bot, u) - v) / 5), k = Math.abs(v - pl(chan, u)) / pl(half, u), up = sm((pl(south, u) - v) / 11); let h = BED + e * (noise(u * 2, v * 2) * .22 - 1.5 * sm(1.25 - k) + 2.6 * Math.exp(-(((u - 190) / 58) ** 2) - ((v + 196) / 20) ** 2)); return flat(u, v, lerp(h, .2 + noise(u, v) * 1.1 + sm((pl(south, u) - v - 30) / 120) * 2.5, up) + hill(u, v, noise)); };
  // 照片 5 的農田：一塊一塊的田，綠或收割後的褐色
  const field = (u, v) => { if (v > -372 || v < -545 || u > 60) return null; const a = Math.floor((u + v * .15 + 500) / 44), b = Math.floor((v + 700) / 24), h = Math.abs(Math.sin(a * 12.9 + b * 78.2) * 43758.5) % 1; return h < .3 ? null : h < .55 ? '#5f8a3a' : h < .7 ? '#7ba048' : h < .88 ? '#a08a5c' : '#8d7a52'; };
  { const nu = 320, nv = 66, gr = ['#a2957c', '#978a72', '#ada088', '#9c907a'], wet = ['#7d7463', '#746b5b', '#857b69'], gs = ['#707a3d', '#767e3f', '#6b763b', '#7a8141', '#6d783c'];
    const at2 = (i, j) => { const u = lerp(U0, U1, i / nu), t = j / nv, v = lerp(pl(bot, u), V0, Math.pow(t, 1.6)); return [u, j ? bedH(u, v) : BED, v]; };
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = at2(i, j), b = at2(i + 1, j), c = at2(i + 1, j + 1), d = at2(i, j + 1), v = (a[2] + c[2]) / 2, u = (a[0] + c[0]) / 2; T.quad(d, c, b, a, v < pl(south, u) - 4 ? (land(u, v) || field(u, v) || pick(gs)) : Math.abs(v - pl(chan, u)) < pl(half, u) * 1.35 ? pick(wet) : pick(gr)); }
    for (let i = 0; i < nu; i++) { const a = at2(i, nv), b = at2(i + 1, nv); T.quad([a[0], -7.6, V0], [b[0], -7.6, V0], b, a, '#5a5148'); } }
  await TK(.206); for (let u = U0; u < U1; u += 5) { const e = Math.min(U1, u + 5), a = FB(u) - .2, c = FB(e) - .2; T.quad([u, 0, -64], [e, 0, -64], [e, c, -51], [u, a, -51], '#566338'); T.quad([u, a, -51], [e, c, -51], [e, c, -39.2], [u, a, -39.2], '#77786f'); }
  { const Y = RL - .2, y0 = 1, V1f = .6, V0f = -39.3, [l0, r0] = hole(V0f), [l1, r1] = hole(V1f), wc = '#a5a197', P = (u, y, v) => [u, y, v]; // 高速公路路堤，中間開涵洞
    const block = (a0, a1, b0, b1, ya, yb) => { T.quad(P(a0, ya, V0f), P(b0, ya, V0f), P(b0, yb, V0f), P(a0, yb, V0f), wc); T.quad(P(b1, ya, V1f), P(a1, ya, V1f), P(a1, yb, V1f), P(b1, yb, V1f), wc); T.quad(P(b0, ya, V0f), P(b1, ya, V1f), P(b1, yb, V1f), P(b0, yb, V0f), '#b4b0a6'); T.quad(P(a1, ya, V1f), P(a0, ya, V0f), P(a0, yb, V0f), P(a1, yb, V1f), '#b4b0a6'); T.quad(P(a0, yb, V0f), P(b0, yb, V0f), P(b1, yb, V1f), P(a1, yb, V1f), '#77786f'); T.quad(P(a1, ya, V1f), P(b1, ya, V1f), P(b0, ya, V0f), P(a0, ya, V0f), '#c3bfb4'); };
    block(U0, U0, l0, l1, y0, Y); block(r0, r1, U1, U1, y0, Y); block(l0, l1, r0, r1, RL - 1.05, Y); }
  for (let u = U0 + 4; u < U1; u += 8) { const [a, b] = hole(-39.4); if (u > a - 1.2 && u < b + .7) continue; T.box(u, FB(u) - .3, -39.5, .5, RL - FB(u) + .2, .25, '#b7b3a8'); } // 擋土牆扶壁
  T.quad([U0, TL, .6], [U1, TL, .6], [U1, TL, V1], [U0, TL, V1], '#85857f');
  const bank = (s, t) => bankR(s + PRE, t);
  const bankR = (s, t) => { const n = top.length - 1, i = Math.min(n - 1, Math.floor(s)), k = s - i; return [lerp(lerp(top[i][0], top[i + 1][0], k), lerp(bot[i][0], bot[i + 1][0], k), t), lerp(0, BED, t), lerp(lerp(top[i][1], top[i + 1][1], k), lerp(bot[i][1], bot[i + 1][1], k), t)]; };
  for (let i = 0; i < topN; i++) for (let j = 0; j < 6; j++) for (let k = 0; k < 4; k++) { const a = i + j / 6, b = i + (j + 1) / 6, c = k / 4, d = (k + 1) / 4; T.quad(bankR(a, d), bankR(b, d), bankR(b, c), bankR(a, c), pick(i < 3 ? ['#8b8070', '#93876f', '#857a68'] : i > 9 ? ['#7d7a50', '#8b8262', '#74754a'] : ['#b0a68e', '#aba18a', '#b5ac95'])); }
  // 左段堤頂的便道（照片 4）
  for (let u = U0; u < -62; u += 6) { const a = pl(top, u), b = pl(top, u + 6); T.quad([u, .05, a + .6], [u + 6, .05, b + .6], [u + 6, .05, b + 9], [u, .05, a + 9], pick(['#a08f78', '#a89780', '#988870'])); }
  // 模型底座
  T.box(U0, -13, V0, U1 - U0, 5.4, V1 - V0, '#5a5148');
  for (const [u, t, b] of [[U0, top[0][1], bot[0][1]], [U1, pl(top, U1), pl(bot, U1)]]) {
    const pr = [[V0, -7.6], ...Array.from({ length: 24 }, (_, i) => { const v = lerp(V0, b, i / 24); return [v, Math.max(-7.5, bedH(u, v))]; }), [b, BED], [t, 0], [-64, 0], [-51, BL - .2], [-39.3, BL - .2], [-39.3, RL - .2], [.6, RL - .2], [.6, TL], [V1, TL], [V1, -7.6]].map(p => new THREE.Vector2(...p));
    for (const f of THREE.ShapeUtils.triangulateShape(pr, [])) T.tri(...f.map(i => [u, pr[i].y, pr[i].x]), '#5a5148'); }
  T.quad([U0, -7.6, V1], [U1, -7.6, V1], [U1, TL, V1], [U0, TL, V1], '#5a5148');
  put('Terrain_地形', 'Ground', T);

  // 河道：消波塊＋水流
  await TK(.207); const K = new B().road();
  const botV = u => pl(bot, u), dry = (u, v) => Math.abs(v - pl(chan, u)) > pl(half, u) * .8;
  const block = (u, v, y, j) => { const s = rr(.95, 1.2), h = rr(.55, .85); K.box(u + rr(-j, j), y, v + rr(-j, j), s, h, s * .85, pick(['#b3a78c', '#a99d83', '#bdb198', '#a19680']), pick(['#c9bea4', '#c0b59b', '#d0c6ad'])); };
  for (let v = -212, q = 0; v < -84; v += 1.65, q++) for (let u = -45 + (q % 2) * .95; u < 112; u += 1.9) { if (v > botV(u) - .6 || v < pl(south, u) + 3 || (u > 88 && v < -150) || !dry(u, v) || R() < .04) continue; block(u, v, bedH(u, v) - .05, .1); }
  await TK(.209); for (let i = 0; i < 900; i++) { const u = rr(110, 232), v = botV(u) - Math.pow(R(), 1.5) * 9 + 1.5; block(u, v, BED - .3 + rr(0, .7) + (v > botV(u) ? .5 : 0), .4); } // 上游左岸的亂拋塊
  put('River_河道', 'Concrete_Blocks', K);
  // 流動的水：uv.x 沿河道的距離（公尺）、uv.y 橫向 -1 到 1，由著色器依時間推動波紋與白沫（假設由照片 2 往照片 4 的方向流）
  await TK(.210); const water = { value: 0 }, W = new B().road(), wuv = [];
  const wq = (P, U) => { W.quad(P[0], P[1], P[2], P[3], '#7f9c9c'); for (const n of [0, 1, 2, 0, 2, 3]) wuv.push(...U[n]); };
  for (let u = U0; u < U1; u += 5) { const f = (x, k) => [x, BED - .42, Math.min(pl(chan, x) + pl(half, x) * 1.15 * k, pl(bot, x))]; for (const [a, b] of [[-1, 0], [0, 1]]) wq([f(u, a), f(u + 5, a), f(u + 5, b), f(u, b)], [[-u, a], [-u - 5, a], [-u - 5, b], [-u, b]]); }
  const Rk = new B().road(); const stone = (u, v, y, s) => { const a = R() * 6.28, q = k => [u + Math.cos(a + k * 2.094) * s, y - .15, v + Math.sin(a + k * 2.094) * s], t = [u + rr(-.2, .2) * s, y + s * rr(.5, .9), v], c = pick(['#6d655a', '#7c7366', '#5f584e', '#8d8475', '#a29883']); const g = (k, e, h) => { const n = k % 5, j = .78 + .34 * (Math.abs(Math.sin(u * 12.9 + v * 7.3 + n * 4.1) * 437.5) % 1), z = a + k * 1.2566; return [u + Math.cos(z) * s * e * j, y - .15 + h, v + Math.sin(z) * s * e * j]; }; for (let k = 0; k < 5; k++) { Rk.quad(g(k, 1, 0), g(k + 1, 1, 0), g(k + 1, .8, s * .42), g(k, .8, s * .42), c); Rk.tri(g(k, .8, s * .42), g(k + 1, .8, s * .42), t, c); } };
  for (let i = 0; i < 3600; i++) { const u = rr(U0 + 3, -40), v = pl(chan, u) + (R() + R() - 1) * pl(half, u) * 1.1; if (noise(u * 3, v * 5) < -.12) continue; stone(u, v, BED - .42, rr(.25, .8)); }
  await TK(.212); for (let i = 0; i < 3000; i++) { const u = rr(60, 330), v = lerp(pl(chan, u) - pl(half, u) * .8, pl(south, u) + 2, R()); stone(u, v, bedH(u, v) + .1, rr(.15, .5)); }
  await TK(.215); for (let i = 0; i < 500; i++) { const u = rr(200, 460), v = pl(chan, u) + rr(-1, 1) * pl(half, u); stone(u, v, BED - .42, rr(.3, 1.1)); }
  put('River_河道', 'Stones', Rk);
  await TK(.216); const wm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .12, metalness: .1, side: THREE.DoubleSide }); wm.name = 'Water';
  wm.onBeforeCompile = sh => { sh.uniforms.uT = water;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 flow;varying vec2 vF;varying vec3 vWP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvF=flow;vWP=(modelMatrix*vec4(position,1.)).xyz;'); sh.uniforms.eT = env.top; sh.uniforms.eH = env.hor;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform float uT;varying vec2 vF;varying vec3 vWP;uniform vec3 eT,eH;
float wh(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float wn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(wh(i),wh(i+vec2(1,0)),f.x),mix(wh(i+vec2(0,1)),wh(i+vec2(1,1)),f.x),f.y);}
float wf(vec2 p){return wn(p)*.55+wn(p*2.1+7.3)*.3+wn(p*4.3+1.7)*.15;}
float wv(vec2 q){return wf(vec2(q.x*.42-uT*.55,q.y*.9+uT*.05))+.6*wf(vec2(q.x*1.1-uT*1.35,q.y*2.1-uT*.08));}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec2 q=vec2(vF.x,vF.y*12.);float s1=wf(vec2(q.x*.09-uT*.13,q.y*.5));
float shallow=smoothstep(40.,70.,vF.x)+.8*smoothstep(-190.,-215.,vF.x)+.15;shallow=min(shallow,1.);
float streak=wf(vec2(q.x*.22-uT*.42,q.y*1.5+wf(q*.12)*1.6)),fine=wf(vec2(q.x*1.6-uT*2.3,q.y*3.2));
float foam=smoothstep(.56,.74,streak)*smoothstep(.34,.62,fine)*shallow;foam=max(foam,smoothstep(.8,.98,abs(vF.y))*smoothstep(.42,.62,fine)*.55);
diffuseColor.rgb=mix(diffuseColor.rgb*vec3(.62,.74,.76),diffuseColor.rgb*1.18,s1);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.86,.9,.9),foam*.85);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.8,foam);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{float e=.18,fd=clamp(1.-length(vViewPosition)/420.,.12,1.);vec2 g=vec2(wv(q+vec2(e,0.))-wv(q-vec2(e,0.)),wv(q+vec2(0.,e))-wv(q-vec2(0.,e)))/(2.*e);vec3 nw=normalize(vec3(-g.x*.2*fd,1.,g.y*.2*fd));normal=normalize((viewMatrix*vec4(nw,0.)).xyz);}`); sh.fragmentShader = waterReflect(sh.fragmentShader, '(1.-foam*.8)*.75'); };
  const wmesh = put('River_河道', 'Water', W, wm); wmesh.castShadow = false; wmesh.geometry.setAttribute('flow', new THREE.Float32BufferAttribute(wuv, 2));

  // ================= 房屋
  seed = 23486015; // 地形改變後仍讓市區房屋維持原來的樣子
  const glass = ['#4a5560', '#3d464e', '#5b6a74', '#6d7b82', '#39424a'];
  const face = (b, side, w, d, u, v) => side == 0 ? (s, y, o) => [u + s, y, v - o] : side == 1 ? (s, y, o) => [u + w + o, y, v + s] : side == 2 ? (s, y, o) => [u + w - s, y, v + d + o] : (s, y, o) => [u - o, y, v + d - s];
  const windows = (b, F, len, y, fl, H, o = {}) => { const bay = o.bay || 3.2, n = Math.max(1, Math.floor((len - .6) / bay)), st = len / n, ww = Math.min(st * (o.ratio || .62), st - .5), wh = o.wh || 1.45;
    for (let i = 0; i < fl; i++) for (let j = 0; j < n; j++) { if (o.skip && R() < o.skip) continue; const s = (j + .5) * st - ww / 2, yy = y + i * H + (H - wh) * .55, q = (e, k) => b.quad(F(s - e, yy - e, k), F(s + ww + e, yy - e, k), F(s + ww + e, yy + wh + e, k), F(s - e, yy + wh + e, k), k > .05 ? pick(glass) : (o.trim || '#e9e7e0'));
      q(.1, .04); b.lit(Math.max(.01, GR()), () => q(0, .07));
      if (ww > 1.4) { const m = s + ww / 2; b.quad(F(m - .05, yy, .09), F(m + .05, yy, .09), F(m + .05, yy + wh, .09), F(m - .05, yy + wh, .09), o.trim || '#e9e7e0'); }
      if (!o.noac && R() < .16) { const c = F(s + ww * .5, yy - .55, .3); b.box(c[0] - .35, c[1], c[2] - .3, .7, .5, .6, '#d5d5cf'); } } };
  const tank = (b, u, y, v) => { b.box(u - .6, y, v - .6, 1.2, .8, 1.2, '#8a8a86'); b.cyl(u, y + .8, v, .55, 1.4, '#c3c8ca', '#dfe3e4', 8); };
  const feet = [];
  const hero = (name, x0, x1, yt, v, d, c, o = {}) => { const A = o.cam ? o.cam.at : at, a = A(x0, yt, v), e = A(x1, yt, v); return heroUV(name, a.u, e.u - a.u, (a.y + e.y) / 2, v, d, c, o); };
  const heroUV = (name, u, w, ty, v, d, c, o = {}) => {
    const y0 = o.y0 ?? TL, H = o.H || 3.2, h = ty - y0, b = o.b || new B().road();
    b.box(u, y0, v, w, h, d, c, o.top || '#a9a69c'); const fl = Math.max(1, Math.round(h / H)), fh = h / fl;
    if (!o.blank) for (let s = 0; s < 4; s++) windows(b, face(b, s, w, d, u, v), s % 2 ? d : w, y0, fl, fh, o);
    if (o.band) for (let i = 1; i <= fl; i++) b.box(u - .18, y0 + i * fh - .25, v - .18, w + .36, .32, d + .36, o.band);
    if (o.balcony) for (let i = 1; i < fl; i++) for (let j = 0, n = Math.max(1, Math.round(w / 9)); j < n; j++) b.box(u + (j + .25) * w / n, y0 + i * fh - .1, v - 1.1, w / n * .5, 1.05, 1.1, o.balcony);
    if (o.fins) for (let s = 0; s <= w; s += o.fins) b.box(u + s - .15, y0, v - .5, .3, h, .5, '#d9d6cd');
    if (o.parapet !== 0) { const P = o.parapet || c; b.box(u, y0 + h, v, w, .9, .2, P); b.box(u, y0 + h, v + d - .2, w, .9, .2, P); b.box(u, y0 + h, v, .2, .9, d, P); b.box(u + w - .2, y0 + h, v, .2, .9, d, P); }
    if (!o.b) { feet.push([u - 1, v - 1, u + w + 1, v + d + 1]); if (o.done) o.done(b, u, y0 + h, v, w, d); put('Buildings_建築', name, b); }
    return { b, u, y: y0 + h, v, w, d };
  };
  const roofJunk = (b, u, y, v, w, d) => { for (let i = 0; i < 2 + w / 7; i++) tank(b, u + rr(1, w - 1), y, v + rr(1, d - 1)); };

  // 緊鄰高速公路的一排（由左至右）
  hero('Row_GreyBand_House', 75, 575, 412, 10, 11, '#cfcfca', { band: '#8f9195', bay: 5.2, ratio: .78, wh: 1.7, done(b, u, y, v, w, d) { b.shed(u + 7.5, y, v + 1, 13, 3, 8, '#d9d8c2', '#d6d4ac'); b.shed(u + 21, y, v + 2, 5, 2.8, 7, '#b9b199', '#c5bd95'); tank(b, u + 3, y, v + 3); tank(b, u + 4.6, y, v + 3); tank(b, u + 16, y, v + 10); } });
  hero('Row_White_Shed', 742, 925, 432, 9, 11, '#e8e8e4', { parapet: 0, done(b, u, y, v, w, d) { b.shed(u, y, v, w, 1.6, d, '#eceae0', '#e8e8e4'); } });
  hero('Row_Arched_House', 935, 1083, 385, 10, 13, '#d3d3d4', { band: '#a3a6b4', bay: 2.8, done(b, u, y, v, w, d) { b.shed(u, y, v + .3, w, 1.6, d, '#cdc9b8', '#dcdcd8'); } });
  hero('RedRoof_House', 1087, 1238, 345, 10, 14, '#dededd', { band: '#a9aabb', bay: 2.9, parapet: 0, done(b, u, y, v, w, d) {
    b.box(u, y, v, w, 2.1, d, '#7f9a80'); windows(b, face(b, 0, w, d, u, v), w, y - .3, 1, 2.4, { bay: 4, wh: 1, noac: 1 }); b.box(u - .1, y, v, .12, 2.1, d, '#eeeeea'); b.gable(u, y + 2.1, v, w, 2.6, d, '#c22d33', '#eeeeea'); } });
  hero('Brick_Fin_Building', 1242, 1430, 345, 11, 14, '#8a6257', { fins: 2.1, bay: 2.1, ratio: .55, wh: 1.7, trim: '#b9b4aa', parapet: 0, done(b, u, y, v, w, d) {
    b.box(u, y, v, w, 1.9, d, '#ddd595'); windows(b, face(b, 0, w, d, u, v), w, y - .4, 1, 2.3, { bay: 3, wh: .8, noac: 1 }); b.gable(u, y + 1.9, v, w, 2, d, '#bccdb0', '#ddd595'); } });
  hero('Balustrade_House', 1872, 2128, 338, 12, 14, '#e3e4e0', { band: '#c9cbc8', bay: 4.2, ratio: .8, wh: 1.7, parapet: 0, done(b, u, y, v, w, d) { for (let s = 0; s <= w; s += .7) b.box(u + s - .1, y, v, .2, .8, .2, '#eceeea'); b.box(u, y + .8, v - .05, w, .18, .3, '#f2f3ef'); b.shed(u + w * .5, y, v + 5, w * .3, 2.6, 6, '#c9c9c0', '#d8d8d2'); } });
  // 廣告塔
  { const s = hero('Billboard_Tower', 1012, 1068, 245, 27, 4, '#ececea', { blank: 1, parapet: 0, done(b, u, y, v, w, d) { b.box(u + .2, y, v + .2, w - .4, 2.4, d - .4, '#f6f6f3'); } });
    if (typeof document !== 'undefined') { const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#f6f6f3'; g.fillRect(0, 0, 256, 128); g.fillStyle = '#2c3440'; g.font = '700 56px "Noto Sans TC","Noto Sans CJK TC","Microsoft JhengHei",sans-serif'; g.textAlign = 'center'; g.fillText('廣告', 128, 56); g.fillText('出租', 128, 114);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const m = new THREE.Mesh(new THREE.PlaneGeometry(s.w - .5, 2.2), new THREE.MeshStandardMaterial({ map: t, roughness: .9 })); m.name = 'Billboard_Text'; const [X, D] = toXD(s.u + s.w / 2, s.v + .12); m.position.set(X, s.y + 1.2, -D); m.rotation.y = TH; G('Buildings_建築').add(m); } }
  // 中景與後景
  await TK(.218); hero('Round_Office', 372, 528, 232, 75, 22, '#e6e6e3', { band: '#f4f4f1', bay: 3, ratio: .85, wh: 1.5, done(b, u, y, v, w, d) { b.box(u + w * .5, y, v + 3, w * .34, 5.6, 12, '#e9e8dc'); { const r = 9.5, cv = v + r - 1; b.cyl(u, TL, cv, r, y - TL, '#e6e6e3', '#b9b9b2', 28); for (let k = TL + 1.4; k < y - 1; k += 3.2) b.cyl(u, k, cv, r + .06, 1.2, '#56636d', '#56636d', 28); } roofJunk(b, u, y, v, w * .4, d); } });
  const beige = { balcony: '#d9cbbd', bay: 3.4, trim: '#b7a79b', done: roofJunk };
  hero('Left_Tower_A', -40, 140, 34, 160, 24, '#c9b6a8', { ...beige, done(b, u, y, v, w, d) { b.box(u + w * .2, y, v + 5, w * .6, 4, 10, '#d8c8b8'); roofJunk(b, u, y, v, w, d); } });
  hero('Left_Tower_B', 152, 236, 82, 172, 22, '#b5a39a', beige);
  const wh = { band: '#d5d6d3', balcony: '#f1f1ee', bay: 3.2, trim: '#d2d3d0', top: '#b8b8b2' };
  hero('White_Apartments_L', 1110, 1326, 165, 170, 18, '#e4e5e3', { ...wh, done(b, u, y, v, w, d) { b.box(u + w * .45, y, v + 4, w * .42, 4.6, 9, '#dfe0de'); roofJunk(b, u, y, v, w * .4, d); } });
  await TK(.219); hero('White_Apartments_M', 1330, 1384, 168, 178, 14, '#cfd1d1', wh);
  hero('White_Apartments_R', 1386, 1580, 163, 170, 18, '#e4e5e3', { ...wh, done(b, u, y, v, w, d) { b.box(u + w * .4, y, v + 4, w * .38, 6, 9, '#dcdddb'); roofJunk(b, u, y, v, w * .4, d); } });
  hero('Pink_Block', 1308, 1640, 84, 240, 28, '#c9aca0', { band: '#d9c6bc', bay: 3.6, ratio: .75, trim: '#cdb8ad', done(b, u, y, v, w, d) { b.box(u + w * .32, y, v + 8, w * .36, 6.5, 14, '#cbb4a8'); b.box(u + w * .34, y + 6.5, v + 9, w * .2, 2, 10, '#ddd5cc'); } });
  hero('HighRise_Grey', 1626, 1700, 38, 192, 20, '#75757a', { bay: 2.6, trim: '#8d8d91', balcony: '#8a8a8f' });
  hero('HighRise_Core', 1702, 1830, -12, 194, 24, '#d8c59c', { bay: 3.1, balcony: '#6f7077', trim: '#b9aa88', done(b, u, y, v, w, d) { b.box(u + w * .15, y, v + 5, w * .6, 7, 12, '#76767b'); b.box(u + w * .45, y, v + 4, w * .4, 9, 10, '#dccba4'); } });
  await TK(.220); hero('HighRise_Yellow', 1832, 1920, 30, 192, 20, '#d9c8a1', { bay: 3, trim: '#c2b28f' });
  hero('Orange_Block_L', 1670, 1864, 220, 150, 24, '#d99a62', { bay: 6, ratio: .5, wh: 1.2, skip: .55, noac: 1, trim: '#c48851' });
  hero('Orange_Block_R', 1868, 2070, 222, 148, 28, '#b97a55', { bay: 4, ratio: .85, wh: 1.3, noac: 1, trim: '#d99a62', done(b, u, y, v, w, d) { b.box(u + w * .08, y, v + 6, w * .7, 4, 14, '#d99a62'); const n = 24, r = 3.4, cu = u + w * .62, cy = y + 1, f = v - .5; for (let i = 0; i < n; i++) { const p = i / n * 6.2832, q = (i + 1) / n * 6.2832; b.tri([cu, cy, f], [cu + Math.cos(p) * r, cy + Math.sin(p) * r, f], [cu + Math.cos(q) * r, cy + Math.sin(q) * r, f], '#4b4a4c'); b.quad([cu + Math.cos(p) * r * .78, cy + Math.sin(p) * r * .78, f - .1], [cu + Math.cos(p) * r * .92, cy + Math.sin(p) * r * .92, f - .1], [cu + Math.cos(q) * r * .92, cy + Math.sin(q) * r * .92, f - .1], [cu + Math.cos(q) * r * .78, cy + Math.sin(q) * r * .78, f - .1], '#c9b7a5'); } } });
  hero('Right_Beige', 2192, 2318, 158, 205, 18, '#dccdb8', { ...wh, balcony: '#e8dccb', band: 0, done: roofJunk });
  hero('Right_White_A', 2290, 2390, 218, 165, 14, '#e6e6e2', { ...wh, done: roofJunk });
  hero('Right_White_B', 2458, 2590, 232, 125, 16, '#e8e7e2', { ...wh, done: roofJunk });
  hero('Back_Left_A', 500, 600, 184, 265, 16, '#bdb0a8', beige); hero('Back_Left_B', 612, 695, 208, 250, 16, '#c5b9b0', beige); hero('Back_Left_C', 746, 806, 196, 300, 16, '#cbc8c2', wh);


  // ----- 照片 3：左段街區（隔音牆起點附近）
  const c3 = { cam: S3 };
  hero('Campus_Main', 200, 728, 528, 100, 24, '#c9c4bb', { ...c3, bay: 3.3, ratio: .5, wh: 1.6, noac: 1, trim: '#b3aea5', done(b, u, y, v, w, d) { for (let i = 0; i <= 8; i++) b.box(u + w * (.36 + i * .0425), TL + 6, v - .9, .5, y - TL - 5, .9, '#dedad2'); b.box(u + w * .36, TL + 6, v - .1, w * .34, y - TL - 8, .15, '#3b4048'); b.box(u + w * .27, TL, v - 1.2, w * .085, y - TL + .5, 1.3, '#e9e7e1'); for (let i = 0; i < 9; i++) b.box(u + w * .72 + i * w * .031, TL + 4, v - .5, .4, y - TL - 3, .5, '#dedad2'); b.box(u + 4, y, v + 6, 14, 7, 12, '#a9a7a6'); b.box(u + 6, y + 7, v + 8, 8, 4, 8, '#b8b6b2'); } });
  await TK(.221); hero('Campus_Wing', 118, 198, 612, 98, 20, '#d3c8b6', { ...c3, bay: 4, ratio: .3, noac: 1 });
  hero('Grey_Terrace_Block', 1288, 1690, 790, 15, 15, '#a5a39b', { ...c3, band: '#8d8b84', bay: 5, ratio: .7, wh: 1.7, balcony: '#c9c6bd', parapet: 0, done(b, u, y, v, w, d) { b.shed(u + .3, y, v + 1, w - .6, 2.6, d - 4, '#8a8c88', '#5d6a6c'); for (let i = 0; i < 4; i++) tank(b, u + w * (.16 + i * .22), y + 2.4, v + d - 2); } });
  hero('Grey_Terrace_Left', 1000, 1284, 806, 17, 14, '#b1ada2', { ...c3, band: '#97938a', bay: 4.6, ratio: .7, balcony: '#cfccc3', done(b, u, y, v, w, d) { b.shed(u + w * .3, y, v + 1, w * .55, 2.8, 7, '#b9bda0', '#a5a39b'); for (let i = 0; i < 3; i++) tank(b, u + w * (.2 + i * .2), y, v + d - 3); } });
  hero('White_Corner_House', 1682, 1880, 868, 13, 13, '#d7d3c8', { ...c3, bay: 4.2, ratio: .45, done(b, u, y, v, w, d) { b.shed(u + w * .3, y, v + 2, w * .6, 3.4, 8, '#a9bccb', '#cfcabd'); tank(b, u + w * .2, y, v + 6); tank(b, u + w * .32, y, v + 7); } });
  hero('White_Stair_House', 634, 776, 690, 36, 14, '#d4d2cb', { ...c3, bay: 3.6, balcony: '#bdb9b0', done: roofJunk });
  hero('Brown_Brick_House', 804, 985, 712, 38, 14, '#7b4a3c', { ...c3, bay: 4, ratio: .7, wh: 1.6, band: '#8d5b49', done(b, u, y, v, w, d) { b.shed(u + w * .45, y, v + 1, w * .5, 2.6, 8, '#8f8d88', '#6b4438'); } });
  hero('Long_Old_Apartments', 262, 628, 745, 34, 14, '#9c9a93', { ...c3, bay: 4.2, ratio: .6, balcony: '#b4b1a8', done: roofJunk });
  hero('Concrete_Block', 2240, 2452, 575, 62, 20, '#85867f', { ...c3, bay: 6, ratio: .28, noac: 1, skip: .4, trim: '#74756f', done(b, u, y, v, w, d) { b.box(u, y, v, w * .46, 3, d, '#3e4244'); } });
  hero('Cream_Row', 1230, 1500, 650, 78, 16, '#dcd9d0', { ...c3, bay: 3.2, balcony: '#efede6', done: roofJunk });
  await TK(.222); hero('Gabled_White_Row', 1850, 2236, 640, 88, 16, '#dad7cf', { ...c3, bay: 3.2, balcony: '#eceae3', done(b, u, y, v, w, d) { for (let i = 0; i < 4; i++) b.gable(u + 2 + i * w / 4, y, v + 2, w / 4 - 3, 3.4, 9, '#8f8f8e', '#e4e2db'); } });
  for (const [i, u, w, y] of [[1, -196, 24, 47], [2, -168, 26, 52], [3, -139, 24, 50], [4, -112, 27, 55], [5, -82, 25, 56], [6, -54, 24, 54]]) heroUV('Apartment_Row_' + i, u, w, y, 292 + (i % 2) * 14, 20, pick(['#a99c90', '#b0a499', '#a19488']), { bay: 3.4, ratio: .55, noac: 1, trim: '#c9bfb4', balcony: '#8f847a', band: 0, done(b, a, t, v, q, d) { b.box(a + q * .3, t, v + 5, q * .4, 5, 10, '#b7aca1'); b.box(a + q * .26, t + 5, v + 4, q * .48, .6, 12, '#cfc6bb'); } });
  await TK(.223); { const b = new B().road(), a = S3.at(945, 930, 3).u, z = S3.at(1590, 930, 3).u; // 藍色鐵皮棚
    b.quad([a, 10.2, .9], [z, 11.2, .9], [z - 4, 14.6, 13], [a + 6, 14.6, 13], '#7fb4d6'); b.quad([z, 11.2, .9], [z + 1, 11, 12], [z - 4, 14.6, 13], [z - 4, 14.6, 13], '#5f93b5'); for (let u = a + 1; u < z; u += 5) for (const v of [1.05, 12]) b.box(u, TL, v, .25, v < 5 ? 8.4 : 12.2, .25, '#6f777c');
    const c = S3.at(600, 990, 4).u; b.quad([c, 7.9, .9], [c + 15, 7.9, .9], [c + 15, 9.4, 9], [c, 9.4, 9], '#8fc0dc'); for (const u of [c + .5, c + 7, c + 14]) for (const v of [1.05, 8.6]) b.box(u, TL, v, .2, v < 5 ? 5.9 : 7.2, .2, '#6f777c'); put('Buildings_建築', 'Blue_Roof_Sheds', b); feet.push([a - 1, 1, z + 2, 14], [c - 1, 1, c + 16, 10]); }
  { const b = new B().road(), u = S3.at(752, 900, 1).u, v = 1; b.cyl(u, TL, v, .45, 19, '#9aa0a1', '#9aa0a1', 10, .28); for (const y of [9, 15, 18]) { b.cyl(u, y, v, 1.3, .15, '#aeb3b3', '#aeb3b3', 10); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.28; b.box(u + Math.cos(a) * 1.3 - .05, y, v + Math.sin(a) * 1.3 - .05, .1, 1.1, .1, '#b9bebe'); if (y > 12) b.box(u + Math.cos(a) * 1.4 - .15, y + .2, v + Math.sin(a) * 1.4 - .1, .3, 1.9, .2, '#dfe2e1'); } } put('Buildings_建築', 'Telecom_Mast', b); feet.push([u - 2, 1, u + 2, 6]); }

  // ----- 照片 2：右段高速公路旁的大樓
  const c2 = { cam: S2 };
  hero('Brown_Twin_L', 165, 310, 190, 26, 22, '#a87863', { ...c2, bay: 3.2, trim: '#c9a896', balcony: '#b98d7a', done(b, u, y, v, w, d) { for (const q of [.08, .55]) { for (const e of [0, .33]) b.box(u + w * (q + e), y, v + 5, 1, 6, 9, '#9b6655'); b.box(u + w * q, y + 5, v + 5, w * .36, 1.1, 9, '#9b6655'); } } });
  hero('Brown_Twin_R', 312, 560, 188, 30, 22, '#6f5c55', { ...c2, bay: 3.4, trim: '#8d7a72', balcony: '#a39a94', done(b, u, y, v, w, d) { b.box(u + 1, TL + 14, v - 1.4, w * .4, 17, .4, '#c3d6df'); for (const e of [.08, .3, .52]) b.box(u + w * e, y, v + 6, 1, 7, 9, '#9b6655'); b.box(u + w * .08, y + 6, v + 6, w * .48, 1.2, 9, '#9b6655'); } }); // 廣告看板留白
  { const b = new B(), a = S2.at(385, 150, 44), e = S2.at(338, 28, 44), A = toXD(a.u, 44), E = toXD(e.u, 44), n = 12; const q = (t, s) => [lerp(A[0], E[0], t) + s[0], lerp(a.y - 6, e.y, t) + s[1], lerp(A[1], E[1], t)]; for (const s of [[-.6, 0], [.6, 0], [0, 1]]) b.rod(q(0, s), q(1, s), .13, '#5b6b72'); for (let i = 0; i < n; i++) { b.rod(q(i / n, [-.6, 0]), q((i + 1) / n, [.6, 0]), .07, '#5b6b72'); b.rod(q(i / n, [.6, 0]), q((i + 1) / n, [0, 1]), .07, '#5b6b72'); } b.rod(q(0, [0, 0]), [A[0], TL, A[1]], .5, '#5b6b72'); put('Buildings_建築', 'Crane', b); }
  hero('Dark_Frame_Tower', 606, 732, 172, 60, 22, '#666a73', { ...c2, bay: 3.4, ratio: .75, noac: 1, trim: '#7c808a', done(b, u, y, v, w, d) { b.box(u + w * .5, y, v + 5, w * .25, 5, 10, '#595d66'); } });
  hero('Beige_Twin_Top', 1028, 1140, 182, 40, 24, '#cdbd9f', { ...c2, bay: 3.2, trim: '#b5a688', balcony: '#8b8178', done(b, u, y, v, w, d) { b.box(u + w * .1, y, v + 5, w * .22, 12, 8, '#d8c9ab'); b.box(u + w * .52, y, v + 5, w * .36, 13, 8, '#d8c9ab'); } });
  await TK(.224); hero('White_Frame_Tower', 1216, 1328, 158, 24, 22, '#6c6663', { ...c2, bay: 4, ratio: .8, wh: 1.9, noac: 1, trim: '#8b8480', done(b, u, y, v, w, d) { b.box(u - 1.6, TL, v - .6, 2.6, y - TL + 1, d + 1, '#ebe9e3'); b.box(u + w - 1, TL, v - .6, 2.6, y - TL + 1, d + 1, '#ebe9e3'); b.box(u - 1.6, y - .6, v - .6, w + 3.2, 1.8, d + 1, '#ebe9e3'); b.box(u + w * .32, y, v + 6, w * .3, 8, 9, '#6c6663'); } });
  hero('Grey_Slab_Block', 890, 1024, 236, 30, 20, '#a3a09b', { ...c2, bay: 3.2, balcony: '#c4c1bb', done: roofJunk });
  heroUV('Blue_Net_Site', 752, 26, 44, 52, 22, '#3f7fc0', { blank: 1, parapet: 0, done(b, u, y, v, w, d) { for (let k = TL + 3; k < y; k += 3.4) b.box(u - .4, k, v - .4, w + .8, .25, d + .8, '#6fa3d3'); b.box(u + w * .4, y, v + 4, w * .3, 5, 9, '#d6cdb4'); } });

  // ----- 照片 4：左段遠處的工廠
  const plant = (n, u, w, h, v, d, c, o) => heroUV(n, u, w, h, v, d, c, { noac: 1, ...o });
  plant('Factory_Long_Shed', -462, 92, 15, 48, 34, '#8c8783', { bay: 7, ratio: .6, H: 6, done(b, u, y, v, w, d) { for (let i = 0; i < 6; i++) b.gable(u + 1 + i * w / 6, y, v, w / 6 - 1.6, 2.6, d, '#d9dbd9', '#a9a5a0'); } });
  plant('Factory_Blue_White', -352, 52, 36, 104, 24, '#dfe3e6', { bay: 6.4, ratio: .55, H: 5, wh: 2.6, trim: '#9aa3aa', done(b, u, y, v, w, d) { for (let i = 0; i < 4; i++) b.box(u + 4 + i * 13, TL + 4, v - .5, 5, y - TL - 6, .5, '#4a86cf'); b.box(u + w, TL, v + 2, 14, 52, 18, '#d3d8dc'); b.box(u + w, TL + 52, v + 2, 14, 1, 18, '#eef0f1'); } });
  await TK(.225); plant('Factory_Grey_Hall', -420, 40, 26, 110, 30, '#9b9ea1', { bay: 9, ratio: .4, H: 8, done(b, u, y, v, w, d) { b.gable(u, y, v, w, 3, d, '#b4b8ba', '#9b9ea1'); b.cyl(u + w * .5, y - 4, v + d + 3, 1.7, 26, '#6e7376', '#4a4d4f', 12, 1.3); for (const e of [.35, .65]) b.cyl(u + w * e, TL, v + d + 9, 3.4, 20, '#b9bdbf', '#d2d5d6', 16); } });
  for (const [i, u, w, v] of [[1, -300, 26, 22], [2, -268, 24, 24], [3, -240, 22, 50], [4, -300, 30, 58]]) plant('Warehouse_' + i, u, w, 8.5, v, 22, '#d5d8d8', { bay: 7, ratio: .4, H: 6.5, parapet: 0, done(b, a, y, z, q, d) { b.gable(a, y, z, q, 3.2, d, '#e6e9ea', '#d5d8d8'); } });

  // ----- 照片 2：河與高速公路之間的平房、鐵皮倉庫
  { const g0 = { y0: 0, parapet: 0, noac: 1 }; const p = S2.gnd(600, 575); heroUV('Cream_Bungalow', p[0] - 10, 24, 4.2, -80, 9, '#dfe0b8', { ...g0, bay: 4, H: 4, done(b, u, y, v, w, d) { b.shed(u - .4, y - .4, v - .4, w * .6, 1.2, d + .8, '#e6e4c4', '#dfe0b8'); b.box(u + w * .62, y, v, w * .38, .4, d, '#f0f0ea'); tank(b, u + w * .7, y + .4, v + 4); b.box(u + w * .1, 0, v - 6, w * .4, 3, 6, '#b9c3c6', '#a9b5ba'); } });
    for (const [n, u, w, v, h, c] of [['Metal_Hall_1', 318, 34, -100, 7, '#c9d2d4'], ['Metal_Hall_2', 360, 30, -92, 9, '#bcd0cf'], ['Metal_Hall_3', 452, 40, -110, 8, '#dfe2e0'], ['Metal_Hall_4', 500, 34, -96, 9.5, '#e6e8e6']]) heroUV(n, u, w, h, v, 20, '#c4c8c6', { ...g0, bay: 6, ratio: .4, H: 6, done(b, a, y, z, q, d) { b.gable(a, y, z, q, 3, d, c, '#d5d8d6'); } });
  }
  // 南岸道路：接天橋南端，經村落通到模型西緣
  southY = bedH(...brUV(US, 5.5)) + .5;
  let southYs = null; const south2 = new THREE.CatmullRomCurve3([[US - 14, 5.5], [US, 5.5]].map(p => brUV(...p)).concat([[104, -346], [74, -374], [10, -386], [-80, -388], [-170, -396], [-262, -424], [-370, -454], [U0, -470]]).map(p => new THREE.Vector3(p[0], 0, p[1])), false, 'centripetal').getSpacedPoints(170).map(p => [p.x, p.z]).filter(p => p[1] < brUV(US, 5.5)[1] + 1);
  const nearSouth = (u, v, m) => south2.some(p => Math.hypot(p[0] - u, p[1] - v) < m);
  { const b = new B().road(), W = 4.6, n = south2.length, nrm = south2.map((p, i) => { const a = south2[Math.max(0, i - 1)], c = south2[Math.min(n - 1, i + 1)], l = Math.hypot(c[0] - a[0], c[1] - a[1]); return [-(c[1] - a[1]) / l, (c[0] - a[0]) / l]; }), raw = south2.map((p, i) => Math.max(...[-1.4, -.7, 0, .7, 1.4].map(k => bedH(p[0] + nrm[i][0] * W * k, p[1] + nrm[i][1] * W * k))) + .4), ys = raw.map((_, i) => { let t = 0, c = 0; for (let k = -4; k <= 4; k++) if (raw[i + k] !== undefined) { t += raw[i + k]; c++; } return Math.max(t / c, raw[i] - .12); }); for (let i = 0; i < 6; i++) ys[i] = lerp(southY, ys[6], i / 6); southYs = ys;
    const pt = (i, k, dy) => [south2[i][0] + nrm[i][0] * k, ys[i] + dy, south2[i][1] + nrm[i][1] * k];
    for (let i = 0; i < n - 1; i++) { const w0 = i < 5 ? lerp(5.5, W, i / 5) : W, w1 = i < 4 ? lerp(5.5, W, (i + 1) / 5) : W; b.quad(pt(i, -w0, 0), pt(i + 1, -w1, 0), pt(i + 1, w1, 0), pt(i, w0, 0), '#74736f'); for (const s of [-1, 1]) { b.quad(pt(i, s * w0, 0), pt(i + 1, s * w1, 0), pt(i + 1, s * (w1 + 1.2), -1.6), pt(i, s * (w0 + 1.2), -1.6), '#7b7a52'); b.quad(pt(i, s * (w0 - .4), .015), pt(i + 1, s * (w1 - .4), .015), pt(i + 1, s * (w1 - .28), .015), pt(i, s * (w0 - .28), .015), '#e6e4da'); } if (i % 3 < 2) b.quad(pt(i, -.07, .015), pt(i + 1, -.07, .015), pt(i + 1, .07, .015), pt(i, .07, .015), '#d9c06a');
      if (i % 9 === 4) { const q = pt(i, W + .7, 0), t = pt(i, W - 1.4, 0); b.cyl(q[0], q[1] - 1, q[2], .09, 8, '#b9beb9', '#b9beb9', 6, .06); for (let k = 0; k < 1; k++) b.quad([q[0], q[1] + 6.95, q[2] - .05], [t[0], t[1] + 7.2, t[2] - .05], [t[0], t[1] + 7.2, t[2] + .05], [q[0], q[1] + 6.95, q[2] + .05], '#b9beb9'); b.lit(4, () => b.box(t[0] - .25, t[1] + 7.1, t[2] - .25, .5, .12, .5, '#e6e8e2')); const w = b.P(t[0], t[1] + 7.05, t[2]); lamps.push([w[0], w[1], w[2], t[1] + .03]); } }
    put('Terrain_地形', 'South_Road', b); }

  // ----- 照片 5：南岸的村落、長棚和便道
  { const wl = ['#d9d7cf', '#e8e6df', '#c3beb3', '#b3aca0', '#d3c6ae', '#cfd4d6'], rf = ['#c9ced0', '#9aa7a8', '#a9b7ad', '#8d5a45', '#b9b4a8', '#dfe2e2']; let n = 0;
    const home = (x0, x1, yt, yb, c) => { const [u, v] = S5.gnd((x0 + x1) / 2, yb, 2.6), d = Math.hypot(u + 7.5, v + 189), w = Math.max(5, (x1 - x0) / 1600 * d), h = Math.max(3.4, (yb - yt) / 1600 * d), dp = rr(9, 13), g = Math.min(bedH(u, v), bedH(u - w / 2, v - dp)) - .5; if (nearSouth(u, v - dp / 2, 7 + Math.max(w, dp) / 2) || feet.some(f => u - w / 2 < f[2] && u + w / 2 > f[0] && v - dp < f[3] && v > f[1])) return; const k = R();
      heroUV('Village_House_' + String(++n).padStart(2, '0'), u - w / 2, w, g + h, v - dp, dp, c || pick(wl), { y0: g, noac: 1, bay: 3.6, parapet: k < .5 ? 0 : undefined, balcony: h > 7 && R() < .5 ? '#e4e2da' : 0, done(b, a, y, z, q, e) { if (k < .3) b.gable(a, y, z, q, 2.2, e, pick(rf), '#cfcbc0'); else if (k < .5) b.shed(a, y, z, q, 1.8, e, pick(rf), '#d2cfc5'); else { b.shed(a + q * .2, y, z + e * .3, q * .5, 2.6, e * .5, pick(rf), '#d2cfc5'); tank(b, a + q * .85, y, z + e * .5); } } }); };
    for (const a of [[945, 1025, 842, 903, '#c9c6be'], [960, 1030, 808, 846, '#a8604a'], [640, 735, 866, 900, '#e9ebec'], [835, 935, 866, 900, '#dfe2e0'], [780, 860, 846, 882, '#dcd8cc'], [745, 777, 856, 888], [1030, 1112, 832, 872, '#ddd2ba'], [270, 345, 836, 884, '#b9b5ab'], [246, 326, 792, 846, '#d9d7d0'], [480, 535, 818, 862, '#eceeee'], [345, 392, 822, 858, '#c98f6a'], [385, 435, 802, 838], [0, 62, 782, 832, '#aaa8a6'], [0, 40, 876, 908, '#e6dfc9'], [220, 268, 758, 784, '#f0f1f0'], [486, 508, 756, 778, '#e6e6e2'], [555, 598, 766, 796, '#b98f6d'], [1160, 1233, 790, 814, '#d5d8d6'], [1290, 1330, 782, 812, '#a49c90'], [1524, 1564, 749, 770, '#eef0f0'], [1372, 1400, 748, 768], [1104, 1144, 776, 812, '#c2ab9b'], [686, 724, 742, 776, '#cdbfae'], [738, 766, 744, 768, '#dfe7ec'], [792, 860, 766, 798, '#dfe2e2'], [862, 932, 768, 792, '#d9d2bf'], [840, 880, 740, 762], [934, 984, 764, 786, '#9c8d84']]) home(...a);
    for (let i = 0; i < 46; i++) { const x = rr(650, 1120), y = rr(744, 806), w = rr(26, 48); home(x, x + w, y - rr(16, 30), y); }
    const a = S5.gnd(368, 1012, 2), b = S5.gnd(8, 1092, 2), L = Math.hypot(b[0] - a[0], b[1] - a[1]), an = Math.atan2(b[1] - a[1], b[0] - a[0]), [X, D] = toXD(...a), q = new B().frame(X, D, an + TH), g = bedH(...a) - .6; // 綠屋頂長棚
    q.box(0, g, -5, L, 5, 10, '#e3dcc6'); q.gable(0, g + 5, -5, L, 2.4, 10, '#8fae9f', '#e3dcc6', .8); for (let x = 3; x < L - 3; x += 5) for (const z of [-5.06, 5.02]) q.box(x, g + 1.6, z, 2.6, 1.6, .05, '#4b565a'); put('Buildings_建築', 'Green_Roof_Hall', q);
    for (let i = 0; i <= 8; i++) { const t = i / 8, u = lerp(a[0], b[0], t), v = lerp(a[1], b[1], t); feet.push([u - 6, v - 6, u + 6, v + 6]); } }
  await TK(.227); const lanes = [[[1080, 980], [1105, 1040], [1190, 1082], [1335, 1118], [1560, 1178], [1800, 1222], [2100, 1290], [2576, 1392]], [[110, 1330], [230, 1285], [420, 1215], [620, 1178], [860, 1150]]].map(p => p.map(q => S5.gnd(...q, 1)));
  { const b = new B().road(); for (const L of lanes) for (let i = 0; i < L.length - 1; i++) for (let k = 0; k < 8; k++) { const p = t => [lerp(L[i][0], L[i + 1][0], t), lerp(L[i][1], L[i + 1][1], t)], A = p(k / 8), C = p((k + 1) / 8), l = Math.hypot(C[0] - A[0], C[1] - A[1]) || 1, nx = -(C[1] - A[1]) / l * 1.9, ny = (C[0] - A[0]) / l * 1.9, f = (q, e) => [q[0] + nx * e, bedH(q[0] + nx * e, q[1] + ny * e) + .16, q[1] + ny * e]; b.quad(f(A, -1), f(C, -1), f(C, 1), f(A, 1), L === lanes[0] ? pick(['#a5967e', '#9b8c75']) : '#9a9a92'); } put('Terrain_地形', 'South_Lanes', b).castShadow = false; }
  const offLane = (u, v, m) => !nearSouth(u, v, m + 5) && !lanes.some(L => L.some((p, i) => { if (!i) return false; const a = L[i - 1], dx = p[0] - a[0], dy = p[1] - a[1], t = Math.max(0, Math.min(1, ((u - a[0]) * dx + (v - a[1]) * dy) / (dx * dx + dy * dy))); return Math.hypot(u - a[0] - dx * t, v - a[1] - dy * t) < m; }));

  // ----- 資源回收廠：天橋旁、側車道邊（怪手、圍籬、廢料堆見照片 2 左側）
  let digger = null; const YL = 1.6, yv0 = u => Math.max(-88, pl(top, u) + 4), YU0 = 91, YU1 = 216, YV1 = -59;
  { const b = new B().road(), Yp = (x, y, z) => [x, y, z]; feet.push([YU0 - 2, -92, YU1 + 2, -56.5], [77, -62, 93, -51]);
    for (let u = YU0; u < YU1; u += 5) { const e = u + 5, a = yv0(u), c = yv0(e), t = pick(['#8b867b', '#928d81', '#858074']); b.quad(Yp(u, YL, a), Yp(e, YL, c), Yp(e, YL, YV1), Yp(u, YL, YV1), t); b.quad(Yp(u, -.6, a), Yp(e, -.6, c), Yp(e, YL, c), Yp(u, YL, a), '#a39d90'); b.quad(Yp(e, 0, YV1), Yp(u, 0, YV1), Yp(u, YL, YV1), Yp(e, YL, YV1), '#a39d90'); }
    for (const [u, w] of [[YU0, 0], [YU1, 1]]) b.quad(Yp(u, -.6, YV1), Yp(u, -.6, yv0(u)), Yp(u, YL, yv0(u)), Yp(u, YL, YV1), '#a39d90');
    b.quad(Yp(78, LOW + .02, -60), Yp(YU0 + .1, YL + .01, -66), Yp(YU0 + .1, YL + .01, YV1), Yp(78.6, LOW + .02, -52.6), '#7c7a74'); b.quad(Yp(78, 0, -60), Yp(YU0, 0, -66), Yp(YU0, YL, -66), Yp(78, LOW, -60), '#a39d90'); b.quad(Yp(78.6, LOW + .02, -52.6), Yp(YU0, YL + .01, YV1), Yp(YU0, YL + .01, -54), Yp(82, LOW + .02, -51.2), '#7c7a74');
    b.yo = YL;
    // 鐵皮圍籬
    const fc = ['#c9d1d5', '#bcc6cb', '#d3d9db', '#a9b8bf', '#8fb0bd'], fence = (u0, v0, u1, v1) => { const L = Math.hypot(u1 - u0, v1 - v0), n = Math.max(1, Math.round(L / 2.4)), nx = -(v1 - v0) / L * .06, ny = (u1 - u0) / L * .06; for (let i = 0; i < n; i++) { const a = [lerp(u0, u1, i / n), lerp(v0, v1, i / n)], c = [lerp(u0, u1, (i + .97) / n), lerp(v0, v1, (i + .97) / n)], h = 2.4 + rr(-.1, .1), k = pick(fc); b.quad([a[0] - nx, 0, a[1] - ny], [c[0] - nx, 0, c[1] - ny], [c[0] - nx, h, c[1] - ny], [a[0] - nx, h, a[1] - ny], k); b.quad([c[0] + nx, 0, c[1] + ny], [a[0] + nx, 0, a[1] + ny], [a[0] + nx, h, a[1] + ny], [c[0] + nx, h, c[1] + ny], k); b.box(a[0] - .05, 0, a[1] - .05, .1, 2.6, .1, '#6d7478'); } };
    for (let u = YU0; u < YU1; u += 12.5) { const e = Math.min(YU1, u + 12.5); fence(u, yv0(u) + .4, e, yv0(e) + .4); fence(u, YV1 - .4, e, YV1 - .4); } fence(YU0 + .2, yv0(YU0), YU0 + .2, -67); fence(YU1 - .2, yv0(YU1), YU1 - .2, YV1);
    // 廢料堆、壓縮方塊、輪胎、舊家電
    const PAL = { metal: ['#8d9499', '#a7adb0', '#6f6a64', '#8a5a3c', '#a8693f', '#5d6469', '#b9bec0'], paper: ['#b89566', '#c7a678', '#a98556', '#d6c3a0', '#cfcabd'], pet: ['#bfe0e0', '#8fc7cf', '#dfeeee', '#7fb78f', '#e8f1f1', '#5fa3c4'], mix: ['#c23f36', '#3f76b8', '#e0b13c', '#d8d5cb', '#5c8f58', '#8d9499', '#7a5b45'] };
    const pile = (u, v, rad, h, pal, n) => { const c = PAL[pal], m = 14; for (let i = 0; i < m; i++) { const a = i / m * 6.2832, e = (i + 1) / m * 6.2832, q = (t, k) => [u + Math.cos(t) * rad * k * (1 + .08 * Math.sin(t * 3)), h * (1 - k) * .96, v + Math.sin(t) * rad * k * .85]; b.quad(q(a, 1), q(e, 1), q(e, .5), q(a, .5), pick(c)); b.tri(q(a, .5), q(e, .5), [u, h * .97, v], pick(c)); } for (let i = 0; i < n; i++) { const a = R() * 6.2832, k = Math.sqrt(R()), y = h * (1 - k) * .95, w = rr(.25, .9), t = rr(.08, .5), d = rr(.2, .8), x = u + Math.cos(a) * rad * k, z = v + Math.sin(a) * rad * k * .85, rot = R() * 6.28, ca = Math.cos(rot) * w / 2, sa = Math.sin(rot) * w / 2, tl = rr(-.3, .3), cc = pick(c); const p = (i2, j, up) => [x + ca * i2 - sa * j * d / w, y + up + tl * i2 * .4, z + sa * i2 + ca * j * d / w]; b.quad(p(-1, -1, t), p(1, -1, t), p(1, 1, t), p(-1, 1, t), cc); b.quad(p(-1, -1, 0), p(1, -1, 0), p(1, -1, t), p(-1, -1, t), cc); b.quad(p(1, -1, 0), p(1, 1, 0), p(1, 1, t), p(1, -1, t), cc); } };
    const bales = (u, v, nu, nv, nh, pal) => { for (let k = 0; k < nh; k++) for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { if (k === nh - 1 && R() < .3) continue; const c = pick(PAL[pal]); b.box(u + i * 1.28 + rr(-.04, .04), k * 1.02, v + j * 1.28 + rr(-.04, .04), 1.2, 1, 1.2, c, pick(PAL[pal])); for (const t of [.35, .8]) b.box(u + i * 1.28 + t - .02, k * 1.02 + .02, v + j * 1.28 - .06, .035, .96, .03, '#4e4b46'); } };
    pile(200, -74, 7.5, 5.2, 'metal', 420); pile(188, -69, 5.5, 3.6, 'metal', 260); pile(176, -80, 5.5, 3.2, 'mix', 260); pile(118, -68, 4.6, 2.6, 'paper', 200); pile(151, -80, 4.2, 2.4, 'pet', 220); pile(210, -65, 3.6, 2.2, 'mix', 120);
    bales(126, -64.5, 6, 3, 3, 'paper'); bales(158, -84.5, 6, 2, 3, 'pet'); bales(166, -64.6, 5, 3, 3, 'metal'); bales(99, -73, 3, 2, 2, 'paper');
    for (let i = 0; i < 9; i++) { const u = 160 + (i % 5) * 1.05, v = -74.5 + Math.floor(i / 5) * 1.05; for (let k = 0; k < 3 + (i % 3); k++) { b.cyl(u, k * .26, v, .46, .25, '#26272a', '#33353a', 12); b.cyl(u, k * .26 + .251, v, .24, .005, '#17181a', '#17181a', 10); } }
    for (let i = 0; i < 12; i++) { const u = 104 + (i % 6) * 1.15, v = -70.6 - Math.floor(i / 6) * 1.2, t = i % 3; if (v < yv0(u) + 1) continue; if (t) { b.box(u, 0, v, .65, .9, .62, '#e4e6e5'); for (let k = 0; k < 12; k++) { const a = k / 12 * 6.28, c = (k + 1) / 12 * 6.28; b.tri([u + .32, .45, v - .01], [u + .32 + Math.cos(a) * .2, .45 + Math.sin(a) * .2, v - .01], [u + .32 + Math.cos(c) * .2, .45 + Math.sin(c) * .2, v - .01], '#4c565c'); } } else { b.box(u, 0, v, .7, 1.75, .68, '#cfd6d8'); b.box(u + .05, 1.15, v - .015, .6, .02, .02, '#7f888c'); } }
    // 分類棚、打包機、輸送帶
    { const u = 134, v = -78, w = 22, d = 11; for (let i = 0; i <= 4; i++) for (const z of [0, d]) b.box(u + i * w / 4 - .12, 0, v + z - .12, .24, z ? 6.2 : 5.2, .24, '#6f777b'); b.quad([u - .8, 5.2, v - .8], [u + w + .8, 5.2, v - .8], [u + w + .8, 6.35, v + d + .8], [u - .8, 6.35, v + d + .8], '#7fa9bd'); for (let i = 0; i <= 11; i++) b.box(u - .8 + i * 2.13, 5.24 + 0, v - .82, .06, .12, .1, '#5e8496'); b.quad([u, 0, v + d], [u + w, 0, v + d], [u + w, 6.2, v + d], [u, 6.2, v + d], '#b7c3c8'); feet.push([u, v, u + w, v + d]);
      b.box(u + 2, 0, v + 5.5, 4.4, 2.3, 2, '#3f7d5b'); b.box(u + 6.4, .5, v + 5.8, 2.6, 1.1, 1.4, '#2f5f46'); b.box(u + 2.4, 2.3, v + 5.8, 1.7, 1, 1.4, '#e0b13c'); b.box(u + 9.4, 0, v + 5.9, 1.2, 1, 1.2, '#b89566'); b.quad([u + 11, .7, v + 6], [u + 18, 2.6, v + 6], [u + 18, 2.6, v + 7.2], [u + 11, .7, v + 7.2], '#2c2e31'); for (let i = 0; i < 4; i++) b.box(u + 11.5 + i * 2, 0, v + 6.1, .12, .8 + i * .54, 1, '#c9972d'); b.lit(4, () => { for (const x of [4, 11, 18]) b.box(u + x, 5.4, v + 5, 1.5, .1, .3, '#f2efe2'); }); const l = b.P(u + 11, 5, v + 5); lamps.push([l[0], l[1], l[2], YL + .03]); }
    // 地磅、辦公貨櫃
    b.box(94, 0, -65, 10, .14, 3.2, '#5e6468'); b.box(93, 0, -65.1, .9, .16, 3.4, '#e0b13c'); b.box(104.1, 0, -65.1, .9, .16, 3.4, '#e0b13c'); b.box(106.5, 0, -64.6, 6.2, 2.6, 2.5, '#dfe3e2', '#c9cecd'); b.lit(.9, () => { b.box(107.2, 1, -64.64, 1.6, 1, .04, '#4a5560'); b.box(110.4, 1, -64.64, 1.6, 1, .04, '#4a5560'); }); b.box(109.2, 0, -64.65, .85, 2, .05, '#5f7480');
    // 回收車（柵欄車斗）、堆高機
    const truck = (u, v, k, load) => { b.box(u, .55, v, 6.4, .25, 2.1, '#3a3d40'); b.box(u + 4.7, .6, v, 1.7, 2.1, 2.1, k); b.box(u + 6.36, 1.55, v + .15, .06, .8, 1.8, '#2b343b'); for (const e of [-.01, 2.06]) { for (let i = 0; i < 8; i++) b.box(u + .05 + i * .64, .8, v + e, .07, 1.9, .05, '#4f7ea8'); for (const y of [.9, 1.7, 2.6]) b.box(u, y, v + e, 4.6, .09, .05, '#4f7ea8'); } for (let i = 0; i < 26; i++) b.box(u + rr(.2, 3.7), rr(.85, 2.3), v + rr(.15, 1.3), rr(.4, .8), rr(.3, .6), rr(.4, .7), pick(PAL[load])); for (const x of [.9, 5.3]) for (const z of [-.05, 1.8]) b.box(u + x, 0, v + z, .85, .85, .35, '#1c1d1f'); b.lit(2, () => { b.box(u + 6.4, .9, v + .15, .04, .2, .35, '#f3f0dc'); b.box(u + 6.4, .9, v + 1.6, .04, .2, .35, '#f3f0dc'); }); };
    truck(95.6, -64.4, '#e8e9e6', 'mix'); truck(178, -63.5, '#3f76b8', 'metal'); b.box(146, .3, -66, 2, 1, 1.2, '#e0a22c'); b.box(146.2, 1.3, -65.9, .1, 1.2, .1, '#33363a'); b.box(147.6, 1.3, -65.9, .1, 1.2, .1, '#33363a'); b.box(146.1, 2.5, -66, 1.7, .08, 1.2, '#33363a'); b.box(145.7, .1, -65.9, .15, 2.4, .9, '#4a4d50'); for (const z of [-65.8, -65.2]) b.box(144.6, .2, z, 1.1, .07, .15, '#4a4d50'); for (const x of [146.2, 147.4]) for (const z of [-66.1, -64.9]) b.box(x, 0, z, .5, .5, .22, '#1c1d1f');
    for (const [u, v] of [[128, -61], [170, -61], [206, -61]]) { b.cyl(u, 0, v, .1, 7.5, '#aeb4b4', '#aeb4b4', 7, .07); b.lit(4, () => b.box(u - .5, 7.3, v - .8, 1, .4, .25, '#f2efe2')); const l = b.P(u, 7.2, v - 1); lamps.push([l[0], l[1], l[2], YL + .03]); }
    b.box(92.2, 0, -66.6, .25, 4.6, .25, '#6f777b'); b.box(92.2, 0, -59.9, .25, 4.6, .25, '#6f777b'); b.box(92.1, 3.4, -66.8, .3, 1.5, 7.2, '#2f6f57'); put('Recycling_資源回收廠', 'Yard', b);
    { const c = document.createElement('canvas'); c.width = 512; c.height = 108; const g = c.getContext('2d'); g.fillStyle = '#2f6f57'; g.fillRect(0, 0, 512, 108); g.fillStyle = '#fff'; g.font = '700 78px "Noto Sans TC","Noto Sans CJK TC","Microsoft JhengHei",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('資源回收廠', 256, 58); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const m = new THREE.Mesh(new THREE.PlaneGeometry(7, 1.45), new THREE.MeshStandardMaterial({ map: t, roughness: .9 })); m.name = 'Yard_Sign'; const [X, D] = toXD(92.05, -63.2); m.position.set(X, YL + 4.15, -D); m.rotation.y = TH - Math.PI / 2; G('Recycling_資源回收廠').add(m); }
    // 怪手：履帶固定，上半身會轉
    const e = S2.gnd(270, 592), du = Math.min(YU1 - 9, e[0] - 14), dv = -67, tb = new B().frame(0, 0, 0); for (const z of [-1.5, .8]) tb.box(-2, 0, z, 4, .9, .7, '#35322f'); const up = new B().frame(0, 0, 0); up.box(-1.9, .95, -1.35, 3.5, 1.4, 2.7, '#d9572b'); up.box(.1, 2.35, -1.25, 1.5, 1.5, 1.2, '#42505a'); up.box(-1.9, 2.35, -1.2, 1.4, .4, 2.4, '#b8431f'); const arm = [[1.2, 2.2], [4.6, 6], [8, 4.6]]; for (let i = 0; i < 2; i++) { const [a, y] = arm[i], [c, z] = arm[i + 1], L = Math.hypot(c - a, z - y), nx = -(z - y) / L * .34, ny = (c - a) / L * .34, o = .26; for (const w of [-o, o]) up.quad([a - nx, y - ny, w], [c - nx, z - ny, w], [c + nx, z + ny, w], [a + nx, y + ny, w], '#e07b35'); for (const k of [-1, 1]) up.quad([a + nx * k, y + ny * k, -o], [c + nx * k, z + ny * k, -o], [c + nx * k, z + ny * k, o], [a + nx * k, y + ny * k, o], '#e8883f'); }
    up.box(7.9, 3.4, -.12, .24, 1.2, .24, '#3a3d40'); up.cyl(8.02, 3, 0, .5, .45, '#4a4d50', '#4a4d50', 10, .35); for (let i = 0; i < 5; i++) { const a = i / 5 * 6.2832, c = Math.cos(a), z = Math.sin(a), w = .28; up.quad([8.02 + c * .45 - z * w, 3.1, z * .45 + c * w], [8.02 + c * .45 + z * w, 3.1, z * .45 - c * w], [8.02 + c * 1.05 + z * w, 2.3, z * 1.05 - c * w], [8.02 + c * 1.05 - z * w, 2.3, z * 1.05 + c * w], '#5a5d60'); up.tri([8.02 + c * 1.05 - z * w, 2.3, z * 1.05 + c * w], [8.02 + c * 1.05 + z * w, 2.3, z * 1.05 - c * w], [8.02 + c * .5, 1.35, z * .5], '#4a4d50'); }
    const dg = new THREE.Group(), m1 = new THREE.Mesh(tb.geo(), mat), m2 = new THREE.Mesh(up.geo(), mat); dg.name = 'Excavator'; m1.castShadow = m2.castShadow = true; dg.add(m1, m2); const [X, D] = toXD(du, dv); dg.position.set(X, YL, -D); dg.rotation.y = TH; G('Recycling_資源回收廠').add(dg); digger = m2; }
  await TK(.228); const tableArea = (u, v) => u < -205 ? 0 : u < -70 ? v < 215 : u > 345 ? v < 92 : 1;

  feet.push([31.5, 0, 41.6, 58], [-1, 56.4, 341, 65.6]);
  // 密集透天厝：依街廓自動填滿
  const walls = ['#d8d6cf', '#c9c7c0', '#e4e2da', '#bdb8ae', '#d9d0b8', '#cfc4ad', '#b9b3a8', '#dedfdc', '#a98d7c', '#c7cdc8'], roofs = ['#e2e0d6', '#cfd6d0', '#b8c7b2', '#a94a42', '#d8d3b8', '#9fb0b8', '#c3bfb4', '#8d8f8c'];
  let chunk = 0;
  for (let v = 9, row = 0; v < V1 - 14; row++) {
    const d = rr(10, 12.5), bs2 = {}; let b;
    for (let u = -204; u < U1 - 8;) { const w = rr(4.6, 9.5); const c = u; u += w + (R() < .1 ? rr(2, 6) : 0); if (R() < .04 || ((Math.round(u) + 740) % 74 < 7) || !tableArea(c, v)) continue; const ck = Math.floor((c + 480) / 160); b = bs2[ck] ||= new B().road();
      if (feet.some(f => c < f[2] && c + w > f[0] && v < f[3] && v + d > f[1])) continue;
      if (blocked(c, v, w, d)) b = new B().road(); const fl = v < 40 ? pick([2, 3, 3, 3]) : pick([2, 3, 3, 4, 4, 5]), H = 3.15, wa = pick(walls), h = fl * H, vv = v + rr(0, .8);
      b.box(c, TL, vv, w, h, d, wa, pick(['#a7a59c', '#97948c', '#b5b2a8'])); for (const s of [0, 2]) windows(b, face(b, s, w, d, c, vv), w, TL, fl, H, { bay: 3, skip: .08 }); if (R() < .5) windows(b, face(b, 3, w, d, c, vv), d, TL, fl, H, { bay: 4.5, ratio: .3, skip: .4 });
      const y = TL + h, k = R(); if (k < .42) b.shed(c + .2, y, vv + rr(.2, 2), w - .4, rr(2.4, 3.2), d * rr(.5, .8), pick(roofs), pick(walls)); else if (k < .62) { b.box(c + .2, y, vv + 1, w - .4, 2, d * .7, pick(walls)); b.gable(c + .2, y + 2, vv + 1, w - .4, 1.3, d * .7, pick(roofs), '#cfcdc4'); } else b.box(c + .5, y, vv + d * .5, 3, 2.6, 3, pick(walls), '#9d9a92');
      if (R() < .7) { tank(b, c + w * .3, y, vv + d * .88); if (R() < .4) tank(b, c + w * .3 + 1.5, y, vv + d * .88); } }
    v += d + (row % 2 ? 7 : 1.2); ++chunk; for (const k in bs2) put('Buildings_建築', 'Houses_Row_' + String(chunk).padStart(2, '0') + '_' + k, bs2[k]);
  }

  // ================= 高速公路與隔音牆
  await TK(.236); const F = new B().road(), L = U1 - U0;
  F.box(U0, RL - .3, -39, L, .3, 38.4, '#8b8a88'); F.box(U0, RL, -39.3, L, .95, .35, '#8a877f'); F.box(U0, RL, -1.1, L, .75, .4, '#6d6b66');
  F.box(U0, RL, -20.6, L, .7, .25, '#7a7771'); F.box(U0, RL, -18.4, L, .7, .25, '#7a7771'); F.box(U0, RL, -20.4, L, .35, 2, '#5a5038');
  for (let u = U0 + 1; u < U1 - 5; u += rr(6, 13)) { const w = rr(3, 9); if (u + w > U1) break; for (let s = 0; s < w; s += .8) F.box(u + s, RL + .3, -20.1 + rr(-.1, .1), .85, rr(.9, 1.15), 1.5, pick(['#55692f', '#4a5e2b', '#627637'])); }
  for (const v of [-35, -22, -17, -4]) F.box(U0, RL + .005, v, L, .012, .16, '#e4e2d8');
  for (const v of [-31, -26.8, -13, -8.6]) for (let u = U0 + 2; u < U1 - 5; u += 10) F.quad([u, RL + .015, v], [u + 4, RL + .015, v], [u + 4, RL + .015, v + .15], [u, RL + .015, v + .15], '#e4e2d8');
  F.box(U0, RL + .8, -21.1, L, .3, .06, '#c3c6c8');
  put('Freeway_高速公路', 'Freeway_Deck', F);
  const S = new B().road();
  const W0 = -118.5, W1 = 564; for (let u = W0, i = 0; u < W1; u += 2.5, i++) { const h = i < 2 ? 1.4 : i < 4 ? 2.2 : 3; S.box(u, RL + .75, -.95, 2.38, h, .1, pick(['#cfdbe6', '#d6e0e9', '#c9d6e2', '#d9dfe6'])); S.box(u + 2.36, RL + .7, -1.05, .14, h + .25, .3, '#f1f3f4'); S.box(u, RL + .75 + h, -1.05, 2.5, .16, .3, '#f4f5f5'); }
  put('Freeway_高速公路', 'Noise_Barrier', S);
  const frontage = new B().road(); for (let u = U0; u < U1; u += 5) { const e = Math.min(U1, u + 5), a = FB(u), c = FB(e), near = Math.abs(u + 2.5 - UC) < 11; for (const [v0, v1, dy, hx] of [[-49.5, -41.5, 0, '#6f6f6d'], ...(near ? [] : [[-45.62, -45.48, .012, '#d9cf8e']])]) { const z = near ? -.05 : 0; frontage.quad([u, a + dy + z, v0], [e, c + dy + z, v0], [e, c + dy + z, v1], [u, a + dy + z, v1], hx); } }
  // 街區側：沿路堤的道路、進市區的街道
  frontage.box(U0, TL, 1, L, .05, 7, '#6b6b69'); frontage.box(U0, TL + .05, 4.43, L, .008, .14, '#d9cf8e'); frontage.box(32.4, TL, 8, 8.4, .05, 50, '#6b6b69'); frontage.box(36.5, TL + .05, 9, .14, .008, 48, '#d9cf8e'); frontage.box(0, TL, 57, 340, .05, 8, '#6b6b69'); frontage.box(0, TL + .05, 60.9, 340, .008, .14, '#d9cf8e');
  put('Freeway_高速公路', 'Side_Roads', frontage);

  // 夜間的車燈光束與光暈
  const tex = f => { const c = document.createElement('canvas'); c.width = c.height = 64; f(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
  const soft = tex(g => { const q = g.createRadialGradient(32, 32, 0, 32, 32, 32); q.addColorStop(0, '#fff'); q.addColorStop(.18, '#999'); q.addColorStop(.5, '#2a2a2a'); q.addColorStop(1, '#000'); g.fillStyle = q; g.fillRect(0, 0, 64, 64); }), cone = tex(g => { const im = g.createImageData(64, 64); for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const k = Math.max(0, 1 - Math.abs(y - 31.5) / 32), v = 255 * Math.pow(1 - x / 63, 1.5) * Math.min(1, x / 5) * k * k * (3 - 2 * k), i = (y * 64 + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; } g.putImageData(im, 0, 0); });
  const ADD = { blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, opacity: 0 }, beamM = new THREE.MeshBasicMaterial({ ...ADD, map: cone, color: '#ffe9c0', side: THREE.DoubleSide }), headM = new THREE.SpriteMaterial({ ...ADD, map: soft, color: '#fff0d0' }), tailM = new THREE.SpriteMaterial({ ...ADD, map: soft, color: '#ff3a24' }), nightThings = [];
  const beamG = new THREE.BufferGeometry(); beamG.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, .7, 15, 0, 3, 15, 0, -3, 0, 0, .7, 15, 0, -3, 0, 0, -.7], 3)); beamG.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
  const beam = (o, x, y, k) => { const m = new THREE.Mesh(beamG, beamM), a = new THREE.Sprite(headM), z = new THREE.Sprite(tailM); m.name = 'Light_Beam'; m.position.set(x, .05, 0); m.scale.set(k, 1, k); m.renderOrder = 3; a.position.set(x + .15, y, 0); a.scale.setScalar(2.3 * k); z.position.set(-x - .1, y, 0); z.scale.setScalar(1.5 * k); o.add(m, a, z); nightThings.push(m, a, z); };

  // 車輛
  const cars = []; const car = (name, body, suv) => { const b = new B(), dy = suv ? .16 : 0, k = '#22272c', G1 = '#262d34', G2 = '#2b343c', st = [[-2.36, .6], [-2.3, .84], [-2.05, .95], [-1.6, .98], [-.6, .97], [.6, .95], [1.05, .93], [1.6, .87], [2.05, .77], [2.28, .64], [2.36, .5]].map(([x, y]) => { const w = .93 * (1 - .16 * Math.pow(Math.abs(x) / 2.36, 7)), t = y + dy; return [[x, .3, w - .1], [x, .38, w - .02], [x, .38 + (t - .38) * .5, w], [x, t - .09, w - .035], [x, t - .02, w - .11], [x, t, w - .26]]; });
    for (let i = 0; i < st.length - 1; i++) { for (const s of [-1, 1]) for (let q = 0; q < 5; q++) { const f = (a, e) => [st[a][e][0], st[a][e][1], st[a][e][2] * s]; b.quad(f(i, q), f(i + 1, q), f(i + 1, q + 1), f(i, q + 1), q ? body : k); } const a = st[i][5], c = st[i + 1][5]; b.quad([a[0], a[1], -a[2]], [c[0], c[1], -c[2]], [c[0], c[1], c[2]], [a[0], a[1], a[2]], body); }
    for (const e of [0, st.length - 1]) for (let q = 0; q < 5; q++) { const [x, y, w] = st[e][q], [, Y, Q] = st[e][q + 1]; b.quad([x, y, -w], [x, y, w], [x, Y, Q], [x, Y, -Q], q < 2 ? k : body); }
    // 車艙：前後擋風玻璃、側窗、車頂與窗柱
    const y0 = .93 + dy, H = suv ? .66 : .53, [ra, rb, ta, tb] = suv ? [-2.12, 1.25, -1.86, .42] : [-1.82, 1.3, -1.02, .38], Y = y0 + H, zb = .83, zt = .65, m = (ta + tb) / 2, P = (x, t, s, o = 0) => [x, y0 + (Y - y0) * t, s * (zb + (zt - zb) * t + o)], at = (t, e) => e < .5 ? ra + (ta - ra) * t : rb + (tb - rb) * t;
    b.quad([rb, y0 - .02, -zb], [rb, y0 - .02, zb], [tb, Y, zt], [tb, Y, -zt], G2); b.quad([ra, y0, zb], [ra, y0, -zb], [ta, Y, -zt], [ta, Y, zt], G2);
    const rx = [ta - .06, ta + .12, m, tb - .1, tb + .07], ry = [Y - .015, Y + .035, Y + .055, Y + .035, Y - .015]; for (let i = 0; i < 4; i++) { for (const s of [-1, 1]) b.quad([rx[i], ry[i] - .05, s * (zt + .015)], [rx[i + 1], ry[i + 1] - .05, s * (zt + .015)], [rx[i + 1], ry[i + 1], s * (zt - .13)], [rx[i], ry[i], s * (zt - .13)], body); b.quad([rx[i], ry[i], -zt + .13], [rx[i + 1], ry[i + 1], -zt + .13], [rx[i + 1], ry[i + 1], zt - .13], [rx[i], ry[i], zt - .13], body); }
    for (const s of [-1, 1]) { b.quad(P(ra, 0, s), P(rb, 0, s), P(tb, 1, s), P(ta, 1, s), G1); const bar = (x0, x1, w) => b.quad(P(x0 - w, 0, s, .012), P(x0 + w, 0, s, .012), P(x1 + w, .97, s, .012), P(x1 - w, .97, s, .012), body); bar(rb - .05, tb - .02, .045); bar(ra + .07, ta + .04, suv ? .07 : .11); bar(-.32, -.32, .035); if (suv) bar(-1.28, -1.24, .05);
      for (const x of [-1.2, -.32, .92]) b.quad([x - .008, .42, s * .934], [x + .008, .42, s * .934], [x + .008, y0 - .1, s * .905], [x - .008, y0 - .1, s * .905], k); for (const x of [-.55, .55]) b.box(x - .09, y0 - .2, s * .915 - .012, .18, .03, .024, k); b.box(.92, y0 + .02, s * .93 - .07, .1, .14, .14, body);
      for (const x of [-1.45, 1.45]) for (let i = 0; i < 9; i++) { const p = -.25 + i / 9 * 3.64, q = -.25 + (i + 1) / 9 * 3.64; b.tri([x, .34, s * .936], [x + Math.cos(p) * .41, .34 + Math.sin(p) * .41, s * .936], [x + Math.cos(q) * .41, .34 + Math.sin(q) * .41, s * .936], '#101112'); } }
    b.box(2.33, .42, -.42, .04, .13, .84, k); b.box(2.36, .44, -.19, .015, .1, .38, '#e9eae6'); b.box(-2.385, .62 + dy, -.19, .02, .1, .38, '#e9eae6');
    b.lit(2, () => { for (const s of [-1, 1]) b.quad([2.2, .72 + dy, s * .74], [2.345, .6 + dy * .6, s * .5], [2.375, .52 + dy * .6, s * .5], [2.27, .55 + dy * .6, s * .78], '#f3f0dc'); }); b.lit(3, () => { for (const s of [-1, 1]) b.quad([-2.31, .84 + dy, s * .76], [-2.33, .84 + dy, s * .42], [-2.385, .66 + dy, s * .42], [-2.375, .66 + dy, s * .78], '#b3201c'); });
    for (const x of [-1.45, 1.45]) for (const z of [-.95, .74]) for (let i = 0; i < 16; i++) { const p = i / 16 * 6.2832, q = (i + 1) / 16 * 6.2832, f = (e, k, r = .34) => [x + Math.cos(e) * r, .34 + Math.sin(e) * r, z + k]; b.quad(f(p, 0), f(q, 0), f(q, .21), f(p, .21), '#1b1b1c'); for (const n of [-.002, .212]) { b.quad(f(p, n, .22), f(q, n, .22), f(q, n), f(p, n), '#1b1b1c'); b.tri([x, .34, z + n], f(p, n, .22), f(q, n, .22), i % 4 < 3 ? '#a4a8aa' : '#3a3d40'); } }
    const o = new THREE.Mesh(smooth(b.geo(), .75), matC); o.name = name; o.castShadow = true; beam(o, 2.4, .7, 1); return o; };
  const addCar = (n, body, suv, u, v, dir, sp) => { const o = car(n, body, suv); o.userData = { u, v, dir, sp }; G('Vehicles_車輛').add(o); cars.push(o); };
  const uOf = (px, py) => toUV(...gnd(px, py, RL));
  { const a = uOf(1077, 614), c = uOf(1568, 556), e = uOf(850, 616); addCar('Black_SUV', '#1d2330', true, a[0], a[1], 1, 24); addCar('White_Car', '#eef0f1', false, c[0], Math.max(c[1], -15), -1, 26); addCar('White_Car_2', '#e3e5e6', false, e[0], a[1] + 4.2, 1, 27);
    addCar('Red_Car', '#9c2b28', false, 215, -10.8, -1, 25); addCar('Silver_Car', '#a9afb4', false, 265, -28.8, 1, 23); addCar('White_Van', '#dfe0dc', true, 290, -6.4, -1, 21); addCar('Blue_Car', '#33506e', false, 175, -33, 1, 22); }
  await TK(.238); { const uc = S3.at(200, 1100, -30).u, b = new B(); b.box(-8, 1.2, -1.25, 11.4, 2.75, 2.5, '#26302e', '#d9dcd8'); b.box(-8, .85, -1.1, 11.4, .3, 2.2, '#3a3a3a'); b.box(-7, .5, -1.27, 6, .35, .04, '#c4382e'); b.box(3.7, .7, -1.2, 2.3, 2.5, 2.4, '#eceeed'); b.quad([3.7, 3.2, -1.2], [5.4, 3.2, -1.2], [3.8, 4, -1.1], [3.7, 4, -1.1], '#eceeed'); b.quad([3.7, 3.2, 1.2], [5.4, 3.2, 1.2], [3.8, 4, 1.1], [3.7, 4, 1.1], '#eceeed'); b.quad([5.4, 3.2, -1.2], [5.4, 3.2, 1.2], [3.8, 4, 1.1], [3.8, 4, -1.1], '#f5f6f5'); b.box(6, 1.9, -1.1, .05, 1.1, 2.2, '#2b343b'); b.lit(2, () => { for (const z of [-1.05, .65]) b.box(6, .95, z, .07, .2, .4, '#f3f0dc'); }); b.lit(3, () => { for (const z of [-1.1, .7]) b.box(-8.07, .95, z, .07, .2, .4, '#b3201c'); }); b.box(4.6, 1.9, -1.23, 1, .9, .04, '#2b343b'); b.box(4.6, 1.9, 1.19, 1, .9, .04, '#2b343b');
    for (const x of [-6.6, -5.4, 1.8, 4.9]) for (const z of [-1.22, .92]) for (let i = 0; i < 12; i++) { const p = i / 12 * 6.2832, q = (i + 1) / 12 * 6.2832, f = (e, k) => [x + Math.cos(e) * .5, .5 + Math.sin(e) * .5, z + k]; b.quad(f(p, 0), f(q, 0), f(q, .3), f(p, .3), '#1b1b1c'); b.tri([x, .5, z], f(p, 0), f(q, 0), '#8a8c8e'); b.tri([x, .5, z + .3], f(q, .3), f(p, .3), '#8a8c8e'); }
    const o = new THREE.Mesh(smooth(b.geo(), .6), matC); o.name = 'Truck'; o.castShadow = true; beam(o, 6, 1, 1.15); o.userData = { u: uc, v: -30, dir: 1, sp: 20 }; G('Vehicles_車輛').add(o); cars.push(o);
    addCar('White_SUV_L1', '#e9ebec', true, uc + 14, -25, 1, 20.5); addCar('White_SUV_L2', '#dfe2e3', true, uc + 13, -11, -1, 24); addCar('Silver_SUV_L3', '#c3c8cb', true, uc + 9, -7, -1, 23); addCar('Grey_Hatch', '#59636b', false, S3.at(1410, 1068, -11).u, -10.8, -1, 25);
    const cs = ['#e9ebec', '#23272c', '#8d2a28', '#aeb4b8', '#31506e', '#dcdcd6', '#4c4f52']; for (let i = 0; i < 26; i++) { const d = i % 2 ? 1 : -1, ln = d > 0 ? pick([-33, -28.8, -24.4]) : pick([-15, -10.8, -6.4]); addCar('Car_' + (i + 1), pick(cs), R() < .4, i < 10 ? lerp(U0 + 10, -180, i / 10) : lerp(330, U1 - 10, (i - 10) / 16), ln, d, d > 0 ? { '-33': 21, '-28.8': 23, '-24.4': 26 }[ln] : { '-15': 27, '-10.8': 25, '-6.4': 22 }[ln]); } }
  await TK(.241); const placeCar = o => { const { u, v, dir } = o.userData, [X, D] = toXD(u, v); o.position.set(X, RL, -D); o.rotation.y = TH + (dir < 0 ? Math.PI : 0); }; cars.forEach(placeCar);

  // ================= 橋、排水口、燈桿
  const Br = new B().frame(br0[0], br0[1], ba);
  // 沿道路縱坡鋪設的長條：a0 到 a1、橫向 b0 到 b1、相對路面高度 y0 到 y1；base 給定時側面往下填實
  const strip = (b0, b1, y0, y1, side, topc, a0 = UN, a1 = US, base = null) => { const cutN = b => Math.max(a0, a0 === UN ? UN + b * .123 : a0), N = Math.ceil((a1 - a0) / 4); for (let i = 0; i < N; i++) { const p = b => lerp(cutN(b), a1, i / N), q = b => lerp(cutN(b), a1, (i + 1) / N), Y = roadY, lo = a => base === null ? Y(a) + y0 : Math.min(base, Y(a) + y0); const A = p(b0), C = q(b0), E = p(b1), G = q(b1);
      Br.quad([A, lo(A), b0], [C, lo(C), b0], [C, Y(C) + y1, b0], [A, Y(A) + y1, b0], side); Br.quad([G, lo(G), b1], [E, lo(E), b1], [E, Y(E) + y1, b1], [G, Y(G) + y1, b1], side); Br.quad([A, Y(A) + y1, b0], [C, Y(C) + y1, b0], [G, Y(G) + y1, b1], [E, Y(E) + y1, b1], topc); if (base === null) Br.quad([E, lo(E), b1], [G, lo(G), b1], [C, lo(C), b0], [A, lo(A), b0], side);
      if (!i) Br.quad([E, lo(E), b1], [A, lo(A), b0], [A, Y(A) + y1, b0], [E, Y(E) + y1, b1], side); if (i === N - 1) Br.quad([C, lo(C), b0], [G, lo(G), b1], [G, Y(G) + y1, b1], [C, Y(C) + y1, b0], side); } };
  strip(0, 11, -1.5, 0, '#cfc7b4', '#7d7c79', -4, BE - 4); strip(0, 11, -1, 0, '#b9b2a2', '#7d7c79', UN, -4, -.8); strip(0, 11, -1, 0, '#b9b2a2', '#7d7c79', BE - 4, US, -1.2);
  strip(-1, 12, -1, -.04, '#a9a498', '#8f8b82', UN + 3, -50.6, .6);
  const J0 = -51.8, J1 = -40.8; // 與側車道的路口
  for (const [a0, a1] of [[UN + 4, J0], [J1, US]]) { strip(.3, 2.1, 0, .12, '#bdb8ab', '#b5a796', a0, a1); strip(9.2, 10.7, 0, .12, '#bdb8ab', '#b5a796', a0, a1); for (const b of [2.35, 8.85]) strip(b, b + .12, 0, .014, '#eceae2', '#eceae2', a0, a1); strip(5.54, 5.66, 0, .014, '#e0b93c', '#e0b93c', a0, a1); }
  for (const a of [J0 - .2, J1 + .2, UN + 3.4]) for (let b = 2.8; b < 8.8; b += .95) { const y = roadY(a) + .02, w = a < J0 ? -2.4 : 2.4; Br.quad([a, y, b], [a + w, roadY(a + w) + .02, b], [a + w, roadY(a + w) + .02, b + .5], [a, y, b + .5], '#eceae2'); } // 斑馬線
  for (const b of [0, 10.7]) { const JS = b ? -29.5 : J1 + 1; strip(b, b + .3, 0, .55, '#e8e6df', '#efede6', JS, US - 2); for (const y of [.8, 1.08]) strip(b + .1, b + .2, y, y + .07, '#dcdeda', '#e6e8e4', JS, US - 2); for (let u = JS + .1; u < US - 2; u += 2.5) Br.box(u, roadY(u) + .55, b + .1, .1, .6, .1, '#dcdeda'); }
  // 涵洞洞口：門楣、限高桿、洞內燈
  for (const [a, d] of [[-52, 1], [-92.3, -1]]) { Br.box(a - .3, RL - 1.5, -1.6, .6, 1.5, 14.2, '#c9c4b8'); for (const b of [-1.5, 11.3]) Br.box(a - .3, .8, b, .6, RL - 2.2, 1, '#c9c4b8'); for (let k = 0; k < 22; k++) Br.box(a + d * .36 - .06, RL - 1.5, .1 + k * .5, .12, .32, .5, k % 2 ? '#26272a' : '#f0c02c'); }
  for (const a of [-58, -66, -74, -82, -88]) for (const b of [.2, 10.4]) Br.lit(4, () => Br.box(a - .7, RL - 1.35, b, 1.4, .14, .4, '#f2efe2')); for (const a of [-62, -78]) { const w = Br.P(a, RL - 1.5, 5.5); lamps.push([w[0], w[1], w[2], LOW + .03]); }
  const bedAt = (u, b) => { const X = br0[0] + u * Math.cos(ba) - b * Math.sin(ba), D = br0[1] + u * Math.sin(ba) + b * Math.cos(ba); return bedH(...toUV(X, D)); };
  for (const u of [8, 34, 60, 99, 138]) { const orange = u > 50, y1 = BL - 2.6; Br.box(u, y1, .3, 2, 1.1, 10.4, '#b9ad97');
    if (!orange) { for (const b of [1.2, 8.2]) Br.cyl(u + 1, -7, b + .6, .85, y1 + 7, '#aaa08c', '#aaa08c', 12); continue; }
    const g = bedAt(u, 5) - .3; Br.box(u - 3, g - 1.5, -1.5, 8, 2, 14, '#a39a86', '#b3aa96'); const y0 = g + .5; // 照片 2：補強的橘色橋墩
    for (const b of [1.5, 4.4, 7.3]) { Br.cyl(u + 1, y0, b, 1.05, y1 - y0, '#e8752a', '#e8752a', 18); Br.cyl(u + 1, y1 - 1, b, 1.1, 1, '#d9662a', '#d9662a', 18, 1.45); for (let i = 0; i < 14; i++) { const a = i / 14 * 6.2832, c = Math.cos(a), z = Math.sin(a), w = .07; Br.tri([u + 1 + c * 1, y0 + 1.5, b + z * 1], [u + 1 + c * 1.75 - z * w, y0, b + z * 1.75 + c * w], [u + 1 + c * 1 - z * w, y0, b + z * 1 + c * w], '#f08233'); Br.tri([u + 1 + c * 1, y0 + 1.5, b + z * 1], [u + 1 + c * 1 + z * w, y0, b + z * 1 - c * w], [u + 1 + c * 1.75 + z * w, y0, b + z * 1.75 - c * w], '#d9662a'); } }
    Br.cyl(u + 1, y0 - 1, 9.9, .8, y1 - y0 + 1, '#9d937f', '#9d937f', 12); }
  { const u = 57.4; for (const e of [0, 1]) for (const b of [-1.1, -.25]) Br.box(u + e, BL - 4.4, b, .08, 5, .08, '#9aa1a1'); for (let y = BL - 4.3; y < BL + .6; y += .45) { Br.box(u, y, -1.1, 1.08, .05, .05, '#9aa1a1'); Br.box(u, y, -1.1, .05, .05, .9, '#9aa1a1'); Br.box(u + 1.03, y, -1.1, .05, .05, .9, '#9aa1a1'); } } // 檢修梯
  for (let u = -2; u < BE - 6; u += 2.2) Br.quad([u, BL - 1.45, -.012], [u + rr(.1, .7), BL - 1.45, -.012], [u + .3, BL - rr(.1, .7), -.012], [u + .1, BL - .05, -.012], pick(['#bfb59f', '#c5bba6', '#b3a993']));
  const brLamp = (u, b, d) => { const e = b + 1.9 * d, BL = roadY(u); Br.cyl(u, BL, b, .1, 7.6, '#b9beb9', '#b9beb9', 7, .06); Br.box(u - .05, BL + 7.55, Math.min(b, e), .1, .1, 1.9, '#b9beb9'); Br.lit(4, () => Br.box(u - .13, BL + 7.45, e - .35, .26, .12, .7, '#e6e8e2')); const w = Br.P(u, BL + 7.4, e); lamps.push([w[0], w[1], w[2], BL + .15]); };
  for (const u of [-36, -14, 8.9, 41, 73, 105, 137, 165, 197]) brLamp(u, .15, 1); for (const u of [-25, 0, 25, 57, 89, 121, 153, 181, 212]) brLamp(u, 10.85, -1);
  put('Bridge_橋樑', 'Bridge', Br);
  const inBridge = (X, D) => { const a = X - br0[0], b = D - br0[1], u = a * Math.cos(ba) + b * Math.sin(ba), v = -a * Math.sin(ba) + b * Math.cos(ba); return u > UN - 2 && u < US + 4 && v > -4 && v < 15; };
  const Q = new B().road();
  { const s0 = 4.62, s1 = 5.0, n = 8; for (let i = 0; i < n; i++) { const f = t => { const s = lerp(s0, s1, t) * 1; return s; }, t0 = .38 + i / n * .62, t1 = .38 + (i + 1) / n * .62, a = bank(f(i / n), t0), b = bank(f((i + 1) / n), t1), k = (p, du, dy) => [p[0] + du, p[1] + dy, p[2]]; Q.quad(k(b, -.9, .12), k(b, .9, .12), k(a, .9, .12), k(a, -.9, .12), '#8f9c98'); Q.quad(k(b, -1.3, .1), k(b, -.9, .5), k(a, -.9, .5), k(a, -1.3, .1), '#9d937d'); Q.quad(k(b, .9, .5), k(b, 1.3, .1), k(a, 1.3, .1), k(a, .9, .5), '#9d937d'); }
    const p = bank(s0, .36); Q.box(p[0] - 1.6, p[1] - .6, p[2], 3.2, 2.1, 2.6, '#a39983'); Q.box(p[0] - 1, p[1] - .1, p[2] - .06, 2, 1.2, .1, '#23211d'); }
  put('Bridge_橋樑', 'Drain_Outlet', Q);
  { const D = new B().road(), fu = []; for (let i = 0; i < 16; i++) { const e = t => { const p = bank(lerp(4.62, 5.0, t), .38 + t * .62); return [p[0], p[1] + .2, p[2]]; }, a = e(i / 16), b = e((i + 1) / 16), w = .72; D.quad([b[0] - w, b[1], b[2]], [b[0] + w, b[1], b[2]], [a[0] + w, a[1], a[2]], [a[0] - w, a[1], a[2]], '#8fa8a8'); const U = [[70 + i + 1, -.5], [70 + i + 1, .5], [70 + i, .5], [70 + i, -.5]].map(([x, y]) => [x * 1.6, y]); for (const n of [0, 1, 2, 0, 2, 3]) fu.push(...U[n]); } const m = put('River_河道', 'Drain_Water', D, wm); m.castShadow = false; m.geometry.setAttribute('flow', new THREE.Float32BufferAttribute(fu, 2)); }
  const Po = new B(); const lamp = (px, py, v, lev, arm) => { const a = at(px, py, v), [X, D] = toXD(a.u, v); Po.rod([X, lev, D], [X, a.y, D], .09, '#b9beb9'); if (arm) { Po.rod([X, a.y, D], [X + 2.2 * arm, a.y + .5, D], .06, '#b9beb9'); Po.box(X + 2.2 * arm - .35, a.y + .42, D - .12, .7, .12, .24, '#dfe3e0'); } else for (const k of [.4, 1.1]) Po.box(X - 1.1, a.y - k, D - .06, 2.2, .12, .12, '#d5d3c9'); };
  lamp(2072, 500, -41, 1.4, 0); lamp(2430, 465, -41, 1.4, 0);
  { const a = at(1215, 552, -39.8), [X, D] = toXD(a.u, -39.8); Po.rod([X, 1.2, D], [X, a.y, D], .16, '#e2b62f'); }
  // 側車道旁的電線桿和電線（照片 2、4）
  { let prev = null; for (let u = U0 + 14; u < U1 - 6; u += 36) { if (u > -40 && u < 100) { prev = null; continue; } const [X, D] = toXD(u, -52.4), h = BL + 9.5; Po.rod([X, FB(u) - .6, D], [X, h, D], .14, '#b5b1a6'); const w = [ST * 1.1, -CT * 1.1]; const tips = [-1, 1].map(k => [X - w[0] * k, h - .5, D - w[1] * k]); Po.rod(tips[0], tips[1], .06, '#a5a197'); { const e = [X - ST * 3.4, BL + 7.6, D + CT * 3.4]; Po.rod([X, BL + 7, D], e, .05, '#a5a197'); Po.lit(4, () => Po.box(e[0] - .3, e[1] - .1, e[2] - .3, .6, .12, .6, '#e6e8e2')); lamps.push([e[0], e[1] - .1, -e[2], FB(u) + .06]); } if (prev) for (const k of [0, 1]) for (let i = 0; i < 6; i++) { const q = t => prev[k].map((a, n) => lerp(a, tips[k][n], t) - (n == 1 ? 4 * 1 * t * (1 - t) : 0)); Po.rod(q(i / 6), q((i + 1) / 6), .025, '#3c3f40'); } prev = tips; } }
  await TK(.242); put('Bridge_橋樑', 'Poles_Lamps', Po);


  // ================= 天橋上的機車、行人、狗、腳踏車（局部座標：x 前進、y 向上、z 右側）
  let moverGroup = 'BridgeTraffic_天橋人車'; const movers = [], limbGeo = {}, YUP = new THREE.Vector3(0, 1, 0), tv = new THREE.Vector3();
  const mesh = b => { const m = new THREE.Mesh(smooth(b.geo()), mat); m.castShadow = m.receiveShadow = true; return m; };
  const ball = (b, x, y, z, rx, ry, rz, hex, det = 1) => { const g = new THREE.IcosahedronGeometry(1, det).getAttribute('position'); for (let i = 0; i < g.count; i += 3) b.tri(...[0, 1, 2].map(k => [x + g.getX(i + k) * rx, y + g.getY(i + k) * ry, -z - g.getZ(i + k) * rz]), hex); };
  const loft = (b, rings, hex, n = 8) => { const f = ([x, y, rx, rz], i) => { const a = i / n * 6.2832; return [x + Math.cos(a) * rx, y, Math.sin(a) * rz]; }; for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < n; i++) b.quad(f(rings[k], i), f(rings[k], i + 1), f(rings[k + 1], i + 1), f(rings[k + 1], i), hex); for (const q of [rings[0], rings[rings.length - 1]]) for (let i = 0; i < n; i++) b.tri([q[0], q[1], 0], f(q, i), f(q, i + 1), hex); };
  const ext = (b, pts, hw, hex) => { const v = pts.map(p => new THREE.Vector2(...p)); for (const t of THREE.ShapeUtils.triangulateShape(v, [])) for (const z of [-hw, hw]) b.tri(...t.map(i => [v[i].x, v[i].y, z]), hex); for (let i = 0; i < v.length; i++) { const p = v[i], q = v[(i + 1) % v.length]; b.quad([p.x, p.y, -hw], [q.x, q.y, -hw], [q.x, q.y, hw], [p.x, p.y, hw], hex); } };
  const limb = (g, hex, r) => { if (!limbGeo[hex]) { const b = new B(); b.cyl(0, 0, 0, 1, 1, hex, hex, 7, .8); limbGeo[hex] = smooth(b.geo()); } const m = new THREE.Mesh(limbGeo[hex], mat); m.castShadow = true; g.add(m); return (a, c) => { tv.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]); const L = tv.length(); m.position.set(...a); m.quaternion.setFromUnitVectors(YUP, tv.divideScalar(L)); m.scale.set(r, L, r); }; };
  const ik = (a, c, l1, l2, sg) => { const dx = c[0] - a[0], dy = c[1] - a[1], d = Math.min(Math.hypot(dx, dy), l1 + l2 - .002), ux = dx / d, uy = dy / d, k = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - k * k)) * sg; return [a[0] + ux * k - uy * h, a[1] + uy * k + ux * h, (a[2] + c[2]) / 2]; };
  const skin = '#d9a883';
  // o：衣褲髮色、hat/helmet、hip 位置、lean 前傾；回傳 pose(腳[右,左], 手[右,左])
  const human = (g, o) => {
    const t = new THREE.Group(), b = new B(), hip = o.hip || [0, .88], lean = o.lean || 0; loft(b, [[0, -.08, .12, .16], [0, .06, .115, .15], [0, .3, .13, .18], [0, .5, .1, .19], [0, .56, .06, .08]], o.top, o.full ? 16 : 8); loft(b, [[.01, .53, .05, .05], [.02, .64, .05, .05]], o.full ? '#2b3036' : skin, o.full ? 12 : 8); if (o.full) for (const z of [-1, 1]) ball(b, 0, .49, z * .19, .066, .066, .062, o.top, 2); else ball(b, .03, .74, 0, .1, .125, .09, skin);
    if (o.full) { const h = o.helmet, v = '#1c232b'; ball(b, .012, .785, 0, .158, .145, .132, h, 2); ball(b, .06, .7, 0, .108, .07, .1, h, 2); for (let i = 0; i < 6; i++) { const f = (n, y, r) => [.03 + Math.cos(-1.15 + n / 6 * 2.3) * r, y, Math.sin(-1.15 + n / 6 * 2.3) * r * .92]; b.quad(f(i, .745, .147), f(i + 1, .745, .147), f(i + 1, .835, .14), f(i, .835, .14), v); } b.box(-.1, .915, -.018, .17, .016, .036, o.trim); loft(b, [[0, .3, .136, .186], [0, .36, .132, .19]], o.trim, 16); } else if (o.helmet) { ball(b, .01, .775, 0, .145, .135, .135, o.helmet); b.box(.1, .7, -.1, .05, .09, .2, '#2a3036'); } else { ball(b, -.012, .785, 0, .112, .105, .102, o.hair || '#25201d'); if (o.long) ball(b, -.075, .68, 0, .05, .14, .085, o.hair || '#25201d'); if (o.hat) { loft(b, [[.02, .8, .22, .21], [.02, .825, .21, .2]], o.hat, 12); loft(b, [[.02, .82, .115, .11], [.01, .91, .09, .09]], o.hat, 10); } }
    if (o.bag) b.box(-.25, .12, -.13, .14, .36, .26, o.bag); if (o.vest) b.box(-.135, .2, -.12, .02, .07, .24, o.vest);
    t.add(mesh(b)); t.position.set(hip[0], hip[1], 0); t.rotation.z = -lean; g.add(t);
    const S = [1, -1].map(z => ({ z, th: limb(g, o.pants, .085), sh: limb(g, o.shorts ? skin : o.pants, .06), ua: limb(g, o.top, .055), fa: limb(g, o.sleeve ? o.top : skin, .042), shoe: (() => { const q = new B(); ball(q, .05, 0, 0, .13, .05, .05, o.shoes || '#e9e6df'); const m = mesh(q); g.add(m); return m; })(), hand: (() => { const q = new B(); ball(q, 0, 0, 0, .05, .05, .04, o.full ? '#24282d' : skin); const m = mesh(q); g.add(m); return m; })() }));
    return (feet, hands, bob = 0) => { t.position.y = hip[1] + bob; S.forEach((s, i) => { const H = [hip[0], hip[1] + bob, s.z * .09], K = ik(H, feet[i], .44, .44, 1), A = [hip[0] + Math.sin(lean) * .49, hip[1] + bob + Math.cos(lean) * .49, s.z * .2], E = ik(A, hands[i], .29, .28, -1); s.th(H, K); s.sh(K, feet[i]); s.ua(A, E); s.fa(E, hands[i]); s.shoe.position.set(feet[i][0], feet[i][1] - .01, feet[i][2]); s.hand.position.set(...hands[i]); }); };
  };
  const wheel = (g, x, rad, w, tyre, hub, spokes) => { const b = new B(), n = 20, f = (a, k, z) => [Math.cos(a) * k, Math.sin(a) * k, z]; for (let i = 0; i < n; i++) { const p = i / n * 6.2832, q = (i + 1) / n * 6.2832, k = rad - w * 1.3; for (const z of [-w, w]) b.quad(f(p, k, z), f(q, k, z), f(q, rad, z), f(p, rad, z), tyre); b.quad(f(p, rad, -w), f(q, rad, -w), f(q, rad, w), f(p, rad, w), tyre); b.quad(f(p, k, -w), f(q, k, -w), f(q, k, w), f(p, k, w), hub); } for (let i = 0; i < spokes; i++) { const a = i / spokes * 6.2832; b.rod([0, 0, 0], [Math.cos(a) * (rad - w), Math.sin(a) * (rad - w), 0], spokes > 6 ? .006 : .025, hub); } ball(b, 0, 0, 0, .05, .05, w * 1.2, hub); const m = mesh(b); m.position.set(x, rad, 0); g.add(m); return m; };
  const add = (name, g, u, b, dir, sp, y, tick, scale = 1) => { g.name = name; g.scale.setScalar(scale); G(moverGroup).add(g); const m = { g, u, b, dir, sp, y, tick, dist: R() * 5, scale }; movers.push(m); return m; };

  const walker = (name, u, b, dir, sp, o, scale = 1) => { const g = new THREE.Group(), pose = human(g, o), st = o.stride || .32; const f = (p, z) => [Math.cos(p) * st, .06 + Math.max(0, -Math.sin(p)) * .13, z], h = (p, z) => [Math.cos(p) * st * .75 + (o.run ? .2 : .04), o.run ? 1.12 : .86, z];
    const m = add(name, g, u, b, dir, sp, BL + .12, d => { const p = d * Math.PI / (2 * st); pose([f(p, .09), f(p + Math.PI, -.09)], [h(p + Math.PI, .24), o.leash ? [.3, .98, -.24] : h(p, -.24)], Math.abs(Math.sin(p)) * .025 - .03); }, scale); if (o.leash) { limb(g, '#b3342c', .009)([.3, .98, -.24], [1.18, .6, -.24]); } return m; };
  const dog = (name, u, b, dir, sp, c, c2, scale = 1) => { const g = new THREE.Group(), q = new B(); ball(q, 0, .44, 0, .3, .125, .11, c); ball(q, .2, .45, 0, .15, .15, .115, c); ball(q, .2, .38, 0, .11, .09, .09, c2); loft(q, [[.27, .47, .08, .08], [.36, .66, .065, .065]], c); ball(q, .4, .69, 0, .1, .085, .08, c); ball(q, .5, .66, 0, .085, .045, .045, c2); ball(q, .575, .672, 0, .02, .018, .02, '#1a1716'); for (const z of [-1, 1]) { q.tri([.33, .74, z * .03], [.4, .75, z * .075], [.35, .86, z * .06], c); ball(q, .465, .715, z * .05, .013, .013, .013, '#161312'); } loft(q, [[.29, .54, .083, .083], [.3, .565, .08, .08]], '#b3342c'); q.rod([-.27, .48, 0], [-.4, .64, 0], .025, c); q.rod([-.4, .64, 0], [-.35, .76, 0], .02, c2); g.add(mesh(q));
    const L = [[.2, .07, 0], [.2, -.07, Math.PI], [-.2, .07, Math.PI], [-.2, -.07, 0]].map(([x, z, p]) => [x, z, p, limb(g, c, .036), limb(g, c2, .024)]); return add(name, g, u, b, dir, sp, BL + .12, d => { for (const [x, z, p, a, e] of L) { const w = d * Math.PI / (.36 * scale) + p, F = [x + Math.cos(w) * .14, .02 + Math.max(0, -Math.sin(w)) * .07, z], H = [x, .42, z], K = ik(H, F, .21, .215, x > 0 ? 1 : -1); a(H, K); e(K, F); } }, scale); };
  const cyclist = (name, u, b, dir, sp, frame, o) => { const g = new THREE.Group(), q = new B(), rd = (a, c, r = .018) => q.rod(a, c, r, frame), wr = .34, bb = [-.06, .3, 0], st = [-.22, .86, 0], hd = [.36, .86, 0], hl = [.4, .68, 0]; rd(bb, st); rd(st, hd); rd(bb, hl); rd(hd, hl, .022); for (const z of [-.05, .05]) { rd([hl[0], hl[1], z], [.54, wr, z], .013); rd([bb[0], bb[1], z], [-.54, wr, z], .011); rd([st[0] + .02, .8, z], [-.54, wr, z], .011); }
    q.rod(st, [-.235, .94, 0], .014, '#c9ccce'); ball(q, -.25, .96, 0, .13, .035, .07, '#26231f'); q.rod(hd, [.37, 1.02, 0], .014, '#c9ccce'); q.rod([.36, 1.03, -.27], [.36, 1.03, .27], .013, '#33363a'); q.lit(2, () => ball(q, .47, .93, 0, .035, .035, .035, '#f1ecd2')); q.lit(3, () => ball(q, -.42, .82, 0, .025, .03, .025, '#c22a22'));
    if (o.basket) { for (const [x, y, z, w, h, d] of [[.44, .72, -.16, .3, .02, .32], [.44, .72, -.16, .02, .22, .32], [.72, .72, -.16, .02, .22, .32], [.44, .72, -.16, .3, .22, .02], [.44, .72, .14, .3, .22, .02]]) q.box(x, y, z, w, h, d, '#8f8a7d'); ball(q, .58, .92, 0, .11, .07, .12, '#6f9a45'); }
    g.add(mesh(q)); const W = [wheel(g, .54, wr, .02, '#1f1f20', '#c4c8ca', 14), wheel(g, -.54, wr, .02, '#1f1f20', '#c4c8ca', 14)], cr = [limb(g, '#9da2a5', .012), limb(g, '#9da2a5', .012)], pose = human(g, { hip: [-.23, 1.0], lean: .38, ...o });
    return add(name, g, u, b, dir, sp, BL + .01, d => { W.forEach(w => w.rotation.z = -d / wr); const a = -d / wr * .42, P = [0, Math.PI].map((k, i) => [bb[0] + Math.cos(a + k) * .165, bb[1] + Math.sin(a + k) * .165, i ? -.11 : .11]); P.forEach((p, i) => cr[i]([bb[0], bb[1], p[2] * .6], [p[0], p[1], p[2] * .6])); pose(P.map(p => [p[0] - .03, p[1] + .05, p[2]]), [[.34, 1.06, .24], [.34, 1.06, -.24]]); }); };
  const scooter = (name, u, b, dir, sp, c, o, mate) => { const g = new THREE.Group(), q = new B(), k = '#2a2b2d'; ext(q, [[-.86, .56], [-.8, .7], [-.02, .7], [.02, .42], [-.2, .28], [-.62, .4]], .15, c); ext(q, [[-.1, .25], [.4, .25], [.42, .33], [-.1, .33]], .16, k); ext(q, [[.32, .28], [.42, .26], [.66, .56], [.56, .98], [.44, .98], [.46, .6]], .17, c); ext(q, [[.44, .44], [.56, .53], [.76, .5], [.86, .4], [.8, .56], [.6, .6]], .07, c); ext(q, [[-.84, .7], [-.8, .78], [-.4, .78], [-.3, .74], [.02, .74], [.03, .7]], .13, k); ext(q, [[-.62, .24], [-.2, .24], [-.2, .36], [-.62, .36]], .11, '#5b5e61');
    q.rod([.5, .95, 0], [.46, 1.04, 0], .03, k); q.rod([.42, 1.05, -.32], [.42, 1.05, .32], .018, k); for (const z of [-.26, .26]) { q.rod([.44, 1.05, z], [.45, 1.25, z * 1.2], .008, k); ball(q, .45, 1.27, z * 1.2, .015, .04, .06, '#3b4046'); } q.lit(2, () => ball(q, .6, .86, 0, .05, .07, .09, '#f6f1d8')); q.lit(3, () => q.box(-.89, .58, -.08, .04, .07, .16, '#c4231d')); beam(g, .75, .8, .55); q.box(-.9, .43, -.11, .02, .12, .22, '#f0f0ea'); q.rod([-.75, .28, -.14], [-.25, .26, -.14], .04, '#8d9194'); q.rod([.62, .5, .08], [.7, .24, .08], .02, '#8d9194');
    g.add(mesh(q)); const W = [wheel(g, .7, .24, .045, '#1d1d1e', '#9a9ea1', 5), wheel(g, -.62, .24, .05, '#1d1d1e', '#9a9ea1', 5)], pose = human(g, { hip: [-.2, .85], lean: .06, helmet: '#e8e8e4', ...o }); pose([[.2, .38, .13], [.2, .38, -.13]], [[.38, 1.09, .27], [.38, 1.09, -.27]]);
    if (mate) human(g, { hip: [-.56, .87], lean: .1, helmet: '#d9d9d6', ...mate })([[-.2, .36, .19], [-.2, .36, -.19]], [[-.12, 1.08, .17], [-.12, 1.08, -.17]]);
    return add(name, g, u, b, dir, sp, BL + .01, d => W.forEach(w => w.rotation.z = -d / .24)); };

  // 運動型速克達（自行設計，沒有廠牌標誌）：楔形車頭、雙眼頭燈、高翹車尾，騎士戴全罩安全帽
  const sportScooter = (name, u, b, dir, sp, c, ac, o, parked) => { const g = new THREE.Group(), q = new B(), k = '#1f2124', dk = '#34383d';
    const hull = (q, P, hex, top) => { const n = P.length; for (let i = 0; i < n; i++) { const a = P[i], e = P[(i + 1) % n]; q.quad([a[0], a[1], -a[2]], [e[0], e[1], -e[2]], [e[0], e[1], e[2]], [a[0], a[1], a[2]], hex); } const m = [0, 1, 2].map(j => P.reduce((s, p) => s + p[j], 0) / n); m[2] += top || .02; for (const s of [-1, 1]) for (let i = 0; i < n; i++) { const a = P[i], e = P[(i + 1) % n]; q.tri([a[0], a[1], a[2] * s], [e[0], e[1], e[2] * s], [m[0], m[1], m[2] * s], hex); } };
    hull(q, [[.4, .4, .13], [.5, .36, .15], [.8, .7, .12], [.86, .8, .07], [.62, 1.02, .13], [.5, 1.0, .15], [.44, .68, .19]], c, .05); // 車頭
    hull(q, [[.42, .32, .15], [.5, .36, .17], [.5, .72, .2], [.42, .9, .17], [.36, .6, .16]], dk, .01); hull(q, [[.52, .4, .2], [.6, .5, .205], [.66, .72, .18], [.58, .78, .19]], ac, .004);
    hull(q, [[-.24, .24, .15], [.42, .24, .15], [.46, .33, .14], [-.2, .35, .15]], k); hull(q, [[-.2, .25, .165], [.4, .27, .165], [.34, .31, .165], [-.22, .3, .165]], ac, .002); // 踏板
    hull(q, [[-.2, .34, .14], [-.04, .62, .13], [-.1, .74, .13], [-.62, .82, .12], [-1.0, .98, .05], [-1.04, .92, .05], [-.8, .7, .12], [-.56, .52, .17]], c, .03); hull(q, [[-.5, .6, .165], [-.72, .72, .15], [-.98, .9, .065], [-.9, .92, .08], [-.6, .76, .15]], ac, .006); // 車尾
    hull(q, [[.0, .72, .12], [.0, .77, .1], [-.36, .78, .15], [-.46, .88, .13], [-.86, .97, .08], [-.88, .92, .08], [-.44, .8, .15]], k, .01); // 雙層座墊
    hull(q, [[.72, .5, .06], [.95, .58, .055], [1.03, .46, .05], [.9, .62, .06], [.72, .62, .06]], c, .01); hull(q, [[-.78, .3, .07], [-.2, .24, .09], [-.18, .4, .09], [-.7, .44, .08]], dk, .03);
    hull(q, [[.7, 1.0, .1], [.58, 1.0, .13], [.44, 1.2, .1], [.47, 1.2, .1]], '#3c464e', .002); // 小風鏡
    q.rod([.52, 1.0, 0], [.48, 1.05, 0], .03, k); q.rod([.46, 1.06, -.33], [.46, 1.06, .33], .016, k); for (const z of [-.27, .27]) { q.rod([.48, 1.06, z], [.5, 1.2, z * 1.25], .009, k); ball(q, .5, 1.22, z * 1.32, .018, .035, .065, k); q.rod([.52, 1.05, z * .75], [.51, 1.04, z * 1.18], .007, '#a9adb0'); }
    for (const z of [-.075, .075]) { q.rod([.6, .72, z], [.82, .3, z], .022, '#c79a3a'); q.rod([-.5, .34, z * 1.5], [-.62, .68, z * 1.5], .024, ac); } q.rod([-.28, .3, -.15], [-.55, .28, -.17], .025, '#83888b'); hull(q, [[-.5, .24, .05], [-.98, .42, .05], [-1.0, .5, .05], [-.52, .34, .05]].map(p => [p[0], p[1], p[2]]), '#4a4e52', .02);
    q.rod([-.52, .3, -.18], [-.98, .47, -.2], .055, '#5a5f63'); q.rod([-.98, .47, -.2], [-1.02, .485, -.2], .042, '#c2c6c8'); q.rod([-.86, .66, 0], [-1.06, .5, 0], .014, k); q.box(-1.08, .42, -.1, .015, .13, .2, '#eceee9');
    q.lit(2, () => { for (const s of [-1, 1]) q.quad([.845, .79, s * .02], [.8, .71, s * .035], [.76, .76, s * .145], [.79, .82, s * .115], '#f4f6ff'); }); q.lit(3, () => { for (const s of [-1, 1]) q.quad([-1.02, .97, s * .008], [-1.045, .92, s * .012], [-.96, .87, s * .085], [-.95, .92, s * .08], '#d3221c'); });
    const m = new THREE.Mesh(smooth(q.geo(), .35), matC); m.castShadow = m.receiveShadow = true; g.add(m); beam(g, .7, .77, .5);
    const disc = x => { const e = new B(); for (let i = 0; i < 18; i++) { const p = i / 18 * 6.2832, w = (i + 1) / 18 * 6.2832, f = (a, r) => [x + Math.cos(a) * r, .28 + Math.sin(a) * r, .07]; e.quad(f(p, .09), f(w, .09), f(w, .145), f(p, .145), '#aeb3b6'); } g.add(mesh(e)); }; disc(.82); disc(-.66);
    const R1 = .28, W = [wheel(g, .82, R1, .055, '#19191a', dk, 5), wheel(g, -.66, R1, .065, '#19191a', dk, 5)]; human(g, { hip: [-.24, .87], lean: .2, sleeve: 1, full: 1, shoes: '#1d1f22', ...o })(parked ? [[.12, .06, .3], [.22, .4, -.13]] : [[.24, .4, .13], [.24, .4, -.13]], [[.42, 1.08, .28], [.42, 1.08, -.28]]);
    return add(name, g, u, b, dir, sp, BL + .01, d => W.forEach(w => w.rotation.z = -d / R1), 1.04); };

  // 靠右行駛：dir 1 往河岸走近側車道，-1 往高速公路走遠側車道
  scooter('Scooter_Red', 6.5, 4.4, 1, 8.5, '#b5302a', { top: '#37506e', pants: '#2c3038', sleeve: 1 });
  scooter('Scooter_White_Two_Up', 14, 7.0, -1, 8.5, '#e6e8e8', { top: '#6b7f57', pants: '#3b4454', sleeve: 1, helmet: '#2b2e33' }, { top: '#d98f9c', pants: '#4a5a72', helmet: '#e7b7c0' });
  scooter('Scooter_Blue', 38, 4.5, 1, 8.5, '#2f5f9c', { top: '#d6b04a', pants: '#30343a', helmet: '#c9352c', bag: '#35393d' });
  await TK(.243); scooter('Scooter_Black', 61, 7.1, -1, 8.5, '#2f3236', { top: '#a7402f', pants: '#34435a', sleeve: 1, vest: '#d6e04a' });
  scooter('Scooter_Green', -14, 6.9, -1, 8.5, '#5f8a72', { top: '#e2ded2', pants: '#575048', helmet: '#4c7fb0' });
  cyclist('Cyclist_Basket', 10.5, 2.95, 1, 4, '#3f7f76', { top: '#e7e2d3', pants: '#54606e', basket: 1, hat: '#d9c48c' });
  cyclist('Cyclist_Sport', 2, 8.35, -1, 6.2, '#d2452f', { top: '#2f79b8', pants: '#1f2226', shorts: 1, lean: .6, helmet: '#f0f0ec' });
  await TK(.245); cyclist('Cyclist_Student', 47, 3.0, 1, 4, '#4c5f9e', { top: '#f0efe9', pants: '#2f3b55', bag: '#c9552f' });
  walker('Dog_Walker', 4, 1.45, 1, 1, { top: '#c46a45', pants: '#3a4658', long: 1, leash: 1 }); dog('Dog_Leashed', 4.9, 1.69, 1, 1, '#c9924f', '#efe0c4', .95);
  walker('Farmer_Hat', 9.5, .75, -1, 1, { top: '#6f8fb0', pants: '#4a4438', hat: '#d8c088', sleeve: 1, stride: .26, bag: '#7a8a4c' });
  walker('Parent', 25, 1.75, 1, 1, { top: '#7d5a86', pants: '#2f3440', long: 1, stride: .28 }); walker('Child', 25.1, 1.25, 1, 1, { top: '#e8c33e', pants: '#3f6fa3', stride: .3, bag: '#d2452f' }, .68);
  walker('Jogger', 20, 10.35, -1, 2.7, { top: '#39a07a', pants: '#26282c', shorts: 1, run: 1, stride: .5, lean: .12 });
  await TK(.246); walker('Elder', -8, 9.6, 1, .7, { top: '#a9a08e', pants: '#5b5449', hair: '#d6d4cf', sleeve: 1, stride: .2, lean: .14 });
  walker('Commuter', 55, .75, -1, 1, { top: '#33445c', pants: '#6a6459', sleeve: 1, bag: '#26282b' });
  dog('Dog_Black', 13, 1.7, 1, 1, '#2b2725', '#4a3c32'); dog('Dog_White', 6.5, 10.3, -1, 2.7, '#e9e3d6', '#cdb592', .85);
  { // 回收廠的工人和看門狗
    const vest = { vest: '#e4ee4a', helmet: '#f0c02c', sleeve: 1 }; for (const [n, u, v, ry, o, H] of [['Yard_Worker_1', 124, -73, 2.2, { top: '#d9782f', pants: '#3a4250', ...vest }, [[.32, .95, .2], [.3, .9, -.2]]], ['Yard_Worker_2', 143, -72.6, .4, { top: '#4c6f93', pants: '#4a463f', ...vest }, [[.38, 1.05, .16], [.38, 1.05, -.16]]], ['Yard_Worker_3', 105.4, -62.4, 3.4, { top: '#d9782f', pants: '#30353d', ...vest }, [[.1, .8, .27], [.34, 1.2, -.2]]]]) { const g = new THREE.Group(), pose = human(g, o); pose([[.05, .06, .11], [-.03, .06, -.11]], H); const [X, D] = toXD(u, v); g.position.set(X, YL, -D); g.rotation.y = ry; g.name = n; G('Recycling_資源回收廠').add(g); } }
  const placeMover = m => { const c = Math.cos(ba), e = Math.sin(ba); m.g.position.set(br0[0] + m.u * c - m.b * e, m.y - BL + roadY(m.u), -(br0[1] + m.u * e + m.b * c)); m.g.rotation.y = ba + (m.dir < 0 ? Math.PI : 0); m.g.rotation.z = Math.atan((roadY(m.u + .6) - roadY(m.u - .6)) / 1.2) * m.dir; m.tick(m.dist / m.scale); }; movers.forEach(placeMover);

  // ================= 樹木
  const treeGeo = (hue, leaves, flower) => { const b = new B(); b.cyl(0, 0, 0, .035, .5, '#5b4a38', '#5b4a38', 6, .022);
    const bl = []; const n = 9; for (let i = 0; i < n; i++) { const a = i / n * 6.2832 * 1.618 * 2, r = i ? rr(.14, .32) : 0; bl.push([Math.cos(a) * r, i ? (i < 4 ? rr(.24, .4) : rr(.42, .74)) : .77, Math.sin(a) * r, rr(.17, .24)]); }
    const v = new THREE.Vector3(), up = new THREE.Vector3(), q = new THREE.Vector3();
    for (const [x, y, z, r] of bl) { const g = new THREE.IcosahedronGeometry(r * .9, 1).getAttribute('position'); for (let i = 0; i < g.count; i += 3) b.tri(...[0, 1, 2].map(k => [x + g.getX(i + k), y + g.getY(i + k), z - g.getZ(i + k)]), hue[0]);
      for (let i = 0; i < leaves / n; i++) { v.set(R() - .5, R() - .42, R() - .5).normalize(); const p = v.clone().multiplyScalar(r * rr(.88, 1.12)); up.set(R() - .5, R() - .5, R() - .5).cross(v).normalize(); q.copy(v).cross(up); const s = rr(.028, .05), t = v.clone().multiplyScalar(rr(-.6, .3) * s);
        const f = (m, k) => [x + p.x + up.x * m * s + q.x * k * s + (k > .5 ? t.x : 0), y + p.y + up.y * m * s + q.y * k * s + (k > .5 ? t.y : 0), z + p.z + up.z * m * s + q.z * k * s + (k > .5 ? t.z : 0)];
        b.quad(f(-.5, -.8), f(.7, -.2), f(.5, .9), f(-.7, .2), flower && v.y > -.25 && R() < .5 ? pick(flower) : hue[v.y > .35 ? 1 + Math.floor(R() * (hue.length - 1)) : Math.min(hue.length - 1, Math.floor(R() * 3))]); } }
    return b.geo(); };
  const dark = ['#3a5130', '#4a6639', '#587541', '#678648', '#7a9852'], mid = ['#425f33', '#55783d', '#678c46', '#7aa152', '#8cb25f'], light = ['#456127', '#648735', '#7da043', '#96b551', '#a9c062'], bloom = ['#6d6a38', '#8f8b4a', '#a39c58', '#7f8440'], rust = ['#574a2d', '#74603a', '#7f6e42', '#6b6a3a'];
  const TG = { mat: FO.mat, make: FO.tree, dark: [0, 1, 2].map(() => treeGeo(dark, 620)), mid: [0, 1].map(() => treeGeo(mid, 620)), light: [0, 1].map(() => treeGeo(light, 520)), bloom: [0, 1].map(() => treeGeo(bloom, 700, ['#efe6d6', '#e6d8c6', '#ddcfc0'])), rust: [treeGeo(rust, 420)] };
  await TK(.248); { const L = (k, h, o) => { TG[k] = TG[k].map(() => FO.tree(h, o)); }, hi = { blobs: 9, cards: 15, size: .27 }; L('dark', dark, hi); L('mid', mid, hi); L('light', light, hi); L('bloom', bloom, { ...hi, flower: ['#efe6d6', '#e6d8c6', '#ddcfc0'] }); L('rust', rust, hi); }
  const lev = (v, u = 1e4) => v < -64 ? 0 : v < -51 ? (v + 64) / 13 * (FB(u) - .2) : v < -39.3 ? FB(u) - .2 : v < .6 ? 6.8 : TL; let tn = 0;
  const tree = (k, X, D, base, h, r) => { const m = new THREE.Mesh(pick(TG[k]), k === 'bare' ? mat : FO.mat); m.name = 'Tree_' + k + '_' + (++tn); m.position.set(X, base, -D); r = Math.min(r, h * .62); m.scale.set(r * 2, h, r * 2); m.rotation.y = R() * 6.28; m.castShadow = m.receiveShadow = true; G('Trees_樹木').add(m); };
  const treePx = (k, px, py, v, r) => { const a = at(px, py, v), [X, D] = toXD(a.u, v), b = lev(v, a.u), h = a.y - b; if (inBridge(X, D) || (a.u > YU0 - 4 && a.u < YU1 + 4 && v > -93 && v < -56)) return; tree(k, X, D, b - .3, Math.max(3, h) * 1.02, r); };
  const prof = [[-150, 570], [250, 580], [500, 568], [700, 572], [880, 625], [1050, 662], [1300, 655], [1500, 640], [1750, 590], [2000, 600], [2150, 690], [2300, 770]];
  const pf = x => { for (let i = 0; i < prof.length - 1; i++) if (x <= prof[i + 1][0]) return lerp(prof[i][1], prof[i + 1][1], (x - prof[i][0]) / (prof[i + 1][0] - prof[i][0])); return 770; };
  // 由遠到近的樹排：[v, 起點, 終點, 間距, 樹梢比天際剪影低多少像素]
  for (const [v, x0, x1, st, dy] of [[-52, -150, 2050, 72, 0], [-58, -120, 2120, 84, 28], [-65, -150, 2200, 86, 75], [-71, 480, 2240, 88, 120], [-77, 820, 2180, 92, 175], [-84, 1560, 2260, 84, 95], [-90, 1820, 2300, 80, 190]])
    for (let x = x0; x < x1; x += st) treePx(pick(['dark', 'dark', 'mid']), x + rr(-20, 20), pf(x) + dy + rr(0, 26), v + rr(-1.5, 1.5), rr(3.8, 4.8));
  for (const [k, x, y, v, r] of [['mid', 700, 830, -73, 3.6], ['mid', 800, 860, -75, 3], ['light', 660, 960, -78, 2.6], ['light', 1145, 965, -80, 1.9], ['dark', 380, 965, -71, 2.4], ['mid', 1660, 800, -82, 3.6], ['mid', 1790, 830, -86, 3.8], ['dark', 1920, 815, -84, 4], ['mid', 1900, 930, -94, 3], ['mid', 2030, 900, -93, 3.6], ['mid', 2110, 940, -92, 3.2], ['dark', 2170, 830, -86, 3.8], ['dark', 2240, 860, -84, 3.6], ['mid', 160, 1075, -92, 2], ['rust', 255, 1090, -91, 1.4], ['light', 330, 1135, -94, 1.2], ['rust', 215, 1235, -101, 1.3], ['light', 540, 1175, -99, .9]]) treePx(k, x, y, v, r);
  for (const [x, y, r] of [[1905, 425, 4.6], [1990, 412, 5], [2090, 420, 5], [2190, 408, 5.2], [2290, 412, 5], [2400, 415, 5.2], [2510, 405, 5.2], [2600, 412, 5]]) treePx('bloom', x, y, -40.6, r);
  for (const [k, x, y] of [['rust', 2020, 560], ['rust', 2110, 575], ['rust', 2300, 540], ['dark', 2350, 575], ['dark', 2440, 585], ['mid', 2540, 580], ['dark', 2620, 590]]) treePx(k, x, y, -51.5, 4);
  for (const [x, y, v] of [[2290, 640, -64], [2350, 610, -66], [2430, 620, -64], [2500, 600, -66], [2570, 610, -64], [2640, 620, -66], [2330, 690, -74], [2420, 700, -75], [2540, 690, -74]]) treePx(pick(['dark', 'mid']), x, y, v, 4.4);
  for (const [x, y] of [[1430, 420], [1520, 405], [1600, 395], [1690, 402], [1770, 350], [1850, 385], [2110, 385], [2200, 372], [2290, 380], [2380, 350], [2470, 385], [2560, 365]]) treePx(R() < .3 ? 'light' : 'mid', x, y, 5, rr(3, 4));
  // ----- 其餘範圍的樹（簡化版），依照片 2、3、4 的植被分布散布
  { const lite = (hue, fl) => { const b = new B(); b.cyl(0, 0, 0, .035, .45, '#5b4a38', '#5b4a38', 5, .022); const v = new THREE.Vector3(), a = new THREE.Vector3(), q = new THREE.Vector3(); for (let i = 0; i < 7; i++) { const e = i * 2.4, r = i ? rr(.14, .3) : 0, x = Math.cos(e) * r, z = Math.sin(e) * r, y = i ? (i < 3 ? .34 : rr(.45, .72)) : .76, s = rr(.18, .25); const g = new THREE.IcosahedronGeometry(s * .92, 0).getAttribute('position'); for (let k = 0; k < g.count; k += 3) b.tri(...[0, 1, 2].map(n => [x + g.getX(k + n), y + g.getY(k + n), z - g.getZ(k + n)]), hue[k % 2]);
      for (let k = 0; k < 24; k++) { v.set(R() - .5, R() - .4, R() - .5).normalize(); a.set(R() - .5, R() - .5, R() - .5).cross(v).normalize(); q.copy(v).cross(a); const w = rr(.05, .085), p = v.clone().multiplyScalar(s * rr(.9, 1.1)), f = (m, n) => [x + p.x + (a.x * m + q.x * n) * w, y + p.y + (a.y * m + q.y * n) * w, z + p.z + (a.z * m + q.z * n) * w]; b.quad(f(-.6, -.8), f(.7, -.3), f(.5, .9), f(-.8, .3), fl && R() < .5 ? pick(fl) : hue[v.y > .3 ? 2 + (k % (hue.length - 2)) : 1 + k % 2]); } } return b.geo(); };
    TG.l1 = [lite(dark), lite(dark)]; TG.l2 = [lite(mid), lite(mid)]; TG.lb = [lite(bloom, ['#efe6d6', '#e6d8c6'])]; TG.lr = [lite(rust)]; TG.ly = [lite(['#8d7a1f', '#b99a1e', '#d9b727', '#ecd04a', '#c9ac2a'])]; TG.sh = [lite(['#59682f', '#6d7b35', '#86903d', '#a09c46', '#77843a'])];
    { const L = (k, h, o) => { TG[k] = TG[k].map(() => FO.tree(h, o)); }, lo = { blobs: 7, cards: 9, size: .32 }; L('l1', dark, lo); L('l2', mid, lo); L('lb', bloom, { ...lo, flower: ['#efe6d6', '#e6d8c6'] }); L('lr', rust, lo); L('ly', ['#8d7a1f', '#b99a1e', '#d9b727', '#ecd04a', '#c9ac2a'], lo); L('sh', ['#59682f', '#6d7b35', '#86903d', '#a09c46', '#77843a'], { ...lo, blobs: 6, low: .2 }); }
    { const twig = new B(), grow = (p, d, L, w, n) => { const e = [p[0] + d[0] * L, p[1] + d[1] * L, p[2] + d[2] * L]; twig.rod(p, e, w, pick(['#8b7d6d', '#7a6d60', '#998b7a'])); if (n) for (let i = 0; i < 3; i++) { const q = [d[0] + rr(-.7, .7), d[1] + rr(-.15, .35), d[2] + rr(-.7, .7)], m = Math.hypot(...q); grow(e, q.map(a => a / m), L * rr(.6, .8), w * .6, n - 1); } }; grow([0, 0, 0], [0, 1, 0], .3, .02, 4); TG.bare = [twig.geo()]; }
    const free = (u, v, m = 2) => !feet.some(f => u > f[0] - m && u < f[2] + m && v > f[1] - m && v < f[3] + m) && !inBridge(...toXD(u, v)) && offLane(u, v, m + 1.5); const plantT = (k, u, v, h, w) => { if (free(u, v, w * .7)) tree(k, ...toXD(u, v), (v < pl(bot, u) ? bedH(u, v) : lev(v, u)) - .25, h, w); };
    // 北岸、高速公路與河之間
    for (let i = 0; i < 2500; i++) { const u = R() < .17 ? rr(U0 + 5, -44) : rr(96, U1 - 5), left = u < 0, a = pl(top, u) + (left ? 15 : u > 215 ? 38 : 9), z = -52.5; if (a > z) continue; const v = lerp(a, z, R()); plantT(left ? pick(['l1', 'l1', 'l1', 'l2', 'l2', 'lb', R() < .4 ? 'lr' : 'l1']) : pick(['l1', 'l1', 'l1', 'l2', 'l2', 'l1', R() < .5 ? 'lr' : 'l2']), u, v, rr(6.5, 11.5), rr(3.4, 4.8)); }
    for (let u = U0 + 6; u < -44; u += 7) plantT(pick(['l1', 'l2', 'lb']), u, -54 + rr(-1, 1), rr(6.5, 9), rr(3.6, 4.6)); for (let u = 104; u < U1 - 5; u += 8) plantT(pick(['l1', 'l2', 'lb']), u, -54 + rr(-1, 1), rr(5.5, 8), rr(3.4, 4.4));
    for (let u = 126; u < 214; u += 7) if (pl(top, u) < -90) tree(pick(['l1', 'l2']), ...toXD(u, Math.max(-91, pl(top, u) + 2)), -.2, rr(6, 9), rr(3.2, 4)); for (const [x, y] of [[690, 400], [745, 392], [800, 400], [880, 396]]) { const a = S2.at(x, y, -50); tree('ly', ...toXD(a.u, -50), BL - .4, Math.max(6, a.y - BL), 4.2); }
    for (let u = 215; u < U1 - 5; u += 17) tree('lb', ...toXD(u, -40.6), BL - .3, rr(7, 9), rr(3.8, 4.8));
    { const a = S3.at(2090, 990, -40.6); for (const e of [-6, 0, 7]) tree('bloom', ...toXD(a.u + e, -40.6), BL - .3, a.y - BL + rr(-1, 1), 4.6); }
    // 照片 3：隔音牆左側、牆後的綠地
    for (let i = 0; i < 46; i++) plantT(pick(['l1', 'l2']), rr(-204, -122), rr(4, 22), rr(6, 10), rr(3, 4.4)); for (let i = 0; i < 26; i++) plantT('l2', rr(-120, -10), rr(5, 10), rr(5, 8), rr(2.2, 3.2));
    // 照片 4：左段工廠周邊的樹林
    for (let i = 0; i < 330; i++) plantT(pick(['l1', 'l1', 'l1', 'l2', 'l2', 'lb', R() < .4 ? 'lr' : 'l1']), rr(U0 + 5, -206), rr(5, V1 - 6), rr(6, 11), rr(3.6, 5));
    for (let i = 0; i < 230; i++) plantT(pick(['l1', 'l2']), rr(-204, -70), rr(218, V1 - 6), rr(6, 10), rr(3.6, 5)), i < 190 && plantT(pick(['l1', 'l1', 'l2']), rr(348, U1 - 5), rr(98, V1 - 6), rr(6, 11), rr(3.8, 5.2));
    // 南岸：樹、灌木、枯樹
    const cam0 = (u, v) => Math.hypot(u + 7.5, v + 189);
    const inView = (u, v) => u < 60 && v < -205 && v > -372;
    for (let i = 0; i < 1050; i++) { const u = rr(U0 + 4, U1 - 4), v = lerp(pl(south, u) - 9, -556, Math.pow(R(), 1.1)), c = cam0(u, v); if (field(u, v) && R() < .97) continue; if (c < 26) continue;
      if (u > -230 && u < 70 && v > pl(south, u) - 170 && (c < 75 || R() < .5)) { plantT('sh', u, v, rr(1.2, 2.8), rr(1.4, 2.8)); continue; } plantT(pick(['l1', 'l1', 'l1', 'l2', 'l2', 'sh', R() < .3 ? 'lr' : 'l1']), u, v, rr(5, 10), rr(3.2, 4.8)); }
    for (let i = 0; i < 420; i++) { const u = rr(U0 + 3, U1 - 3), v = rr(V0 + 3, -566); if (i < 999) continue; plantT(pick(['l1', 'l1', 'l2']), u, v, rr(6, 11), rr(4, 6)); }
    for (const [x, y, k, n, sp, h] of [[820, 1120, 'lb', 9, 9, 13], [700, 1090, 'l1', 6, 9, 11], [980, 1080, 'l1', 6, 8, 12], [1230, 1280, 'l2', 7, 6, 11], [1440, 1200, 'l2', 5, 5, 9], [300, 1180, 'l1', 9, 10, 9], [100, 1220, 'l1', 6, 8, 9], [2000, 960, 'l1', 14, 17, 9], [2150, 900, 'l1', 10, 15, 10], [1300, 860, 'l1', 14, 22, 9], [1500, 850, 'l1', 10, 20, 8], [150, 890, 'l1', 10, 16, 8], [450, 910, 'l1', 10, 16, 8], [1850, 800, 'l1', 12, 26, 8]]) { const [u, v] = S5.gnd(x, y, 1); for (let i = 0; i < n; i++) plantT(R() < .25 ? 'l2' : k, u + rr(-sp, sp), v + rr(-sp, sp), h * rr(.75, 1.05), h * rr(.38, .48)); }
    for (const [x, y] of [[1690, 1050], [1620, 1110], [580, 1190], [980, 1340], [690, 1330]]) { const [u, v] = S5.gnd(x, y, 1); tree('bare', ...toXD(u, v), bedH(u, v) - .2, rr(5, 8), 3); }
    { const b = new B(); for (const [x, y] of [[405, 600], [612, 612], [1422, 650], [1790, 672]]) { const e = S5.at(x, y, -625), u = Math.max(U0 + 6, Math.min(U1, e.u)), [X, D] = toXD(u, -625), g = bedH(u, -625), h = 26; for (const [i, k] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.rod([X + i * 2.6, g - .5, D + k * 2.6], [X + i * .3, g + h, D + k * .3], .1, '#8a9295'); for (const t of [.62, .75, .88]) b.rod([X - 5 + t * 2, g + h * t, D], [X + 5 - t * 2, g + h * t, D], .1, '#8a9295'); for (let i = 0; i < 6; i++) { const w = q => 2.6 - 2.3 * q, a = i / 6, c = (i + 1) / 6; b.rod([X - w(a), g + h * a, D - w(a)], [X + w(c), g + h * c, D - w(c)], .06, '#8a9295'); b.rod([X + w(a), g + h * a, D + w(a)], [X - w(c), g + h * c, D + w(c)], .06, '#8a9295'); } } put('Bridge_橋樑', 'Pylons', b); }
    for (const [x, y, h] of [[310, 770, 11], [470, 865, 11], [200, 1250, 8], [410, 1230, 8]]) { const [u, v] = S4.gnd(x, y, -1); tree('bare', ...toXD(u, v), bedH(u, v) - .2, h, 3.4); } for (const [x, y] of [[910, 610], [1260, 600], [2330, 520]]) { const [u, v] = S2.gnd(x, y, 0); tree('bare', ...toXD(u, v), -.2, 9, 4); }
    const Gs = new B().road(); for (let i = 0; i < 19000; i++) { const u = rr(U0 + 1, U1 - 1), v = pl(south, u) - 5 - Math.pow(R(), 1.7) * 175; if (v < V0 + 1 || !offLane(u, v, 2.4) || field(u, v)) continue; const y = bedH(u, v) - .05, w = rr(.3, .7), h = rr(.5, 1.5), a = rr(-.5, .5), k = pick(['#7f8a3c', '#99973f', '#5f7033', '#b0a549', '#6d7c38']); Gs.tri([u - w, y, v], [u + w, y, v + rr(-.3, .3)], [u + a, y + h, v], k); Gs.tri([u, y, v - w], [u + .1, y, v + w], [u - a, y + h * .85, v], k); }
    { const o = new THREE.Mesh(FO.grass(Gs.geo()), FO.mat); o.name = 'South_Bank_Grass'; o.receiveShadow = true; G('River_河道').add(o); }
    // 照片 4：岸邊兩個人
    for (const [n, du, o] of [['Riverside_Standing', 0, { top: '#2f3438', pants: '#23272b', hair: '#1d1a18', sleeve: 1 }], ['Riverside_Second', .9, { top: '#7d7668', pants: '#4a463f', hat: '#b9ad90', sleeve: 1 }]]) { const [u0, v0] = S4.gnd(1442, 1370, -3), u = u0 + du, v = v0 - 1, g = new THREE.Group(), pose = human(g, o); pose([[.03, .06, .1], [.0, .06, -.1]], [[.12, .82, .26], [.12, .82, -.26]]); const [X, D] = toXD(u, v); g.position.set(X, bedH(u, v), -D); g.rotation.y = 1.2; g.name = n; G('BridgeTraffic_天橋人車').add(g); } }

  // 垂掛在護岸上的藤蔓與草叢
  await TK(.261); const I = new B().road(), ivy = ['#3f5a2a', '#4d6e31', '#5d8239', '#6f9443', '#83a44e', '#38502a'];
  const sOf = (px) => { let best = 1, bd = 1e9; for (let s = .8; s < 6; s += .02) { const p = bank(s, 0), [X, D] = toXD(p[0], p[2]); const dc = D * cp + 27 * sp, x = PHOTO.w / 2 + PHOTO.f * X / dc; if (Math.abs(x - px) < bd) { bd = Math.abs(x - px); best = s; } } return best; };
  const sA = .15, sB = sOf(1130), sC = sOf(2080), hangOf = s => s > sB ? .55 + .22 * Math.sin(s * 23) + .15 * Math.sin(s * 57) : .98;
  for (let i = 0; i < 160; i++) { const a = lerp(sA, sC, i / 160), b = lerp(sA, sC, (i + 1) / 160), up = p => [p[0], p[1] + .06, p[2] - .05]; I.quad(up(bank(a, hangOf(a) * .8)), up(bank(b, hangOf(b) * .8)), up(bank(b, 0)), up(bank(a, 0)), a < sB ? '#4a4a2c' : '#334723'); }
  const leaf = (p, s, h) => { const a = R() * 6.28, c = Math.cos(a) * s, e = Math.sin(a) * s, n = rr(-.2, .5) * s; I.quad([p[0] - c, p[1] - e, p[2] - n], [p[0] + e, p[1] - c, p[2]], [p[0] + c, p[1] + e, p[2] + n], [p[0] - e, p[1] + c, p[2] - .05], h); };
  for (let i = 0; i < 21000; i++) { const s = lerp(sA, sC, Math.pow(R(), .8)), hang = hangOf(s), t = Math.pow(R(), 1.2) * hang - .06; const p = bank(s, Math.max(0, t)); p[1] += rr(.05, .7) * (s > sB ? 1 : .7) + (t < 0 ? .3 : 0); p[2] -= rr(0, .8); p[0] += rr(-.2, .2); leaf(p, rr(.14, .3), s < sB && R() < .28 ? pick(['#6e5a3a', '#7d6a45', '#5c4a31']) : pick(ivy)); }
  await TK(.263); for (let i = 0; i < 1500; i++) { const s = lerp(sOf(880), sOf(1330), R()), p = bank(s, rr(.55, 1)), h = rr(.8, 2), a = rr(-.6, .6); I.tri([p[0] - .05, p[1], p[2]], [p[0] + .05, p[1], p[2]], [p[0] + a, p[1] + h, p[2] - rr(0, .6)], pick(['#8b9a4f', '#a3a862', '#73893f', '#b5b27a'])); }
  await TK(.264); const topV = u => pl(top, u) + (u < -62 ? 9.5 : 0);
  for (let i = 0; i < 21000; i++) { const u = rr(U0 + .5, U1 - .5), v = rr(topV(u) + .5, -51.5), y = v < -64 ? 0 : (v + 64) / 13 * (FB(u) - .2), [X, D] = toXD(u, v); if ((D < 108 && X > -40 && X < 18) || inBridge(X, D) || (u > 77 && u < YU1 + 1 && v > yv0(u) - 1 && v < -51.5 && (u > YU0 || v > -62))) continue; const w = rr(.25, .6), h = rr(.25, .9), a = rr(-.4, .4), k = pick(['#5b7034', '#6d8040', '#4b612b', '#7f8a4a', '#8a8452']); I.tri([u - w, y, v], [u + w, y, v + rr(-.3, .3)], [u + a, y + h, v], k); I.tri([u, y, v - w], [u + .1, y, v + w], [u - a, y + h * .8, v], k); }
  await TK(.266); put('Garden_菜園', 'Ivy_And_Grass', I);

  // ================= 菜園
  const V = new B(), g3 = (x, y, h = 0) => { const [X, D] = gnd(x, y); return [X, h, D]; };
  const bed = (c, soil, plants, cols, size, tall) => { const q = c.map(p => g3(...p, .07)); V.quad(...q, soil); const L1 = Math.hypot(q[1][0] - q[0][0], q[1][2] - q[0][2]), L2 = Math.hypot(q[3][0] - q[0][0], q[3][2] - q[0][2]), nx = Math.round(L1 / plants), ny = Math.max(2, Math.round(L2 / (plants * 1.25)));
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { if (R() < .08) continue; const s = (i + .5) / nx, t = (j + .5) / ny, m = k => lerp(lerp(q[0][k], q[1][k], s), lerp(q[3][k], q[2][k], s), t), X = m(0) + rr(-.08, .08), D = m(2) + rr(-.06, .06), r = size * rr(.75, 1.25);
      for (let k = 0; k < 6; k++) { const a = k / 6 * 6.28 + R(), e = tall ? .35 : 1; V.tri([X + Math.cos(a - .5) * r * .15, .07, D + Math.sin(a - .5) * r * .15], [X + Math.cos(a + .5) * r * .5 * e, .07 + (tall || r * .35), D + Math.sin(a + .5) * r * .5 * e], [X + Math.cos(a) * r * e, .1 + (tall ? tall * 1.4 : r * .75), D + Math.sin(a) * r * e], pick(cols)); } } };
  const cab = ['#7d9a80', '#6b8c72', '#8fab8e', '#5b7d58'], grn = ['#6fa03c', '#82b34a', '#5c8c33'], yel = ['#a9a65c', '#8f9850', '#bdb878'];
  // 地表色塊
  for (const [pts, c] of [[[[-40, 1290], [560, 1290], [640, 1170], [-40, 1190]], '#647a3a'], [[[230, 1372], [1080, 1262], [960, 1215], [260, 1300]], '#86694a'], [[[-40, 1440], [330, 1385], [240, 1325], [-40, 1375]], '#6d5c48'], [[[560, 1215], [1200, 1190], [1150, 1100], [560, 1110]], '#66803a'], [[[1180, 1195], [1780, 1105], [1700, 1025], [1180, 1080]], '#7d7f4c']]) V.quad(...pts.map(p => g3(...p, .035)), c);
  await TK(.267); bed([[380, 1238], [640, 1200], [690, 1168], [440, 1180]], '#5e5a3c', .62, cab, .42); bed([[565, 1165], [745, 1160], [745, 1128], [600, 1128]], '#5a6b34', .35, grn, .22, .3);
  bed([[1262, 1128], [1470, 1118], [1462, 1086], [1275, 1092]], '#5e7a38', .32, ['#74b06a', '#86c07a', '#5f9a50'], .2, .3); bed([[1480, 1118], [1745, 1092], [1690, 1046], [1450, 1066]], '#8b7b55', .6, yel, .28);
  bed([[1010, 1190], [1345, 1165], [1320, 1122], [1010, 1138]], '#6b6440', .6, cab, .38); bed([[1010, 1112], [1165, 1100], [1155, 1078], [1020, 1086]], '#665a3e', .5, ['#5c8c4a', '#6f9f58'], .32);
  bed([[-30, 1302], [135, 1300], [130, 1278], [-30, 1284]], '#5b5a42', .75, cab, .5); bed([[-30, 1338], [170, 1325], [165, 1312], [-30, 1322]], '#6a6338', .45, ['#a5c94a', '#b8d65c'], .28); bed([[-30, 1378], [215, 1352], [205, 1332], [-30, 1348]], '#54603a', .7, ['#4f7a4a', '#5f8c58'], .5);
  bed([[640, 1262], [800, 1245], [770, 1212], [640, 1222]], '#5c6540', .6, ['#5b8a4e', ...cab], .4); bed([[1050, 1230], [1300, 1190], [1290, 1172], [1060, 1200]], '#5f6a3c', .7, ['#54823f', '#679548'], .42);
  for (let i = 0; i < 2600; i++) { const x = rr(-30, 1700), lo = x < 1090 ? lerp(1430, 1262, (x + 30) / 1120) : lerp(1262, 1105, (x - 1090) / 710), y = rr(1090, lo - 6), p = g3(x, y), dry = y > 1240 || (x > 660 && x < 800 && y < 1210 && y > 1175), h = rr(.12, dry ? .55 : .4); V.tri([p[0] - .07, .03, p[2]], [p[0] + .07, .03, p[2]], [p[0] + rr(-.2, .2), h, p[2] + rr(-.1, .1)], dry ? pick(['#8d5f3c', '#a07850', '#75513a']) : pick(['#6f8f3c', '#83a048', '#58782f', '#9a9a55'])); }
  put('Garden_菜園', 'Vegetable_Beds', V);

  const Z = new B(); const drum = (x, y, c, t, s = 1) => { const p = g3(x, y); Z.cyl(p[0], 0, p[2], .29 * s, .88 * s, c, t, 14); Z.cyl(p[0], .28 * s, p[2], .305 * s, .04, t, t, 14); Z.cyl(p[0], .58 * s, p[2], .305 * s, .04, t, t, 14); };
  for (const [x, y] of [[538, 1135], [598, 1125], [552, 1178], [278, 1190], [402, 1190], [412, 1222], [450, 1240], [598, 1266], [716, 1246], [755, 1242], [758, 1226], [1070, 1081], [1350, 1079], [1465, 1068], [1700, 1074], [1023, 1129], [1086, 1143], [1122, 1140], [1355, 1146], [1662, 1112], [33, 1354]]) drum(x, y, pick(['#2f6fb5', '#2a63a6', '#3b7dc0', '#4a8ac4']), pick(['#5b97cf', '#22507f', '#79a9d2']));
  drum(1224, 1105, '#d8d5c8', '#eceade'); drum(1338, 1096, '#e6e3d8', '#f2f0e6', .55); drum(1406, 1121, '#d98a78', '#e8a898', .8); drum(1585, 1046, '#a9aeb0', '#d4d8da', 1.1);
  put('Garden_菜園', 'Barrels', Z);

  const N = new B(); const post = (x, y, h, c = '#cfcbbf') => { const p = g3(x, y); N.rod([p[0], 0, p[2]], [p[0] + rr(-.05, .05), h, p[2]], .05, c); return [p[0], h, p[2]]; };
  const run = (pts, h, c, r = .035, close) => { const t = pts.map(p => post(...p, h)); for (let i = 0; i < t.length - (close ? 0 : 1); i++) N.rod(t[i], t[(i + 1) % t.length], r, c); return t; };
  run([[675, 1311], [842, 1280], [724, 1226], [566, 1264]], 1.65, '#8a5a3c', .06, true); for (const p of [[763, 1296], [798, 1258], [645, 1245], [566, 1318]]) post(...p, 1.6);
  { const t = run([[262, 1297], [312, 1326], [369, 1360], [481, 1337], [567, 1318], [511, 1296], [430, 1300]], 1.7, '#b3a58c', .035, true); for (let i = 0; i < 9; i++) { const a = pick(t), b = pick(t); if (a !== b) N.rod(a, b, .025, pick(['#a8987c', '#8f8068'])); } }
  run([[868, 1262], [947, 1270], [1025, 1252], [1112, 1225], [1198, 1200], [1265, 1186], [1325, 1181], [1381, 1179], [1480, 1137], [1555, 1130], [1640, 1112], [1750, 1108]], 1.45, '#a89c84', .02);
  run([[890, 1230], [970, 1222], [1038, 1200], [1160, 1172], [1258, 1160], [1315, 1150], [1398, 1140]], 1.3, '#a89c84', .02);
  { const a = run([[1228, 1092], [1325, 1070], [1395, 1060], [1460, 1050], [1555, 1040], [1638, 1050], [1725, 1062], [1800, 1078]], 2, '#8d7f68', .045); const b = [[1520, 1030], [1590, 1022], [1680, 1025], [1760, 1040], [1830, 1055]].map(p => post(...p, 2.3)); for (const p of a.slice(3)) for (const q of b) if (Math.hypot(p[0] - q[0], p[2] - q[2]) < 7) N.rod(p, q, .025, '#8a7a62'); }
  for (const [a, b, n] of [[[752, 1118], [968, 1172], 30], [[830, 1108], [1046, 1078], 24]]) for (let i = 0; i < n; i++) { const t = i / (n - 1), p = g3(lerp(a[0], b[0], t), lerp(a[1], b[1], t)), k = i % 2 ? .45 : -.45; N.rod([p[0] + k, 0, p[2] + rr(-.1, .1)], [p[0] + k * -.35 + rr(-.1, .25), rr(2, 2.8), p[2] + rr(-.1, .1)], .03, pick(['#d3cfc2', '#b9b3a4', '#c7c0ae', '#a59c89'])); }
  for (let i = PRE + 1; i < PRE + 5; i++) N.rod([...[toXD(...top[i])[0]], .12, toXD(...top[i])[1]], [toXD(...top[i + 1])[0], .12, toXD(...top[i + 1])[1]], .12, '#cbc6b8');
  put('Garden_菜園', 'Posts_Trellis', N);

  const M = new B(); { const a = gnd(-160, 1105), b = gnd(578, 988), n = 30, an = Math.atan2(b[1] - a[1], b[0] - a[0]), len = Math.hypot(b[0] - a[0], b[1] - a[1]); M.frame(a[0], a[1], an); for (let i = 0; i < n; i++) { M.box(i * len / n, 0, 0, len / n - .04, 2, .06, pick(['#c6cfd6', '#d2d9de', '#bcc7cf'])); if (i % 2) M.box(i * len / n, 0, -.12, .08, 2.15, .1, '#6f7476'); } for (const y of [.5, 1, 1.5]) M.box(0, y, -.05, len, .06, .05, '#a9b4bc'); }
  put('Garden_菜園', 'Metal_Fence', M);
  // 香蕉樹
  const BN = new B(); for (const [x, y, h] of [[640, 1105, 2.6], [700, 1100, 2.9], [335, 1165, 2], [905, 1085, 2.2]]) { const p = g3(x, y); BN.frame(p[0], p[2]); BN.cyl(0, 0, 0, .13, h * .6, '#8a8f4c', '#8a8f4c', 7, .09); for (let i = 0; i < 9; i++) { const a = i * .73 * 3, c = Math.cos(a), s = Math.sin(a), L = rr(1.2, 1.8), H = h * .6, q = (r, w, y) => [c * r - s * w, y, s * r + c * w]; const k = pick(['#86a944', '#9abb50', '#74983c']); BN.quad(q(0, -.04, H), q(L * .5, -.24, H + .75), q(L * .5, .24, H + .75), q(0, .04, H), k); BN.quad(q(L * .5, -.24, H + .75), q(L, 0, H + .25), q(L, 0, H + .25), q(L * .5, .24, H + .75), k); } }
  put('Garden_菜園', 'Banana_Plants', BN);

  // ================= 擴充區域（expand.js）
  const extra = await expandScene({ mobile: opt.mobile, V1, THREE, B, mat, G, put, TG, bedH, toUV, toXD, U0, U1, V0, noise, lamps, night, S8, S9, south2, southYs, FB });

  const city = setupCity({ THREE, B, mat, G, car, human, toXD, night, lamps, cars, RL, TL, bedH, TH });

  await TK(.766); const cypress = setupCypress({ leaf: FO, THREE, B, mat, G, movers, human, toXD, bedH, night, lamps });

  // ================= 夜間：路燈光暈、地面光圈、街區招牌燈
  await TK(.769); { const pos = [], c = [], q = new THREE.Color(), pool = new B(), uv = []; const pt = (x, y, z, hex) => { pos.push(x, y, z); q.set(hex); c.push(q.r, q.g, q.b); };
    for (const l of lamps) { pt(l[0], l[1], l[2], '#ffc98a'); const k = 8.5; pool.quad([l[0] - k, l[3], -l[2] - k], [l[0] + k, l[3], -l[2] - k], [l[0] + k, l[3], -l[2] + k], [l[0] - k, l[3], -l[2] + k], '#ffffff'); uv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1); }
    for (let i = 0; i < 260; i++) { const u = i < 60 ? 345 + GR() * 440 : -200 + GR() * 540, v = i < 60 ? 4 + GR() * 88 : 4 + GR() * 310, [X, D] = toXD(u, v); if (!tableArea(u, v)) continue; pt(X, TL + 4 + GR() * 5, -D, ['#ffb870', '#ffd9a8', '#ff8f6a', '#9fd0ff', '#ffe9c8'][Math.floor(GR() * 5)]); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); const P = new THREE.Points(g, new THREE.PointsMaterial({ ...ADD, map: soft, size: 5.5, vertexColors: true })); P.name = 'Light_Glows'; const pg = pool.geo(); pg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); const Q = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ ...ADD, map: soft, color: '#ffbf7a' })); Q.name = 'Light_Pools'; Q.renderOrder = 2; root.add(P, Q); nightThings.push(P, Q); }
  const setNight = () => { const n = night.value, on = n > .02; for (const o of nightThings) o.visible = on; beamM.opacity = .5 * n; headM.opacity = tailM.opacity = .8 * n; root.getObjectByName('Light_Glows').material.opacity = .85 * n; root.getObjectByName('Light_Pools').material.opacity = .34 * n; const f = far.getObjectByName('FarLights'); f.visible = on; f.material.opacity = .9 * n; };

  // ================= 遠景（只在照片視角顯示）
  const far = new THREE.Group(); far.name = 'far'; const farR = a => { const s = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }; return 1 + .68 * s((a - .95) / .4) * s((2.85 - a) / .4); }, inOut = (u, v) => u > 360 && v < V2 + 40 || u > 1040 && v < -300; { /* 高鐵方向的遠山往後退 */ const b = new B(); 
    b.frame(0, 0, 0); for (let i = 0; i < 210; i++) { const g = k => { const a = -3.1416 + k * .02992, h = 38 + 17 * Math.sin(k * .31) + 10 * Math.sin(k * 1.1) + (a < -1.2 ? 62 * Math.exp(-((a + 2.75) ** 2) * 2.2) : 0) + (a > .9 ? 14 : 0); const r = 6600; return [Math.sin(a) * r, h * 2.3 + 20, Math.cos(a) * r]; }, p = g(i), q = g(i + 1); b.quad([p[0], -8, p[2]], [q[0], -8, q[2]], q, p, '#7b8b89'); }
    for (let i = 0; i < 40; i++) { const a = i / 40 * 6.2832, c = (i + 1) / 40 * 6.2832; const w = x => x > Math.PI ? x - 6.2832 : x, r = 6900, e = 6900; b.tri([0, -7.2, 0], [Math.sin(a) * r, -7.2, Math.cos(a) * r], [Math.sin(c) * e, -7.2, Math.cos(c) * e], '#7f8a72'); } const m = new THREE.Mesh(b.geo(), mat); far.add(m);
    const p = [], c = [], q = new THREE.Color(); for (let i = 0; i < 500; i++) { const a = -3.14 + GR() * 6.28, d = 5400 + GR() * 900; p.push(Math.sin(a) * d, 2 + GR() * GR() * 40, -Math.cos(a) * d); q.set(['#ffc68a', '#ffe2ba', '#cfe2ff', '#ff9a6a'][Math.floor(GR() * 4)]); c.push(q.r, q.g, q.b); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); const P = new THREE.Points(g, new THREE.PointsMaterial({ ...ADD, map: soft, size: 2.6, sizeAttenuation: false, vertexColors: true })); P.name = 'FarLights'; far.add(P); }

  // ================= 道路上的車、人、動物（traffic.js）
  const traffic = setupTraffic({ THREE, B, mat, G, movers, use: n => moverGroup = n, human, walker, dog, cyclist, scooter, sportScooter, car, beam, wheel, ball, loft, limb, ik, mesh, bridge: { br0, ba, BE, BL, roadY, UN, US, RL }, brUV, toXD, bedH, south2, southYs, lanes, FB, UC, U0, U1, TL, ext: extra, city });

  await TK(.796); const river = setupRiver({ THREE, B, mat, G, TG, leaf: FO, ball, human, toXD, toUV, bedH, chanAt: u => pl(chan, u), halfAt: u => pl(half, u), topAt: u => pl(top, u), botAt: u => pl(bot, u), southAt: u => pl(south, u), U1, BED, wm, night, noise, lamps });
  await TK(.802); const fest = setupFestival({ THREE, B, mat, G, TG, leaf: FO, ball, human, car, toXD, bedH, night, lamps, noise, RL, river });
  await TK(.819); const farm = setupFarm({ THREE, B, mat, G, movers, human, toXD, night, lamps });

  await TK(.823); const school = setupSchool({ THREE, B, mat, G, toXD, TH: Math.atan2(toXD(1, 0)[1] - toXD(0, 0)[1], toXD(1, 0)[0] - toXD(0, 0)[0]), night, yards: extra.yards, strolls: extra.OM.strolls });
  // 給自己開的三種車（不在車流裡）
  const make = () => { const own = f => { const n = movers.length; moverGroup = 'Drive_駕駛'; f(); return movers.splice(n)[0]; }, gd = G('Drive_駕駛'), car = city.sports('Player_car', '#e23b2e'); beam(car, 2.3, .5, 1); gd.add(car); return { car: { g: car }, moto: own(() => sportScooter('Player_moto', 0, 0, 1, 0, '#e8e9ea', '#e2502a', { top: '#2f4a7a', pants: '#23272c', helmet: '#e2502a' })), bike: own(() => cyclist('Player_bike', 0, 0, 1, 0, '#1f7f6a', { top: '#e2a52a', pants: '#2c3644', helmet: '#f0f0ea' })) }; };
  const drive = (dt, eye) => { farm.step(dt, eye); city.step(dt, eye); cypress.step(dt, eye); river.step(dt, eye); extra.RM.step(dt, eye); extra.OM.step(dt, eye); school.step(dt, eye); fest.step(dt, eye); water.value += dt; if (digger) digger.rotation.y = .55 * Math.sin(water.value * .32) + .15 * Math.sin(water.value * .9); for (const c of cars) { const d = c.userData; d.u += d.dir * d.sp * dt; if (d.u > river.end - 3) d.u = U0 + 3; if (d.u < U0 + 3) d.u = river.end - 3; placeCar(c); }
    for (const m of movers) { if (m.r) continue; m.dist += m.sp * dt; m.u += m.dir * m.sp * dt; const a = UN + 3, z = US - 1; if (m.u > z) m.u -= z - a; if (m.u < a) m.u += z - a; placeMover(m); } traffic.step(dt, eye); };
  freePool(); return { make, brUV, toXD, toUV, env, foliage: FO, river, fest, traffic, city, cypress, farm, root, far, groups, drive, movers, night, lamps, setNight, ext: Object.assign(extra, { water: (X, D) => { const [u, v] = toUV(X, D); return river.water(u, v) || u > U0 && u < U1 && Math.abs(v - pl(chan, u)) < pl(half, u) * 1.1; } }), bridge: { br0, ba, BE, BL, roadY, UN, US, RL } };
}

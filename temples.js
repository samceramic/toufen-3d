// 永貞宮、龍鳳宮的人潮：香客從入口走進來，到香爐前拿香拜拜、進殿、逛廟埕，再走出去
import { hs } from './kit.js';
export function setupTemples({ THREE, people, OM, mobile, night }) {
  const mk = (root, name, N, n) => { const V = N.map(([x, y, z, k, L, r]) => { const p = root.localToWorld(new THREE.Vector3(x, y, z)); return { x: p.x, y: p.y, z: p.z, k, L, r: r ?? 1.2 }; }), c = V.reduce((a, p) => { a.x += p.x / V.length; a.z += p.z / V.length; return a; }, { x: 0, z: 0 }); return { V, c, name, M: Array.from({ length: n }, () => ({ q: people.add(), i: 0, st: 0, t: 0 })), ready: false }; };
  const yz = OM.yongzhen.root, lf = OM.longfeng.root; yz.updateWorldMatrix(true, false); lf.updateWorldMatrix(true, false); const n = mobile ? 44 : 92;
  // [x, y, z, 種類, 相連的點, 散開半徑]：gate 進出口、hall 殿內、pray 拜拜、look 逛
  const S = [mk(yz, '永貞宮', [
    [-35, .03, 14.5, 'gate', [3], 1.6], [22, .03, 34, 'gate', [6, 8], 2], [31, .03, 4, 'gate', [5], 1.6], [-21, .03, 14, '', [0, 4, 7, 9], 2.4], [-7, .03, 11, '', [3, 10, 5, 7, 12], 2.4], [9, .03, 9, '', [2, 4, 6, 10, 13], 2.4], [15, .03, 20, 'look', [1, 5, 8, 7], 2.6], [-6, .03, 20, 'look', [3, 4, 8, 6], 3], [3, .03, 26.5, 'look', [7, 6, 1, 9], 2.6], [-17, .03, 26, 'look', [3, 7, 8], 2.4], [0, .03, 6.4, 'pray', [4, 5, 11], 2.6], [0, .33, .6, 'hall', [10], .9], [-10.6, .03, 7.6, 'pray', [4, 3], 1.4], [10.6, .03, 6.4, 'pray', [5, 2], 1.3] ], n),
    mk(lf, '龍鳳宮', [
    [-16.5, .08, 23, 'gate', [3], 1.4], [17, .08, 23, 'gate', [4], 1.4], [24, .06, -30, 'gate', [9], 1.2], [-9, .08, 18, '', [0, 5, 6, 4], 2.6], [9, .08, 18, '', [1, 5, 7, 3], 2.6], [0, .08, 16.6, 'pray', [3, 4, 8], 2.6], [-12, .08, 12.5, 'look', [3, 5], 2], [13, .08, 12, 'look', [4, 9, 5], 2], [0, .08, 8.6, 'hall', [5], 1.6], [22, .06, 1, '', [7, 2, 10], 1.2], [23, .06, -14, 'look', [9, 2], 1.4] ], n),
    mk(lf, '大媽祖平台', [ [-10, 12.02, -44, 'hall', [2], 1], [10, 12.02, -44, 'hall', [3], 1], [-8, 12.02, -39, 'look', [0, 4, 3], 1.4], [8, 12.02, -39, 'look', [1, 4, 2], 1.4], [0, 12.02, -35.6, 'pray', [2, 3], 2.2] ], mobile ? 10 : 22)];
  const spot = p => { const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * p.r; return [p.x + Math.cos(a) * r, p.y, p.z + Math.sin(a) * r]; }, near = 420;
  const aim = (s, e, from) => { const L = s.V[e.i].L.filter(j => j !== from || s.V[e.i].L.length < 2); e.last = e.i; e.i = L[Math.floor(Math.random() * L.length)]; e.g = spot(s.V[e.i]); e.v = .75 + Math.random() * .5; e.st = 0; };
  const step = (dt, eye) => { const busy = night.value > .75 ? .55 : 1; for (const s of S) { const on = Math.hypot(eye.x - s.c.x, eye.z - s.c.z) < near; if (!on) { if (s.ready) { s.ready = false; for (const e of s.M) e.q.on = false; } continue; } if (!s.ready) { s.ready = true; s.M.forEach((e, k) => { e.i = Math.floor(hs(k, 5) * s.V.length); [e.q.x, e.q.y, e.q.z] = spot(s.V[e.i]); e.q.on = k < s.M.length * busy; e.last = -1; aim(s, e, -1); }); }
    const cen = s.V.find(p => p.k === 'pray'); for (const e of s.M) { const q = e.q, p = s.V[e.i]; if (e.st === 0) { if (!people.walk(q, ...e.g, e.v, dt)) continue; q.arm = 0; if (p.k === 'gate' || p.k === 'hall') { q.on = false; e.st = 2; e.t = 1.5 + Math.random() * 9; } else if (p.k === 'pray') { e.st = 1; e.t = 6 + Math.random() * 8; e.T = 0; } else if (p.k === 'look' && Math.random() < .7) { e.st = 3; e.t = 2 + Math.random() * 9; e.f = [p.x + (Math.random() - .5) * 14, p.z + (Math.random() - .5) * 14]; } else aim(s, e, e.last); }
      else if (e.st === 1) { e.T += dt; const h = s.V.find(v => v.k === 'hall') || p; people.face(q, h.x, h.z, dt); q.arm = 1.25; q.lean = Math.max(0, Math.sin(e.T * 1.5)) ** 3 * .42; if ((e.t -= dt) < 0) { q.arm = q.lean = 0; aim(s, e, -1); } }
      else if (e.st === 2) { if ((e.t -= dt) < 0) { if (Math.random() < busy) { if (p.k === 'gate') { const G = s.V.map((v, i) => i).filter(i => s.V[i].k === 'gate'); e.i = G[Math.floor(Math.random() * G.length)]; } [q.x, q.y, q.z] = spot(s.V[e.i]); q.on = true; aim(s, e, -1); } else e.t = 6; } }
      else { people.face(q, ...e.f, dt); q.up = e.t > 1 && e.t < 3.4 && e.f[0] > p.x + 3 ? 2.0 : 0; if ((e.t -= dt) < 0) { q.up = 0; aim(s, e, -1); } } } } };
  // 其他景點的遊客：給世界座標換算與路點
  const addSite = (W, name, N, k) => { const s = mk({ localToWorld: v => v.set(...W(v.x, v.y, v.z)) }, name, N, mobile ? Math.ceil(k * .6) : k); S.push(s); return s; };
  return { step, sites: S, addSite };
}

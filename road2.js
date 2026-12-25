// 給公車、外送、額外車流共用的路線工具：折線取點、方向、右側偏移
// 漁港精細模型載入後，路面高度以精細模型為準；水面上回傳 'wet'
export const SURF = { f: null };
export const makeLine = (P, w, toXD) => { const Q = P.map(p => { const [X, D] = toXD(p[0], p[1]); return [X, p[2], -D]; }), c = [0]; for (let i = 1; i < Q.length; i++) c.push(c[i - 1] + Math.hypot(Q[i][0] - Q[i - 1][0], Q[i][2] - Q[i - 1][2])); const L = c[c.length - 1]; const seg = s => { let a = 0, b = c.length - 1; while (b - a > 1) { const m = a + b >> 1; c[m] <= s ? a = m : b = m; } return a; };
  // s：沿線距離，d：方向 ±1，o：往行進方向右側的偏移；回傳 [x, y, z, 角度]
  const at = (s, d, o = 0, h = 1.6) => { s = Math.max(0, Math.min(L, s)); const f = s => { s = Math.max(0, Math.min(L, s)); const i = seg(s), t = (s - c[i]) / (c[i + 1] - c[i] || 1); return [0, 1, 2].map(k => Q[i][k] + (Q[i + 1][k] - Q[i][k]) * t); }, p = f(s), q = SURF.f && SURF.f(p[0], p[2]); if (q === 'wet') p[1] = -60; else if (q != null && Math.abs(q - p[1]) < 4) p[1] = q; const a = f(s - h), b = f(s + h), x = (b[0] - a[0]) * d, z = (b[2] - a[2]) * d, l = Math.hypot(x, z) || 1; return [p[0] - z / l * o, p[1], p[2] + x / l * o, Math.atan2(-z, x)]; }; return { L, at, w, Q, c }; };

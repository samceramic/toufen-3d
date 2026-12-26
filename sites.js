// 營區與工地的位置：先整平地面、讓房屋與樹木避開。座標同 mapdata.js 的 [u, v]
export const CAMP = { u: 2870, v: -2655, a: -36 * Math.PI / 180, y: 1.7 }, cC = Math.cos(CAMP.a), cS = Math.sin(CAMP.a);
export const campAt = (x, y) => [CAMP.u + x * cC - y * cS, CAMP.v + x * cS + y * cC], campLoc = (u, v) => [(u - CAMP.u) * cC + (v - CAMP.v) * cS, -(u - CAMP.u) * cS + (v - CAMP.v) * cC];
// 營區範圍 [x0, x1, y0, y1]：依衛星圖量出，x 沿著營區主要道路往東南
const CR = [[-132, 184, -8, 232], [-204, -130, 90, 232], [-176, -132, 30, 90], [184, 264, -8, 106], [-74, 246, -56, -8], [-26, 64, -122, -56], [180, 244, -248, -104], [110, 154, -194, -172], [228, 256, -104, -68]];
// 工地：名稱、中心、方位（x 軸沿著馬路，馬路在 y 的負向）、路邊半寬、地面高、進度（0 地基 1 蓋到一半 2 快蓋好）
export const SITES = [['後庄工地', -937.28, 366.49, 2.23, 2.3, 1.3, 1], ['斗煥坪工地', 2888.31, -2020.43, 0, 2.5, 1.57, 0], ['大埔工地', 2154.17, -889.55, 3.93, 2.5, 1.66, 2], ['田寮工地', 1498.25, 1034.28, 5.12, 3.4, 1.58, 1], ['竹南工地', -2327.74, 1880.98, -.3, 3, 1.5, 2], ['科專工地', 1590.38, 2107.15, 2.47, 2.5, 16.6, 1], ['竹南車站旁工地', -3203.75, 1634.9, 3.69, 2.3, 1.5, 0], ['東興工地', -1261.47, -253.32, -2.37, 3.4, 1.58, 2]].map(([n, u, v, a, w, y, k]) => ({ n, u, v, a, w, y, k, c: Math.cos(a), s: Math.sin(a) }));
const HX = 23, HZ = 18, sm = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
const sLoc = (q, u, v) => { const x = u - q.u, y = v - q.v; return [x * q.c + y * q.s, -x * q.s + y * q.c]; }, out = (x, a, b) => Math.max(a - x, 0, x - b);
// 景點：中心是 Google 地圖的位置，r 是要空出來的範圍 [東0, 東1, 北0, 北1]（公尺，相對中心），y 地面高，far 表示在外海岸那張比較粗的地形上
const EC = .7986, ES = .6018, SP_ = (id, n, u, v, y, r, far = 0) => ({ id, n, u, v, y, r, far });
export const SPOTS = [
  SP_('beer', '竹南啤酒廠', -252.6, 4495.4, 3.2, [[-232, 40, -196, 74]], 1), SP_('cihyu', '中港慈裕宮', -3248.3, 2700, 1.6, [[-54, 16, -16, 46]]),
  SP_('farm', '四方鮮乳牧場', 1774.8, 4514.5, 69.5, [[-70, 178, -176, 96]], 1), SP_('kiln', '竹南蛇窯', -4226.6, -66.8, 1.8, [[-16, 48, -76, 14]], 1),
  SP_('lion', '竹南獅山親子公園', -3049.9, 1893.1, 1.6, [[-80, 40, -46, 50]]), SP_('tea', '天仁茶文化館', 3492.3, 2326.9, 16.6, [[-60, 130, -34, 92]]),
  SP_('luzhu', '蘆竹湳古厝', -1512.7, 614.8, 1.5, [[-50, 62, -102, 14]]), SP_('cafe', '金色玻璃咖啡館', 405.2, 1432.7, 1.5, [[-20, 24, -14, 26]])];
export const spotAt = (s, e, n) => [s.u + e * EC + n * ES, s.v - e * ES + n * EC], SPA = Math.atan2(-ES, EC);
const pLoc = (s, u, v) => { const a = u - s.u, b = v - s.v; return [a * EC - b * ES, a * ES + b * EC]; }, near4 = (s, u, v) => Math.abs(u - s.u) < 420 && Math.abs(v - s.v) < 420;
// 海岸那張地形的格子有 42～64 公尺，整平的範圍要放大
export const flatFar = (u, v, h) => { let w = 0, y = h; for (const s of SPOTS) if (s.far && near4(s, u, v)) { const [x, z] = pLoc(s, u, v); for (const r of s.r) { const k = 1 - sm((Math.hypot(out(x, r[0], r[1]), out(z, r[2], r[3])) - 66) / 80); if (k > w) { w = k; y = s.y; } } } return h + (y - h) * w; };
export const siteKeep = (u, v, m = 0) => { for (const s of SPOTS) if (near4(s, u, v)) { const [x, y] = pLoc(s, u, v); if (s.r.some(r => x > r[0] - m && x < r[1] + m && y > r[2] - m && y < r[3] + m)) return true; } if (Math.abs(u - CAMP.u) < 420 && Math.abs(v - CAMP.v) < 420) { const [x, y] = campLoc(u, v); if (CR.some(r => x > r[0] - m && x < r[1] + m && y > r[2] - m && y < r[3] + m)) return true; } for (const q of SITES) if (Math.abs(u - q.u) < 60 && Math.abs(v - q.v) < 60) { const [x, y] = sLoc(q, u, v); if (Math.abs(x) < HX + m && Math.abs(y) < HZ + m) return true; } return false; };
// 整平：範圍外 18 公尺內完全平，再用 22 公尺接回原來的地形
export const flatY = (u, v, h) => { let w = 0, y = h; const put = (d, t) => { const k = 1 - sm((d - 18) / 22); if (k > w) { w = k; y = t; } }; if (Math.abs(u - CAMP.u) < 460 && Math.abs(v - CAMP.v) < 460) { const [x, z] = campLoc(u, v); for (const r of CR) put(Math.hypot(out(x, r[0], r[1]), out(z, r[2], r[3])), CAMP.y); } for (const q of SITES) if (Math.abs(u - q.u) < 80 && Math.abs(v - q.v) < 80) { const [x, z] = sLoc(q, u, v); put(Math.hypot(out(x, -HX, HX), out(z, -HZ, HZ)), q.y); } for (const q of SPOTS) if (!q.far && near4(q, u, v)) { const [x, z] = pLoc(q, u, v); for (const r of q.r) put(Math.hypot(out(x, r[0], r[1]), out(z, r[2], r[3])), q.y); } return h + (y - h) * w; };

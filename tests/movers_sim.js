// Simulated-field test of the moving-object finder:  node tests/movers_sim.js [stars per field, default 80] [fields, default 20]
const MF = require("../static/movers.js");
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function gauss(r) { let u = 0, v = 0; while (!u) u = r(); v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
function field(seed, NST = 80) {
  const r = rng(seed), nx = 60, ny = 60, times = [0, 0.5, 1.0], s2 = 2 * 0.9 * 0.9;
  const stars = [];
  for (let k = 0; k < NST; k++) stars.push({ x: 4 + r() * 52, y: 4 + r() * 52, a: Math.exp(Math.log(3) + r() * Math.log(200 / 3)), vx: 0, vy: 0 });
  stars.push({ x: 15, y: 45, a: 30, vx: 0, vy: 0, variable: true });
  const movers = [
    { x: 30, y: 30, a: 40, vx: -1.35, vy: 0.11, name: "WISE0855-like" },
    { x: 45, y: 15, a: 400, vx: -0.13, vy: 1.69, name: "Barnard-like (saturated)" },
    { x: 15, y: 20, a: 12, vx: 1.4, vy: 1.4, name: "faint" },
  ];
  const imgs = times.map((t, k) => {
    const im = new Float32Array(nx * ny);
    for (let i = 0; i < im.length; i++) im[i] = gauss(r);
    for (const s of [...stars, ...movers]) {
      const sx = s.x + s.vx * t, sy = s.y + s.vy * t, amp = s.variable ? s.a * [1, 0.4, 2.2][k] : s.a;
      for (let j = Math.floor(sy) - 5; j <= Math.ceil(sy) + 5; j++) for (let i = Math.floor(sx) - 5; i <= Math.ceil(sx) + 5; i++) {
        if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
        im[j * nx + i] += amp * Math.exp(-((i - sx) ** 2 + (j - sy) ** 2) / s2);
      }
    }
    for (let i = 0; i < im.length; i++) if (im[i] > 250) im[i] = NaN; // saturation → masked
    return im;
  });
  return { imgs, times, nx, ny, movers };
}
let found = { "WISE0855-like": 0, "Barnard-like (saturated)": 0, faint: 0 }, fp = 0, NST = +process.argv[2] || 80, N = +process.argv[3] || 20, speedErr = [];
for (let seed = 1; seed <= N; seed++) {
  const f = field(seed, NST), res = MF.findMovers(f.imgs, f.times, f.nx, f.ny);
  for (const m of res.movers) {
    const truth = f.movers.find((t) => Math.hypot(t.x - m.a.x, t.y - m.a.y) < 1.2);
    if (truth) { found[truth.name]++; speedErr.push(Math.abs(m.d - Math.hypot(truth.vx, truth.vy)) / Math.hypot(truth.vx, truth.vy)); }
    else { fp++; if (seed <= 3) console.log(`  false positive seed ${seed}: (${m.a.x.toFixed(1)},${m.a.y.toFixed(1)}) d=${m.d.toFixed(2)} signif=${m.signif.toFixed(1)} hits=${m.hits}/${m.mids} snr=${m.snr.toFixed(0)}`); }
  }
}
console.log("found per mover (of", N, "fields):", found);
console.log("false positives total:", fp, `(${(fp / N).toFixed(2)} per field, ${NST + 1} static stars each)`);
console.log("median speed error:", (speedErr.sort((a, b) => a - b)[speedErr.length >> 1] * 100).toFixed(1) + "%");

/* Automatic moving-object finder — pure functions, no DOM (testable with node).
   Input: one noise-normalised image per visit (Float32Array, values in σ), visit times in years.
   1. detect sources in every visit (local maxima > thr σ), sub-pixel centroids (saturated NaN cores count as peak);
   2. link first ↔ last visit detections that moved between dMin and dMax pixels;
   3. require the straight-line track to be confirmed in the intermediate visits (when there are any);
   4. reject tracks whose start or end point is occupied by a static source in the other anchor visit;
   5. keep tracks whose displacement is > `sig` times the centroid error (≈ FWHM / (2.355·S/N) per position). */
"use strict";
(function (root) {
  function median(a) { const v = a.filter(Number.isFinite).sort((x, y) => x - y); return v.length ? v[v.length >> 1] : 0; }

  function detect(img, nx, ny, opt) {
    const thr = opt.thr, edge = 3, out = [];
    const at = (i, j) => (i < 0 || j < 0 || i >= nx || j >= ny ? undefined : img[j * nx + i]);
    const isPeak = (i, j, v) => {
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const w = at(i + di, j + dj);
        if (w !== undefined && Number.isFinite(w) && w > v) return false;
      }
      return true;
    };
    // saturated cores: NaN pixels fully surrounded by bright pixels behave as the peak
    const satSeen = new Uint8Array(nx * ny);
    for (let j = edge; j < ny - edge; j++) for (let i = edge; i < nx - edge; i++) {
      const v = img[j * nx + i];
      let cand = false, peakVal = v, sat = false;
      if (Number.isFinite(v)) cand = v > thr && isPeak(i, j, v);
      else if (!satSeen[j * nx + i]) {
        // NaN: count bright finite neighbours in the ring around it
        let br = 0, fin = 0, mx = 0;
        for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== 2) continue;
          const w = at(i + di, j + dj); if (w === undefined || !Number.isFinite(w)) continue;
          fin++; if (w > thr) br++; mx = Math.max(mx, w);
        }
        if (fin >= 8 && br >= 0.75 * fin) { cand = true; sat = true; peakVal = mx * 2; }
      }
      if (!cand) continue;
      // background from the 5–7 px ring (median = robust to neighbours)
      const ring = [];
      for (let dj = -7; dj <= 7; dj++) for (let di = -7; di <= 7; di++) {
        const r = Math.hypot(di, dj); if (r < 5 || r > 7) continue;
        const w = at(i + di, j + dj); if (w !== undefined && Number.isFinite(w)) ring.push(w);
      }
      const bg = median(ring);
      // windowed centroid (SExtractor-style): Gaussian weights of the PSF size suppress neighbours' light;
      // NaN pixels inside a saturated core count with the peak value
      const sw2 = 2 * Math.pow((opt.fwhm || 2) / 2.355, 2), rmax = 3.5;
      let cx = i, cy = j;
      for (let it = 0; it < 12; it++) {
        let sw = 0, sx = 0, sy = 0;
        for (let jj = Math.floor(cy - rmax); jj <= Math.ceil(cy + rmax); jj++) for (let ii = Math.floor(cx - rmax); ii <= Math.ceil(cx + rmax); ii++) {
          const r2 = (ii - cx) ** 2 + (jj - cy) ** 2; if (r2 > rmax * rmax) continue;
          const w = at(ii, jj); if (w === undefined) continue;
          const f = Number.isFinite(w) ? Math.max(0, w - bg) : Math.max(0, peakVal - bg);
          const g = f * Math.exp(-r2 / sw2);
          sw += g; sx += g * (ii - cx); sy += g * (jj - cy);
        }
        if (sw <= 0) break;
        const ddx = 2 * sx / sw, ddy = 2 * sy / sw;
        cx += Math.max(-1, Math.min(1, ddx)); cy += Math.max(-1, Math.min(1, ddy));
        if (Math.abs(ddx) < 1e-3 && Math.abs(ddy) < 1e-3) break;
      }
      if (Math.hypot(cx - i, cy - j) > 1.5) { cx = i; cy = j; } // runaway → keep the peak pixel
      if (sat) for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) { const k = (j + dj) * nx + (i + di); if (k >= 0 && k < nx * ny) satSeen[k] = 1; }
      out.push({ x: cx, y: cy, snr: Math.max(thr, peakVal - bg), sat });
    }
    // merge duplicates closer than 1.5 px (keep the brighter)
    out.sort((a, b) => b.snr - a.snr);
    const keep = [];
    for (const d of out) if (!keep.some((k) => Math.hypot(k.x - d.x, k.y - d.y) < 1.5)) keep.push(d);
    return keep;
  }

  function nearest(list, x, y) {
    let best = null, bd = Infinity;
    for (const d of list) { const r = Math.hypot(d.x - x, d.y - y); if (r < bd) { bd = r; best = d; } }
    return best ? { d: best, r: bd } : { d: null, r: Infinity };
  }

  function findMovers(imgs, times, nx, ny, o = {}) {
    const opt = { thr: 6, dMin: 0.6, dMax: 8, fwhm: 2.0, sig: 5, staticTol: 0.4, ...o };
    const n = imgs.length;
    if (n < 2) return { movers: [], detections: [] };
    const det = imgs.map((im) => detect(im, nx, ny, opt));
    const first = det[0], last = det[n - 1], dt = times[n - 1] - times[0];
    const cands = [];
    for (const a of first) for (const b of last) {
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (d < opt.dMin || d > opt.dMax) continue;
      // centroid error per position, displacement significance
      const err = (s) => Math.max(0.05, opt.fwhm / (2.355 * s.snr));
      const sigma = Math.hypot(err(a), err(b)), signif = d / sigma;
      if (signif < opt.sig) continue;
      // static source at either end? (the start point still occupied at the end, or the end point already occupied at the start)
      if (nearest(last, a.x, a.y).r < opt.staticTol || nearest(first, b.x, b.y).r < opt.staticTol) continue;
      // blended with a much brighter neighbour? (its wings bias centroids) → demand twice the significance
      const blendedAt = (list, p) => list.some((q) => q !== p && q.snr > 2 * p.snr && Math.hypot(q.x - p.x, q.y - p.y) < 4.5);
      const blended = blendedAt(first, a) || blendedAt(last, b);
      if (blended && signif < 2 * opt.sig) continue;
      // confirmation in intermediate visits along the straight track
      let hits = 0, mids = 0, res = 0;
      for (let k = 1; k < n - 1; k++) {
        mids++;
        const f = (times[k] - times[0]) / dt, px = a.x + f * dx, py = a.y + f * dy;
        const m = nearest(det[k], px, py), tol = Math.max(0.6, 3 * sigma);
        if (m.r < tol) { hits++; res += m.r * m.r; }
      }
      if (mids && hits < Math.ceil(mids / 2)) continue;
      const snr = Math.min(a.snr, b.snr);
      cands.push({ a, b, dx, dy, d, dt, signif, hits, mids, rms: hits ? Math.sqrt(res / hits) : null, snr, sat: a.sat || b.sat, blended,
        score: signif * (mids ? (1 + hits) / (1 + mids) : 0.6) });
    }
    // one track per start and per end point: best score first
    cands.sort((u, v) => v.score - u.score);
    const usedA = new Set(), usedB = new Set(), movers = [];
    for (const c of cands) { if (usedA.has(c.a) || usedB.has(c.b)) continue; usedA.add(c.a); usedB.add(c.b); movers.push(c); }
    return { movers, detections: det };
  }

  root.MoverFinder = { detect, findMovers };
  if (typeof module !== "undefined") module.exports = root.MoverFinder;
})(typeof window !== "undefined" ? window : globalThis);

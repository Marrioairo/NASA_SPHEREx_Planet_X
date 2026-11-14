/* SPHEREx Time-Domain Viewer — front end (no build step, plain JS). */
"use strict";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const DET_COLORS = { 1: "#7aa7ff", 2: "#5cc8ff", 3: "#4fd18b", 4: "#ffcc4d", 5: "#ff8a3d", 6: "#ff5d6c" };
const DET_RANGE = { 1: "0.75–1.09", 2: "1.10–1.62", 3: "1.63–2.41", 4: "2.42–3.82", 5: "3.83–4.41", 6: "4.42–5.00" };
const HARD_FLAGS = new Set(["TRANSIENT", "OVERFLOW", "SUR_ERROR", "NONFUNC", "MISSING_DATA", "HOT", "COLD",
  "NONLINEAR", "OUTLIER", "STREAK", "BLOOM", "SNOWBALL", "PERSIST", "GHOST", "HALO"]);
const SURVEY_EPOCH = 2025.6; // used to move high-proper-motion targets to where SPHEREx sees them

// Test targets from the challenge. Positions are J2000 (epoch 2000) with proper motions in mas/yr.
const PRESETS = {
  planet_x: { label: "Planet X (PX-001)", ra: 210.125, dec: -15.4, pmra: -14200, pmdec: -1500, fov: 5 },
  wise0855: { label: "WISE 0855-0714", ra: 133.795129, dec: -7.245147, pmra: -8118, pmdec: 680, fov: 6 },
  barnard: { label: "Barnard's Star", ra: 269.452075, dec: 4.693391, pmra: -801.551, pmdec: 10362.394, fov: 5 },
  epsindib: { label: "eps Indi B", ra: 331.043833, dec: -56.782694, pmra: 3961.4, pmdec: -2538.3, fov: 5 },
  rwaur: { label: "RW Aurigae", ra: 76.956417, dec: 30.401408, pmra: 0, pmdec: 0, fov: 4 },
  rdra: { label: "R Draconis", ra: 248.167417, dec: 66.755, pmra: 0, pmdec: 0, fov: 4 },
};

const S = {
  result: null, epochs: [], frames: [], idx: 0, playing: false, timer: null,
  dets: new Set([1, 2, 3, 4, 5, 6]), cats: {}, autoplay: true, stretch: null, aladin: null, job: null,
};

// ------------------------------------------------------------------ utilities
const mjdToYear = (m) => 2000 + (m - 51544.5) / 365.25;
const fmtDeg = (v, d = 5) => (+v).toFixed(d);
function sexa(ra, dec) {
  const h = ((ra % 360) + 360) % 360 / 15, hh = Math.floor(h), mm = Math.floor((h - hh) * 60), ss = ((h - hh) * 60 - mm) * 60;
  const sg = dec < 0 ? "−" : "+", a = Math.abs(dec), dd = Math.floor(a), dm = Math.floor((a - dd) * 60), ds = ((a - dd) * 60 - dm) * 60;
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(hh)}h${p(mm)}m${ss.toFixed(2).padStart(5, "0")}s ${sg}${p(dd)}°${p(dm)}′${ds.toFixed(1).padStart(4, "0")}″`;
}
function b64ToF32(b) { const s = atob(b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new Float32Array(u.buffer); }
function b64ToU8(b) { const s = atob(b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
function percentile(sorted, p) { if (!sorted.length) return 0; const i = Math.min(sorted.length - 1, Math.max(0, Math.round((p / 100) * (sorted.length - 1)))); return sorted[i]; }
function median(a) { const v = a.filter(Number.isFinite).sort((x, y) => x - y); return v.length ? v[v.length >> 1] : NaN; }
function propagate(ra, dec, pmra, pmdec, fromYr, toYr) {
  if (!pmra && !pmdec) return [ra, dec];
  const dt = toYr - fromYr;
  return [ra + (pmra * dt) / 3.6e6 / Math.cos((dec * Math.PI) / 180), dec + (pmdec * dt) / 3.6e6];
}

// TAN projection matching the server's output grid
const D2R = Math.PI / 180;
function world2pix(g, ra, dec) {
  const a0 = g.ra * D2R, d0 = g.dec * D2R, a = ra * D2R, d = dec * D2R;
  const cosc = Math.sin(d0) * Math.sin(d) + Math.cos(d0) * Math.cos(d) * Math.cos(a - a0);
  const xi = (Math.cos(d) * Math.sin(a - a0)) / cosc / D2R;
  const eta = (Math.cos(d0) * Math.sin(d) - Math.sin(d0) * Math.cos(d) * Math.cos(a - a0)) / cosc / D2R;
  const s = g.pixscale_arcsec / 3600;
  return [g.crpix[0] - 1 + xi / -s, g.crpix[1] - 1 + eta / s];
}
function pix2world(g, x, y) {
  const s = g.pixscale_arcsec / 3600;
  const xi = (x - (g.crpix[0] - 1)) * -s * D2R, eta = (y - (g.crpix[1] - 1)) * s * D2R;
  const a0 = g.ra * D2R, d0 = g.dec * D2R, rho = Math.hypot(xi, eta);
  if (rho === 0) return [g.ra, g.dec];
  const c = Math.atan(rho);
  const dec = Math.asin(Math.cos(c) * Math.sin(d0) + (eta * Math.sin(c) * Math.cos(d0)) / rho);
  const ra = a0 + Math.atan2(xi * Math.sin(c), rho * Math.cos(d0) * Math.cos(c) - eta * Math.sin(d0) * Math.sin(c));
  return [((ra / D2R) % 360 + 360) % 360, dec / D2R];
}

// ------------------------------------------------------------------ colour maps
function makeLUT(name) {
  const stops = {
    gray: [[0, 0, 0], [255, 255, 255]],
    inv: [[255, 255, 255], [0, 0, 0]],
    inferno: [[0, 0, 4], [40, 11, 84], [101, 21, 110], [159, 42, 99], [212, 72, 66], [245, 125, 21], [250, 193, 39], [252, 255, 164]],
    viridis: [[68, 1, 84], [72, 40, 120], [62, 74, 137], [49, 104, 142], [38, 130, 142], [31, 158, 137], [53, 183, 121], [109, 205, 89], [180, 222, 44], [253, 231, 37]],
  }[name] || [[0, 0, 0], [255, 255, 255]];
  const lut = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = (i / 255) * (stops.length - 1), k = Math.min(stops.length - 2, Math.floor(t)), f = t - k;
    for (let c = 0; c < 3; c++) lut[i * 3 + c] = stops[k][c] * (1 - f) + stops[k + 1][c] * f;
  }
  return lut;
}
function stretchFn(kind) {
  return {
    linear: (t) => t,
    sqrt: (t) => Math.sqrt(t),
    log: (t) => Math.log10(1 + 999 * t) / 3,
    asinh: (t) => Math.asinh(10 * t) / Math.asinh(10),
  }[kind];
}

// ------------------------------------------------------------------ loading data
async function api(path) {
  const r = await fetch(path);
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(j.error || r.statusText);
  return j;
}
function setProgress(show, frac, text) {
  $("#progress").hidden = !show;
  $("#progress .bar i").style.width = `${Math.round((frac || 0) * 100)}%`;
  $("#progress-text").textContent = text || "";
}

async function load() {
  const ra = parseFloat($("#ra").value), dec = parseFloat($("#dec").value);
  if (!Number.isFinite(ra) || !Number.isFinite(dec)) return;
  stop();
  updateURL();

  // Instant pre-computed official benchmark loader
  for (const [k, p] of Object.entries(PRESETS)) {
    if (Math.abs(p.ra - ra) < 0.2 && Math.abs(p.dec - dec) < 0.2) {
      setProgress(true, 0.4, `Cargando benchmark para ${p.label}…`);
      try {
        const bm = await api(`/api/benchmark/${k}`);
        if (bm && bm.frames && bm.frames.length) {
          setProgress(false);
          ingest(bm);
          return;
        }
      } catch (err) {
        // Fallback a /api/job
      }
    }
  }

  const p = new URLSearchParams({ ra: ra.toFixed(6), dec: dec.toFixed(6), fov: $("#fov").value, group: $("#group").value,
    bin_days: $("#bindays").value, det: "1,2,3,4,5,6" });
  setProgress(true, 0, "Submitting…");
  try {
    const job = await api(`/api/job?${p}`);
    S.job = job.id;
    let st;
    for (;;) {
      st = await api(`/api/job/${job.id}?result=0`);
      if (S.job !== job.id) return; // superseded
      const frac = st.total ? st.done / st.total : 0.02;
      setProgress(true, frac, `${st.message} ${st.total ? `${st.done}/${st.total}` : ""}${st.failed ? ` · ${st.failed} failed` : ""}`);
      if (st.status === "done" || st.status === "error") break;
      await new Promise((r) => setTimeout(r, 1000));
    }
    if (st.status === "error") throw new Error(st.message);
    const full = await api(`/api/job/${job.id}`);
    setProgress(false);
    ingest(full.result);
    if (!full.result.frames.length) {
      $("#empty").hidden = false;
      $("#empty").innerHTML = `<h2>No SPHEREx coverage yet</h2><p>${full.message || "No images overlap this position in the configured data releases."} New data arrive weekly — try again later, or another target.</p>`;
    }
  } catch (e) {
    setProgress(true, 0, `⚠ ${e.message}`);
  }
}

function ingest(res) {
  S.result = res;
  S.cats = {};
  const byEp = new Map();
  for (const f of res.frames) {
    if (!byEp.has(f.epoch)) byEp.set(f.epoch, { epoch: f.epoch, dets: {}, t: [], n: 0 });
    const e = byEp.get(f.epoch);
    e.dets[f.detector] = { arr: b64ToF32(f.data), bad: b64ToU8(f.badfrac), sigma: f.sigma, median: f.median, n: f.n_exp, wl: [f.wl_min, f.wl_max], t: f.t_mjd };
    e.t.push(f.t_mjd); e.n += f.n_exp;
  }
  S.epochs = [...byEp.values()].map((e) => ({ ...e, t_mjd: e.t.reduce((a, b) => a + b, 0) / e.t.length })).sort((a, b) => a.t_mjd - b.t_mjd);
  $("#empty").hidden = S.epochs.length > 0;
  S.idx = 0;
  buildDetChips();
  recompute();
  drawSpectrum(); drawLightcurve(); fillTable(); updateShare(); refreshCatalogs(); updateAladin();
  $("#data-info").textContent = `Collections queried: ${res.collections.join(", ")} · ${res.exposures.length} exposures · ${S.epochs.length} frames · grid ${res.grid.nx}×${res.grid.ny} px at ${res.grid.pixscale_arcsec}″/px` + (res.failed && res.failed.length ? ` · ${res.failed.length} cutouts failed` : "");
  if (S.autoplay && S.frames.length > 1) play();
}

function buildDetChips() {
  const have = new Set(S.result.frames.map((f) => f.detector));
  $("#dets").innerHTML = [1, 2, 3, 4, 5, 6].map((d) => `<label class="det ${have.has(d) ? "" : "off"}" title="Array ${d}: ${DET_RANGE[d]} µm">
    <input type="checkbox" data-det="${d}" ${S.dets.has(d) ? "checked" : ""} ${have.has(d) ? "" : "disabled"}><i style="background:${DET_COLORS[d]}"></i>D${d} <small>${DET_RANGE[d]}µm</small></label>`).join("");
  $$("#dets input").forEach((el) => el.addEventListener("change", () => {
    el.checked ? S.dets.add(+el.dataset.det) : S.dets.delete(+el.dataset.det);
    recompute(); updateURL();
  }));
}

// ------------------------------------------------------------------ frame maths
function combine(ep, dets) {
  // noise-normalised mean of the selected arrays: each detector coadd → (img − median)/σ
  const g = S.result.grid, n = g.nx * g.ny, out = new Float32Array(n).fill(NaN), cnt = new Float32Array(n);
  const sum = new Float32Array(n);
  let any = false;
  for (const d of dets) {
    const D = ep.dets[d];
    if (!D) continue;
    any = true;
    for (let i = 0; i < n; i++) { const v = D.arr[i]; if (Number.isFinite(v)) { sum[i] += (v - D.median) / D.sigma; cnt[i]++; } }
  }
  if (!any) return null;
  for (let i = 0; i < n; i++) if (cnt[i]) out[i] = sum[i] / Math.sqrt(cnt[i]); // S/N-preserving stack
  return out;
}
function badMask(ep, dets) {
  const g = S.result.grid, n = g.nx * g.ny, m = new Uint8Array(n);
  for (const d of dets) { const D = ep.dets[d]; if (D) for (let i = 0; i < n; i++) m[i] = Math.max(m[i], D.bad[i]); }
  return m;
}

function recompute() {
  if (!S.result) return;
  const rgb = $("#colormode").value === "rgb";
  const groups = rgb ? [[5, 6], [3, 4], [1, 2]].map((gr) => gr.filter((d) => S.dets.has(d))) : [[...S.dets]];
  // raw frames: list of {chan:[Float32Array|null], ep}
  let frames = S.epochs.map((ep) => ({ ep, chan: groups.map((gr) => (gr.length ? combine(ep, gr) : null)), bad: badMask(ep, [...S.dets]) }))
    .filter((f) => f.chan.some(Boolean));
  const mode = $("#mathmode").value, n = S.result.grid.nx * S.result.grid.ny;
  const nch = groups.length;
  if (mode.startsWith("diff") && frames.length > 1) {
    let ref = null;
    if (mode === "diff-median") {
      ref = [];
      for (let c = 0; c < nch; c++) {
        const r = new Float32Array(n).fill(NaN), tmp = [];
        for (let i = 0; i < n; i++) {
          tmp.length = 0;
          for (const f of frames) { const a = f.chan[c]; if (a && Number.isFinite(a[i])) tmp.push(a[i]); }
          if (tmp.length) { tmp.sort((x, y) => x - y); r[i] = tmp[tmp.length >> 1]; }
        }
        ref.push(r);
      }
    }
    frames = frames.map((f, k) => {
      const R = mode === "diff-median" ? ref : mode === "diff-first" ? frames[0].chan : frames[Math.max(0, k - 1)].chan;
      return { ...f, chan: f.chan.map((a, c) => (a && R[c] ? a.map((v, i) => v - R[c][i]) : null)), diff: true };
    });
    if (mode === "diff-prev") frames = frames.slice(1);
  } else if (mode === "sum") {
    const N = Math.max(2, +$("#sumn").value || 2);
    const out = [];
    for (let k = 0; k + N <= frames.length; k++) {
      const win = frames.slice(k, k + N);
      out.push({ ep: win[Math.floor(N / 2)].ep, win, bad: win[0].bad,
        chan: [...Array(nch)].map((_, c) => {
          const s = new Float32Array(n).fill(NaN), cn = new Float32Array(n);
          for (const f of win) { const a = f.chan[c]; if (!a) continue; for (let i = 0; i < n; i++) if (Number.isFinite(a[i])) { s[i] = (cn[i] ? s[i] : 0) + a[i]; cn[i]++; } }
          for (let i = 0; i < n; i++) if (cn[i]) s[i] /= Math.sqrt(cn[i]);
          return s;
        }) });
    }
    frames = out.length ? out : frames;
  }
  S.frames = frames;
  // global stretch over all frames so the blink is fair
  const plo = +$("#plo").value, phi = +$("#phi").value;
  S.stretch = [...Array(nch)].map((_, c) => {
    const vals = [];
    for (const f of frames) { const a = f.chan[c]; if (!a) continue; const step = Math.max(1, Math.floor((a.length * frames.length) / 200000)); for (let i = 0; i < a.length; i += step) if (Number.isFinite(a[i])) vals.push(a[i]); }
    vals.sort((x, y) => x - y);
    if (frames[0] && frames[0].diff) { const absv = vals.map(Math.abs).sort((x, y) => x - y); const h = percentile(absv, phi) || 1; return [-h, h]; }
    let lo = percentile(vals, plo), hi = percentile(vals, phi);
    if (hi <= lo) hi = lo + 1;
    return [lo, hi];
  });
  $("#slider").max = Math.max(0, frames.length - 1);
  S.idx = Math.min(S.idx, Math.max(0, frames.length - 1));
  render();
}

// ------------------------------------------------------------------ rendering
const off = document.createElement("canvas");
function render() {
  const cv = $("#view"), ctx = cv.getContext("2d");
  const rect = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  const size = Math.round(Math.max(200, rect.width) * dpr);
  if (cv.width !== size) { cv.width = size; cv.height = size; }
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, cv.width, cv.height);
  if (!S.result || !S.frames.length) { $("#hud-frame").textContent = S.result ? "No frames for the selected arrays" : "No data loaded"; return; }
  const g = S.result.grid, nx = g.nx, ny = g.ny, f = S.frames[S.idx];
  off.width = nx; off.height = ny;
  const octx = off.getContext("2d"), img = octx.createImageData(nx, ny);
  const fn = stretchFn($("#stretch").value), lut = makeLUT($("#cmap").value), rgb = f.chan.length === 3;
  const diverging = f.diff && !rgb;
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      const i = y * nx + x, o = ((ny - 1 - y) * nx + x) * 4; // flip: north up
      if (rgb) {
        for (let c = 0; c < 3; c++) {
          const a = f.chan[c], [lo, hi] = S.stretch[c];
          let v = a ? a[i] : NaN;
          let t = Number.isFinite(v) ? (v - lo) / (hi - lo) : 0;
          t = Math.min(1, Math.max(0, t));
          img.data[o + c] = 255 * (f.diff ? t : fn(t));
        }
        img.data[o + 3] = 255;
      } else {
        const v = f.chan[0][i], [lo, hi] = S.stretch[0];
        if (!Number.isFinite(v)) { img.data[o] = 30; img.data[o + 1] = 8; img.data[o + 2] = 16; img.data[o + 3] = 255; continue; }
        let t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
        if (diverging) { const s = 2 * t - 1; t = 0.5 + 0.5 * Math.sign(s) * fn(Math.abs(s)); } else t = fn(t);
        const k = Math.round(t * 255) * 3;
        img.data[o] = lut[k]; img.data[o + 1] = lut[k + 1]; img.data[o + 2] = lut[k + 2]; img.data[o + 3] = 255;
      }
    }
  }
  if ($("#ov-flags").checked) {
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const b = f.bad[y * nx + x]; if (!b) continue;
      const o = ((ny - 1 - y) * nx + x) * 4, a = 0.25 + 0.6 * (b / 255);
      img.data[o] = img.data[o] * (1 - a) + 255 * a; img.data[o + 1] *= 1 - a; img.data[o + 2] *= 1 - a;
    }
  }
  octx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(off, 0, 0, cv.width, cv.height);
  drawOverlays(ctx, f, cv.width / nx);

  // Render secondary stage: Deep Infrared RGB Coadd (WISEView style)
  const cvRgb = $("#view-rgb");
  if (cvRgb && S.result && S.epochs.length) {
    const ctxRgb = cvRgb.getContext("2d");
    const rectR = cvRgb.getBoundingClientRect();
    const sizeW = Math.round(Math.max(200, rectR.width) * dpr);
    const sizeH = Math.round(Math.max(100, rectR.height) * dpr);
    if (cvRgb.width !== sizeW || cvRgb.height !== sizeH) { cvRgb.width = sizeW; cvRgb.height = sizeH; }
    ctxRgb.fillStyle = "#000"; ctxRgb.fillRect(0, 0, cvRgb.width, cvRgb.height);
    const offRgb = document.createElement("canvas");
    offRgb.width = nx; offRgb.height = ny;
    const octxRgb = offRgb.getContext("2d");
    const imgRgb = octxRgb.createImageData(nx, ny);
    const rgbGroups = [[5, 6], [3, 4], [1, 2]]; // R, G, B

    for (let c = 0; c < 3; c++) {
      const gr = rgbGroups[c];
      const chanVals = new Float32Array(nx * ny);
      let count = 0;
      for (const ep of S.epochs) {
        const comb = combine(ep, gr);
        if (comb) {
          for (let i = 0; i < nx * ny; i++) { if (Number.isFinite(comb[i])) chanVals[i] += comb[i]; }
          count++;
        }
      }
      if (count > 0) { for (let i = 0; i < nx * ny; i++) chanVals[i] /= count; }
      const sorted = [];
      for (let i = 0; i < chanVals.length; i += 2) { if (Number.isFinite(chanVals[i])) sorted.push(chanVals[i]); }
      sorted.sort((a, b) => a - b);
      const lo = percentile(sorted, 1) || 0, hi = percentile(sorted, 99.5) || 1;
      const fnAsinh = stretchFn("asinh");
      for (let y = 0; y < ny; y++) {
        for (let x = 0; x < nx; x++) {
          const i = y * nx + x, o = ((ny - 1 - y) * nx + x) * 4;
          const v = chanVals[i];
          let t = Number.isFinite(v) ? (v - lo) / (hi - lo || 1) : 0;
          t = Math.min(1, Math.max(0, t));
          imgRgb.data[o + c] = 255 * fnAsinh(t);
        }
      }
    }
    for (let i = 3; i < imgRgb.data.length; i += 4) imgRgb.data[i] = 255;
    octxRgb.putImageData(imgRgb, 0, 0);
    ctxRgb.imageSmoothingEnabled = false;
    ctxRgb.drawImage(offRgb, 0, 0, cvRgb.width, cvRgb.height);
    drawOverlays(ctxRgb, f, cvRgb.width / nx);
  }

  // HUD
  const ep = f.ep, dets = Object.keys(ep.dets).filter((d) => S.dets.has(+d));
  const wl = dets.map((d) => ep.dets[d].wl).flat().filter(Number.isFinite);
  $("#hud-frame").textContent = `${S.idx + 1}/${S.frames.length}  ${new Date((ep.t_mjd - 40587) * 864e5).toISOString().slice(0, 10)}  (${mjdToYear(ep.t_mjd).toFixed(2)})\n` +
    `${ep.n} exp · arrays ${dets.join(",")} · λ ${wl.length ? Math.min(...wl).toFixed(2) + "–" + Math.max(...wl).toFixed(2) : "?"} µm` + (f.win ? `\nsum of ${f.win.length} frames` : "");
  $("#hud-mode").textContent = `${$("#mathmode").selectedOptions[0].text}\n${$("#colormode").value === "rgb" ? "RGB = D5+6 / D3+4 / D1+2" : "units: noise σ"}`;
  $("#slider").value = S.idx;
}

function drawOverlays(ctx, f, sc) {
  const g = S.result.grid, nx = g.nx, ny = g.ny;
  const toC = (ra, dec) => { const [x, y] = world2pix(g, ra, dec); return [(x + 0.5) * sc, (ny - 1 - y + 0.5) * sc]; };
  const yr = mjdToYear(f.ep.t_mjd), lw = Math.max(1, sc / 6);
  ctx.lineWidth = lw;
  if ($("#ov-cross").checked) {
    const [cx, cy] = toC(g.ra, g.dec), r = 2.5 * sc;
    ctx.strokeStyle = "#5cc8ffcc"; ctx.beginPath();
    ctx.moveTo(cx - 2.2 * r, cy); ctx.lineTo(cx - r, cy); ctx.moveTo(cx + r, cy); ctx.lineTo(cx + 2.2 * r, cy);
    ctx.moveTo(cx, cy - 2.2 * r); ctx.lineTo(cx, cy - r); ctx.moveTo(cx, cy + r); ctx.lineTo(cx, cy + 2.2 * r); ctx.stroke();
  }
  const drawCat = (name, color, shape, usePM) => {
    const c = S.cats[name]; if (!c || !c.rows) return;
    for (const s of c.rows) {
      if (s.ra == null) continue;
      const pm = usePM ? Math.hypot(s.pmra || 0, s.pmdec || 0) : 0;
      const [ra, dec] = usePM ? propagate(s.ra, s.dec, s.pmra || 0, s.pmdec || 0, c.epoch, yr) : [s.ra, s.dec];
      const [x, y] = toC(ra, dec);
      if (x < -10 || y < -10 || x > nx * sc + 10 || y > ny * sc + 10) continue;
      const r = Math.max(4, sc * (s.mag != null ? Math.max(0.8, 2.6 - (s.mag - 8) * 0.18) : 1.4));
      ctx.strokeStyle = pm > 150 ? "#ff8a3d" : color; ctx.lineWidth = pm > 150 ? lw * 2 : lw;
      ctx.beginPath();
      if (shape === "sq") ctx.rect(x - r, y - r, 2 * r, 2 * r); else if (shape === "dia") { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); } else ctx.arc(x, y, r, 0, 2 * Math.PI);
      ctx.stroke();
      if (pm > 150) { // show motion vector over 5 years
        const [ra2, dec2] = propagate(ra, dec, s.pmra, s.pmdec, 0, 5); const [x2, y2] = toC(ra2, dec2);
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke();
        ctx.fillStyle = "#ff8a3d"; ctx.font = `${Math.max(11, sc * 1.6)}px Inter`; ctx.fillText(`${(pm / 1000).toFixed(2)}″/yr`, x + r + 3, y - r);
      }
    }
  };
  if ($("#ov-allwise").checked) drawCat("allwise", "#ffcc4dcc", "sq", false);
  if ($("#ov-catwise").checked) drawCat("catwise", "#b48cffcc", "dia", false);
  if ($("#ov-gaia").checked) drawCat("gaia", "#4fd18bcc", "circle", true);
  if ($("#ov-scale").checked) {
    const arcmin = g.nx * g.pixscale_arcsec / 60 > 6 ? 2 : 1, len = (arcmin * 60) / g.pixscale_arcsec * sc;
    const x0 = 12 * (window.devicePixelRatio || 1), y0 = ny * sc - 40 * (window.devicePixelRatio || 1);
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 2 * (window.devicePixelRatio || 1);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + len, y0); ctx.stroke();
    ctx.fillStyle = "#fff"; ctx.font = `${12 * (window.devicePixelRatio || 1)}px Inter`; ctx.fillText(`${arcmin}′`, x0 + len + 6, y0 + 4);
  }
}

// ------------------------------------------------------------------ playback
function play() { if (S.frames.length < 2) return; S.playing = true; $("#play").textContent = "⏸"; tick(); }
function stop() { S.playing = false; $("#play").textContent = "▶"; clearTimeout(S.timer); }
function tick() { if (!S.playing) return; step(1); S.timer = setTimeout(tick, 1000 / +$("#speed").value); }
function step(d) { if (!S.frames.length) return; S.idx = (S.idx + d + S.frames.length) % S.frames.length; render(); }

// ------------------------------------------------------------------ catalogs
async function refreshCatalogs() {
  if (!S.result) return;
  const g = S.result.grid, radius = (g.nx * g.pixscale_arcsec / 3600) * 0.75;
  for (const [name, box] of [["gaia", "#ov-gaia"], ["allwise", "#ov-allwise"], ["catwise", "#ov-catwise"]]) {
    if (!$(box).checked || S.cats[name]) continue;
    S.cats[name] = { loading: true };
    api(`/api/catalog/${name}?ra=${g.ra}&dec=${g.dec}&radius=${radius.toFixed(4)}`)
      .then((c) => { S.cats[name] = c; render(); })
      .catch((e) => { S.cats[name] = null; setProgress(true, 0, `⚠ ${name} catalogue: ${e.message}`); });
  }
}

// ------------------------------------------------------------------ spectrum & light curve
const PLOT_LAYOUT = {
  paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)", font: { color: "#e6e9f2", family: "Inter", size: 12 },
  margin: { l: 60, r: 14, t: 10, b: 46 }, legend: { orientation: "h", y: -0.2 },
  xaxis: { gridcolor: "#232c45", zerolinecolor: "#232c45" }, yaxis: { gridcolor: "#232c45", zerolinecolor: "#232c45" },
};
function toMicroJy(v) { const ps = S.result.grid.pixscale_arcsec; return v * Math.pow(ps / 206264.806, 2) * 1e12; } // MJy/sr·pix → µJy
function measurements() {
  return S.result.exposures.filter((e) => Number.isFinite(e.flux) && Number.isFinite(e.wavelength_um))
    .map((e) => ({ ...e, fj: toMicroJy(e.flux), ej: toMicroJy(e.flux_err) }));
}
function binnedSpectrum(ms) {
  const s = [...ms].sort((a, b) => a.wavelength_um - b.wavelength_um), out = [];
  let i = 0;
  while (i < s.length) {
    const l0 = s[i].wavelength_um, grp = [];
    while (i < s.length && Math.log(s[i].wavelength_um / l0) < 1 / 40) grp.push(s[i++]);
    out.push({ wl: grp.reduce((a, b) => a + b.wavelength_um, 0) / grp.length, f: median(grp.map((g) => g.fj)), n: grp.length });
  }
  return out;
}
function interp(bins, wl) {
  if (!bins.length) return NaN;
  if (wl <= bins[0].wl) return bins[0].f;
  for (let k = 1; k < bins.length; k++) if (wl <= bins[k].wl) { const a = bins[k - 1], b = bins[k], t = (wl - a.wl) / (b.wl - a.wl); return a.f * (1 - t) + b.f * t; }
  return bins[bins.length - 1].f;
}
function drawSpectrum() {
  if (!S.result) return;
  const ms = measurements(), by = $("#sp-color").value, traces = [];
  const keys = [...new Set(ms.map((m) => (by === "epoch" ? m.epoch : m.detector)))].sort((a, b) => a - b);
  const epochDate = (k) => { const m = ms.find((x) => x.epoch === k); return m ? m.t_iso.slice(0, 10) : k; };
  keys.forEach((k, j) => {
    const sel = ms.filter((m) => (by === "epoch" ? m.epoch : m.detector) === k);
    traces.push({ x: sel.map((m) => m.wavelength_um), y: sel.map((m) => m.fj), error_y: { type: "data", array: sel.map((m) => m.ej), thickness: 1, width: 0, color: "#ffffff44" },
      mode: "markers", type: "scatter", name: by === "epoch" ? `visit ${epochDate(k)}` : `D${k}`,
      marker: { size: 6, color: by === "epoch" ? `hsl(${(j * 360) / Math.max(1, keys.length)},80%,62%)` : DET_COLORS[k] },
      text: sel.map((m) => `${m.t_iso}<br>D${m.detector} · ${m.center_flags.join(" ")}`), hovertemplate: "%{x:.3f} µm<br>%{y:.1f} µJy<br>%{text}<extra></extra>" });
  });
  if ($("#sp-bin").checked && ms.length > 5) {
    const b = binnedSpectrum(ms);
    traces.push({ x: b.map((p) => p.wl), y: b.map((p) => p.f), mode: "lines", name: "median (R≈40)", line: { color: "#fff", width: 2 } });
  }
  Plotly.react("spec-plot", traces, { ...PLOT_LAYOUT, xaxis: { ...PLOT_LAYOUT.xaxis, title: "Wavelength (µm)" },
    yaxis: { ...PLOT_LAYOUT.yaxis, title: "Flux density (µJy)", type: $("#sp-log").checked ? "log" : "linear" } }, { responsive: true, displaylogo: false });
}
function drawLightcurve() {
  if (!S.result) return;
  const ms = measurements(), norm = $("#lc-norm").checked, bins = binnedSpectrum(ms), traces = [];
  for (const d of [1, 2, 3, 4, 5, 6]) {
    const sel = ms.filter((m) => m.detector === d); if (!sel.length) continue;
    const y = sel.map((m) => (norm ? m.fj / interp(bins, m.wavelength_um) : m.fj));
    traces.push({ x: sel.map((m) => m.t_iso), y, mode: "markers", type: "scatter", name: `D${d} ${DET_RANGE[d]} µm`, marker: { size: 6, color: DET_COLORS[d] },
      text: sel.map((m) => `${m.wavelength_um.toFixed(3)} µm`), hovertemplate: "%{x}<br>%{y:.3f}<br>%{text}<extra></extra>" });
  }
  Plotly.react("lc-plot", traces, { ...PLOT_LAYOUT, xaxis: { ...PLOT_LAYOUT.xaxis, title: "Date (UTC)", type: "date" },
    yaxis: { ...PLOT_LAYOUT.yaxis, title: norm ? "Flux ÷ median spectrum" : "Flux density (µJy)" } }, { responsive: true, displaylogo: false });
}
function fillTable() {
  if (!S.result) return;
  const only = $("#ex-flagged").checked;
  const rows = S.result.exposures.filter((e) => !only || e.center_flags.length);
  const nflag = S.result.exposures.filter((e) => e.center_flags.some((f) => HARD_FLAGS.has(f))).length;
  $("#ex-summary").textContent = `${S.result.exposures.length} exposures · ${nflag} with problem flags at the target`;
  $("#ex-table tbody").innerHTML = rows.map((e) => `<tr><td>${e.t_iso.replace("T", " ")}</td><td><span style="color:${DET_COLORS[e.detector]}">D${e.detector}</span></td>
    <td>${Number.isFinite(e.wavelength_um) ? e.wavelength_um.toFixed(3) : "–"}</td><td>${Number.isFinite(e.flux) ? toMicroJy(e.flux).toFixed(1) : "–"}</td>
    <td>${e.center_flags.map((f) => `<span class="flag ${HARD_FLAGS.has(f) ? "" : "soft"}">${f}</span>`).join("") || "–"}</td>
    <td><a href="${e.url}" target="_blank" rel="noopener" title="${e.obs_id} (${e.collection})">cutout</a></td></tr>`).join("");
}

// ------------------------------------------------------------------ sky context (Aladin Lite)
function initAladin() {
  if (S.aladin || typeof A === "undefined") return;
  A.init.then(() => {
    S.aladin = A.aladin("#aladin", { survey: $("#hips").value, fov: 0.1, target: `${$("#ra").value} ${$("#dec").value}`, cooFrame: "ICRS", showReticle: true, showCooGridControl: true });
    updateAladin();
  });
}
function updateAladin() {
  if (!S.aladin || !S.result) return;
  const g = S.result.grid, fovDeg = (g.nx * g.pixscale_arcsec) / 3600;
  S.aladin.gotoRADec(g.ra, g.dec); S.aladin.setFoV(fovDeg * 1.6);
  S.aladin.removeLayers && S.aladin.removeLayers();
  try {
    S.aladin.addCatalog(A.catalogFromVizieR("I/355/gaiadr3", `${g.ra} ${g.dec}`, fovDeg * 0.75, { onClick: "showTable", color: "#4fd18b", name: "Gaia DR3" }));
    const ov = A.graphicOverlay({ color: "#5cc8ff", lineWidth: 2 }); S.aladin.addOverlay(ov);
    const h = fovDeg / 2, c = Math.cos(g.dec * D2R);
    ov.add(A.polygon([[g.ra - h / c, g.dec - h], [g.ra + h / c, g.dec - h], [g.ra + h / c, g.dec + h], [g.ra - h / c, g.dec + h]]));
  } catch (e) { console.warn(e); }
}

// ------------------------------------------------------------------ URL state, sharing
function stateParams() {
  const p = new URLSearchParams();
  p.set("ra", (+$("#ra").value).toFixed(6)); p.set("dec", (+$("#dec").value).toFixed(6)); p.set("fov", $("#fov").value);
  p.set("group", $("#group").value); if ($("#group").value === "bin") p.set("bin_days", $("#bindays").value);
  p.set("det", [...S.dets].sort().join(",")); p.set("mode", $("#mathmode").value); p.set("color", $("#colormode").value);
  p.set("stretch", $("#stretch").value); p.set("cmap", $("#cmap").value); p.set("fps", $("#speed").value);
  return p;
}
function updateURL() { if (!$("#ra").value) return; history.replaceState(null, "", `${location.pathname}?${stateParams()}`); updateShare(); }
function updateShare() {
  const url = `${location.origin}${location.pathname}?${stateParams()}`;
  $("#share-url").value = url;
  $("#share-embed").value = `<iframe src="${url}&embed=1" width="640" height="760" style="border:0" title="SPHEREx Time-Domain Viewer"></iframe>`;
}
async function copy(text, btn) { try { await navigator.clipboard.writeText(text); const t = btn.textContent; btn.textContent = "Copied ✓"; setTimeout(() => (btn.textContent = t), 1500); } catch { /* ignore */ } }

async function resolveQuery(q, preset) {
  let r;
  if (preset) r = { ...preset, epoch: 2000 };
  else { setProgress(true, 0.02, `Resolving "${q}"…`); r = await api(`/api/resolve?q=${encodeURIComponent(q)}`); setProgress(false); }
  let [ra, dec] = [r.ra, r.dec];
  if ($("#usepm").checked && r.epoch && (r.pmra || r.pmdec)) [ra, dec] = propagate(ra, dec, r.pmra, r.pmdec, r.epoch, SURVEY_EPOCH);
  $("#ra").value = ra.toFixed(6); $("#dec").value = dec.toFixed(6);
  if (preset && preset.fov) $("#fov").value = preset.fov;
}

// ------------------------------------------------------------------ wiring
function wire() {
  $("#search").addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = $("#q").value.trim();
    try { if (q && document.activeElement !== $("#ra") && document.activeElement !== $("#dec")) await resolveQuery(q); load(); }
    catch (err) { setProgress(true, 0, `⚠ ${err.message}`); }
  });
  $("#q").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("#search").requestSubmit(); } });
  $$(".presets button").forEach((b) => b.addEventListener("click", async () => {
    const p = PRESETS[b.dataset.preset]; $("#q").value = p.label; await resolveQuery(null, p); load();
  }));
  for (const id of ["#ra", "#dec"]) $(id).addEventListener("input", () => { $("#q").value = ""; });
  $("#group").addEventListener("change", () => { $("#bindays-wrap").hidden = $("#group").value !== "bin"; });
  $("#play").addEventListener("click", () => (S.playing ? stop() : play()));
  $("#prev").addEventListener("click", () => { stop(); step(-1); });
  $("#next").addEventListener("click", () => { stop(); step(1); });
  $("#slider").addEventListener("input", (e) => { stop(); S.idx = +e.target.value; render(); });
  $("#speed").addEventListener("input", () => { $("#speed-out").textContent = `${$("#speed").value} fps`; updateURL(); });
  for (const id of ["#mathmode", "#colormode", "#plo", "#phi", "#sumn"]) $(id).addEventListener("input", () => { $("#sumn-wrap").hidden = $("#mathmode").value !== "sum"; recompute(); updateURL(); });
  for (const id of ["#stretch", "#cmap", "#ov-cross", "#ov-flags", "#ov-scale"]) $(id).addEventListener("input", () => { render(); updateURL(); });
  for (const id of ["#ov-gaia", "#ov-allwise", "#ov-catwise"]) $(id).addEventListener("change", () => { refreshCatalogs(); render(); });
  for (const id of ["#sp-bin", "#sp-log", "#sp-color"]) $(id).addEventListener("input", drawSpectrum);
  $("#lc-norm").addEventListener("input", drawLightcurve);
  $("#ex-flagged").addEventListener("input", fillTable);
  $("#hips").addEventListener("change", () => S.aladin && S.aladin.setImageSurvey($("#hips").value));
  $$(".tab").forEach((t) => t.addEventListener("click", () => {
    $$(".tab").forEach((x) => x.classList.toggle("active", x === t));
    $$(".panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${t.dataset.tab}`));
    if (t.dataset.tab === "sky") initAladin();
    window.dispatchEvent(new Event("resize"));
  }));
  $("#copy-url").addEventListener("click", (e) => copy($("#share-url").value, e.target));
  $("#copy-embed").addEventListener("click", (e) => copy($("#share-embed").value, e.target));
  $("#save-png").addEventListener("click", () => $("#view").toBlob((b) => { const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `spherex_${$("#ra").value}_${$("#dec").value}_${S.idx + 1}.png`; a.click(); }));
  // cursor read-out and double-click to recentre
  const cv = $("#view");
  const cursorPix = (e) => { const r = cv.getBoundingClientRect(), g = S.result.grid; return [((e.clientX - r.left) / r.width) * g.nx - 0.5, g.ny - 1 - (((e.clientY - r.top) / r.height) * g.ny - 0.5)]; };
  cv.addEventListener("mousemove", (e) => {
    if (!S.result || !S.frames.length) return;
    const [x, y] = cursorPix(e), [ra, dec] = pix2world(S.result.grid, x, y), g = S.result.grid;
    const i = Math.round(y) * g.nx + Math.round(x), v = S.frames[S.idx].chan[0] ? S.frames[S.idx].chan[0][i] : NaN;
    $("#hud-cursor").textContent = `${sexa(ra, dec)}\n${fmtDeg(ra)} ${fmtDeg(dec)}  ${Number.isFinite(v) ? v.toFixed(2) + " σ" : ""}`;
  });
  cv.addEventListener("dblclick", (e) => {
    if (!S.result) return;
    const [ra, dec] = pix2world(S.result.grid, ...cursorPix(e));
    $("#ra").value = ra.toFixed(6); $("#dec").value = dec.toFixed(6); $("#q").value = ""; load();
  });
  window.addEventListener("keydown", (e) => {
    if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)) return;
    if (e.code === "Space") { e.preventDefault(); S.playing ? stop() : play(); }
    if (e.key === "ArrowRight") { stop(); step(1); }
    if (e.key === "ArrowLeft") { stop(); step(-1); }
  });
  window.addEventListener("resize", () => render());
}

async function fromURL() {
  const q = new URLSearchParams(location.search);
  if (q.get("embed") === "1") document.body.classList.add("embed");
  S.autoplay = q.get("play") !== "0";
  const set = (k, sel) => { if (q.has(k)) $(sel).value = q.get(k); };
  set("fov", "#fov"); set("group", "#group"); set("bin_days", "#bindays"); set("mode", "#mathmode"); set("color", "#colormode");
  set("stretch", "#stretch"); set("cmap", "#cmap"); set("fps", "#speed");
  $("#speed-out").textContent = `${$("#speed").value} fps`;
  $("#bindays-wrap").hidden = $("#group").value !== "bin"; $("#sumn-wrap").hidden = $("#mathmode").value !== "sum";
  if (q.has("det")) S.dets = new Set(q.get("det").split(",").map(Number).filter((d) => d >= 1 && d <= 6));
  for (const c of (q.get("overlay") || "").split(",")) if ($(`#ov-${c}`)) $(`#ov-${c}`).checked = true;
  if (q.has("ra") && q.has("dec")) { $("#ra").value = q.get("ra"); $("#dec").value = q.get("dec"); load(); }
  else if (q.has("q")) { $("#q").value = q.get("q"); try { await resolveQuery(q.get("q")); load(); } catch (e) { setProgress(true, 0, `⚠ ${e.message}`); } }
  else if (q.has("target") && PRESETS[q.get("target")]) { await resolveQuery(null, PRESETS[q.get("target")]); load(); }
  else {
    // Carga inicial automática de WISE 0855 para visualización inmediata en cuanto abre la web
    await resolveQuery(null, PRESETS.wise0855);
    load();
  }
}

wire();
fromURL();

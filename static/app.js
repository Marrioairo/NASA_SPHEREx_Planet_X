/* SPHEREx Time-Domain Viewer — front end (no build step, plain JS). */
"use strict";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const DET_COLORS = { 1: "#7aa7ff", 2: "#5cc8ff", 3: "#4fd18b", 4: "#ffcc4d", 5: "#ff8a3d", 6: "#ff5d6c" };
const DET_RANGE = { 1: "0.75–1.09", 2: "1.10–1.62", 3: "1.63–2.41", 4: "2.42–3.82", 5: "3.83–4.41", 6: "4.42–5.00" };
const HARD_FLAGS = new Set(["TRANSIENT", "OVERFLOW", "SUR_ERROR", "NONFUNC", "MISSING_DATA", "HOT", "COLD",
  "NONLINEAR", "OUTLIER", "STREAK", "BLOOM", "SNOWBALL", "PERSIST", "GHOST", "HALO"]);
let SURVEY_EPOCH = 2025.6; // used to move high-proper-motion targets to where SPHEREx sees them

// Test targets from the challenge. Positions are J2000 (epoch 2000) with proper motions in mas/yr.
let PRESETS = {
  barnard: { label: "Barnard's Star", ra: 269.452075, dec: 4.693391, pmra: -801.551, pmdec: 10362.394, fov: 5 },
  epsindib: { label: "eps Indi B", ra: 331.043833, dec: -56.782694, pmra: 3961.4, pmdec: -2538.3, fov: 5 },
  wise0855: { label: "WISE 0855-0714", ra: 133.795129, dec: -7.245147, pmra: -8118, pmdec: 680, fov: 6 },
  rwaur: { label: "RW Aurigae", ra: 76.956417, dec: 30.401408, pmra: 0, pmdec: 0, fov: 4 },
  rdra: { label: "R Draconis", ra: 248.167417, dec: 66.755, pmra: 0, pmdec: 0, fov: 4 },
};

const S = {
  result: null, epochs: [], frames: [], idx: 0, playing: false, timer: null,
  dets: new Set([1, 2, 3, 4, 5, 6]), cats: {}, autoplay: true, epochOff: new Set(), views: null, bench: {}, cands: [],
  measure: { on: false, pts: [], result: null }, stretch: null, aladin: null, job: null,
};

// ------------------------------------------------------------------ server location
// The page normally talks to the server that served it. To use another server (e.g. the team's Azure VM)
// open the page with ?api=http://<host>:8001 once (remembered), or ?api= (empty) to go back to local.
const API_BASE = (() => {
  const q = new URLSearchParams(location.search);
  let v = "";
  try {
    if (q.has("api")) { v = q.get("api").trim(); if (v) localStorage.setItem("SPHEREx_API_BASE", v); else localStorage.removeItem("SPHEREx_API_BASE"); }
    else v = localStorage.getItem("SPHEREx_API_BASE") || "";
  } catch { v = q.get("api") || ""; }
  return v.replace(/\/+$/, "");
})();
function apiURL(path) { return (path.startsWith("/api/") || path.startsWith("/hips/")) ? API_BASE + path : path; }
function writeHeaders() {
  const h = { "Content-Type": "application/json" };
  try { const t = localStorage.getItem("SPHEREx_TOKEN"); if (t) h["X-Spherex-Token"] = t; } catch { /* no storage */ }
  return h;
}

// ------------------------------------------------------------------ utilities
const mjdToYear = (m) => 2000 + (m - 51544.5) / 365.25;
const mjdToDate = (m) => new Date((m - 40587) * 864e5).toISOString().slice(0, 10);
const dateToMjd = (d) => Date.parse(`${d}T00:00:00Z`) / 864e5 + 40587;
// date filter: [from, to) in MJD, "to" includes the whole selected day
function dateWindow() {
  const f = $("#date-from").value, t = $("#date-to").value;
  return [f ? dateToMjd(f) : -Infinity, t ? dateToMjd(t) + 1 : Infinity];
}
function inDates(mjd) { const [a, b] = dateWindow(); return mjd >= a && mjd < b; }
function epochVisible(ep) { return !S.epochOff.has(ep.epoch) && inDates(ep.t_mjd); }
function exposureVisible(e) { return !S.epochOff.has(e.epoch) && inDates(e.t_mjd); }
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

// ------------------------------------------------------------------ log (errors never shown on the main page)
const LOG = { entries: [], unread: 0, worst: "info" };
function log(level, msg) {
  msg = String(msg).split("\n")[0].slice(0, 300);
  if (/HiPS|starting url/.test(msg)) { level = "warn"; msg = `Sky map layer could not load — try another survey. (${msg.replace(/^Page error: /, "")})`; }
  const last = LOG.entries[LOG.entries.length - 1];
  if (last && last.msg === msg) { last.count = (last.count || 1) + 1; last.t = new Date().toLocaleTimeString(); renderLog(); return; }
  const t = new Date().toLocaleTimeString();
  LOG.entries.push({ t, level, msg });
  if (LOG.entries.length > 500) LOG.entries.shift();
  const open = $("#tab-log").classList.contains("active");
  if (level !== "info" && !open) {
    LOG.unread++;
    if (level === "error" || LOG.worst !== "error") LOG.worst = level;
  }
  renderLog();
}
function renderLog() {
  const b = $("#log-badge");
  b.hidden = !LOG.unread; b.textContent = LOG.unread; b.className = `badge ${LOG.worst}`;
  const list = $("#log-list");
  if (!list) return;
  list.innerHTML = LOG.entries.slice().reverse().map((e) =>
    `<li class="${e.level}"><time>${e.t}</time><b>${e.level.toUpperCase()}</b><span></span></li>`).join("") || "<li class='info'><span>No messages yet.</span></li>";
  // set text safely (messages can contain server text)
  [...list.querySelectorAll("li span")].forEach((el, i) => { const e = LOG.entries[LOG.entries.length - 1 - i]; if (e) el.textContent = e.msg + (e.count > 1 ? `  (×${e.count})` : ""); });
}
function failView(title, msg) {
  $("#empty").hidden = false;
  $("#empty").innerHTML = `<h2>${title}</h2><p>${msg}</p>`;
}

// ------------------------------------------------------------------ loading data
async function api(path) {
  const r = await fetch(apiURL(path));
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
  if (!Number.isFinite(ra) || !Number.isFinite(dec)) { validInputs(); return; }
  stop();
  setProgress(true, 0.01, "Submitting…");
  const p = new URLSearchParams({ ra: ra.toFixed(6), dec: dec.toFixed(6), fov: $("#fov").value, group: $("#group").value,
    bin_days: $("#bindays").value, per_visit: $("#detail").value,
    det: $("#dl-dets").checked ? ([...S.dets].sort().join(",") || "1,2,3,4,5,6") : "1,2,3,4,5,6" });
  if ($("#date-dl").checked) {
    const [a, b] = dateWindow();
    if (Number.isFinite(a)) p.set("tmin", a.toFixed(4));
    if (Number.isFinite(b)) p.set("tmax", b.toFixed(4));
  }
  updateURL();
  setProgress(true, 0, "Submitting…");
  try {
    log("info", `Requesting SPHEREx data for RA ${ra.toFixed(5)}, Dec ${dec.toFixed(5)}, FOV ${$("#fov").value}′, detail ${$("#detail").selectedOptions[0].text}`);
    const job = await api(`/api/job?${p}`);
    S.job = job.id;
    let st, pv = 0;
    for (;;) {
      st = await api(`/api/job/${job.id}?result=partial&have=${pv}`);
      if (S.job !== job.id) return; // superseded
      if (st.partial && st.partial_version > pv) { pv = st.partial_version; ingest(st.partial, true); } // show frames while downloading
      const frac = st.total ? st.done / st.total : 0.02, sts = st.stats || {};
      const mb = sts.bytes ? ` · ${(sts.bytes / 1e6).toFixed(1)} MB` : "", hits = sts.cache_hits ? ` · ${sts.cache_hits} cached` : "";
      setProgress(true, frac, `${st.message} ${st.total ? `${st.done}/${st.total}` : ""}${mb}${hits}${st.failed ? ` · ${st.failed} failed` : ""}`);
      if (st.status === "done" || st.status === "error") break;
      await new Promise((r) => setTimeout(r, 800));
    }
    if (st.status === "error") throw new Error(st.message);
    const full = await api(`/api/job/${job.id}`);
    setProgress(false);
    log("info", `Done: ${full.message}`);
    const w = full.result.warnings || [];
    w.slice(0, 25).forEach((m) => log("warn", m));
    if (w.length > 25) log("warn", `…and ${w.length - 25} more warnings`);
    ingest(full.result);
    if (!full.result.frames.length) {
      $("#empty").hidden = false;
      log("warn", full.message);
      failView("No SPHEREx coverage yet", "No images overlap this position in the configured data releases. New data arrive weekly — try again later, or another target.");
    }
  } catch (e) {
    setProgress(false);
    log("error", `Loading RA ${ra}, Dec ${dec} failed: ${e.message}`);
    if (!S.result) failView("Couldn't load data", "Something went wrong while fetching SPHEREx images. Details are in the <b>Log</b> tab.");
  }
}

function ingest(res, partial = false) {
  const posKey = `${res.grid.ra},${res.grid.dec},${res.grid.nx}`, newPos = posKey !== S.posKey;
  S.posKey = posKey;
  S.result = res;
  if (newPos) S.cats = {};
  const byEp = new Map();
  for (const f of res.frames) {
    if (!byEp.has(f.epoch)) byEp.set(f.epoch, { epoch: f.epoch, dets: {}, t: [], n: 0, tmin: Infinity, tmax: -Infinity });
    const e = byEp.get(f.epoch);
    e.tmin = Math.min(e.tmin, f.t_min ?? f.t_mjd); e.tmax = Math.max(e.tmax, f.t_max ?? f.t_mjd);
    e.dets[f.detector] = { arr: b64ToF32(f.data), bad: b64ToU8(f.badfrac), sigma: f.sigma, median: f.median, n: f.n_exp, wl: [f.wl_min, f.wl_max], t: f.t_mjd };
    e.t.push(f.t_mjd); e.n += f.n_exp;
  }
  S.epochs = [...byEp.values()].map((e) => ({ ...e, t_mjd: e.t.reduce((a, b) => a + b, 0) / e.t.length })).sort((a, b) => a.t_mjd - b.t_mjd);
  $("#empty").hidden = S.epochs.length > 0;
  if (newPos) { S.idx = 0; S.measure.pts = []; S.measure.result = null; $("#save-cand").disabled = true; if (!S.measure.on) $("#hud-measure").hidden = true; }
  buildDetChips();
  if (newPos) { S.epochOff = new Set(S.skipFromURL || []); S.skipFromURL = null; }
  buildEpochChips();
  recompute();
  drawSpectrum(); drawLightcurve(); fillTable(); updateShare();
  if (newPos) { refreshCatalogs(); updateAladin(); }
  S.partial = partial;
  $("#data-info").textContent = `Collections queried: ${res.collections.join(", ")} · ${res.exposures.length} exposures · ${S.epochs.length} frames · grid ${res.grid.nx}×${res.grid.ny} px at ${res.grid.pixscale_arcsec}″/px` + (res.failed && res.failed.length ? ` · ${res.failed.length} cutouts failed` : "");
  if (!partial && S.autoplay && S.frames.length > 1 && !S.playing) play();
}

function buildEpochChips() {
  const box = $("#epochs"), eps = S.epochs;
  if (eps.length) {
    $("#date-from").min = $("#date-to").min = mjdToDate(eps[0].t_mjd - 1);
    $("#date-from").max = $("#date-to").max = mjdToDate(eps[eps.length - 1].t_mjd + 1);
  }
  if (eps.length > 40) { box.innerHTML = ""; updateDateNote(); return; } // too many to list (e.g. "every exposure")
  box.innerHTML = eps.map((ep) => `<span class="epoch ${S.epochOff.has(ep.epoch) ? "off" : ""}" data-epoch="${ep.epoch}" role="button" tabindex="0"
    title="Click to include / exclude this visit · ${ep.n} exposures">${mjdToDate(ep.t_mjd)}</span>`).join("");
  box.querySelectorAll(".epoch").forEach((el) => el.addEventListener("click", () => {
    const k = +el.dataset.epoch; S.epochOff.has(k) ? S.epochOff.delete(k) : S.epochOff.add(k);
    el.classList.toggle("off"); dateChanged();
  }));
  updateDateNote();
}
function updateDateNote() {
  if (!S.result) return;
  const shown = S.epochs.filter(epochVisible).length, nexp = S.result.exposures.filter(exposureVisible).length;
  const first = S.epochs[0], last = S.epochs[S.epochs.length - 1];
  $("#date-note").textContent = S.epochs.length
    ? `Showing ${shown} of ${S.epochs.length} frames · ${nexp} of ${S.result.exposures.length} exposures · data span ${mjdToDate(first.t_mjd)} → ${mjdToDate(last.t_mjd)}`
    : "";
}
function dateChanged() {
  if (!S.result) { updateURL(); return; }
  S.idx = 0;
  recompute(); drawSpectrum(); drawLightcurve(); fillTable(); updateDateNote(); updateURL();
  if (!S.frames.length) log("warn", "Date filter leaves no frames — widen From/To or re-enable visits.");
}
function setRange(kind) {
  const eps = S.epochs;
  S.epochOff.clear();
  if (!eps.length || kind === "all") { $("#date-from").value = ""; $("#date-to").value = ""; }
  else if (kind === "first") { $("#date-from").value = mjdToDate(eps[0].tmin); $("#date-to").value = mjdToDate(eps[0].tmax); }
  else if (kind === "last") { const e = eps[eps.length - 1]; $("#date-from").value = mjdToDate(e.tmin); $("#date-to").value = mjdToDate(e.tmax); }
  else if (kind === "year") { const end = eps[eps.length - 1].tmax; $("#date-from").value = mjdToDate(end - 365); $("#date-to").value = mjdToDate(end); }
  buildEpochChips(); dateChanged();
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

function buildView(epochs, groups) {
  const n = S.result.grid.nx * S.result.grid.ny, nch = groups.length;
  let frames = epochs.map((ep) => ({ ep, chan: groups.map((gr) => (gr.length ? combine(ep, gr) : null)), bad: badMask(ep, [...S.dets]) }));
  const mode = $("#mathmode").value;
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
          const s2 = new Float32Array(n).fill(NaN), cn = new Float32Array(n);
          for (const f of win) { const a = f.chan[c]; if (!a) continue; for (let i = 0; i < n; i++) if (Number.isFinite(a[i])) { s2[i] = (cn[i] ? s2[i] : 0) + a[i]; cn[i]++; } }
          for (let i = 0; i < n; i++) if (cn[i]) s2[i] /= Math.sqrt(cn[i]);
          return s2;
        }) });
    }
    frames = out.length ? out : frames;
  }
  // global stretch over all frames so the blink is fair
  const plo = +$("#plo").value, phi = +$("#phi").value;
  const stretch = [...Array(nch)].map((_, c) => {
    const vals = [];
    for (const f of frames) { const a = f.chan[c]; if (!a) continue; const step = Math.max(1, Math.floor((a.length * frames.length) / 200000)); for (let i = 0; i < a.length; i += step) if (Number.isFinite(a[i])) vals.push(a[i]); }
    vals.sort((x, y) => x - y);
    if (frames[0] && frames[0].diff) { const absv = vals.map(Math.abs).sort((x, y) => x - y); const h = percentile(absv, phi) || 1; return [-h, h]; }
    let lo = percentile(vals, plo), hi = percentile(vals, phi);
    if (hi <= lo) hi = lo + 1;
    return [lo, hi];
  });
  return { frames, stretch };
}

function recompute() {
  if (!S.result) return;
  const layout = $("#colormode").value;
  const monoG = [[...S.dets]], rgbG = [[5, 6], [3, 4], [1, 2]].map((gr) => gr.filter((d) => S.dets.has(d)));
  const epochs = S.epochs.filter(epochVisible).filter((ep) => [...S.dets].some((d) => ep.dets[d]));
  S.views = [];
  if (layout !== "rgb") S.views.push({ canvas: "#view", kind: "mono", ...buildView(epochs, monoG) });
  if (layout !== "mono") S.views.push({ canvas: layout === "rgb" ? "#view" : "#view-rgb", kind: "rgb", ...buildView(epochs, rgbG) });
  S.frames = S.views[0].frames; S.stretch = S.views[0].stretch;
  $("#stage-rgb").hidden = layout !== "dual";
  $("#stages").classList.toggle("single", layout !== "dual");
  $("#slider").max = Math.max(0, S.frames.length - 1);
  S.idx = Math.min(S.idx, Math.max(0, S.frames.length - 1));
  render();
}

// ------------------------------------------------------------------ rendering
const off = document.createElement("canvas");
function sizeCanvas(cv) {
  const rect = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  const size = Math.round(Math.max(200, rect.width) * dpr);
  if (cv.width !== size) { cv.width = size; cv.height = size; }
  return cv.getContext("2d");
}
function render() {
  const main = $("#view"), mctx = sizeCanvas(main);
  if (!S.result || !S.views || !S.frames.length) {
    mctx.fillStyle = "#000"; mctx.fillRect(0, 0, main.width, main.height);
    $("#hud-frame").textContent = S.result ? "No frames for the selected arrays / dates" : "No data loaded";
    return;
  }
  for (const v of S.views) renderView(v);
  const f = S.frames[S.idx], ep = f.ep, dets = Object.keys(ep.dets).filter((d) => S.dets.has(+d));
  const wl = dets.map((d) => ep.dets[d].wl).flat().filter(Number.isFinite);
  const date = `${mjdToDate(ep.t_mjd)}  (${mjdToYear(ep.t_mjd).toFixed(2)})`;
  $("#hud-frame").textContent = `${S.idx + 1}/${S.frames.length}  ${date}\n` +
    `${ep.n} exp · arrays ${dets.join(",")} · λ ${wl.length ? Math.min(...wl).toFixed(2) + "–" + Math.max(...wl).toFixed(2) : "?"} µm` + (f.win ? `\nsum of ${f.win.length} frames` : "") + (S.partial ? "\n⏳ still downloading — frames will sharpen" : "");
  const layout = $("#colormode").value;
  const modeTxt = `${$("#mathmode").selectedOptions[0].text}${layout === "rgb" ? " · RGB = D5+6 / D3+4 / D1+2" : " · units: noise σ"}`;
  if (layout === "dual") { $("#hud-mode").textContent = ""; $("#hud-frame").textContent += `\n${modeTxt}`; } // small stages: one HUD
  else $("#hud-mode").textContent = modeTxt.replace(" · ", "\n");
  $("#hud-rgb").textContent = `${S.idx + 1}/${S.frames.length}  ${date}\nfalse colour (infrared)`;
  $("#slider").value = S.idx;
}

function renderView(v) {
  const cv = $(v.canvas), ctx = sizeCanvas(cv);
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, cv.width, cv.height);
  const f = v.frames[S.idx]; if (!f) return;
  const g = S.result.grid, nx = g.nx, ny = g.ny;
  off.width = nx; off.height = ny;
  const octx = off.getContext("2d"), img = octx.createImageData(nx, ny);
  const fn = stretchFn($("#stretch").value), lut = makeLUT($("#cmap").value), rgb = v.kind === "rgb";
  const diverging = f.diff && !rgb;
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      const i = y * nx + x, o = ((ny - 1 - y) * nx + x) * 4; // flip: north up
      if (rgb) {
        for (let c = 0; c < 3; c++) {
          const a = f.chan[c], [lo, hi] = v.stretch[c];
          const val = a ? a[i] : NaN;
          let t = Number.isFinite(val) ? (val - lo) / (hi - lo) : 0;
          t = Math.min(1, Math.max(0, t));
          img.data[o + c] = 255 * (f.diff ? t : fn(t));
        }
        img.data[o + 3] = 255;
      } else {
        const val = f.chan[0] ? f.chan[0][i] : NaN, [lo, hi] = v.stretch[0];
        if (!Number.isFinite(val)) { img.data[o] = 30; img.data[o + 1] = 8; img.data[o + 2] = 16; img.data[o + 3] = 255; continue; }
        let t = Math.min(1, Math.max(0, (val - lo) / (hi - lo)));
        if (diverging) { const s2 = 2 * t - 1; t = 0.5 + 0.5 * Math.sign(s2) * fn(Math.abs(s2)); } else t = fn(t);
        const k = Math.round(t * 255) * 3;
        img.data[o] = lut[k]; img.data[o + 1] = lut[k + 1]; img.data[o + 2] = lut[k + 2]; img.data[o + 3] = 255;
      }
    }
  }
  if ($("#ov-flags").checked) {
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const bv = f.bad[y * nx + x]; if (!bv) continue;
      const o = ((ny - 1 - y) * nx + x) * 4, a = 0.25 + 0.6 * (bv / 255);
      img.data[o] = img.data[o] * (1 - a) + 255 * a; img.data[o + 1] *= 1 - a; img.data[o + 2] *= 1 - a;
    }
  }
  octx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(off, 0, 0, cv.width, cv.height);
  drawOverlays(ctx, f, cv.width / nx, v.kind);
}

function drawOverlays(ctx, f, sc, kind = "mono") {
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
  const maxN = Math.max(0, +$("#ov-max").value || 0);
  const drawCat = (name, color, shape, usePM) => {
    const c = S.cats[name]; if (!c || !c.rows) return;
    // keep it readable in crowded fields: only the N brightest sources in view, plus every fast mover
    const inView = [];
    for (const s0 of c.rows) {
      if (s0.ra == null) continue;
      const pm = usePM ? Math.hypot(s0.pmra || 0, s0.pmdec || 0) : 0;
      const [ra, dec] = usePM ? propagate(s0.ra, s0.dec, s0.pmra || 0, s0.pmdec || 0, c.epoch, yr) : [s0.ra, s0.dec];
      const [x, y] = toC(ra, dec);
      if (x < 0 || y < 0 || x > nx * sc || y > ny * sc) continue;
      inView.push({ s: s0, pm, ra, dec, x, y });
    }
    inView.sort((a, b) => (a.s.mag ?? 99) - (b.s.mag ?? 99));
    const shown = inView.filter((o, k) => k < maxN || o.pm > 150);
    for (const { s: s0, pm, ra, dec, x, y } of shown) {
      const r = Math.max(3, Math.min(1.6 * sc, sc * (s0.mag != null ? Math.max(0.7, 1.8 - (s0.mag - 8) * 0.12) : 1)));
      ctx.strokeStyle = pm > 150 ? "#ff8a3d" : color; ctx.lineWidth = pm > 150 ? lw * 2 : lw;
      ctx.beginPath();
      if (shape === "sq") ctx.rect(x - r, y - r, 2 * r, 2 * r); else if (shape === "dia") { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); } else ctx.arc(x, y, r, 0, 2 * Math.PI);
      ctx.stroke();
      if (pm > 150) { // show motion vector over 5 years
        const [ra2, dec2] = propagate(ra, dec, s0.pmra, s0.pmdec, 0, 5); const [x2, y2] = toC(ra2, dec2);
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke();
        ctx.fillStyle = "#ff8a3d"; ctx.font = `${Math.max(11, sc * 1.4)}px Inter`; ctx.fillText(`${(pm / 1000).toFixed(2)}″/yr`, x + r + 3, y - r);
      }
    }
    S.catShown = S.catShown || {}; S.catShown[name] = `${shown.length}/${inView.length}`;
  };
  if (!(kind === "rgb" && !$("#ov-onrgb").checked)) {
  if ($("#ov-allwise").checked) drawCat("allwise", "#ffcc4dcc", "sq", false);
  if ($("#ov-catwise").checked) drawCat("catwise", "#b48cffcc", "dia", false);
  if ($("#ov-gaia").checked) drawCat("gaia", "#4fd18bcc", "circle", true);
  }
  if ($("#ov-scale").checked) {
    const arcmin = g.nx * g.pixscale_arcsec / 60 > 6 ? 2 : 1, len = (arcmin * 60) / g.pixscale_arcsec * sc;
    const x0 = 12 * (window.devicePixelRatio || 1), y0 = ny * sc - 40 * (window.devicePixelRatio || 1);
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 2 * (window.devicePixelRatio || 1);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + len, y0); ctx.stroke();
    ctx.fillStyle = "#fff"; ctx.font = `${12 * (window.devicePixelRatio || 1)}px Inter`; ctx.fillText(`${arcmin}′`, x0 + len + 6, y0 + 4);
  }
  // 📏 measurement points
  const pts = S.measure.pts;
  if (pts.length) {
    ctx.strokeStyle = "#ff8a3d"; ctx.fillStyle = "#ff8a3d"; ctx.lineWidth = Math.max(1.5, sc / 4);
    const cs = pts.map((p) => toC(p.ra, p.dec));
    cs.forEach(([x, y], k) => {
      const r = 2.2 * sc; ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.stroke();
      ctx.font = `${Math.max(11, sc * 1.6)}px Inter`; ctx.fillText(String(k + 1), x + r + 2, y - r);
    });
    if (cs.length === 2) { ctx.setLineDash([sc, sc / 2]); ctx.beginPath(); ctx.moveTo(...cs[0]); ctx.lineTo(...cs[1]); ctx.stroke(); ctx.setLineDash([]); }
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
      .then((c) => {
        S.cats[name] = c; render();
        (c.tried || []).forEach((m) => log("warn", `${name}: mirror skipped — ${m}`));
        log("info", `${name}: ${c.rows.length} sources from ${c.source}`);
      })
      .catch((e) => { S.cats[name] = null; log("error", `${name} catalogue unavailable: ${e.message}`); });
  }
}

// ------------------------------------------------------------------ spectrum & light curve
// high-contrast palette, readable on projectors
const PLOT_LAYOUT = {
  paper_bgcolor: "#0b0f19", plot_bgcolor: "#0b0f19", font: { color: "#f1f5f9", family: "Inter", size: 14 },
  margin: { l: 66, r: 16, t: 12, b: 52 }, legend: { orientation: "h", y: -0.22, font: { size: 13 } },
  xaxis: { gridcolor: "#334155", zerolinecolor: "#475569", linecolor: "#94a3b8", tickfont: { size: 13 } },
  yaxis: { gridcolor: "#334155", zerolinecolor: "#475569", linecolor: "#94a3b8", tickfont: { size: 13 } },
  hoverlabel: { bgcolor: "#0b0f19", bordercolor: "#38bdf8", font: { color: "#f1f5f9" } },
};
function toMicroJy(v) { const ps = S.result.grid.pixscale_arcsec; return v * Math.pow(ps / 206264.806, 2) * 1e12; } // MJy/sr·pix → µJy
function measurements() {
  return S.result.exposures.filter((e) => exposureVisible(e) && Number.isFinite(e.flux) && Number.isFinite(e.wavelength_um))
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
  if (typeof Plotly === "undefined") { $("#spec-plot").innerHTML = "<div style='padding:20px;color:#94a3b8;font-size:13px'>Plotly chart offline (connect to internet for interactive spectra)</div>"; return; }
  const ms = measurements(), by = $("#sp-color").value, traces = [];
  const keys = [...new Set(ms.map((m) => (by === "epoch" ? m.epoch : m.detector)))].sort((a, b) => a - b);
  const epochDate = (k) => { const m = ms.find((x) => x.epoch === k); return m ? m.t_iso.slice(0, 10) : k; };
  keys.forEach((k, j) => {
    const sel = ms.filter((m) => (by === "epoch" ? m.epoch : m.detector) === k);
    traces.push({ x: sel.map((m) => m.wavelength_um), y: sel.map((m) => m.fj), error_y: { type: "data", array: sel.map((m) => m.ej), thickness: 1.5, width: 0, color: "#f59e0b" },
      mode: "markers", type: "scatter", name: by === "epoch" ? `visit ${epochDate(k)}` : `D${k}`,
      marker: { size: 8, line: { width: 1, color: "#0b0f19" }, color: by === "epoch" ? `hsl(${(j * 360) / Math.max(1, keys.length)},80%,62%)` : DET_COLORS[k] },
      text: sel.map((m) => `${m.t_iso}<br>D${m.detector} · ${m.center_flags.join(" ")}`), hovertemplate: "%{x:.3f} µm<br>%{y:.1f} µJy<br>%{text}<extra></extra>" });
  });
  if ($("#sp-bin").checked && ms.length > 5) {
    const b = binnedSpectrum(ms);
    traces.push({ x: b.map((p) => p.wl), y: b.map((p) => p.f), mode: "lines", name: "median (R≈40)", line: { color: "#38bdf8", width: 3 } });
  }
  Plotly.react("spec-plot", traces, { ...PLOT_LAYOUT, xaxis: { ...PLOT_LAYOUT.xaxis, title: "Wavelength (µm)" },
    yaxis: { ...PLOT_LAYOUT.yaxis, title: "Flux density (µJy)", type: $("#sp-log").checked ? "log" : "linear" } }, { responsive: true, displaylogo: false });
}
function drawLightcurve() {
  if (!S.result) return;
  if (typeof Plotly === "undefined") { $("#lc-plot").innerHTML = "<div style='padding:20px;color:#94a3b8;font-size:13px'>Plotly chart offline</div>"; return; }
  const ms = measurements(), norm = $("#lc-norm").checked, bins = binnedSpectrum(ms), traces = [];
  for (const d of [1, 2, 3, 4, 5, 6]) {
    const sel = ms.filter((m) => m.detector === d); if (!sel.length) continue;
    const y = sel.map((m) => (norm ? m.fj / interp(bins, m.wavelength_um) : m.fj));
    traces.push({ x: sel.map((m) => m.t_iso), y, mode: "markers", type: "scatter", name: `D${d} ${DET_RANGE[d]} µm`, marker: { size: 8, line: { width: 1, color: "#0b0f19" }, color: DET_COLORS[d] },
      text: sel.map((m) => `${m.wavelength_um.toFixed(3)} µm`), hovertemplate: "%{x}<br>%{y:.3f}<br>%{text}<extra></extra>" });
  }
  Plotly.react("lc-plot", traces, { ...PLOT_LAYOUT, xaxis: { ...PLOT_LAYOUT.xaxis, title: "Date (UTC)", type: "date" },
    yaxis: { ...PLOT_LAYOUT.yaxis, title: norm ? "Flux ÷ median spectrum" : "Flux density (µJy)" } }, { responsive: true, displaylogo: false });
}
function fillTable() {
  if (!S.result) return;
  const only = $("#ex-flagged").checked;
  const rows = S.result.exposures.filter((e) => exposureVisible(e) && (!only || e.center_flags.length));
  const nflag = S.result.exposures.filter((e) => e.center_flags.some((f) => HARD_FLAGS.has(f))).length;
  $("#ex-summary").textContent = `${S.result.exposures.length} exposures · ${nflag} with problem flags at the target`;
  $("#ex-table tbody").innerHTML = rows.map((e) => `<tr><td>${e.t_iso.replace("T", " ")}</td><td><span style="color:${DET_COLORS[e.detector]}">D${e.detector}</span></td>
    <td>${Number.isFinite(e.wavelength_um) ? e.wavelength_um.toFixed(3) : "–"}</td><td>${Number.isFinite(e.flux) ? toMicroJy(e.flux).toFixed(1) : "–"}</td>
    <td>${e.center_flags.map((f) => `<span class="flag ${HARD_FLAGS.has(f) ? "" : "soft"}">${f}</span>`).join("") || "–"}</td>
    <td><a href="${e.url}" target="_blank" rel="noopener" title="${e.obs_id} (${e.collection})">cutout</a></td></tr>`).join("");
}

// ------------------------------------------------------------------ sky context (Aladin Lite)
// "irsa:CDS/AllWISE/W2" → served through this app's /hips proxy; anything else is a CDS HiPS ID
function hipsURL(v) { return v.startsWith("irsa:") ? `${API_BASE || location.origin}/hips/irsa/${v.slice(5)}` : v; }
function initAladin() {
  if (S.aladin || S.aladinFailed) return;
  if (typeof A === "undefined") {
    S.aladinFailed = true;
    log("error", "Sky context: the Aladin Lite library did not load.");
    $("#aladin").innerHTML = '<p class="note" style="padding:16px">The sky map could not start (Aladin Lite did not load). See the Log tab.</p>';
    return;
  }
  const g = S.result && S.result.grid;
  A.init.then(() => {
    S.aladin = A.aladin("#aladin", {
      survey: hipsURL($("#hips").value), fov: g ? (g.nx * g.pixscale_arcsec / 3600) * 1.6 : 0.1,
      target: g ? `${g.ra} ${g.dec}` : `${$("#ra").value || 0} ${$("#dec").value || 0}`,
      cooFrame: "ICRS", showReticle: true, showCooGridControl: true, showLayersControl: true, showFullscreenControl: true,
    });
    log("info", `Sky context ready (${$("#hips").selectedOptions[0].text}).`);
    updateAladin();
  }).catch((e) => { S.aladinFailed = true; log("error", `Sky context failed to start: ${e && e.message || e}`); });
}
async function updateAladin() {
  if (!S.aladin || !S.result) return;
  const g = S.result.grid, fovDeg = (g.nx * g.pixscale_arcsec) / 3600;
  try {
    S.aladin.gotoRaDec(g.ra, g.dec); S.aladin.setFoV(fovDeg * 1.6);
    if (S.aladin.removeLayers) S.aladin.removeLayers();
    const ov = A.graphicOverlay({ color: "#5cc8ff", lineWidth: 2, name: "SPHEREx field" }); S.aladin.addOverlay(ov);
    const h = fovDeg / 2, c = Math.cos(g.dec * D2R);
    ov.add(A.polygon([[g.ra - h / c, g.dec - h], [g.ra + h / c, g.dec - h], [g.ra + h / c, g.dec + h], [g.ra - h / c, g.dec + h]]));
    // Gaia from our own server (it already falls back across mirrors), not straight from VizieR
    if (!S.cats.gaia || S.cats.gaia.loading) {
      S.cats.gaia = await api(`/api/catalog/gaia?ra=${g.ra}&dec=${g.dec}&radius=${(fovDeg * 0.75).toFixed(4)}`);
      log("info", `gaia: ${S.cats.gaia.rows.length} sources from ${S.cats.gaia.source}`);
    }
    const cat = A.catalog({ name: "Gaia DR3", color: "#4fd18b", sourceSize: 10, onClick: "showTable" });
    cat.addSources(S.cats.gaia.rows.filter((r) => r.ra != null).map((r) => A.source(r.ra, r.dec,
      { Gaia_DR3: r.id, G_mag: r.mag, pmRA_mas_yr: r.pmra, pmDE_mas_yr: r.pmdec, parallax_mas: r.plx })));
    S.aladin.addCatalog(cat);
  } catch (e) {
    log("warn", `Sky context: ${e.message || e}`);
  }
}

// ------------------------------------------------------------------ 📏 measure motion
function refinePeak(x, y) {
  // Centroid around the click. Saturated / masked core pixels (NaN inside the star) count as the brightest,
  // the search starts at the click (not at the brightest pixel), and the result may move ≤ 1.5 px.
  const g = S.result.grid, f = S.frames[S.idx], a = f.chan.find(Boolean);
  if (!a) return { x, y, snapped: false };
  const val = (i, j) => (i < 0 || j < 0 || i >= g.nx || j >= g.ny) ? undefined : a[j * g.nx + i];
  const ring = [];
  for (let j = Math.round(y) - 7; j <= Math.round(y) + 7; j++) for (let i = Math.round(x) - 7; i <= Math.round(x) + 7; i++) {
    const r = Math.hypot(i - x, j - y), v = val(i, j);
    if (r >= 4.5 && r <= 7 && Number.isFinite(v)) ring.push(f.diff ? Math.abs(v) : v);
  }
  const bg = ring.length ? median(ring) : 0;
  const noise = ring.length > 8 ? 1.4826 * median(ring.map((v) => Math.abs(v - bg))) : 0;
  let peak = 0;
  for (let j = Math.round(y) - 3; j <= Math.round(y) + 3; j++) for (let i = Math.round(x) - 3; i <= Math.round(x) + 3; i++) {
    const v = val(i, j); if (Number.isFinite(v)) peak = Math.max(peak, (f.diff ? Math.abs(v) : v) - bg);
  }
  const hasNaNCore = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([di, dj]) => { const v = val(Math.round(x) + di, Math.round(y) + dj); return v !== undefined && !Number.isFinite(v); });
  if (!hasNaNCore && !(peak > 5 * noise && peak > 0)) return { x, y, snapped: false }; // no clear source: keep the click
  let cx = x, cy = y;
  for (let it = 0; it < 3; it++) {
    let sw = 0, sx = 0, sy = 0;
    for (let j = Math.floor(cy) - 3; j <= Math.ceil(cy) + 3; j++) for (let i = Math.floor(cx) - 3; i <= Math.ceil(cx) + 3; i++) {
      if (Math.hypot(i - cx, j - cy) > 3) continue;
      const v = val(i, j); if (v === undefined) continue;
      const w = Number.isFinite(v) ? Math.max(0, (f.diff ? Math.abs(v) : v) - bg) : peak; // NaN in the core = saturated
      sw += w; sx += w * i; sy += w * j;
    }
    if (sw <= 0) break;
    cx = sx / sw; cy = sy / sw;
  }
  const shift = Math.hypot(cx - x, cy - y);
  if (!Number.isFinite(shift) || shift > 1.5) return { x, y, snapped: false, shift };
  return { x: cx, y: cy, snapped: true, shift };
}
function measureClick(x, y, exact = false) {
  const ref = exact || !$("#snap").checked ? { x, y, snapped: false } : refinePeak(x, y);
  const [ra, dec] = pix2world(S.result.grid, ref.x, ref.y), ep = S.frames[S.idx].ep;
  const how = ref.snapped ? `snapped ${ref.shift.toFixed(2)} px to the centroid` : "exactly where you clicked";
  if (S.measure.pts.length >= 2) S.measure.pts = [];
  S.measure.pts.push({ ra, dec, t: ep.t_mjd, date: mjdToDate(ep.t_mjd), frame: S.idx + 1 });
  S.measure.result = null;
  const box = $("#hud-measure"); box.hidden = false;
  if (S.measure.pts.length === 1) {
    box.textContent = `📏 Point 1: ${sexa(ra, dec)} on ${mjdToDate(ep.t_mjd)} (frame ${S.idx + 1}), ${how}.\nNow step to another frame (⏭) and click the same object. (Shift+click = no snapping)`;
  } else {
    const [p1, p2] = [...S.measure.pts].sort((u, w) => u.t - w.t);
    const dmid = ((p1.dec + p2.dec) / 2) * D2R;
    const dra = ((((p2.ra - p1.ra) + 540) % 360) - 180) * Math.cos(dmid) * 3600, ddec = (p2.dec - p1.dec) * 3600;
    const sep = Math.hypot(dra, ddec), dt = (p2.t - p1.t) / 365.25;
    if (Math.abs(dt) < 1 / 365.25) {
      box.textContent = "📏 Both clicks are on the same date — pick two different frames."; S.measure.pts = [S.measure.pts[0]]; render(); return;
    }
    const pa = ((Math.atan2(dra, ddec) / D2R) + 360) % 360, rate = sep / dt, pix = S.result.grid.pixscale_arcsec;
    S.measure.result = { ra: p2.ra, dec: p2.dec, sep_arcsec: +sep.toFixed(2), dt_yr: +dt.toFixed(3), rate_arcsec_yr: +rate.toFixed(2),
      pmra_mas_yr: Math.round(dra / dt * 1000), pmdec_mas_yr: Math.round(ddec / dt * 1000),
      pa_deg: +pa.toFixed(1), date1: p1.date, date2: p2.date };
    const warn = sep < 0.5 * pix ? `\n⚠ The shift is below ½ pixel (${(0.5 * pix).toFixed(1)}″): probably no real motion.` : "";
    box.textContent = `📏 Moved ${sep.toFixed(2)}″ (${(sep / pix).toFixed(2)} px) in ${dt.toFixed(2)} yr → ${rate.toFixed(2)}″/yr = ${Math.round(rate * 1000)} mas/yr toward PA ${pa.toFixed(0)}° (N=0°, E=90°)\n` +
      `   μα* = ${Math.round(dra / dt * 1000)} mas/yr, μδ = ${Math.round(ddec / dt * 1000)} mas/yr\n` +
      `   ${p1.date} ${sexa(p1.ra, p1.dec)}  →  ${p2.date} ${sexa(p2.ra, p2.dec)}${warn}\n   Point 2 ${how}. Compare with Gaia (overlay, orange = known fast movers) before saving.`;
    log("info", `Measured motion: ${rate.toFixed(2)}″/yr, PA ${pa.toFixed(0)}°, ${sep.toFixed(2)}″ between ${p1.date} and ${p2.date}`);
    $("#save-cand").disabled = false;
  }
  render();
}
function toggleMeasure() {
  S.measure.on = !S.measure.on;
  $("#measure").classList.toggle("on", S.measure.on);
  if (S.measure.on) { stop(); S.measure.pts = []; S.measure.result = null; $("#hud-measure").hidden = false; $("#hud-measure").textContent = "📏 Click the object in this frame. With “snap” on, the point moves to the star's centroid (at most 1.5 px); Shift+click or untick “snap” to place it exactly."; }
  else { S.measure.pts = []; $("#hud-measure").hidden = true; render(); }
}

// ------------------------------------------------------------------ ★ candidates (your own finds)
async function loadCandidates() {
  try { S.cands = await api("/api/candidates"); } catch (e) { S.cands = []; }
  renderCandidates();
}
function renderCandidates() {
  $("#cand-presets").innerHTML = S.cands.map((c) => `<button class="cand" data-cand="${c.id}" title="Your candidate (${c.status})">🪐 ${c.id}</button>`).join("");
  $$("#cand-presets button").forEach((b) => b.addEventListener("click", () => openCandidate(b.dataset.cand)));
  const list = $("#cand-list");
  if (!S.cands.length) { list.innerHTML = '<p class="note">No candidates yet. Use 📏 Measure on a moving object, then ★ Save candidate.</p>'; return; }
  list.innerHTML = S.cands.slice().reverse().map((c) => `<div class="candcard" data-id="${c.id}">
    <h4>🪐 ${c.id} <span class="st">${c.status}</span></h4>
    <div class="mono">${sexa(c.ra, c.dec)} · ${(+c.ra).toFixed(5)} ${(+c.dec).toFixed(5)}</div>
    <div>${c.rate_arcsec_yr != null ? `${c.rate_arcsec_yr}″/yr (${Math.round(c.rate_arcsec_yr * 1000)} mas/yr; μα* ${c.pmra_mas_yr ?? "?"}, μδ ${c.pmdec_mas_yr ?? "?"}) toward PA ${c.pa_deg}° · ${c.sep_arcsec}″ between ${c.date1} and ${c.date2}` : "no motion measured"} · saved ${c.created}</div>
    <textarea rows="2" placeholder="Notes (what you checked: Gaia, flags, arrays…)"></textarea>
    <div class="row"><button data-act="open">Open</button><button data-act="del">Delete</button></div></div>`).join("");
  list.querySelectorAll(".candcard").forEach((card) => {
    const c = S.cands.find((x) => x.id === card.dataset.id), ta = card.querySelector("textarea");
    ta.value = c.notes || "";
    ta.addEventListener("change", () => fetch(apiURL(`/api/candidates/${c.id}`), { method: "PATCH", headers: writeHeaders(), body: JSON.stringify({ notes: ta.value }) }).then((r) => { if (!r.ok) throw new Error(r.status === 403 ? "this server needs a write token" : r.statusText); c.notes = ta.value; log("info", `${c.id}: notes saved`); }).catch((e) => log("error", `${c.id}: notes not saved — ${e.message}`)));
    card.querySelector('[data-act="open"]').addEventListener("click", () => openCandidate(c.id));
    const del = card.querySelector('[data-act="del"]');
    del.addEventListener("click", async () => {
      if (del.dataset.armed !== "1") { del.dataset.armed = "1"; del.textContent = "Click again to delete"; setTimeout(() => { del.dataset.armed = ""; del.textContent = "Delete"; }, 3000); return; }
      const r = await fetch(apiURL(`/api/candidates/${c.id}`), { method: "DELETE", headers: writeHeaders() });
      if (!r.ok) { log("error", `${c.id} not deleted — ${r.status === 403 ? "this server needs a write token" : r.statusText}`); return; }
      log("info", `${c.id} deleted`); loadCandidates();
    });
  });
}
function exportCandidates(fmt) {
  if (!S.cands.length) { log("warn", "No candidates to export yet."); return; }
  let blob, name;
  if (fmt === "json") { blob = new Blob([JSON.stringify(S.cands, null, 1)], { type: "application/json" }); name = "spherex_candidates.json"; }
  else {
    const cols = ["id", "status", "ra", "dec", "rate_arcsec_yr", "pmra_mas_yr", "pmdec_mas_yr", "pa_deg", "sep_arcsec", "dt_yr", "date1", "date2", "fov", "detectors", "mode", "created", "notes"];
    const esc = (v) => (v == null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    blob = new Blob([[cols.join(","), ...S.cands.map((c) => cols.map((k) => esc(c[k])).join(","))].join("\n")], { type: "text/csv" });
    name = "spherex_candidates.csv";
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  log("info", `Exported ${S.cands.length} candidate(s) as ${name}`);
}
function openCandidate(id) {
  const c = S.cands.find((x) => x.id === id); if (!c) return;
  $("#q").value = ""; S.resolvedQ = ""; $("#ra").value = (+c.ra).toFixed(6); $("#dec").value = (+c.dec).toFixed(6);
  if (c.fov) $("#fov").value = c.fov;
  if ($("#usebench").checked && S.bench[id]) loadBenchmark(id); else load();
}
async function saveCandidate() {
  const m = S.measure.result, g = S.result && S.result.grid;
  if (!g) return;
  const body = { ra: m ? m.ra : g.ra, dec: m ? m.dec : g.dec, fov: +$("#fov").value, detectors: [...S.dets].sort().join(","), mode: $("#mathmode").value, ...(m || {}) };
  const r = await fetch(apiURL("/api/candidates"), { method: "POST", headers: writeHeaders(), body: JSON.stringify(body) });
  const c = await r.json().catch(() => ({}));
  if (!r.ok) { log("error", `Could not save candidate: ${c.error || (r.status === 403 ? "this server needs a write token" : r.statusText)}`); return; }
  const url = `${location.origin}${location.pathname}?ra=${c.ra}&dec=${c.dec}&fov=${body.fov}`;
  log("info", `Saved ${c.id} (unconfirmed) at ${sexa(c.ra, c.dec)} — ${url}`);
  $("#save-cand").disabled = true;
  await loadCandidates();
  $$(".tab").find((t) => t.dataset.tab === "candidates").click();
}

// ------------------------------------------------------------------ pre-computed benchmarks
async function loadTargets() {
  try {
    const t = await api("/static/targets.json");
    PRESETS = t.targets; SURVEY_EPOCH = t.survey_epoch || SURVEY_EPOCH;
  } catch (e) { log("warn", `targets.json not loaded, using built-in list (${e.message})`); }
  try { S.bench = await api("/api/benchmarks"); } catch (e) { S.bench = {}; }
  const n = Object.keys(S.bench).length;
  if (n) log("info", `${n} pre-computed target(s) available offline: ${Object.keys(S.bench).join(", ")}`);
  $$(".presets button[data-preset]").forEach((b) => { if (S.bench[b.dataset.preset]) b.title = `Pre-computed ${S.bench[b.dataset.preset].built} — loads instantly`; });
}
async function loadBenchmark(key) {
  stop(); S.job = null;
  const t0 = performance.now();
  try {
    const doc = await api(`/api/benchmark/${encodeURIComponent(key)}`);
    const p = doc.result.params;
    $("#ra").value = (+p.ra).toFixed(6); $("#dec").value = (+p.dec).toFixed(6); $("#fov").value = p.fov;
    setProgress(false);
    ingest(doc.result);
    updateURL();
    log("info", `Loaded pre-computed ${doc.label} (built ${doc.built}) in ${Math.round(performance.now() - t0)} ms, no network. Press Load for live data.`);
  } catch (e) {
    log("info", `Pre-computed copy of ${key} not available — loading live data from IRSA instead.`);
    S.bench[key] = undefined;
    load();
  }
}

// ------------------------------------------------------------------ URL state, sharing
function stateParams() {
  const p = new URLSearchParams();
  p.set("ra", (+$("#ra").value).toFixed(6)); p.set("dec", (+$("#dec").value).toFixed(6)); p.set("fov", $("#fov").value);
  p.set("group", $("#group").value); if ($("#group").value === "bin") p.set("bin_days", $("#bindays").value);
  p.set("det", [...S.dets].sort().join(",")); p.set("mode", $("#mathmode").value); p.set("color", $("#colormode").value);
  p.set("stretch", $("#stretch").value); p.set("cmap", $("#cmap").value); p.set("fps", $("#speed").value);
  if ($("#date-from").value) p.set("from", $("#date-from").value);
  if ($("#date-to").value) p.set("to", $("#date-to").value);
  if ($("#date-dl").checked) p.set("dl", "1");
  p.set("detail", $("#detail").value);
  if ($("#dl-dets").checked) p.set("dldet", "1");
  if (S.epochOff.size) p.set("skip", [...S.epochOff].join(","));
  return p;
}
function updateURL() { if (!$("#ra").value) return; history.replaceState(null, "", `${location.pathname}?${stateParams()}`); updateShare(); }
function updateShare() {
  const sp = stateParams(); if (API_BASE) sp.set("api", API_BASE);
  const url = `${location.origin}${location.pathname}?${sp}`;
  $("#share-url").value = url;
  $("#share-embed").value = `<iframe src="${url}&embed=1" width="640" height="760" style="border:0" title="SPHEREx Time-Domain Viewer"></iframe>`;
}
async function copy(text, btn) { try { await navigator.clipboard.writeText(text); const t = btn.textContent; btn.textContent = "Copied ✓"; setTimeout(() => (btn.textContent = t), 1500); } catch { /* ignore */ } }

function validInputs() {
  const ra = parseFloat($("#ra").value), dec = parseFloat($("#dec").value);
  let fov = parseFloat($("#fov").value);
  if (!Number.isFinite(ra) || !Number.isFinite(dec) || dec < -90 || dec > 90) {
    log("error", "RA/Dec missing or invalid (RA in degrees 0–360, Dec −90…+90).");
    failView("Check the coordinates", "RA must be 0–360° and Dec between −90° and +90°. Details are in the <b>Log</b> tab.");
    return false;
  }
  if (!Number.isFinite(fov)) fov = 4;
  const clamped = Math.min(30, Math.max(0.5, fov));
  if (clamped !== fov) log("warn", `FOV ${fov}′ is outside 0.5–30′; using ${clamped}′.`);
  $("#fov").value = clamped;
  return true;
}
function flashLoad() {
  const b = $("#load-btn"); b.textContent = "Loading…"; b.disabled = true;
  setTimeout(() => { b.textContent = "Load"; b.disabled = false; }, 1200);
}
async function resolveQuery(q, preset) {
  let r;
  if (preset) r = { ...preset, epoch: 2000 };
  else { setProgress(true, 0.02, `Resolving "${q}"…`); r = await api(`/api/resolve?q=${encodeURIComponent(q)}`); setProgress(false); }
  let [ra, dec] = [r.ra, r.dec];
  if ($("#usepm").checked && r.epoch && (r.pmra || r.pmdec)) [ra, dec] = propagate(ra, dec, r.pmra, r.pmdec, r.epoch, SURVEY_EPOCH);
  $("#ra").value = ra.toFixed(6); $("#dec").value = dec.toFixed(6);
  if (preset && preset.fov) $("#fov").value = preset.fov;
  S.resolvedQ = preset ? preset.label : q;
}

// ------------------------------------------------------------------ wiring
function wire() {
  $("#search").addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = $("#q").value.trim();
    const needsResolve = q && q !== S.resolvedQ; // the name was already turned into RA/Dec: don't ask Simbad again
    flashLoad();
    try {
      if (needsResolve) await resolveQuery(q);
      if (!validInputs()) return;
      load();
    } catch (err) {
      setProgress(false); log("error", err.message);
      failView("Target not found", "Check the name, or type coordinates in RA/Dec (they are used directly). Details are in the <b>Log</b> tab.");
    }
  });
  $("#q").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("#search").requestSubmit(); } });
  $$(".presets button[data-preset]").forEach((b) => b.addEventListener("click", async () => {
    const key = b.dataset.preset, p = PRESETS[key]; if (!p) return;
    $("#q").value = p.label; await resolveQuery(null, p);
    if ($("#usebench").checked) loadBenchmark(key); else load();
  }));
  $("#measure").addEventListener("click", toggleMeasure);
  $("#cand-csv").addEventListener("click", () => exportCandidates("csv"));
  $("#cand-json").addEventListener("click", () => exportCandidates("json"));
  $("#save-cand").addEventListener("click", saveCandidate);
  for (const id of ["#ra", "#dec"]) $(id).addEventListener("input", () => { $("#q").value = ""; S.resolvedQ = ""; });
  $("#fov").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("#search").requestSubmit(); } });
  for (const id of ["#date-from", "#date-to"]) $(id).addEventListener("change", dateChanged);
  $("#date-dl").addEventListener("change", updateURL);
  $$(".datebtns button").forEach((b) => b.addEventListener("click", () => setRange(b.dataset.range)));
  $("#group").addEventListener("change", () => { $("#bindays-wrap").hidden = $("#group").value !== "bin"; });
  $("#play").addEventListener("click", () => (S.playing ? stop() : play()));
  $("#prev").addEventListener("click", () => { stop(); step(-1); });
  $("#next").addEventListener("click", () => { stop(); step(1); });
  $("#slider").addEventListener("input", (e) => { stop(); S.idx = +e.target.value; render(); });
  $("#speed").addEventListener("input", () => { $("#speed-out").textContent = `${$("#speed").value} fps`; updateURL(); });
  for (const id of ["#mathmode", "#colormode", "#plo", "#phi", "#sumn"]) $(id).addEventListener("input", () => { $("#sumn-wrap").hidden = $("#mathmode").value !== "sum"; recompute(); updateURL(); });
  for (const id of ["#stretch", "#cmap", "#ov-cross", "#ov-flags", "#ov-scale", "#ov-max", "#ov-onrgb"]) $(id).addEventListener("input", () => { render(); updateURL(); });
  for (const id of ["#ov-gaia", "#ov-allwise", "#ov-catwise"]) $(id).addEventListener("change", () => { refreshCatalogs(); render(); });
  for (const id of ["#sp-bin", "#sp-log", "#sp-color"]) $(id).addEventListener("input", drawSpectrum);
  $("#lc-norm").addEventListener("input", drawLightcurve);
  $("#ex-flagged").addEventListener("input", fillTable);
  $("#hips").addEventListener("change", () => {
    if (!S.aladin) return;
    try { (S.aladin.setBaseImageLayer || S.aladin.setImageSurvey).call(S.aladin, hipsURL($("#hips").value)); log("info", `Sky context survey: ${$("#hips").selectedOptions[0].text}`); }
    catch (e) { log("warn", `Sky context: could not switch survey — ${e.message}`); }
  });
  $$(".tab").forEach((t) => t.addEventListener("click", () => {
    $$(".tab").forEach((x) => x.classList.toggle("active", x === t));
    $$(".panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${t.dataset.tab}`));
    if (t.dataset.tab === "sky") initAladin();
    if (t.dataset.tab === "log") { LOG.unread = 0; LOG.worst = "info"; renderLog(); }
    window.dispatchEvent(new Event("resize"));
  }));
  $("#copy-url").addEventListener("click", (e) => copy($("#share-url").value, e.target));
  $("#copy-embed").addEventListener("click", (e) => copy($("#share-embed").value, e.target));
  $("#save-png").addEventListener("click", () => $("#view").toBlob((b) => { const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `spherex_${$("#ra").value}_${$("#dec").value}_${S.idx + 1}.png`; a.click(); }));
  // cursor read-out, click-to-measure and double-click to recentre — on both canvases
  for (const cv of [$("#view"), $("#view-rgb")]) {
    const cursorPix = (e) => { const r = cv.getBoundingClientRect(), g = S.result.grid; return [((e.clientX - r.left) / r.width) * g.nx - 0.5, g.ny - 1 - (((e.clientY - r.top) / r.height) * g.ny - 0.5)]; };
    cv.addEventListener("mousemove", (e) => {
      if (!S.result || !S.frames.length) return;
      const [x, y] = cursorPix(e), [ra, dec] = pix2world(S.result.grid, x, y), g = S.result.grid;
      const i = Math.round(y) * g.nx + Math.round(x), a = S.frames[S.idx].chan[0], v = a ? a[i] : NaN;
      $("#hud-cursor").textContent = `${sexa(ra, dec)}\n${fmtDeg(ra)} ${fmtDeg(dec)}  ${Number.isFinite(v) ? v.toFixed(2) + " σ" : ""}`;
    });
    cv.addEventListener("click", (e) => { if (S.measure.on && S.result && S.frames.length) measureClick(...cursorPix(e), e.shiftKey); });
    cv.addEventListener("dblclick", (e) => {
      if (!S.result || S.measure.on) return;
      const [ra, dec] = pix2world(S.result.grid, ...cursorPix(e));
      $("#ra").value = ra.toFixed(6); $("#dec").value = dec.toFixed(6); $("#q").value = ""; S.resolvedQ = ""; load();
    });
  }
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
  if (!$("#colormode").value) $("#colormode").value = "dual";
  set("stretch", "#stretch"); set("cmap", "#cmap"); set("fps", "#speed"); set("from", "#date-from"); set("to", "#date-to");
  $("#date-dl").checked = q.get("dl") === "1";
  if (q.has("detail")) $("#detail").value = q.get("detail");
  $("#dl-dets").checked = q.get("dldet") === "1";
  S.skipFromURL = (q.get("skip") || "").split(",").filter((x) => x !== "").map(Number);
  $("#speed-out").textContent = `${$("#speed").value} fps`;
  $("#bindays-wrap").hidden = $("#group").value !== "bin"; $("#sumn-wrap").hidden = $("#mathmode").value !== "sum";
  if (q.has("det")) S.dets = new Set(q.get("det").split(",").map(Number).filter((d) => d >= 1 && d <= 6));
  for (const c of (q.get("overlay") || "").split(",")) if ($(`#ov-${c}`)) $(`#ov-${c}`).checked = true;
  if (q.has("ra") && q.has("dec")) { $("#ra").value = q.get("ra"); $("#dec").value = q.get("dec"); load(); }
  else if (q.has("q")) { $("#q").value = q.get("q"); try { await resolveQuery(q.get("q")); if (validInputs()) load(); } catch (e) { setProgress(false); log("error", e.message); failView("Target not found", "Details are in the <b>Log</b> tab."); } }
  else if (q.has("target") && PRESETS[q.get("target")]) { const k = q.get("target"); await resolveQuery(null, PRESETS[k]); if ($("#usebench").checked && S.bench[k]) loadBenchmark(k); else load(); }
}

window.addEventListener("error", (e) => log("error", `Page error: ${e.message}`));
window.addEventListener("unhandledrejection", (e) => log("error", `Page error: ${e.reason && e.reason.message || e.reason}`));
$("#log-clear").addEventListener("click", () => { LOG.entries = []; LOG.unread = 0; renderLog(); });
$("#log-copy").addEventListener("click", (e) => copy(LOG.entries.map((x) => `${x.t} ${x.level.toUpperCase()} ${x.msg}`).join("\n"), e.target));
renderLog();
wire();
if (API_BASE) log("info", `Using server ${API_BASE} (open the page with ?api= to go back to this computer's server).`);
(async () => { await loadTargets(); loadCandidates(); fromURL(); })();

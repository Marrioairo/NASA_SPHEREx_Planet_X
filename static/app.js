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
  measure: { on: false, pts: [], result: null },
  fine: { on: false, lo: 4.4, hi: 4.8 }, stretch: null, aladin: null, job: null,
};

// ------------------------------------------------------------------ server location
// The page normally talks to the server that served it. To use another server (e.g. the team's Azure VM)
// open the page with ?api=http://<host>:8001 once (remembered), or ?api= (empty) to go back to local.
// A team default can be set in static/config.js (window._API_BASE_); ?api= and the remembered value win over it.
const API_BASE = (() => {
  const q = new URLSearchParams(location.search);
  let v = "";
  try {
    if (q.has("api")) { v = q.get("api").trim(); if (v) localStorage.setItem("SPHEREx_API_BASE", v); else localStorage.removeItem("SPHEREx_API_BASE"); }
    else v = localStorage.getItem("SPHEREx_API_BASE") || window._API_BASE_ || "";
  } catch { v = q.get("api") || window._API_BASE_ || ""; }
  return v.replace(/\/+$/, "");
})();
function apiURL(path) { return (path.startsWith("/api/") || path.startsWith("/hips/")) ? API_BASE + path : path; }
function writeHeaders() {
  const h = { "Content-Type": "application/json" };
  try { const t = localStorage.getItem("SPHEREx_TOKEN"); if (t) h["X-Spherex-Token"] = t; } catch { /* no storage */ }
  return h;
}

// ------------------------------------------------------------------ languages (static/i18n.js)
const LANG = (() => {
  const q = new URLSearchParams(location.search).get("lang");
  let v = q;
  try { if (q) localStorage.setItem("SPHEREx_LANG", q); else v = localStorage.getItem("SPHEREx_LANG"); } catch { /* no storage */ }
  v = (v || navigator.language || "en").slice(0, 2).toLowerCase();
  return { cur: (window.LANGS || {})[v] ? v : "en" };
})();
function t(key, vars) {
  const D = (window.I18N_DYN || {});
  let s = (D[LANG.cur] && D[LANG.cur][key]) ?? (D.en && D.en[key]) ?? key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ""));
  return s;
}
const I18N_TEXT = [], I18N_ATTRS = [], I18N_HTML = [];
function i18nCollect() {
  // remember every English text node / attribute once; skip dynamic areas (data-noi18n)
  const skip = (el) => el.closest && el.closest("[data-noi18n],[data-i18n-html],script,style,#tour");
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (n.__i18n || !n.nodeValue.trim() || skip(n.parentElement)) continue;
    const m = n.nodeValue.match(/^(\s*)([\s\S]*?)(\s*)$/);
    n.__i18n = true; I18N_TEXT.push({ n, pre: m[1], t: m[2], post: m[3] });
  }
  for (const el of document.querySelectorAll("[placeholder],[title]")) {
    if (el.__i18nA || (el.closest && el.closest("[data-noi18n],#tour"))) continue;
    el.__i18nA = true;
    for (const a of ["placeholder", "title"]) if (el.getAttribute(a)) I18N_ATTRS.push({ el, a, t: el.getAttribute(a) });
  }
  for (const el of document.querySelectorAll("[data-i18n-html]")) if (!el.__i18nH) { el.__i18nH = true; I18N_HTML.push({ el, k: el.dataset.i18nHtml, h: el.innerHTML }); }
}
function applyLang(lang) {
  LANG.cur = (window.LANGS || {})[lang] ? lang : "en";
  try { localStorage.setItem("SPHEREx_LANG", LANG.cur); } catch { /* no storage */ }
  document.documentElement.lang = LANG.cur;
  const D = (window.I18N_STATIC || {})[LANG.cur] || {};
  for (const x of I18N_TEXT) x.n.nodeValue = x.pre + (D[x.t] ?? x.t) + x.post;
  for (const x of I18N_ATTRS) x.el.setAttribute(x.a, D[`@${x.a}:${x.t}`] ?? D[x.t] ?? x.t);
  for (const x of I18N_HTML) x.el.innerHTML = D[`@html:${x.k}`] ?? x.h;
  if ($("#lang")) $("#lang").value = LANG.cur;
  renderEmpty();
  if (S.result) { render(); drawSpectrum(); drawLightcurve(); updateDateNote(); updateFineNote(); }
  renderSubject();
  if (TOUR && !$("#tour").hidden) tourShow(TOUR.i);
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
function failView(titleKey, msgKey) {
  S.emptyKeys = [titleKey, msgKey];
  $("#empty").hidden = false;
  renderEmpty();
}
function renderEmpty() {
  const el = $("#empty"); if (!el) return;
  if (S.emptyKeys) { el.innerHTML = `<h2>${t(S.emptyKeys[0])}</h2><p>${t(S.emptyKeys[1])}</p>`; return; }
  const D = (window.I18N_STATIC || {})[LANG.cur] || {};
  el.innerHTML = D["@html:empty"] || S.emptyIntro || el.innerHTML;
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
  if ($("#source").value === "cube") p.set("source", "cube");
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
    if (full.result.mode === "deep_cube") {
      const c = full.result.cube || {};
      log("info", t("cubeLoaded", { src: c.source || "", tile: c.tile ?? "", mb: c.mbytes ?? "" }));
      if ($("#source").value !== "cube") log("warn", t("cubeFallback"));
    }
    if (!full.result.frames.length) {
      $("#empty").hidden = false;
      log("warn", full.message);
      failView("noCov", "noCovText");
    }
  } catch (e) {
    setProgress(false);
    log("error", `Loading RA ${ra}, Dec ${dec} failed: ${e.message}`);
    if (!S.result) failView("loadFail", "loadFailText");
  }
}

function ingest(res, partial = false) {
  const posKey = `${res.grid.ra},${res.grid.dec},${res.grid.nx}`, newPos = posKey !== S.posKey;
  S.posKey = posKey;
  S.result = res;
  if (newPos) { S.cats = {}; S.jwst = null; S.jwstSel = null; renderJwst(); }
  const byEp = new Map();
  for (const f of res.frames) {
    if (!byEp.has(f.epoch)) byEp.set(f.epoch, { epoch: f.epoch, dets: {}, t: [], n: 0, tmin: Infinity, tmax: -Infinity });
    const e = byEp.get(f.epoch);
    e.tmin = Math.min(e.tmin, f.t_min ?? f.t_mjd); e.tmax = Math.max(e.tmax, f.t_max ?? f.t_mjd);
    e.dets[f.detector] = { arr: b64ToF32(f.data), bad: b64ToU8(f.badfrac), sigma: f.sigma, median: f.median, n: f.n_exp, wl: [f.wl_min, f.wl_max], t: f.t_mjd };
    e.t.push(f.t_mjd); e.n += f.n_exp;
  }
  for (const c of res.channels || []) { // fine wavelength: one coadd per (visit, spectral channel)
    const e = byEp.get(c.epoch); if (!e) continue;
    (e.chans = e.chans || []).push({ det: c.detector, ch: c.channel, gch: c.global_channel, wlc: c.wl_center, wl: c.wl, n: c.n_exp,
      arr: b64ToF32(c.data), bad: b64ToU8(c.badfrac), sigma: c.sigma, median: c.median });
  }
  S.epochs = [...byEp.values()].map((e) => ({ ...e, chans: e.chans || [], t_mjd: e.t.reduce((a, b) => a + b, 0) / e.t.length })).sort((a, b) => a.t_mjd - b.t_mjd);
  const fineOK = (res.channels || []).length > 0;
  $("#fine-on").disabled = !fineOK;
  if (!fineOK && S.fine.on) { S.fine.on = false; $("#fine-on").checked = false; $("#fine-box").hidden = true; }
  $("#fine-unavail").hidden = fineOK || !res.frames.length;
  $("#empty").hidden = S.epochs.length > 0; if (S.epochs.length) S.emptyKeys = null;
  if (newPos) { S.movers = []; S.moverSel = null; if ($("#movers-panel")) $("#movers-panel").hidden = true; S.probe = null; S.idx = 0; S.measure.pts = []; S.measure.result = null; $("#save-cand").disabled = true; if (!S.measure.on) $("#hud-measure").hidden = true; }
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
    ? t("dateNote", { a: shown, b: S.epochs.length, c: nexp, d: S.result.exposures.length, s: mjdToDate(first.t_mjd), e: mjdToDate(last.t_mjd) })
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

const LAM_PRESETS = [
  ["H band 1.5–1.8 (stars)", 1.5, 1.8], ["Paα 1.88 (hot gas)", 1.84, 1.92], ["Water ice 3.05", 2.95, 3.15],
  ["PAH / CH₄ 3.3", 3.22, 3.40], ["Brα 4.05 (hot gas)", 4.0, 4.1], ["CO₂ ice 4.27", 4.22, 4.32],
  ["Brown-dwarf window 4.4–4.8", 4.4, 4.8], ["CO ice 4.67", 4.62, 4.72],
];
function setFine(lo, hi, from) {
  lo = Math.max(LAM_MIN, Math.min(LAM_MAX, lo)); hi = Math.max(LAM_MIN, Math.min(LAM_MAX, hi));
  if (hi < lo) [lo, hi] = from === "lo" ? [lo, lo] : [hi, hi];
  S.fine.lo = lo; S.fine.hi = hi;
  $("#lam-lo").value = sliderFromLam(lo); $("#lam-hi").value = sliderFromLam(hi);
  $("#lam-lo-out").textContent = `${lo.toFixed(2)} µm`; $("#lam-hi-out").textContent = `${hi.toFixed(2)} µm`;
}
function updateFineNote() {
  if (!S.result) return;
  const el = $("#fine-note");
  if (!S.fine.on) { el.textContent = ""; return; }
  const vis = S.epochs.filter(epochVisible), withData = vis.filter((ep) => ep.chans.some((c) => inFine(c)));
  const chans = new Set(vis.flatMap((ep) => ep.chans.filter((c) => inFine(c)).map((c) => c.gch)));
  el.textContent = t("fineNote", { c: chans.size, lo: S.fine.lo.toFixed(2), hi: S.fine.hi.toFixed(2), v: withData.length, V: vis.length }) +
    (withData.length < vis.length ? t("fineMore") : ".");
}
function fineChanged() {
  $("#dets").classList.toggle("muted", S.fine.on);
  $("#dets").title = S.fine.on ? "Fine wavelength is on: the λ range decides which channels are used" : "";
  recompute(); drawSpectrum(); updateURL();
}
function wireFine() {
  $("#lam-presets").innerHTML = LAM_PRESETS.map(([n], k) => `<button type="button" data-k="${k}">${n}</button>`).join("");
  $$("#lam-presets button").forEach((b) => b.addEventListener("click", () => { const [, lo, hi] = LAM_PRESETS[+b.dataset.k]; setFine(lo, hi); if (!S.fine.on) { $("#fine-on").checked = true; S.fine.on = true; $("#fine-box").hidden = false; } fineChanged(); }));
  $("#fine-on").addEventListener("change", () => { S.fine.on = $("#fine-on").checked; $("#fine-box").hidden = !S.fine.on; fineChanged(); });
  $("#lam-lo").addEventListener("input", () => { setFine(lamFromSlider(+$("#lam-lo").value), S.fine.hi, "lo"); fineChanged(); });
  $("#lam-hi").addEventListener("input", () => { setFine(S.fine.lo, lamFromSlider(+$("#lam-hi").value), "hi"); fineChanged(); });
  setFine(S.fine.lo, S.fine.hi);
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
function combineItems(items) {
  // noise-normalised S/N-preserving stack of any coadds (arrays or spectral channels)
  if (!items || !items.length) return null;
  const n = S.result.grid.nx * S.result.grid.ny, out = new Float32Array(n).fill(NaN), cnt = new Float32Array(n), sum = new Float32Array(n);
  for (const D of items) for (let i = 0; i < n; i++) { const v = D.arr[i]; if (Number.isFinite(v)) { sum[i] += (v - D.median) / D.sigma; cnt[i]++; } }
  for (let i = 0; i < n; i++) if (cnt[i]) out[i] = sum[i] / Math.sqrt(cnt[i]);
  return out;
}
function badMaskItems(items) {
  const n = S.result.grid.nx * S.result.grid.ny, m = new Uint8Array(n);
  for (const D of items) for (let i = 0; i < n; i++) m[i] = Math.max(m[i], D.bad[i]);
  return m;
}
// ---- fine wavelength selection (102 channels)
const LAM_MIN = 0.75, LAM_MAX = 5.0;
const lamFromSlider = (v) => LAM_MIN * Math.pow(LAM_MAX / LAM_MIN, v / 1000);
const sliderFromLam = (l) => Math.round((1000 * Math.log(l / LAM_MIN)) / Math.log(LAM_MAX / LAM_MIN));
function inFine(c, lo = S.fine.lo, hi = S.fine.hi) { return c.wlc >= lo && c.wlc <= hi; }
function viewGroups(kind) {
  if (!S.fine.on) return kind === "mono" ? [[...S.dets]] : [[5, 6], [3, 4], [1, 2]].map((gr) => gr.filter((d) => S.dets.has(d)));
  if (kind === "mono") return [(ep) => ep.chans.filter((c) => inFine(c))];
  const { lo, hi } = S.fine, a = lo * Math.pow(hi / lo, 1 / 3), b = lo * Math.pow(hi / lo, 2 / 3); // thirds in log λ
  return [(ep) => ep.chans.filter((c) => inFine(c, b, hi)), (ep) => ep.chans.filter((c) => inFine(c, a, b)), (ep) => ep.chans.filter((c) => inFine(c, lo, a))];
}
function viewEpochs() {
  return S.epochs.filter(epochVisible).filter((ep) => (S.fine.on ? ep.chans.some((c) => inFine(c)) : [...S.dets].some((d) => ep.dets[d])));
}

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
  let frames = epochs.map((ep) => ({ ep,
    chan: groups.map((gr) => (typeof gr === "function" ? combineItems(gr(ep)) : gr.length ? combine(ep, gr) : null)),
    bad: S.fine.on ? badMaskItems(ep.chans.filter((c) => inFine(c))) : badMask(ep, [...S.dets]) }));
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
  const epochs = viewEpochs();
  S.views = [];
  if (layout !== "rgb") S.views.push({ canvas: "#view", kind: "mono", ...buildView(epochs, viewGroups("mono")) });
  if (layout !== "mono") S.views.push({ canvas: layout === "rgb" ? "#view" : "#view-rgb", kind: "rgb", ...buildView(epochs, viewGroups("rgb")) });
  updateFineNote();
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
    $("#hud-frame").textContent = S.result ? t("noFrames") : t("noData");
    return;
  }
  for (const v of S.views) renderView(v);
  const f = S.frames[S.idx], ep = f.ep, dets = Object.keys(ep.dets).filter((d) => S.dets.has(+d));
  const wl = dets.map((d) => ep.dets[d].wl).flat().filter(Number.isFinite);
  const date = S.result && S.result.mode === "deep_cube" ? t("cubeHud") : `${mjdToDate(ep.t_mjd)}  (${mjdToYear(ep.t_mjd).toFixed(2)})`;
  const sel = S.fine.on ? ep.chans.filter((c) => inFine(c)) : null;
  $("#hud-frame").textContent = `${S.idx + 1}/${S.frames.length}  ${date}\n` + (sel
    ? t("hudFine", { lo: S.fine.lo.toFixed(2), hi: S.fine.hi.toFixed(2), c: sel.length, n: sel.reduce((a, c) => a + c.n, 0) })
    : t("hudArrays", { n: ep.n, d: dets.join(","), wl: wl.length ? Math.min(...wl).toFixed(2) + "–" + Math.max(...wl).toFixed(2) : "?" })) + (f.win ? `\n${t("hudSum", { n: f.win.length })}` : "") + (S.partial ? `\n${t("hudDl")}` : "");
  const layout = $("#colormode").value;
  const modeTxt = `${$("#mathmode").selectedOptions[0].text}${layout === "rgb" ? " · RGB = D5+6 / D3+4 / D1+2" : ` · ${t("units")}`}`;
  if (layout === "dual") { $("#hud-mode").textContent = ""; $("#hud-frame").textContent += `\n${modeTxt}`; } // small stages: one HUD
  else $("#hud-mode").textContent = modeTxt.replace(" · ", "\n");
  $("#hud-rgb").textContent = `${S.idx + 1}/${S.frames.length}  ${date}\n${t("rgbHud")}${S.fine.on ? ` · ${S.fine.lo.toFixed(2)}–${S.fine.hi.toFixed(2)} µm ${t("split3")}` : ""}`;
  $("#slider").value = S.idx;
}

function renderView(v, opt = {}) {
  // opt (export): {canvas, idx, overlays} — draw frame idx of this view into an off-screen canvas
  const cv = opt.canvas || $(v.canvas), ctx = opt.canvas ? cv.getContext("2d") : sizeCanvas(cv);
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, cv.width, cv.height);
  const f = v.frames[opt.idx ?? S.idx]; if (!f) return;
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
          let t = !Number.isFinite(val) ? 0 : f.diff ? val / hi : (val - lo) / (hi - lo); // diff: only the positive part (where it is now), black elsewhere
          t = Math.min(1, Math.max(0, t));
          img.data[o + c] = 255 * fn(t);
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
  if (opt.overlays !== false) drawOverlays(ctx, f, cv.width / nx, v.kind);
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
  if ($("#ov-jwst").checked) drawJwst(ctx, toC, lw, sc);
  }
  if ($("#ov-scale").checked) {
    const arcmin = g.nx * g.pixscale_arcsec / 60 > 6 ? 2 : 1, len = (arcmin * 60) / g.pixscale_arcsec * sc;
    const x0 = 12 * (window.devicePixelRatio || 1), y0 = ny * sc - 40 * (window.devicePixelRatio || 1);
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 2 * (window.devicePixelRatio || 1);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + len, y0); ctx.stroke();
    ctx.fillStyle = "#fff"; ctx.font = `${12 * (window.devicePixelRatio || 1)}px Inter`; ctx.fillText(`${arcmin}′`, x0 + len + 6, y0 + 4);
  }
  // auto-detected movers: arrow first → last visit, circle at the predicted position in this frame
  for (const m of S.movers || []) {
    const [x1, y1] = toC(m.ra1, m.dec1), [x2, y2] = toC(m.ra2, m.dec2), sel = S.moverSel === m.n;
    const yr = mjdToYear(f.ep.t_mjd), fr = Math.max(0, Math.min(1, (yr - m.t1) / (m.t2 - m.t1 || 1)));
    const px = x1 + fr * (x2 - x1), py = y1 + fr * (y2 - y1), col = { new: "#f472b6", known: "#4fd18b", unk: "#facc15", bad: "#94a3b8" }[m.gaia.cls];
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = Math.max(sel ? 2.5 : 1.5, sc / (sel ? 3 : 5));
    const L = 3.5 * sc, ux = (x2 - x1) / (Math.hypot(x2 - x1, y2 - y1) || 1), uy = (y2 - y1) / (Math.hypot(x2 - x1, y2 - y1) || 1);
    const sx = px - ux * L * 1.6, sy = py - uy * L * 1.6, ex = px - ux * L * 0.55, ey = py - uy * L * 0.55; // arrow pointing at the object
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(ex - ux * 6 + uy * 4, ey - uy * 6 - ux * 4); ctx.lineTo(ex - ux * 6 - uy * 4, ey - uy * 6 + ux * 4); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.arc(px, py, (sel ? 2.6 : 2.0) * sc, 0, 2 * Math.PI); ctx.stroke();
    ctx.font = `bold ${Math.max(12, sc * 1.7)}px Inter`; ctx.fillText(String(m.n), px + 2.4 * sc, py - 2.2 * sc);
  }
  // probed star
  if (S.probe) {
    const [px, py] = toC(S.probe.ra, S.probe.dec), r = 2.6 * sc;
    ctx.strokeStyle = "#22d3ee"; ctx.lineWidth = Math.max(1.5, sc / 4);
    ctx.beginPath(); ctx.moveTo(px, py - r); ctx.lineTo(px + r, py); ctx.lineTo(px, py + r); ctx.lineTo(px - r, py); ctx.closePath(); ctx.stroke();
    ctx.fillStyle = "#22d3ee"; ctx.font = `${Math.max(11, sc * 1.5)}px Inter`; ctx.fillText(S.probe.loading ? "…" : "", px + r + 3, py - r);
  }
  // measurement points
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
function play() { if (S.frames.length < 2) return; S.playing = true; $("#play").innerHTML = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="2.5" width="3" height="11"/><rect x="9.5" y="2.5" width="3" height="11"/></svg>'; tick(); }
function stop() { S.playing = false; $("#play").innerHTML = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9.5-5.5z"/></svg>'; clearTimeout(S.timer); }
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
        (c.tried || []).forEach((m) => log("info", `${name}: mirror skipped — ${m}`));
        log("info", `${name}: ${c.rows.length} sources from ${c.source}`);
      })
      .catch((e) => { S.cats[name] = null; log("error", `${name} catalogue unavailable: ${e.message}`); });
  }
  if ($("#ov-jwst").checked && !S.jwst) loadJwst();
}


// ------------------------------------------------------------------ JWST footprints (CADC archive)
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const JWST_COL = { NIRCAM: "#38bdf8", NIRISS: "#a78bfa", NIRSPEC: "#f472b6", MIRI: "#f87171", FGS: "#cbd5e1" };
const jwstCol = (inst) => JWST_COL[inst] || "#e2e8f0";
function drawJwst(ctx, toC, lw, sc) {
  const J = S.jwst; if (!J || !J.rows) return;
  J.rows.forEach((r, k) => {
    const sel = S.jwstSel === k, col = jwstCol(r.instrument);
    for (const poly of r.polys) {
      ctx.beginPath();
      poly.forEach(([ra, dec], i) => { const [x, y] = toC(ra, dec); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.closePath();
      ctx.globalAlpha = sel ? 0.22 : 0.06; ctx.fillStyle = col; ctx.fill();
      ctx.globalAlpha = sel ? 1 : 0.75; ctx.strokeStyle = col; ctx.lineWidth = sel ? lw * 2.5 : lw; ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (sel) { // label just above the footprint's top edge, kept inside the canvas
      const pts = r.polys[0].map(([ra, dec]) => toC(ra, dec)), top = pts.reduce((m, p) => (p[1] < m[1] ? p : m));
      const x = Math.min(...pts.map((p) => p[0])), y = top[1] - 6;
      ctx.fillStyle = col; ctx.font = `bold ${Math.max(12, sc * 1.5)}px Inter`;
      ctx.fillText(`JWST ${r.instrument} ${r.filter || ""}`, Math.max(4, Math.min(x, ctx.canvas.width - 170)), Math.max(16, Math.min(y, ctx.canvas.height - 8)));
    }
  });
}
function loadJwst(force = false) {
  if (!S.result) { $("#jwst-status").textContent = t("jwNeed"); return; }
  if (S.jwst && !force && !S.jwst.error) return;
  const g = S.result.grid, radius = (g.nx * g.pixscale_arcsec / 3600) * 0.72; // half-diagonal of the field
  S.jwst = { loading: true }; renderJwst();
  api(`/api/jwst?ra=${g.ra}&dec=${g.dec}&radius=${radius.toFixed(4)}`)
    .then((c) => {
      S.jwst = c; S.jwstSel = null;
      (c.tried || []).forEach((m) => log("info", `JWST: mirror skipped — ${m}`));
      log("info", `JWST: ${c.rows.length} image footprints from ${c.source}`);
      renderJwst(); render(); skyJwstNote(); if (S.aladin) updateAladin();
    })
    .catch((e) => { S.jwst = { error: e.message }; log("error", `JWST footprints unavailable: ${e.message}`); renderJwst(); skyJwstNote(); });
}
function renderJwst() {
  const st = $("#jwst-status"), tb = $("#jwst-table tbody"), lg = $("#jwst-legend"); if (!st) return;
  tb.innerHTML = ""; lg.innerHTML = "";
  const J = S.jwst;
  if (!J) { st.textContent = S.result ? "" : t("jwNeed"); return; }
  if (J.loading) { st.textContent = t("jwLoading"); return; }
  if (J.error) { st.textContent = t("jwErr", { e: J.error }); return; }
  st.textContent = J.rows.length ? t("jwFound", { n: J.rows.length, src: J.source }) : t("jwNone", { src: J.source });
  const counts = {};
  J.rows.forEach((r) => { counts[r.instrument] = (counts[r.instrument] || 0) + 1; });
  lg.innerHTML = Object.entries(counts).map(([k, n]) => `<span><i style="background:${jwstCol(k)}"></i>${esc(k)} · ${n}</span>`).join("");
  J.rows.forEach((r, k) => {
    const tr = document.createElement("tr");
    if (S.jwstSel === k) tr.classList.add("sel");
    const prog = [r.program, r.target].filter(Boolean).join(" · ");
    const data = r.proprietary ? `<span class="note">${esc(t("jwProp"))}</span>`
      : r.download ? `<a href="${esc(r.download)}" target="_blank" rel="noopener" title="${esc(t("jwPkgTip"))}">${esc(t("jwPkg"))}</a>` : "";
    tr.innerHTML = `<td><i class="sw" style="background:${jwstCol(r.instrument)}"></i>${esc(r.instrument)}</td><td>${esc(r.filter || "–")}</td>`
      + `<td>${r.t_mjd ? mjdToDate(r.t_mjd) : "–"}</td><td title="${esc(r.obs_id)}">${esc(prog || r.obs_id)}</td>`
      + `<td>${r.exptime ? `${Math.round(r.exptime)} s` : "–"}</td><td>${data}</td>`;
    tr.addEventListener("click", (e) => {
      if (e.target.closest("a")) return;
      S.jwstSel = S.jwstSel === k ? null : k;
      if (!$("#ov-jwst").checked) $("#ov-jwst").checked = true;
      renderJwst(); render(); updateURL();
    });
    tb.appendChild(tr);
  });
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
function measurements(src) {
  src = src || (S.probe && S.probe.data ? S.probe.data.exposures : S.result.exposures);
  return src.filter((e) => exposureVisible(e) && Number.isFinite(e.flux) && Number.isFinite(e.wavelength_um))
    .map((e) => ({ ...e, ok: e.phot_ok !== false, fj: toMicroJy(e.flux), ej: toMicroJy(e.flux_err) }));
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
    traces.push({ x: sel.map((m) => m.wavelength_um), y: sel.map((m) => m.fj), error_y: { type: "data", array: sel.map((m) => m.ej), thickness: 1.5, width: 0, color: "#f59e0b" },
      mode: "markers", type: "scatter", name: by === "epoch" ? (S.result && S.result.mode === "deep_cube" ? t("cubeShort") : `${t("visit")} ${epochDate(k)}`) : `D${k}`,
      marker: { size: 8, symbol: sel.map((m) => (m.ok ? "circle" : "circle-open")), line: { width: sel.map((m) => (m.ok ? 1 : 2)), color: sel.map((m) => (m.ok ? "#0b0f19" : (by === "epoch" ? `hsl(${(j * 360) / Math.max(1, keys.length)},80%,62%)` : DET_COLORS[k]))) },
        color: by === "epoch" ? `hsl(${(j * 360) / Math.max(1, keys.length)},80%,62%)` : DET_COLORS[k] },
      text: sel.map((m) => `${m.t_iso}<br>D${m.detector} · ${m.center_flags.join(" ")}${m.ok ? "" : "<br>saturated / masked pixels in the aperture — unreliable"}`), hovertemplate: "%{x:.3f} µm<br>%{y:.1f} µJy<br>%{text}<extra></extra>" });
  });
  const good = ms.filter((m) => m.ok), bad = ms.length - good.length;
  if ($("#sp-bin").checked && good.length > 5) {
    const b = binnedSpectrum(good);
    traces.push({ x: b.map((p) => p.wl), y: b.map((p) => p.f), mode: "lines", name: t("median"), line: { color: "#38bdf8", width: 3 } });
  }
  if (S.probe && S.probe.data && $("#sp-bin").checked) { // reference: the field's target
    const tg = measurements(S.result.exposures).filter((m) => m.ok);
    if (tg.length > 5) { const b = binnedSpectrum(tg); traces.push({ x: b.map((p) => p.wl), y: b.map((p) => p.f), mode: "lines", name: t("targetRef"), line: { color: "#94a3b8", width: 2, dash: "dash" } }); }
  }
  renderSubject();
  $("#sp-note").textContent = !ms.length ? "" : bad === ms.length
    ? `The target is saturated or masked in all ${ms.length} measurements: fluxes are lower limits / unreliable (hollow markers), no median spectrum. Bright stars saturate SPHEREx; use the images and Measure, not photometry.`
    : bad ? `${bad} of ${ms.length} measurements have saturated or masked pixels in the aperture (hollow markers) and are left out of the median and the light curve.` : "";
  const shapes = S.fine.on ? [{ type: "rect", xref: "x", yref: "paper", x0: S.fine.lo, x1: S.fine.hi, y0: 0, y1: 1, fillcolor: "rgba(56,189,248,0.13)", line: { width: 1, color: "rgba(56,189,248,0.6)" } }] : [];
  if (!window.Plotly) { log("warn", "Plotting library not available: spectrum not drawn."); return; }
  Plotly.react("spec-plot", traces, { ...PLOT_LAYOUT, shapes, xaxis: { ...PLOT_LAYOUT.xaxis, title: { text: t("wavelength") } },
    yaxis: { ...PLOT_LAYOUT.yaxis, title: { text: t("flux") }, type: $("#sp-log").checked ? "log" : "linear" } }, { responsive: true, displaylogo: false });
}
function drawLightcurve() {
  if (!S.result) return;
  renderSubject();
  const all = measurements(), ms = all.filter((m) => m.ok), norm = $("#lc-norm").checked, bins = binnedSpectrum(ms), traces = [];
  $("#lc-note").textContent = all.length && !ms.length ? "No reliable photometry: the target is saturated or masked in every exposure." : (all.length - ms.length ? `${all.length - ms.length} saturated / masked measurements left out.` : "");
  for (const d of [1, 2, 3, 4, 5, 6]) {
    const sel = ms.filter((m) => m.detector === d); if (!sel.length) continue;
    const y = sel.map((m) => (norm ? m.fj / interp(bins, m.wavelength_um) : m.fj));
    traces.push({ x: sel.map((m) => m.t_iso), y, mode: "markers", type: "scatter", name: `D${d} ${DET_RANGE[d]} µm`, marker: { size: 8, line: { width: 1, color: "#0b0f19" }, color: DET_COLORS[d] },
      text: sel.map((m) => `${m.wavelength_um.toFixed(3)} µm`), hovertemplate: "%{x}<br>%{y:.3f}<br>%{text}<extra></extra>" });
  }
  if (!window.Plotly) { log("warn", "Plotting library not available: light curve not drawn."); return; }
  Plotly.react("lc-plot", traces, { ...PLOT_LAYOUT, xaxis: { ...PLOT_LAYOUT.xaxis, title: { text: t("date") }, type: "date" },
    yaxis: { ...PLOT_LAYOUT.yaxis, title: { text: norm ? t("fluxNorm") : t("flux") } } }, { responsive: true, displaylogo: false });
}
function fillTable() {
  if (!S.result) return;
  const only = $("#ex-flagged").checked;
  const rows = S.result.exposures.filter((e) => exposureVisible(e) && (!only || e.center_flags.length));
  const nflag = S.result.exposures.filter((e) => e.center_flags.some((f) => HARD_FLAGS.has(f))).length;
  $("#ex-summary").textContent = `${S.result.exposures.length} exposures · ${nflag} with problem flags at the target`;
  $("#ex-table tbody").innerHTML = rows.map((e) => `<tr><td>${e.t_iso.replace("T", " ")}</td><td><span style="color:${DET_COLORS[e.detector]}">D${e.detector}</span></td>
    <td>${Number.isFinite(e.wavelength_um) ? e.wavelength_um.toFixed(3) : "–"}</td><td title="${e.phot_ok === false ? "saturated or masked pixels in the aperture — unreliable" : ""}">${Number.isFinite(e.flux) ? toMicroJy(e.flux).toFixed(1) + (e.phot_ok === false ? " " : "") : "–"}</td>
    <td>${e.center_flags.map((f) => `<span class="flag ${HARD_FLAGS.has(f) ? "" : "soft"}">${f}</span>`).join("") || "–"}</td>
    <td><a href="${e.url}" target="_blank" rel="noopener" title="${e.obs_id} (${e.collection})">cutout</a></td></tr>`).join("");
}

// ------------------------------------------------------------------ sky context (Aladin Lite)
// "irsa:CDS/AllWISE/W2" → served through this app's /hips proxy; anything else is a CDS HiPS ID
function hipsURL(v) {
  const m = /^(irsa|esa):(.*)$/.exec(v); // served through our own server (cached, with mirrors)
  return m ? `${API_BASE || location.origin}/hips/${m[1]}/${m[2]}` : v;
}
// JWST all-mission maps made by ESA from every public JWST image (updated daily; CDS copy as backup)
const JWST_HIPS = { NIRCam: "esa:JWST/NIRCam_Imaging", MIRI: "esa:JWST/MIRI_Imaging", NIRISS: "esa:JWST/NIRISS_Imaging" };
function applyJwstHips() {
  if (!S.aladin) return;
  S.jwHips = S.jwHips || {};
  const op = +$("#sky-jw-op").value;
  for (const box of $$(".sky-jw")) {
    const inst = box.value, layer = `jwst-${inst}`;
    try {
      if (box.checked) {
        if (!S.jwHips[inst]) {
          S.jwHips[inst] = A.imageHiPS(hipsURL(JWST_HIPS[inst]), { name: `JWST ${inst} (ESA)` });
          S.aladin.setOverlayImageLayer(S.jwHips[inst], layer);
          log("info", `Sky context: JWST ${inst} images on top (ESA all-mission map).`);
        }
        S.jwHips[inst].setOpacity(op);
      } else if (S.jwHips[inst]) {
        S.aladin.removeImageLayer(layer); delete S.jwHips[inst];
      }
    } catch (e) { log("warn", `Sky context: JWST ${inst} layer failed — ${e.message || e}`); }
  }
  skyJwstNote();
}
function skyJwstNote() {
  const el = $("#sky-jw-note"); if (!el) return;
  const J = S.jwst;
  if (!S.result) { el.textContent = ""; return; }
  if (!J || J.loading) { el.textContent = t("skyJwWait"); return; }
  if (J.error) { el.textContent = t("jwErr", { e: J.error }); return; }
  if (!J.rows.length) { el.textContent = t("skyJwNone"); return; }
  const by = {}; J.rows.forEach((r) => { by[r.instrument] = (by[r.instrument] || 0) + 1; });
  el.textContent = t("skyJwSome", { n: J.rows.length, list: Object.entries(by).map(([k, n]) => `${k} ${n}`).join(", ") });
}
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
    applyJwstHips();
    if ($("#sky-jw-fp").checked && S.result && !S.jwst) loadJwst();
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
    if ($("#sky-jw-fp").checked && S.jwst && S.jwst.rows && S.jwst.rows.length) {
      const byInst = {};
      for (const r of S.jwst.rows) (byInst[r.instrument] = byInst[r.instrument] || []).push(r);
      for (const [inst, rows] of Object.entries(byInst)) {
        const o = A.graphicOverlay({ color: jwstCol(inst), lineWidth: 1.5, name: `JWST ${inst}` }); S.aladin.addOverlay(o);
        for (const r of rows) for (const p of r.polys) o.add(A.polygon(p));
      }
    }
    // Gaia from our own server (it already falls back across mirrors); its failure must not hide the rest
    try {
      if (!S.cats.gaia || S.cats.gaia.loading) {
        S.cats.gaia = await api(`/api/catalog/gaia?ra=${g.ra}&dec=${g.dec}&radius=${(fovDeg * 0.75).toFixed(4)}`);
        log("info", `gaia: ${S.cats.gaia.rows.length} sources from ${S.cats.gaia.source}`);
      }
      const cat = A.catalog({ name: "Gaia DR3", color: "#4fd18b", sourceSize: 10, onClick: "showTable" });
      cat.addSources(S.cats.gaia.rows.filter((r) => r.ra != null).map((r) => A.source(r.ra, r.dec,
        { Gaia_DR3: r.id, G_mag: r.mag, pmRA_mas_yr: r.pmra, pmDE_mas_yr: r.pmdec, parallax_mas: r.plx })));
      S.aladin.addCatalog(cat);
    } catch (e) { log("warn", `Sky context: Gaia not shown — ${e.message || e}`); }
  } catch (e) {
    log("warn", `Sky context: ${e.message || e}`);
  }
}

// ------------------------------------------------------------------ ? guided tour (first visit, bilingual)
const TOUR = {
  i: 0, lang: (navigator.language || "en").toLowerCase().startsWith("es") ? "es" : "en",
  ui: { en: { next: "Next", back: "Back", skip: "Skip tour", done: "Try Barnard's Star ►", of: "of", sw: "Español" },
        es: { next: "Siguiente", back: "Atrás", skip: "Saltar", done: "Probar la estrella de Barnard ►", of: "de", sw: "English" } },
  steps: [
    { sel: null,
      en: ["Spot what moves in the infrared sky", "This tool turns NASA's <b>SPHEREx</b> images into a short movie of any patch of sky, so anyone can find stars and brown dwarfs that move or change brightness. Takes 40 seconds."],
      es: ["Descubre qué se mueve en el cielo infrarrojo", "Esta herramienta convierte las imágenes de <b>SPHEREx</b> (NASA) en un pequeño video de cualquier zona del cielo, para que cualquiera encuentre estrellas y enanas marrones que se mueven o cambian de brillo. Toma 40 segundos."] },
    { sel: "#search",
      en: ["1 · Choose a place in the sky", "Type an object name or coordinates (RA/Dec), pick the <b>field of view</b> and press <b>Load</b>. The images come live from NASA/IPAC IRSA. <b>Detail</b> trades speed for more exposures."],
      es: ["1 · Elige un punto del cielo", "Escribe el nombre de un objeto o sus coordenadas (RA/Dec), elige el <b>campo de visión</b> y pulsa <b>Load</b>. Las imágenes llegan en vivo de NASA/IPAC IRSA. <b>Detail</b> cambia velocidad por más exposiciones."] },
    { sel: ".presets",
      en: ["…or start with a known target", "The challenge test targets are one click away: fast-moving stars, cold brown dwarfs and variable stars."],
      es: ["…o empieza con un objetivo conocido", "Los objetivos de prueba del reto están a un clic: estrellas rápidas, enanas marrones frías y estrellas variables."] },
    { sel: "#stages",
      en: ["2 · Watch the sky blink", "Left: a <b>blink plate</b> like the one used to discover Pluto. Right: <b>infrared false colour</b> — cold objects look red. North is up, east is left; each frame is one SPHEREx visit (about 6 months apart)."],
      es: ["2 · Mira el cielo parpadear", "Izquierda: una <b>placa de parpadeo</b>, como la que se usó para descubrir Plutón. Derecha: <b>falso color infrarrojo</b>, los objetos fríos se ven rojos. Norte arriba, este a la izquierda; cada cuadro es una visita de SPHEREx (unos 6 meses entre cada una)."] },
    { sel: ".transport",
      en: ["3 · Play, measure, share", "Play and set the speed. <b>Measure</b>: click an object in two frames to get its motion in arcsec/yr. <b>Probe</b>: click any other star to get its own spectrum and light curve. <b>Find movers</b> searches the field automatically. <b>Export</b> saves the animation as a GIF or video."],
      es: ["3 · Reproduce, mide y comparte", "Reproduce y ajusta la velocidad. <b>Measure</b>: haz clic en un objeto en dos cuadros y obtén su movimiento en segundos de arco por año. <b>Probe</b>: haz clic en cualquier otra estrella y obtén su propio espectro y curva de luz. <b>Buscar móviles</b> revisa el campo automáticamente. <b>Export</b> guarda la animación como GIF o video."] },
    { sel: "#lg-math", box: "fieldset",
      en: ["4 · Make movers pop out", "Choose <b>Subtract median of all frames</b>: stars that stay still disappear, and anything that moved leaves a white-and-black pair."],
      es: ["4 · Haz que resalte lo que se mueve", "Elige <b>Subtract median of all frames</b>: las estrellas fijas desaparecen y lo que se movió deja una pareja de mancha blanca y negra."] },
    { sel: "#lg-ov", box: "fieldset",
      en: ["5 · Compare with other missions", "Overlay <b>Gaia</b> and <b>WISE</b>. Gaia stars are moved to each frame's date; fast movers are drawn in orange. Something moving <b>without</b> a Gaia match is worth a closer look."],
      es: ["5 · Compara con otras misiones", "Superpón <b>Gaia</b> y <b>WISE</b>. Las estrellas de Gaia se mueven a la fecha de cada cuadro; las rápidas salen en naranja. Algo que se mueve <b>sin</b> estrella de Gaia merece una segunda mirada."] },
    { sel: ".tabs",
      en: ["6 · Go deeper", "<b>Spectrum</b> (0.75–5 µm, built on the fly from all exposures), <b>Light curve</b>, data-quality <b>flags</b>, sky context, your saved <b>candidates</b>, and a <b>Share</b> link with the coordinates in the URL."],
      es: ["6 · Profundiza", "<b>Espectro</b> (0.75–5 µm, armado al instante con todas las exposiciones), <b>curva de luz</b>, <b>banderas</b> de calidad, contexto del cielo, tus <b>candidatos</b> guardados y un enlace para <b>compartir</b> con las coordenadas en la URL."] },
    { sel: null,
      en: ["Ready!", "Let's try Barnard's Star, the fastest-moving star in the sky. You can replay this tour anytime with <b>? Tour</b> at the top."],
      es: ["¡Listo!", "Probemos con la estrella de Barnard, la estrella que más rápido se mueve en el cielo. Puedes repetir este recorrido cuando quieras con <b>? Tour</b> arriba."] },
  ],
};
// merge the extra tour languages from i18n.js
for (const [lg, v] of Object.entries(window.TOUR_I18N || {})) {
  TOUR.ui[lg] = { ...v.ui, sw: "" };
  v.steps.forEach((st, k) => { if (TOUR.steps[k]) TOUR.steps[k][lg] = st; });
}
function tourTarget(st) {
  if (!st.sel) return null;
  let el = $(st.sel);
  if (el && st.box) el = el.closest(st.box);
  return el && el.offsetParent !== null ? el : null;
}
function tourPlace() {
  const st = TOUR.steps[TOUR.i], el = tourTarget(st), hole = $("#tour-hole"), card = $("#tour-card");
  const vw = innerWidth, vh = innerHeight, pad = 8, cw = card.offsetWidth, ch = card.offsetHeight;
  if (!el) {
    hole.className = "tour-hole center"; hole.removeAttribute("style");
    card.style.left = `${(vw - cw) / 2}px`; card.style.top = `${Math.max(12, vh * 0.32 - ch / 2)}px`;
    return;
  }
  const r = el.getBoundingClientRect();
  hole.className = "tour-hole";
  Object.assign(hole.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + 2 * pad}px`, height: `${r.height + 2 * pad}px` });
  let top = r.bottom + 16, left = Math.min(Math.max(12, r.left), vw - cw - 12);
  if (top + ch > vh - 12) top = r.top - ch - 16;                 // above
  if (top < 12) { top = Math.min(vh - ch - 12, Math.max(12, r.top + 12)); left = r.right + 16 + cw < vw ? r.right + 16 : Math.max(12, r.left - cw - 16); } // beside
  card.style.left = `${left}px`; card.style.top = `${top}px`;
}
function tourShow(i) {
  TOUR.i = Math.max(0, Math.min(TOUR.steps.length - 1, i));
  TOUR.lang = TOUR.steps[0][LANG.cur] ? LANG.cur : "en";
  const st = TOUR.steps[TOUR.i], L = TOUR.ui[TOUR.lang], last = TOUR.i === TOUR.steps.length - 1;
  const [title, text] = st[TOUR.lang];
  $("#tour-title").textContent = title; $("#tour-text").innerHTML = text;
  $("#tour-step").textContent = `${TOUR.i + 1} ${L.of} ${TOUR.steps.length}`;
  $("#tour-lang").textContent = `${window.LANGS[LANG.cur]}`; $("#tour-skip").textContent = L.skip;
  $("#tour-back").textContent = L.back; $("#tour-back").hidden = TOUR.i === 0;
  $("#tour-next").textContent = last ? L.done : L.next;
  $("#tour-dots").innerHTML = TOUR.steps.map((_, k) => `<i class="${k === TOUR.i ? "on" : ""}"></i>`).join("");
  const el = tourTarget(st);
  if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
  setTimeout(tourPlace, el ? 320 : 0); tourPlace();
  $("#tour-next").focus({ preventScroll: true });
}
function tourStart() { stop(); $("#tour").hidden = false; tourShow(0); }
function tourEnd(runDemo) {
  $("#tour").hidden = true;
  try { localStorage.setItem("SPHEREx_TOUR_DONE", "1"); } catch { /* no storage */ }
  if (runDemo) { const b = $('.presets button[data-preset="barnard"]'); if (b) b.click(); }
}
function wireTour() {
  $("#tour-btn").addEventListener("click", tourStart);
  $("#tour-next").addEventListener("click", () => (TOUR.i === TOUR.steps.length - 1 ? tourEnd(true) : tourShow(TOUR.i + 1)));
  $("#tour-back").addEventListener("click", () => tourShow(TOUR.i - 1));
  $("#tour-skip").addEventListener("click", () => tourEnd(false));
  $("#tour-lang").addEventListener("click", () => { // cycle through the languages
    const ks = Object.keys(window.LANGS), nx = ks[(ks.indexOf(LANG.cur) + 1) % ks.length];
    applyLang(nx);
  });
  window.addEventListener("resize", () => { if (!$("#tour").hidden) tourPlace(); });
  window.addEventListener("scroll", () => { if (!$("#tour").hidden) tourPlace(); }, { passive: true });
  document.addEventListener("keydown", (e) => {
    if ($("#tour").hidden) return;
    if (e.key === "Escape") tourEnd(false);
    else if (e.key === "ArrowRight" || e.key === "Enter") { e.preventDefault(); $("#tour-next").click(); }
    else if (e.key === "ArrowLeft") tourShow(TOUR.i - 1);
    e.stopPropagation();
  }, true);
}
function maybeAutoTour() {
  const q = new URLSearchParams(location.search);
  if (q.get("tour") === "1") return tourStart();
  if (q.get("embed") === "1" || q.get("tour") === "0" || ["ra", "dec", "q", "target"].some((k) => q.has(k))) return; // shared link: show the data, not the tour
  let done = false; try { done = localStorage.getItem("SPHEREx_TOUR_DONE") === "1"; } catch { /* no storage */ }
  if (!done) setTimeout(tourStart, 600);
}

// ------------------------------------------------------------------ export the animation (GIF / video)
function exportViews(what) {
  // reuse the on-screen views; build the missing one (e.g. false colour while Display = Mono)
  const have = (k) => (S.views || []).find((v) => v.kind === k);
  const epochs = viewEpochs();
  const mk = (k) => have(k) || { kind: k, ...buildView(epochs, viewGroups(k)) };
  return what === "both" ? [mk("mono"), mk("rgb")] : [mk(what)];
}
function exportTitle() {
  const g = S.result.grid, q = $("#q").value.trim();
  return q || sexa(g.ra, g.dec);
}
function drawExportFrame(ctx, views, k, size, overlays) {
  const gap = 8, capH = Math.max(38, Math.round(size * 0.1)), W = ctx.canvas.width;
  ctx.fillStyle = "#070a12"; ctx.fillRect(0, 0, W, ctx.canvas.height);
  const tmp = drawExportFrame.tmp || (drawExportFrame.tmp = document.createElement("canvas"));
  tmp.width = size; tmp.height = size;
  const n = views[0].frames.length, ep = views[0].frames[k].ep, fs = Math.max(11, Math.round(size / 30));
  views.forEach((v, j) => {
    renderView(v, { canvas: tmp, idx: k, overlays });
    const x0 = j * (size + gap);
    ctx.drawImage(tmp, x0, 0);
    ctx.font = `600 ${fs}px Inter, sans-serif`; const label = v.kind === "rgb" ? "false colour  R D5+6 · G D3+4 · B D1+2" : "blink plate";
    const tw = ctx.measureText(label).width; ctx.fillStyle = "rgba(0,0,0,.6)"; ctx.fillRect(x0 + 6, 6, tw + 12, fs + 10);
    ctx.fillStyle = "#fff"; ctx.fillText(label, x0 + 12, 6 + fs + 2);
  });
  const y = size + capH * 0.42, y2 = size + capH * 0.82;
  ctx.fillStyle = "#e6e9f2"; ctx.font = `700 ${fs + 2}px Inter, sans-serif`;
  ctx.fillText(`${exportTitle()} · ${mjdToDate(ep.t_mjd)} (${mjdToYear(ep.t_mjd).toFixed(2)}) · frame ${k + 1}/${n}`, 10, y);
  ctx.fillStyle = "#8a93ab"; ctx.font = `${fs}px Inter, sans-serif`;
  ctx.fillText(`SPHEREx · NASA/IPAC IRSA · ${$("#mathmode").selectedOptions[0].text} · N up, E left`, 10, y2);
}
function downloadBlob(blob, name) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function exportAnimation() {
  if (!S.result || !S.frames.length) { log("warn", "Export: load a target first."); return; }
  if (S.exporting) return;
  const fmt = $("#ex-format").value, what = $("#ex-what").value, size = +$("#ex-size").value, overlays = $("#ex-ov").checked;
  const fps = +$("#speed").value, views = exportViews(what), n = views[0].frames.length;
  if (n < 2) { log("warn", "Export: there is only one frame for the current arrays/dates."); return; }
  const gap = 8, capH = Math.max(38, Math.round(size * 0.1));
  const cv = document.createElement("canvas"); cv.width = views.length * size + (views.length - 1) * gap; cv.height = size + capH;
  const ctx = cv.getContext("2d", { willReadFrequently: fmt === "gif" });
  const g = S.result.grid, nm = $("#q").value.trim().replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");
  const base = `spherex_${nm ? nm + "_" : ""}ra${g.ra.toFixed(3)}_dec${g.dec >= 0 ? "+" : ""}${g.dec.toFixed(3)}`;
  const btn = $("#ex-go"), st = $("#ex-status"), was = S.playing; stop();
  S.exporting = true; btn.disabled = true;
  const tick = () => new Promise((r) => setTimeout(r, 0));
  try {
    if (fmt === "gif") {
      const { GIFEncoder, quantize, applyPalette } = await import("./vendor/gifenc.js");
      const gif = GIFEncoder(), delay = Math.round(1000 / fps);
      for (let k = 0; k < n; k++) {
        drawExportFrame(ctx, views, k, size, overlays);
        const data = ctx.getImageData(0, 0, cv.width, cv.height).data;
        const palette = quantize(data, 256), index = applyPalette(data, palette);
        gif.writeFrame(index, cv.width, cv.height, { palette, delay });
        st.textContent = t("exGif", { k: k + 1, n }); await tick();
      }
      gif.finish();
      const blob = new Blob([gif.bytes()], { type: "image/gif" });
      downloadBlob(blob, `${base}.gif`);
      log("info", `Exported ${base}.gif (${n} frames, ${(blob.size / 1e6).toFixed(1)} MB, ${fps} fps)`);
    } else {
      if (typeof MediaRecorder === "undefined" || !cv.captureStream) throw new Error("this browser cannot record video — use GIF");
      const mime = ["video/mp4;codecs=avc1.42E01E", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m));
      if (!mime) throw new Error("no supported video format — use GIF");
      const stream = cv.captureStream(0), track = stream.getVideoTracks()[0];
      const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8e6 }), chunks = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const done = new Promise((r) => (rec.onstop = r));
      const loops = Math.max(2, Math.ceil((6 * fps) / n)); // at least ~6 s of video
      drawExportFrame(ctx, views, 0, size, overlays);
      rec.start();
      for (let r = 0; r < loops; r++) for (let k = 0; k < n; k++) {
        drawExportFrame(ctx, views, k, size, overlays);
        track.requestFrame ? track.requestFrame() : null;
        st.textContent = t("exVid", { r: r + 1, R: loops, k: k + 1, n });
        await new Promise((res) => setTimeout(res, 1000 / fps));
      }
      rec.stop(); await done;
      const ext = mime.startsWith("video/mp4") ? "mp4" : "webm", blob = new Blob(chunks, { type: mime.split(";")[0] });
      downloadBlob(blob, `${base}.${ext}`);
      log("info", `Exported ${base}.${ext} (${loops}× ${n} frames, ${(blob.size / 1e6).toFixed(1)} MB)`);
    }
    st.textContent = t("exDone");
  } catch (e) {
    st.textContent = `Export failed: ${e.message}`; log("error", `Export failed: ${e.message}`);
  } finally {
    S.exporting = false; btn.disabled = false; if (was) play();
  }
}

// ------------------------------------------------------------------ measure motion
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
    box.textContent = `Point 1: ${sexa(ra, dec)} on ${mjdToDate(ep.t_mjd)} (frame ${S.idx + 1}), ${how}.\nNow step to another frame (Next frame button or → key) and click the same object. (Shift+click = no snapping)`;
  } else {
    const [p1, p2] = [...S.measure.pts].sort((u, w) => u.t - w.t);
    const dmid = ((p1.dec + p2.dec) / 2) * D2R;
    const dra = ((((p2.ra - p1.ra) + 540) % 360) - 180) * Math.cos(dmid) * 3600, ddec = (p2.dec - p1.dec) * 3600;
    const sep = Math.hypot(dra, ddec), dt = (p2.t - p1.t) / 365.25;
    if (Math.abs(dt) < 1 / 365.25) {
      box.textContent = "Both clicks are on the same date — pick two different frames."; S.measure.pts = [S.measure.pts[0]]; render(); return;
    }
    const pa = ((Math.atan2(dra, ddec) / D2R) + 360) % 360, rate = sep / dt, pix = S.result.grid.pixscale_arcsec;
    S.measure.result = { ra: p2.ra, dec: p2.dec, sep_arcsec: +sep.toFixed(2), dt_yr: +dt.toFixed(3), rate_arcsec_yr: +rate.toFixed(2),
      pmra_mas_yr: Math.round(dra / dt * 1000), pmdec_mas_yr: Math.round(ddec / dt * 1000),
      pa_deg: +pa.toFixed(1), date1: p1.date, date2: p2.date };
    const warn = sep < 0.5 * pix ? `\nThe shift is below ½ pixel (${(0.5 * pix).toFixed(1)}″): probably no real motion.` : "";
    box.textContent = t("measured", { sep: sep.toFixed(2), px: (sep / pix).toFixed(2), dt: dt.toFixed(2), rate: rate.toFixed(2), mas: Math.round(rate * 1000), pa: pa.toFixed(0) }) + "\n" +
      `   μα* = ${Math.round(dra / dt * 1000)} mas/yr, μδ = ${Math.round(ddec / dt * 1000)} mas/yr\n` +
      `   ${p1.date} ${sexa(p1.ra, p1.dec)}  →  ${p2.date} ${sexa(p2.ra, p2.dec)}${warn}\n   Point 2 ${how}. Compare with Gaia (overlay, orange = known fast movers) before saving.`;
    log("info", `Measured motion: ${rate.toFixed(2)}″/yr, PA ${pa.toFixed(0)}°, ${sep.toFixed(2)}″ between ${p1.date} and ${p2.date}`);
    $("#save-cand").disabled = false;
  }
  render();
}
// ------------------------------------------------------------------ automatic moving-object finder (static/movers.js)
function moverImages() {
  const g = S.result.grid, epochs = viewEpochs(), gr = viewGroups("mono")[0];
  const imgs = epochs.map((ep) => (typeof gr === "function" ? combineItems(gr(ep)) : combine(ep, gr)) || new Float32Array(g.nx * g.ny).fill(NaN));
  return { epochs, imgs, times: epochs.map((ep) => mjdToYear(ep.t_mjd)) };
}
async function ensureGaia() {
  if (S.cats.gaia && S.cats.gaia.rows) return true;
  const g = S.result.grid, radius = (g.nx * g.pixscale_arcsec / 3600) * 0.75;
  try { S.cats.gaia = await api(`/api/catalog/gaia?ra=${g.ra}&dec=${g.dec}&radius=${radius.toFixed(4)}`); return true; }
  catch (e) { log("warn", `Find movers: Gaia DR3 not available (${e.message}) — candidates not cross-checked`); return false; }
}
function gaiaVerdict(m) {
  const c = S.cats.gaia; if (!c || !c.rows) return { k: "mvNotChecked", cls: "unk" };
  const yr = (m.t1 + m.t2) / 2, ra = (m.ra1 + m.ra2) / 2, dec = (m.dec1 + m.dec2) / 2;
  let best = null, bd = 4.0; // arcsec
  for (const s0 of c.rows) {
    if (s0.ra == null) continue;
    const [r1, d1] = propagate(s0.ra, s0.dec, s0.pmra || 0, s0.pmdec || 0, c.epoch, yr);
    const d = Math.hypot(((r1 - ra + 540) % 360 - 180) * Math.cos(dec * D2R), d1 - dec) * 3600;
    if (d < bd) { bd = d; best = s0; }
  }
  if (!best) return { k: "mvNoGaia", cls: "new" };
  const mu = Math.hypot(best.pmra || 0, best.pmdec || 0) / 1000, dmu = Math.hypot((best.pmra || 0) / 1000 - m.pmra / 1000, (best.pmdec || 0) / 1000 - m.pmdec / 1000);
  if (dmu < Math.max(2, 0.35 * m.rate)) return { k: "mvKnown", cls: "known", mu, id: best.id };
  if (mu < 0.3 * m.rate) return { k: "mvStatic", cls: "bad", mu, id: best.id };
  return { k: "mvDiff", cls: "unk", mu, id: best.id };
}
async function findMovers() {
  if (!S.result || !S.epochs.length) return;
  const box = $("#movers-panel"), st = $("#mv-status"), tb = $("#mv-table tbody");
  box.hidden = false; $("#find-movers").classList.add("on");
  const { epochs, imgs, times } = moverImages();
  if (epochs.length < 2) { st.textContent = t("mvNeed2"); tb.innerHTML = ""; S.movers = []; render(); return; }
  st.textContent = t("mvRunning");
  await new Promise((r) => setTimeout(r, 0));
  const g = S.result.grid, t0 = performance.now();
  const res = window.MoverFinder.findMovers(imgs, times, g.nx, g.ny, { fwhm: 2.0 });
  await ensureGaia();
  S.movers = res.movers.map((c, k) => {
    const [ra1, dec1] = pix2world(g, c.a.x, c.a.y), [ra2, dec2] = pix2world(g, c.b.x, c.b.y);
    const dmid = ((dec1 + dec2) / 2) * D2R, dt = times[times.length - 1] - times[0];
    const dra = ((((ra2 - ra1) + 540) % 360) - 180) * Math.cos(dmid) * 3600, ddec = (dec2 - dec1) * 3600, sep = Math.hypot(dra, ddec);
    const m = { n: k + 1, ra1, dec1, ra2, dec2, t1: times[0], t2: times[times.length - 1], sep, dt, rate: sep / dt,
      pmra: (dra / dt) * 1000, pmdec: (ddec / dt) * 1000, pa: ((Math.atan2(dra, ddec) / D2R) + 360) % 360,
      snr: c.snr, signif: c.signif, hits: c.hits, mids: c.mids, sat: c.sat, blended: c.blended,
      date1: mjdToDate(epochs[0].t_mjd), date2: mjdToDate(epochs[epochs.length - 1].t_mjd) };
    m.gaia = gaiaVerdict(m);
    return m;
  });
  // most interesting first: no Gaia counterpart, then known movers, then the rest; by significance
  const rank = { new: 0, known: 1, unk: 2, bad: 3 };
  S.movers.sort((u, v) => rank[u.gaia.cls] - rank[v.gaia.cls] || v.signif - u.signif).forEach((m, k) => (m.n = k + 1));
  S.moverSel = null;
  const nDet = res.detections.map((d) => d.length).join("/");
  st.textContent = S.movers.length
    ? t("mvFound", { n: S.movers.length, v: epochs.length, d: nDet, ms: Math.round(performance.now() - t0) })
    : t("mvNone", { v: epochs.length, d: nDet });
  renderMovers(); render();
  log("info", `Find movers: ${S.movers.length} candidate(s) in ${epochs.length} visits (detections per visit ${nDet})`);
}
function renderMovers() {
  const tb = $("#mv-table tbody");
  tb.innerHTML = (S.movers || []).map((m) => `<tr data-n="${m.n}" class="${S.moverSel === m.n ? "sel" : ""}">
    <td><b>${m.n}</b></td><td class="mono">${sexa(m.ra2, m.dec2)}</td>
    <td>${m.rate.toFixed(2)}″/yr<br><small>${Math.round(m.rate * 1000)} mas/yr</small></td><td>${m.pa.toFixed(0)}°</td>
    <td>${m.snr.toFixed(0)}${m.sat ? " (sat)" : ""}${m.blended ? " (blend)" : ""}<br><small>${m.signif.toFixed(1)}σ</small></td>
    <td>${m.mids ? `${m.hits + 2}/${m.mids + 2}` : "2/2"}</td>
    <td><span class="mvtag ${m.gaia.cls}">${t(m.gaia.k)}</span>${m.gaia.mu != null ? `<br><small>Gaia μ ${m.gaia.mu.toFixed(2)}″/yr</small>` : ""}</td>
    <td class="mvact"><button data-act="show" title="Show">Show</button><button data-act="probe" title="Probe">Probe</button><button data-act="save" title="Save candidate">Save</button></td></tr>`).join("");
  tb.querySelectorAll("tr").forEach((tr) => {
    const m = S.movers.find((x) => x.n === +tr.dataset.n);
    tr.querySelector('[data-act="show"]').addEventListener("click", () => { S.moverSel = m.n; stop(); renderMovers(); render(); });
    tr.querySelector('[data-act="probe"]').addEventListener("click", () => { S.moverSel = m.n; const [x, y] = world2pix(S.result.grid, m.ra2, m.dec2); S.idx = S.frames.length - 1; probeClick(x, y, true); renderMovers(); });
    tr.querySelector('[data-act="save"]').addEventListener("click", () => {
      S.measure.result = { ra: m.ra2, dec: m.dec2, sep_arcsec: +m.sep.toFixed(2), dt_yr: +m.dt.toFixed(3), rate_arcsec_yr: +m.rate.toFixed(2),
        pmra_mas_yr: Math.round(m.pmra), pmdec_mas_yr: Math.round(m.pmdec), pa_deg: +m.pa.toFixed(1), date1: m.date1, date2: m.date2,
        notes: `Auto-detected by Find movers: S/N ${m.snr.toFixed(0)}, ${m.signif.toFixed(1)}σ, ${t(m.gaia.k)}${m.gaia.mu != null ? ` (Gaia μ ${m.gaia.mu.toFixed(2)}″/yr)` : ""}` };
      saveCandidate();
    });
  });
}
function closeMovers() { $("#movers-panel").hidden = true; $("#find-movers").classList.remove("on"); S.movers = []; S.moverSel = null; render(); }

// ------------------------------------------------------------------ probe: spectrum + light curve of any star
function toggleProbe(force) {
  S.probeOn = force ?? !S.probeOn;
  $("#probe").classList.toggle("on", S.probeOn);
  if (S.probeOn && S.measure.on) toggleMeasure();
  if (S.probeOn) { stop(); $("#hud-measure").hidden = false; $("#hud-measure").textContent = t("probeStart"); }
  else if (!S.measure.on) $("#hud-measure").hidden = true;
}
function nearestGaia(ra, dec, yr) {
  const c = S.cats.gaia; if (!c || !c.rows) return null;
  let best = null, bd = 3.0; // arcsec
  for (const s0 of c.rows) {
    if (s0.ra == null) continue;
    const [r1, d1] = propagate(s0.ra, s0.dec, s0.pmra || 0, s0.pmdec || 0, c.epoch, yr);
    const d = Math.hypot(((r1 - ra + 540) % 360 - 180) * Math.cos(dec * D2R), d1 - dec) * 3600;
    if (d < bd) { bd = d; best = { ...s0, sep: d }; }
  }
  return best;
}
async function probeClick(x, y, exact) {
  const ref = exact ? { x, y } : refinePeak(x, y), [ra, dec] = pix2world(S.result.grid, ref.x, ref.y);
  const yr = mjdToYear(S.frames[S.idx].ep.t_mjd);
  S.probe = { ra, dec, loading: true, gaia: nearestGaia(ra, dec, yr) };
  render(); renderSubject();
  $("#hud-measure").textContent = `Measuring the star at ${sexa(ra, dec)} in every exposure…${S.partial ? " (the movie is still downloading: only the exposures already downloaded will be used)" : ""}`;
  const t0 = performance.now(), ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 60000);
  try {
    const r = await fetch(apiURL("/api/photometry"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ params: S.result.params, ra, dec }), signal: ctl.signal });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || r.statusText);
    if (!S.probe || S.probe.ra !== ra) return; // superseded by another click
    S.probe.data = d; S.probe.loading = false;
    const n = d.exposures.filter((e) => e.flux != null).length;
    const partialNote = d.missing ? ` Used ${d.n - d.missing} of ${d.n} exposures (${d.missing} ${S.partial ? "still downloading — click again when the download finishes" : "could not be downloaded"}).` : "";
    $("#hud-measure").textContent = `Star at ${sexa(ra, dec)}: ${n} measurements in ${((performance.now() - t0) / 1000).toFixed(1)} s — see Spectrum and Light curve.${partialNote} Click another star, or “Back to target”.`;
    log("info", `Probe: spectrum + light curve of the star at ${sexa(ra, dec)} (${n} measurements)`);
    drawSpectrum(); drawLightcurve(); render();
    const active = $$(".tab").find((t) => t.classList.contains("active"));
    if (!active || !["spectrum", "lightcurve"].includes(active.dataset.tab)) $$(".tab").find((t) => t.dataset.tab === "spectrum").click();
  } catch (e) {
    const msg = e.name === "AbortError" ? "the server took more than 60 s — try again in a moment" : e.message;
    S.probe = null; render(); renderSubject();
    $("#hud-measure").textContent = `Could not measure there: ${msg}`;
    log("error", `Probe failed: ${msg}`);
  } finally { clearTimeout(to); }
}
function clearProbe() { S.probe = null; render(); drawSpectrum(); drawLightcurve(); }
function renderSubject() {
  for (const id of ["#sp-subject", "#lc-subject"]) {
    const el = $(id); if (!el) continue;
    if (!S.probe) { el.innerHTML = t("subjTarget"); continue; }
    const g = S.probe.gaia;
    const gtxt = g ? ` · Gaia DR3 ${g.id ?? ""}: G = ${g.mag != null ? (+g.mag).toFixed(2) : "?"}, μ = ${(Math.hypot(g.pmra || 0, g.pmdec || 0) / 1000).toFixed(3)}″/yr${g.plx != null ? `, ϖ = ${(+g.plx).toFixed(2)} mas` : ""}` : (S.cats.gaia ? ` · ${t("noGaia")}` : "");
    el.innerHTML = `${t("subjStar")} <b style="color:#22d3ee">${t("starAt")} ${sexa(S.probe.ra, S.probe.dec)}</b>${S.probe.loading ? t("measuring") : ""}<span class="mono">${gtxt}</span> <button type="button" class="back-target">${t("back")}</button>`;
    el.querySelector(".back-target").addEventListener("click", clearProbe);
  }
}

function toggleMeasure() {
  S.measure.on = !S.measure.on;
  $("#measure").classList.toggle("on", S.measure.on);
  if (S.measure.on && S.probeOn) toggleProbe(false);
  if (S.measure.on) { stop(); S.measure.pts = []; S.measure.result = null; $("#hud-measure").hidden = false; $("#hud-measure").textContent = t("measureStart"); }
  else { S.measure.pts = []; $("#hud-measure").hidden = true; render(); }
}

// ------------------------------------------------------------------ candidates (your own finds)
async function loadCandidates() {
  try { S.cands = await api("/api/candidates"); } catch (e) { S.cands = []; }
  renderCandidates();
}
function renderCandidates() {
  $("#cand-presets").innerHTML = S.cands.map((c) => `<button class="cand" data-cand="${esc(c.id)}" title="Your candidate (${esc(c.status)})">${esc(c.id)}</button>`).join("");
  $$("#cand-presets button").forEach((b) => b.addEventListener("click", () => openCandidate(b.dataset.cand)));
  const list = $("#cand-list");
  if (!S.cands.length) { list.innerHTML = '<p class="note">No candidates yet. Use Measure on a moving object, then Save candidate.</p>'; return; }
  list.innerHTML = S.cands.slice().reverse().map((c) => `<div class="candcard" data-id="${esc(c.id)}">
    <h4>${esc(c.id)} <span class="st">${esc(c.status)}</span></h4>
    <div class="mono">${sexa(c.ra, c.dec)} · ${(+c.ra).toFixed(5)} ${(+c.dec).toFixed(5)}</div>
    <div>${c.rate_arcsec_yr != null ? `${esc(c.rate_arcsec_yr)}″/yr (${Math.round(c.rate_arcsec_yr * 1000)} mas/yr; μα* ${esc(c.pmra_mas_yr ?? "?")}, μδ ${esc(c.pmdec_mas_yr ?? "?")}) toward PA ${esc(c.pa_deg)}° · ${esc(c.sep_arcsec)}″ between ${esc(c.date1)} and ${esc(c.date2)}` : "no motion measured"} · saved ${esc(c.created)}</div>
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
    const t = await api("targets.json");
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
    log("info", `Pre-computed copy of ${key} could not be used (${e.message}) — loading live data from IRSA instead.`);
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
  if ($("#source").value === "cube") p.set("src", "cube");
  if (LANG.cur !== "en") p.set("lang", LANG.cur);
  if (S.fine.on) p.set("lam", `${S.fine.lo.toFixed(3)},${S.fine.hi.toFixed(3)}`);
  if ($("#dl-dets").checked) p.set("dldet", "1");
  if (S.epochOff.size) p.set("skip", [...S.epochOff].join(","));
  const ovs = ["gaia", "allwise", "catwise", "jwst"].filter((c) => $(`#ov-${c}`).checked);
  if (ovs.length) p.set("overlay", ovs.join(","));
  return p;
}
function updateURL() { if (!$("#ra").value) return; history.replaceState(null, "", `${location.pathname}?${stateParams()}`); updateShare(); }
function updateShare() {
  const sp = stateParams(); if (API_BASE) sp.set("api", API_BASE);
  const url = `${location.origin}${location.pathname}?${sp}`;
  $("#share-url").value = url;
  $("#share-embed").value = `<iframe src="${url}&embed=1" width="640" height="760" style="border:0" title="SPHEREx Time-Domain Viewer"></iframe>`;
}
async function copy(text, btn) { try { await navigator.clipboard.writeText(text); const t = btn.textContent; btn.textContent = "Copied"; setTimeout(() => (btn.textContent = t), 1500); } catch { /* ignore */ } }

function validInputs() {
  const ra = parseFloat($("#ra").value), dec = parseFloat($("#dec").value);
  let fov = parseFloat($("#fov").value);
  if (!Number.isFinite(ra) || !Number.isFinite(dec) || dec < -90 || dec > 90) {
    log("error", "RA/Dec missing or invalid (RA in degrees 0–360, Dec −90…+90).");
    failView("notFound", "notFoundText");
    return false;
  }
  if (!Number.isFinite(fov)) fov = 4;
  const clamped = Math.min(30, Math.max(0.5, fov));
  if (clamped !== fov) log("warn", `FOV ${fov}′ is outside 0.5–30′; using ${clamped}′.`);
  $("#fov").value = clamped;
  return true;
}
function flashLoad() {
  const b = $("#load-btn"), was = b.textContent; b.textContent = t("loading"); b.disabled = true;
  setTimeout(() => { b.textContent = was; b.disabled = false; }, 1200);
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
      failView("notFound", "notFoundText");
    }
  });
  $("#q").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("#search").requestSubmit(); } });
  $$(".presets button[data-preset]").forEach((b) => b.addEventListener("click", async () => {
    const key = b.dataset.preset, p = PRESETS[key]; if (!p) return;
    $("#q").value = p.label; await resolveQuery(null, p);
    if ($("#usebench").checked && S.bench[key]) loadBenchmark(key); else load();
  }));
  $("#measure").addEventListener("click", toggleMeasure);
  $("#probe").addEventListener("click", () => toggleProbe());
  $("#find-movers").addEventListener("click", findMovers);
  $("#mv-close").addEventListener("click", closeMovers);
  $("#export-btn").addEventListener("click", () => { $("#export-panel").hidden = !$("#export-panel").hidden; $("#export-btn").classList.toggle("on", !$("#export-panel").hidden); });
  $("#ex-go").addEventListener("click", exportAnimation);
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
  for (const id of ["#ov-gaia", "#ov-allwise", "#ov-catwise", "#ov-jwst"]) $(id).addEventListener("change", () => { refreshCatalogs(); render(); updateURL(); });
  $("#jwst-load").addEventListener("click", () => loadJwst(true));
  for (const id of ["#sp-bin", "#sp-log", "#sp-color"]) $(id).addEventListener("input", drawSpectrum);
  $("#lc-norm").addEventListener("input", drawLightcurve);
  $("#ex-flagged").addEventListener("input", fillTable);
  $$(".sky-jw").forEach((b) => b.addEventListener("change", applyJwstHips));
  $("#sky-jw-op").addEventListener("input", applyJwstHips);
  $("#sky-jw-fp").addEventListener("change", () => {
    if ($("#sky-jw-fp").checked && S.result && !S.jwst) loadJwst();
    if (S.aladin) updateAladin();
  });
  $("#hips").addEventListener("change", () => {
    if (!S.aladin) return;
    try { (S.aladin.setBaseImageLayer || S.aladin.setImageSurvey).call(S.aladin, hipsURL($("#hips").value)); log("info", `Sky context survey: ${$("#hips").selectedOptions[0].text}`); }
    catch (e) { log("warn", `Sky context: could not switch survey — ${e.message}`); }
  });
  $$(".tab").forEach((t) => t.addEventListener("click", () => {
    $$(".tab").forEach((x) => x.classList.toggle("active", x === t));
    $$(".panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${t.dataset.tab}`));
    if (t.dataset.tab === "sky") { initAladin(); if (S.result && !S.jwst && $("#sky-jw-fp").checked && S.aladin) loadJwst(); skyJwstNote(); }
    if (t.dataset.tab === "jwst") { if (S.result && !S.jwst) loadJwst(); else renderJwst(); }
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
    cv.addEventListener("click", (e) => {
      if (!S.result || !S.frames.length) return;
      if (S.measure.on) measureClick(...cursorPix(e), e.shiftKey);
      else if (S.probeOn) probeClick(...cursorPix(e), e.shiftKey || !$("#snap").checked);
    });
    cv.addEventListener("dblclick", (e) => {
      if (!S.result || S.measure.on || S.probeOn) return;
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
  if (q.get("src") === "cube") $("#source").value = "cube";
  if (q.has("lam")) { const [lo, hi] = q.get("lam").split(",").map(Number); if (Number.isFinite(lo) && Number.isFinite(hi)) { setFine(lo, hi); S.fine.on = true; $("#fine-on").checked = true; $("#fine-box").hidden = false; } }
  $("#dl-dets").checked = q.get("dldet") === "1";
  S.skipFromURL = (q.get("skip") || "").split(",").filter((x) => x !== "").map(Number);
  $("#speed-out").textContent = `${$("#speed").value} fps`;
  $("#bindays-wrap").hidden = $("#group").value !== "bin"; $("#sumn-wrap").hidden = $("#mathmode").value !== "sum";
  if (q.has("det")) S.dets = new Set(q.get("det").split(",").map(Number).filter((d) => d >= 1 && d <= 6));
  for (const c of (q.get("overlay") || "").split(",")) if ($(`#ov-${c}`)) $(`#ov-${c}`).checked = true;
  if (q.has("ra") && q.has("dec")) { $("#ra").value = q.get("ra"); $("#dec").value = q.get("dec"); load(); }
  else if (q.has("q")) { $("#q").value = q.get("q"); try { await resolveQuery(q.get("q")); if (validInputs()) load(); } catch (e) { setProgress(false); log("error", e.message); failView("notFound", "notFoundText"); } }
  else if (q.has("target") && PRESETS[q.get("target")]) { const k = q.get("target"); await resolveQuery(null, PRESETS[k]); if ($("#usebench").checked && S.bench[k]) loadBenchmark(k); else load(); }
}

window.addEventListener("error", (e) => log("error", `Page error: ${e.message}`));
window.addEventListener("unhandledrejection", (e) => log("error", `Page error: ${e.reason && e.reason.message || e.reason}`));
$("#log-clear").addEventListener("click", () => { LOG.entries = []; LOG.unread = 0; renderLog(); });
$("#log-copy").addEventListener("click", (e) => copy(LOG.entries.map((x) => `${x.t} ${x.level.toUpperCase()} ${x.msg}`).join("\n"), e.target));
renderLog();
wire();
wireFine();
wireTour();
S.emptyIntro = $("#empty").innerHTML;
i18nCollect();
$("#lang").innerHTML = Object.entries(window.LANGS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("");
$("#lang").addEventListener("change", () => { applyLang($("#lang").value); updateURL(); });
applyLang(LANG.cur);
if (API_BASE) log("info", `Using server ${API_BASE} (open the page with ?api= to go back to this computer's server).`);
(async () => { await loadTargets(); loadCandidates(); fromURL(); maybeAutoTour(); })();

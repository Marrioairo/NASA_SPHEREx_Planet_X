"""
Core SPHEREx data access and processing for SPHEREx Time-Domain Viewer.

Pipeline for one request (ra, dec, fov):
  1. SIA query of every configured SPHEREx collection at the target position.
  2. Download a small FITS cutout of each spectral image from IRSA (cached on disk).
  3. For each cutout: subtract the zodiacal-light model, mask bad flags, reproject onto a
     common north-up tangent-plane grid centred on the target, measure aperture
     photometry at the target and read its wavelength from the spectral WCS.
  4. Group exposures into epochs (time gaps) and build inverse-variance coadds for each
     (epoch, detector). The browser then combines detectors, blinks, adds, subtracts.
"""
from __future__ import annotations

import base64
import bisect
import concurrent.futures as cf
import hashlib
import io
import json
import math
import os
import re
import threading
import time
import warnings
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field

import numpy as np
import requests
from astropy.io import fits
from astropy.io.votable import parse as parse_votable
from astropy.time import Time
from astropy.wcs import WCS, FITSFixedWarning

warnings.simplefilter("ignore", FITSFixedWarning)
warnings.filterwarnings("ignore", category=RuntimeWarning)

HERE = os.path.dirname(os.path.abspath(__file__))
UA = {"User-Agent": "SPHEREx-TimeDomain-Viewer/1.0 (NASA Space Apps)"}


# ----------------------------------------------------------------------------- config
class Config:
    def __init__(self, path=os.path.join(HERE, "config.json")):
        self.path = path
        self.lock = threading.Lock()
        self.reload()
        self._last_discover = 0.0

    def reload(self):
        with open(self.path) as f:
            self.data = json.load(f)
        self.collections = list(self.data["collections"])

    def __getitem__(self, k):
        return self.data[k]

    def discover(self, force=False):
        """Append any new SPHEREx SIA collection published by IRSA (new data releases)."""
        if not self.data.get("auto_discover"):
            return self.collections
        hrs = self.data.get("discover_interval_hours", 12)
        if not force and time.time() - self._last_discover < hrs * 3600:
            return self.collections
        self._last_discover = time.time()
        if not force:  # never make a user wait on discovery: run it in the background
            threading.Thread(target=self.discover, kwargs=dict(force=True), daemon=True).start()
            return self.collections
        try:
            from astroquery.ipac.irsa import Irsa

            tab = Irsa.list_collections(servicetype="SIA", filter="spherex")
            names = [str(c) for c in tab["collection"]]
        except Exception:
            return self.collections
        excl = set(self.data.get("exclude_collections", []))
        new = [n for n in names if n not in self.collections and n not in excl]
        if new:
            # newest releases first: dr > qr, larger number first
            def rank(n):
                kind = 0 if "_dr" in n else 1
                num = "".join(ch for ch in n.split("_")[1] if ch.isdigit()) or "0"
                return (kind, -int(num), "deep" in n)

            with self.lock:
                self.collections = sorted(set(self.collections) | set(new), key=rank)
        return self.collections


CFG = Config()


# ----------------------------------------------------------------------------- cache
class DiskCache:
    def __init__(self, root, max_gb):
        self.root = root if os.path.isabs(root) else os.path.join(HERE, root)
        os.makedirs(self.root, exist_ok=True)
        self.max_bytes = max_gb * 1e9

    def _path(self, key):
        h = hashlib.sha1(key.encode()).hexdigest()
        return os.path.join(self.root, h[:2], h + ".bin")

    def has(self, key):
        return os.path.exists(self._path(key))

    def get(self, key, max_age=None):
        p = self._path(key)
        if os.path.exists(p):
            if max_age is not None and time.time() - os.path.getmtime(p) > max_age:
                return None
            if max_age is None:
                os.utime(p)
            with open(p, "rb") as f:
                return f.read()
        return None

    def put(self, key, data):
        p = self._path(key)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        tmp = p + ".tmp%d" % threading.get_ident()
        with open(tmp, "wb") as f:
            f.write(data)
        os.replace(tmp, p)

    def prune(self):
        files = []
        for d, _, fs in os.walk(self.root):
            for fn in fs:
                p = os.path.join(d, fn)
                st = os.stat(p)
                files.append((st.st_atime, st.st_size, p))
        total = sum(f[1] for f in files)
        for _, size, p in sorted(files):
            if total <= self.max_bytes:
                break
            os.remove(p)
            total -= size


CACHE = DiskCache(CFG["cache_dir"], CFG["cache_max_gb"])
SESSION = requests.Session()
SESSION.headers.update(UA)
# enough pooled keep-alive connections for all download threads (default pool is 10 → reconnect + TLS each time)
_ADAPTER = requests.adapters.HTTPAdapter(pool_connections=8, pool_maxsize=64, max_retries=0)
SESSION.mount("https://", _ADAPTER)
SESSION.mount("http://", _ADAPTER)


RETRYABLE = {429, 500, 502, 503, 504}
_HOST_PAUSE: dict = {}  # host -> time until which we back off (shared by all threads)
_HOST_SEM: dict = {}    # host -> semaphore limiting simultaneous requests to busy archives
_SEM_LOCK = threading.Lock()


def _host(url):
    return requests.utils.urlparse(url).netloc


def _sem(host):
    with _SEM_LOCK:
        if host not in _HOST_SEM:
            n = CFG.data.get("max_concurrent_per_host", 8)
            _HOST_SEM[host] = threading.BoundedSemaphore(n)
        return _HOST_SEM[host]


def http_get(url, timeout=90, retries=4, cache=True, max_age=None):
    """GET with disk cache, a per-host concurrency limit and polite retries: on 429/5xx or a dropped
    connection it waits (exponential back-off + jitter, honouring Retry-After) and pauses the whole host
    briefly so the other download threads slow down too instead of hammering a busy archive."""
    if cache:
        hit = CACHE.get(url, max_age=max_age)
        if hit is not None:
            return hit
    host, err = _host(url), None
    for i in range(retries):
        wait = _HOST_PAUSE.get(host, 0) - time.time()
        if wait > 0:
            time.sleep(min(wait, 30))
        try:
            with _sem(host):
                r = SESSION.get(url, timeout=timeout)
            if r.status_code in RETRYABLE:
                ra = r.headers.get("Retry-After", "")
                delay = float(ra) if ra.isdigit() else min(30.0, 2.0 * 2 ** i)
                delay *= 0.75 + 0.5 * np.random.random()
                _HOST_PAUSE[host] = max(_HOST_PAUSE.get(host, 0), time.time() + delay)
                err = requests.HTTPError(f"{r.status_code} {r.reason} (archive busy)", response=r)
                continue
            r.raise_for_status()  # other 4xx: not worth retrying
            if cache:
                CACHE.put(url, r.content)
            return r.content
        except requests.HTTPError as e:
            if e.response is not None and e.response.status_code not in RETRYABLE:
                raise
            err = e
        except (requests.ConnectionError, requests.Timeout) as e:
            err = e
            time.sleep(min(30.0, 2.0 * 2 ** i) * (0.75 + 0.5 * np.random.random()))
    raise err


# ----------------------------------------------------------------------------- helpers
def detector_from_wavelength(um):
    best, dist = None, 1e9
    for d, rng in CFG["detectors"].items():
        if rng["min_um"] <= um <= rng["max_um"]:
            return int(d)
        dd = min(abs(um - rng["min_um"]), abs(um - rng["max_um"]))
        if dd < dist:
            best, dist = int(d), dd
    return best


def flag_names(header):
    names = {}
    for k in header.keys():
        if k.startswith("MSKN"):
            try:
                names[int(k[4:])] = str(header[k])
            except ValueError:
                pass
    if not names:  # documented defaults
        names = {0: "TRANSIENT", 1: "OVERFLOW", 2: "SUR_ERROR", 6: "NONFUNC", 7: "DICHROIC",
                 9: "MISSING_DATA", 10: "HOT", 11: "COLD", 12: "FULLSAMPLE", 14: "PHANMISS",
                 15: "NONLINEAR", 17: "PERSIST", 19: "OUTLIER", 20: "CROSSTALK", 21: "SOURCE",
                 22: "GHOST", 23: "GHOST_FPA", 24: "GHOST_EXT", 25: "STREAK", 26: "BLOOM",
                 27: "SNOWBALL", 28: "HALO"}
    return names


def decode_flags(value, names):
    value = int(value)
    return [names.get(b, "BIT%d" % b) for b in range(32) if value & (1 << b)]


def target_wcs(ra, dec, fov_arcmin):
    pix = CFG["pixel_scale_arcsec"] / 3600.0
    n = int(math.ceil(fov_arcmin * 60.0 / CFG["pixel_scale_arcsec"]))
    n = max(n | 1, 11)  # odd, so the target sits on a pixel centre
    w = WCS(naxis=2)
    w.wcs.ctype = ["RA---TAN", "DEC--TAN"]
    w.wcs.crval = [ra, dec]
    w.wcs.crpix = [(n + 1) / 2.0, (n + 1) / 2.0]
    w.wcs.cdelt = [-pix, pix]
    return w, (n, n)


def b64_f32(a):
    a = np.ascontiguousarray(a, dtype="<f4")
    return base64.b64encode(a.tobytes()).decode()


def b64_u8(a):
    return base64.b64encode(np.ascontiguousarray(a, dtype=np.uint8).tobytes()).decode()


# ----------------------------------------------------------------------------- SIA & circuit breaker
# When every release fails because the archive is busy or down, stop asking for a short while: users get the
# saved searches (or the DR1 cube) at once instead of tying up a worker thread on time-outs.
_SIA_CIRCUIT = {
    "state": "CLOSED",      # "CLOSED" (normal), "OPEN" (do not ask), "HALF-OPEN" (cool-down over: try again)
    "failures": 0,
    "last_failure": 0.0,
    "cooldown_sec": 30.0,
    "last_error": None,
}
_CIRCUIT_LOCK = threading.Lock()


def sia_circuit_status():
    with _CIRCUIT_LOCK:
        if _SIA_CIRCUIT["state"] == "OPEN" and time.time() - _SIA_CIRCUIT["last_failure"] > _SIA_CIRCUIT["cooldown_sec"]:
            _SIA_CIRCUIT["state"] = "HALF-OPEN"
        return dict(_SIA_CIRCUIT)


def _record_sia_failure(err_msg):
    with _CIRCUIT_LOCK:
        _SIA_CIRCUIT.update(state="OPEN", failures=_SIA_CIRCUIT["failures"] + 1, last_failure=time.time(),
                            last_error=str(err_msg)[:200])


def _record_sia_success():
    with _CIRCUIT_LOCK:
        _SIA_CIRCUIT.update(state="CLOSED", failures=0, last_error=None)


def sia_query(ra, dec, radius_deg=1.0 / 3600):
    """Return a list of exposures (dicts) overlapping (ra, dec) in all collections."""
    circuit = sia_circuit_status()
    is_open = circuit["state"] == "OPEN"
    cols = list(CFG.collections if is_open else CFG.discover())
    out, seen = [], set()

    def fetch(coll):
        url = (f"{CFG['sia_url']}?COLLECTION={coll}"
               f"&POS=CIRCLE+{ra:.7f}+{dec:.7f}+{radius_deg:.7f}&RESPONSEFORMAT=VOTABLE")
        try:
            if is_open:
                raise RuntimeError(f"archive busy, not asked again yet: {circuit['last_error']}")
            raw = http_get(url, timeout=(10, CFG.data.get("sia_timeout_s", 45)),
                           retries=CFG.data.get("sia_retries", 2), cache=True,
                           max_age=CFG.data.get("sia_cache_hours", 3) * 3600)
            return read_votable(raw), None
        except Exception as e:
            stale = CACHE.get(url)  # IRSA busy: an older answer for the same search is better than nothing
            if stale is not None:
                try:
                    return read_votable(stale), f"{e} — using the last saved search result"
                except Exception:
                    pass
            return None, str(e)

    # all releases at once: one slow or failing release (e.g. a 502 from IRSA) no longer blocks the others
    with ThreadPoolExecutor(max_workers=max(1, len(cols))) as ex:
        answers = list(ex.map(fetch, cols))
    if not is_open:
        errs = [err for _, err in answers]
        if any(e is None for e in errs):  # at least one release answered: the archive is up
            _record_sia_success()
        elif errs and all(is_retryable_error(e) for e in errs):
            _record_sia_failure(errs[0])
    LAST_SIA.clear()
    for coll, (tab, err) in zip(cols, answers):  # config order = newest release first wins duplicates
        if tab is None:
            print("SIA failed for", coll, err)
            LAST_SIA[coll] = dict(error=err)
            continue
        if err:
            print("SIA for", coll, err)
        col = column_finder(tab)
        LAST_SIA[coll] = dict(columns=list(tab.colnames), rows=len(tab), mapped={k: col(*v) for k, v in SIA_ALIASES.items()},
                              **({'note': err} if err else {}))
        c_acc = col(*SIA_ALIASES["access_url"])
        if c_acc is None:
            print("SIA: no access_url-like column in", coll, tab.colnames)
            continue
        c_type, c_fmt = col(*SIA_ALIASES["dataproduct_type"]), col(*SIA_ALIASES["access_format"])
        c_tmin, c_tmax = col(*SIA_ALIASES["t_min"]), col(*SIA_ALIASES["t_max"])
        c_emin, c_emax = col(*SIA_ALIASES["em_min"]), col(*SIA_ALIASES["em_max"])
        c_band, c_obs, c_exp = col(*SIA_ALIASES["bandpass"]), col(*SIA_ALIASES["obs_id"]), col(*SIA_ALIASES["t_exptime"])

        def val(row, c, default=float("nan")):
            if c is None:
                return default
            v = row[c]
            if np.ma.is_masked(v):
                return default
            return v.decode() if isinstance(v, bytes) else v

        for row in tab:
            acc = str(val(row, c_acc, ""))
            fmt = str(val(row, c_fmt, "")).lower()
            if not acc or (".fits" not in acc.lower() and "fits" not in fmt):
                continue
            dtype = str(val(row, c_type, "")).lower()
            if dtype not in ("image", "cube", "", "nan", "--"):
                continue
            tmin = float(val(row, c_tmin))
            tmax = float(val(row, c_tmax, tmin))
            if not np.isfinite(tmax):
                tmax = tmin
            em_min = float(val(row, c_emin)) * 1e6
            em_max = float(val(row, c_emax)) * 1e6
            det = None
            band = str(val(row, c_band, ""))
            digits = [ch for ch in band if ch.isdigit()]
            if digits and 1 <= int(digits[-1]) <= 6:
                det = int(digits[-1])
            if det is None and np.isfinite(em_min) and np.isfinite(em_max):
                det = detector_from_wavelength(0.5 * (em_min + em_max))
            if det is None:
                det = detector_from_name(acc)
            if det is None:
                continue
            key = (round(tmin * 86400) if np.isfinite(tmin) else acc.split("/")[-1], det)
            if key in seen:  # same exposure in an older / superseded release
                continue
            seen.add(key)
            tmid = 0.5 * (tmin + tmax)
            out.append(dict(
                obs_id=str(val(row, c_obs, os.path.basename(acc.split("?")[0]))),
                access_url=acc, collection=coll, t_mjd=tmid,
                t_iso=Time(tmid, format="mjd").isot[:19] if np.isfinite(tmid) else "",
                exptime=float(val(row, c_exp)) if c_exp else None,
                em_min_um=em_min, em_max_um=em_max, detector=det,
            ))
    out.sort(key=lambda r: r["t_mjd"])
    return out


SIA_ALIASES = {
    "access_url": ("access_url", "accessurl", "access_uri", "url", "uri", "download_url", "datalink_url"),
    "access_format": ("access_format", "format", "content_type"),
    "dataproduct_type": ("dataproduct_type", "dataproducttype", "type"),
    "t_min": ("t_min", "time_bounds_lower", "mjd_start", "mjd", "obs_start", "date_obs_mjd"),
    "t_max": ("t_max", "time_bounds_upper", "mjd_end", "obs_end"),
    "em_min": ("em_min", "energy_bounds_lower", "wavelength_min"),
    "em_max": ("em_max", "energy_bounds_upper", "wavelength_max"),
    "bandpass": ("energy_bandpassname", "bandpassname", "band", "detector", "filter"),
    "obs_id": ("obs_id", "obsid", "obs_publisher_did", "filename"),
    "t_exptime": ("t_exptime", "exptime", "exposure_time"),
}
LAST_SIA: dict = {}


def read_votable(raw):
    """Parse a VOTable using FIELD names (not IDs). Raises with IRSA's message for error responses."""
    vt = parse_votable(io.BytesIO(raw))
    for res in vt.resources:
        for info in list(getattr(res, "infos", [])):
            if info.name == "QUERY_STATUS" and str(info.value).upper() == "ERROR":
                raise RuntimeError(f"IRSA error: {info.content or info.value}")
    for info in list(getattr(vt, "infos", [])):
        if info.name == "QUERY_STATUS" and str(info.value).upper() == "ERROR":
            raise RuntimeError(f"IRSA error: {info.content or info.value}")
    t = vt.get_first_table()
    return t.to_table(use_names_over_ids=True)


def column_finder(tab):
    """Case-insensitive column lookup that also matches 'xxx.access_url' or 'col_access_url' style names."""
    norm = {}
    for c in tab.colnames:
        k = c.lower()
        norm.setdefault(k, c)
        norm.setdefault(k.split(".")[-1], c)
        for pre in ("col_", "c_"):
            if k.startswith(pre):
                norm.setdefault(k[len(pre):], c)

    def find(*names):
        for n in names:
            if n.lower() in norm:
                return norm[n.lower()]
        return None
    return find


def detector_from_name(url):
    import re
    m = re.search(r"[_\-]D([1-6])[_\-.]", url.split("/")[-1], re.I)
    return int(m.group(1)) if m else None


def cutout_url(access_url, ra, dec, size_deg):
    if access_url.startswith("/"):
        access_url = CFG["irsa_base"] + access_url
    base = access_url.split("?")[0]
    return f"{base}?center={ra:.7f},{dec:.7f}d&size={size_deg:.5f}"


# ----------------------------------------------------------------------------- cutout fetching
SIZE_BUCKETS = [0.05, 0.07, 0.09, 0.12, 0.16, 0.22, 0.30, 0.40, 0.55, 0.75]  # degrees
SNAP_DEG = 0.01


def cutout_plan(ra, dec, fov_arcmin):
    """Snap the cutout centre to a 0.01° grid and round the size up to a bucket, so that small re-centring
    and FOV changes hit cutouts already in the disk cache instead of downloading them again."""
    cosd = max(math.cos(math.radians(dec)), 0.05)
    sdec = round(dec / SNAP_DEG) * SNAP_DEG
    sra = (round(ra * cosd / SNAP_DEG) * SNAP_DEG / cosd) % 360
    off = max(abs((ra - sra + 180) % 360 - 180) * cosd, abs(dec - sdec))
    pix = CFG["pixel_scale_arcsec"] / 3600
    need = fov_arcmin / 60.0 * 1.42 + 2 * off + 10 * pix  # rotation (√2) + centre offset + small margin
    return sra, sdec, need


def fetch_cutout(access_url, ra, dec, fov_arcmin, stats=None, cache_only=False):
    sra, sdec, need = cutout_plan(ra, dec, fov_arcmin)
    sizes = [b for b in SIZE_BUCKETS if b >= need] or [round(need, 3)]
    for b in sizes:  # any cached cutout that is big enough will do
        url = cutout_url(access_url, sra, sdec, b)
        if CACHE.has(url):
            data = CACHE.get(url)
            if data is not None:
                if stats is not None:
                    stats["cache_hits"] += 1
                return data
    if cache_only:
        return None
    url = cutout_url(access_url, sra, sdec, sizes[0])
    data = http_get(url, timeout=(10, 120), retries=2)
    if stats is not None:
        stats["bytes"] += len(data)
        stats["downloads"] += 1
    return data


# ----------------------------------------------------------------------------- per exposure
SATURATION_FLAGS = {"OVERFLOW", "SUR_ERROR", "NONLINEAR", "PERSIST", "MISSING_DATA"}


def aperture_phot(img, var, bad, x, y, r_ap=2.0, r_in=4.0, r_out=7.0):
    ny, nx = img.shape
    yy, xx = np.mgrid[0:ny, 0:nx]
    rr = np.hypot(xx - x, yy - y)
    good = np.isfinite(img) & ~bad
    ap = (rr <= r_ap)
    an = (rr >= r_in) & (rr <= r_out) & good
    if ap.sum() == 0 or an.sum() < 5:
        return np.nan, np.nan, 1.0
    bg = np.nanmedian(img[an])
    apg = ap & good
    badfrac = float(1 - apg.sum() / ap.sum())
    if apg.sum() < 0.6 * ap.sum():
        return np.nan, np.nan, badfrac
    flux = np.nansum(img[apg] - bg) * ap.sum() / apg.sum()
    err = math.sqrt(np.nansum(var[apg]) + ap.sum() ** 2 * np.nanvar(img[an]) / an.sum())
    return float(flux), float(err), badfrac


def open_cutout(raw):
    """Open a SPHEREx cutout: zodi-subtracted image, variance, flags, bad-pixel mask, WCS."""
    hdul = fits.open(io.BytesIO(raw))
    ext = {h.name.upper().rstrip("0123456789"): h for h in hdul}
    h_img = ext.get("IMAGE") or ext.get("SCI") or next(
        h for h in hdul if getattr(h, "data", None) is not None and getattr(h.data, "ndim", 0) == 2)
    hdr = h_img.header
    img = h_img.data.astype(np.float64)
    var = ext["VARIANCE"].data.astype(np.float64) if "VARIANCE" in ext else np.full_like(img, np.nan)
    flags = ext["FLAGS"].data.astype(np.int64) if "FLAGS" in ext else np.zeros(img.shape, np.int64)
    fnames = flag_names(ext["FLAGS"].header) if "FLAGS" in ext else flag_names({})
    if "ZODI" in ext:
        img = img - ext["ZODI"].data
    badmask = 0
    for b in CFG["bad_flag_bits"]:
        badmask |= (1 << b)
    return hdul, hdr, img, var, flags, fnames, (flags & badmask) != 0, WCS(hdr)


def phot_at(hdul, hdr, img, var, flags, fnames, bad, w, ra, dec, exp):
    """Aperture photometry, flags and wavelength (linear-variable filter) at one sky position."""
    x, y = w.world_to_pixel_values(ra, dec)
    x, y = float(x), float(y)
    xi, yi = int(round(x)), int(round(y))
    inside = 0 <= xi < img.shape[1] and 0 <= yi < img.shape[0]
    cflag = int(np.bitwise_or.reduce(flags[max(yi - 1, 0):yi + 2, max(xi - 1, 0):xi + 2].ravel())) if inside else 0
    wl, bw = np.nan, np.nan
    try:
        sw = WCS(hdr, fobj=hdul, key="W")
        sw.sip = None
        res = sw.pixel_to_world_values(x, y)
        wl, bw = float(res[0]), float(res[1])
        if str(sw.wcs.cunit[0]).lower() in ("m", "meter"):
            wl, bw = wl * 1e6, bw * 1e6
    except Exception:
        pass
    if not np.isfinite(wl):
        wl = 0.5 * (exp["em_min_um"] + exp["em_max_um"])
    flux, ferr, apbad = aperture_phot(img, var, bad, x, y) if inside else (np.nan, np.nan, 1.0)
    return dict(wl=wl, bw=bw, flux=flux, ferr=ferr, apbad=apbad, cflag=cflag, inside=inside,
                flags=decode_flags(cflag, fnames))


def process_exposure(exp, ra, dec, out_w, shape, fov_arcmin, stats=None):
    """Download + reproject one exposure. Returns dict with arrays or raises."""
    from reproject import reproject_interp

    raw = fetch_cutout(exp["access_url"], ra, dec, fov_arcmin, stats)
    hdul, hdr, img, var, flags, fnames, bad, w = open_cutout(raw)
    with hdul:
        ph = phot_at(hdul, hdr, img, var, flags, fnames, bad, w, ra, dec, exp)
        wl, bw, flux, ferr, apbad, cflag = ph["wl"], ph["bw"], ph["flux"], ph["ferr"], ph["apbad"], ph["cflag"]
        bunit = str(hdr.get("BUNIT", "MJy/sr"))
        meta = dict(version=str(hdul[0].header.get("VERSION", "")), psf_fwhm=hdr.get("PSF_FWHM"),
                    bunit=bunit)

        im = np.where(bad, np.nan, img)
        r_img, foot = reproject_interp((im, w), out_w, shape_out=shape, order="bilinear")
        r_var, _ = reproject_interp((np.where(bad, np.nan, var), w), out_w, shape_out=shape, order="bilinear")
        r_bad, _ = reproject_interp((bad.astype(float), w), out_w, shape_out=shape, order="nearest-neighbor")
    r_img[foot == 0] = np.nan
    return dict(img=r_img.astype(np.float32), var=r_var.astype(np.float32), bad=np.nan_to_num(r_bad) > 0.5,
                wavelength_um=wl, bandwidth_um=bw, flux=flux, flux_err=ferr, ap_bad_frac=apbad,
                center_flags=decode_flags(cflag, fnames), center_flag_value=cflag, **meta)


# ----------------------------------------------------------------------------- grouping & coadds
def assign_epochs(times, gap_days, mode="epoch", bin_days=1.0):
    times = np.asarray(times)
    if len(times) == 0:
        return np.array([], int)
    order = np.argsort(times)
    labels = np.zeros(len(times), int)
    if mode == "exposure":
        labels[order] = np.arange(len(times))
        return labels
    cur, start = 0, times[order[0]]
    prev = start
    for i in order:
        t = times[i]
        if mode == "epoch" and t - prev > gap_days:
            cur += 1
        elif mode == "bin" and t - start >= bin_days:
            cur += 1
            start = t
        labels[i] = cur
        prev = t
    return labels


def robust_stats(a):
    v = a[np.isfinite(a)]
    if v.size < 10:
        return 0.0, 1.0
    med = float(np.median(v))
    mad = float(np.median(np.abs(v - med))) * 1.4826
    return med, (mad if mad > 0 else float(np.std(v)) or 1.0)


N_CHANNELS = 17  # per detector array (SPHEREx linear-variable filters: 6 × 17 = 102 channels)


def _load_channels():
    """Official DR1 channel table: {detector: [17 rows]}. The channels are NOT evenly spaced in every array."""
    with open(os.path.join(HERE, "data", "spectral_channels.json"), encoding="utf-8") as f:
        rows = json.load(f)["channels"]
    out = {}
    for r in sorted(rows, key=lambda r: (r["detector"], r["channel"])):
        out.setdefault(r["detector"], []).append(r)
    assert len(out) == 6 and all(len(v) == N_CHANNELS for v in out.values()), "bad spectral_channels.json"
    return out


CHANNELS = _load_channels()
# neighbouring channels overlap by a few nm: the border is the middle of the overlap
_CHANNEL_EDGES = {d: [0.5 * (a["wl_max"] + b["wl_min"]) for a, b in zip(v[:-1], v[1:])] for d, v in CHANNELS.items()}


def channel_of(det, wl_um):
    """Spectral channel (0–16) of a wavelength inside a detector's band (official DR1 channel limits)."""
    edges = _CHANNEL_EDGES.get(int(det))
    if edges is None or wl_um is None or not np.isfinite(wl_um):
        return None
    return bisect.bisect_right(edges, wl_um)


def channel_center(det, ch):
    return CHANNELS[int(det)][ch]["wl"]


def coadd(items):
    imgs = np.stack([it["img"] for it in items]).astype(np.float64)
    var = np.stack([it["var"] for it in items]).astype(np.float64)
    # subtract per-exposure background so different wavelengths combine cleanly
    for k in range(len(items)):
        med, _ = robust_stats(imgs[k])
        imgs[k] -= med
    w = np.where(np.isfinite(var) & (var > 0) & np.isfinite(imgs), 1.0 / var, 0.0)
    if not np.any(w > 0):  # no variance info: plain mean
        w = np.isfinite(imgs).astype(float)
    num = np.nansum(np.where(w > 0, imgs * w, 0), axis=0)
    den = np.sum(w, axis=0)
    out = np.where(den > 0, num / np.where(den > 0, den, 1), np.nan)
    nbad = np.sum(np.stack([it["bad"] for it in items]), axis=0)
    return out.astype(np.float32), (255 * nbad / len(items)).astype(np.uint8)


# ----------------------------------------------------------------------------- jobs
@dataclass
class Job:
    id: str
    params: dict
    status: str = "queued"
    message: str = ""
    total: int = 0
    done: int = 0
    failed: int = 0
    result: dict | None = None
    created: float = field(default_factory=time.time)
    partial: dict | None = None
    partial_version: int = 0
    partial_at: int = 0
    stats: dict = field(default_factory=lambda: dict(bytes=0, downloads=0, cache_hits=0, seconds=0.0))
    ctx: dict | None = None
    lock: threading.Lock = field(default_factory=threading.Lock)


JOBS: dict[str, Job] = {}
JOB_LOCK = threading.Lock()
POOL = cf.ThreadPoolExecutor(max_workers=4)


def submit_job(params):
    key = json.dumps(params, sort_keys=True)
    jid = hashlib.sha1(key.encode()).hexdigest()[:16]
    with JOB_LOCK:
        j = JOBS.get(jid)
        fresh = time.time() - j.created < 6 * 3600 if j else False
        if j and fresh and (j.status in ("queued", "running") or (j.status == "done" and j.failed == 0)):
            return j  # a finished job with failures is re-run: good cutouts come from the cache, failed ones are retried
        j = Job(jid, params)
        JOBS[jid] = j
        # forget old jobs
        for k in [k for k, v in JOBS.items() if time.time() - v.created > 6 * 3600]:
            JOBS.pop(k, None)
    POOL.submit(run_job, j)
    return j


def job_exposures(p):
    """The exposures a job uses: SIA search + date/array filters + per-visit selection (deterministic)."""
    exps = sia_query(p["ra"], p["dec"])
    if p.get("tmin") is not None:
        exps = [e for e in exps if e["t_mjd"] >= p["tmin"]]
    if p.get("tmax") is not None:
        exps = [e for e in exps if e["t_mjd"] <= p["tmax"]]
    dets = set(p.get("detectors") or [1, 2, 3, 4, 5, 6])
    exps = [e for e in exps if e["detector"] in dets]
    n_available = len(exps)
    exps = select_exposures(exps, p.get("per_visit", 0))
    if len(exps) > CFG["max_exposures"]:  # thin evenly but keep all epochs
        idx = np.linspace(0, len(exps) - 1, CFG["max_exposures"]).astype(int)
        exps = [exps[i] for i in idx]
    return exps, n_available


PHOT_CACHE: dict = {}


def photometry_at(p, ra, dec):
    """Spectrum + light curve of ANY position in a loaded field: aperture photometry at (ra, dec) in every
    exposure of the job described by `p`, re-using the cutouts already in the disk cache."""
    key = json.dumps([p, round(ra, 5), round(dec, 5)], sort_keys=True)
    if key in PHOT_CACHE:
        return PHOT_CACHE[key]
    exps, _ = job_exposures(p)
    missing = [0]

    def one(e):
        try:
            # only cutouts already downloaded for the movie: a click never waits on the archive
            raw = fetch_cutout(e["access_url"], p["ra"], p["dec"], p["fov"], cache_only=True)
            if raw is None:
                missing[0] += 1
                return None
            hdul, hdr, img, var, flags, fnames, bad, w = open_cutout(raw)
            with hdul:
                ph = phot_at(hdul, hdr, img, var, flags, fnames, bad, w, ra, dec, e)
            if not ph["inside"]:
                return None
            return dict(obs_id=e["obs_id"], t_mjd=e["t_mjd"], t_iso=e["t_iso"], detector=e["detector"],
                        wavelength_um=ph["wl"], bandwidth_um=ph["bw"], flux=ph["flux"], flux_err=ph["ferr"],
                        center_flags=ph["flags"], ap_bad_frac=round(ph["apbad"], 3),
                        phot_ok=bool(ph["apbad"] == 0 and not set(ph["flags"]) & SATURATION_FLAGS))
        except Exception:
            return None

    with cf.ThreadPoolExecutor(max_workers=8) as ex:
        rows = [r for r in ex.map(one, exps) if r is not None]
    rows.sort(key=lambda r: r["t_mjd"])
    labels = assign_epochs([r["t_mjd"] for r in rows], CFG["epoch_gap_days"], p.get("group", "epoch"), p.get("bin_days", 1.0))
    for r, l in zip(rows, labels):
        r["epoch"] = int(l)
    out = clean_json(dict(ra=ra, dec=dec, n=len(exps), missing=missing[0], exposures=rows))
    if missing[0] == 0:  # only remember complete answers
        if len(PHOT_CACHE) > 200:
            PHOT_CACHE.clear()
        PHOT_CACHE[key] = out
    return out


def is_retryable_error(msg):
    m = str(msg).lower()
    return any(k in m for k in ("503", "502", "504", "500", "429", "busy", "timed out", "timeout", "connection"))


def select_exposures(exps, per_visit):
    """Keep at most `per_visit` exposures per (survey visit, detector), evenly spread in time.
    Each SPHEREx visit has ~17 exposures per detector (one per spectral channel); a few are enough to blink."""
    if not per_visit or per_visit <= 0 or not exps:
        return exps
    labels = assign_epochs([e["t_mjd"] for e in exps], CFG["epoch_gap_days"], "epoch")
    groups = {}
    for e, ep in zip(exps, labels):
        groups.setdefault((int(ep), e["detector"]), []).append(e)
    keep = []
    for g in groups.values():
        g.sort(key=lambda e: e["t_mjd"])
        if len(g) <= per_visit:
            keep += g
        else:
            idx = np.unique(np.linspace(0, len(g) - 1, per_visit).round().astype(int))
            keep += [g[i] for i in idx]
    keep.sort(key=lambda e: e["t_mjd"])
    return keep


def download_order(exps):
    """Round-robin over (visit, detector) so every frame gets data early (for progressive display)."""
    labels = assign_epochs([e["t_mjd"] for e in exps], CFG["epoch_gap_days"], "epoch")
    groups = {}
    for i, ep in enumerate(labels):
        groups.setdefault((int(ep), exps[i]["detector"]), []).append(i)
    # interleave visits first (det 1: visit 0,1,2…, det 2: …) so every visit shows up in the first partial view
    order, queues = [], [list(v) for _, v in sorted(groups.items(), key=lambda kv: (kv[0][1], kv[0][0]))]
    while any(queues):
        for q in queues:
            if q:
                order.append(q.pop(0))
    return order



# ----------------------------------------------------------------------------- DR1 all-sky cube (S3 / IRSA)
def run_cube(job, reason=None):
    """Build a one-frame result from the DR1 all-sky spectral cube: deep image per detector, the 102
    channels and a spectrum at the target. No time information (it is a mosaic of all visits)."""
    import deepcube as dc
    dc.CACHE = CACHE
    p = job.params
    cfgc = CFG.data.get("dr1_cube", {})
    out_w, shape = target_wcs(p["ra"], p["dec"], p["fov"])
    job.message = "Reading the SPHEREx DR1 all-sky cube (only the needed piece)…"
    job.total, job.done = 102, 0
    cube = dc.cutout_cube(cfgc.get("bases", []), p["ra"], p["dec"], out_w, shape, channel_center,
                          order=int(cfgc.get("order", 5)), log=lambda m: print(m))
    planes, wl, bad = cube["planes"], cube["wl"], cube["bad"]
    job.done = 102
    job.stats["bytes"] += int(cube["mbytes"] * 1e6)
    m = re.search(r"hips_(\d{4})(\d{2})(\d{2})", cube["url"])
    t_rel = Time(f"{m[1]}-{m[2]}-{m[3]}").mjd if m else Time.now().mjd
    host = cube["url"].split("/")[2]
    src = "AWS S3 (nasa-irsa-spherex)" if "amazonaws" in host else host
    ny, nx = shape
    cx, cy = (nx - 1) / 2.0, (ny - 1) / 2.0
    badu8 = np.where(bad, 255, 0).astype(np.uint8)
    dets = [d for d in p.get("detectors", [1, 2, 3, 4, 5, 6])]
    frames, channels, exposures = [], [], []
    for k in range(planes.shape[0]):
        img = planes[k]
        if not np.any(np.isfinite(img)):
            continue
        det, ch = k // N_CHANNELS + 1, k % N_CHANNELS
        med, sig = robust_stats(img)
        channels.append(dict(epoch=0, detector=det, channel=ch, global_channel=k, wl_center=float(wl[k]), wl=float(wl[k]),
                             n_exp=1, t_mjd=t_rel, sigma=sig, median=med, data=b64_f32(img), badfrac=b64_u8(badu8)))
        var = np.full(img.shape, 0.0, np.float32)
        flux, ferr, apbad = aperture_phot(img, var, bad, cx, cy, r_ap=3.0, r_in=6.0, r_out=10.0)
        width = CHANNELS[det][ch]["bandwidth"]
        exposures.append(dict(obs_id=f"DR1 cube tile {cube['tile']} · plane {k + 1}", collection="spherex_dr1 all-sky cube",
                              t_mjd=t_rel, t_iso=Time(t_rel, format="mjd").isot[:10], detector=det,
                              wavelength_um=float(wl[k]), bandwidth_um=width, flux=flux, flux_err=ferr, center_flags=[],
                              ap_bad_frac=round(apbad, 3), phot_ok=bool(apbad == 0 and np.isfinite(flux)), version="DR1 cube",
                              url=cube["url"], bunit=cube["bunit"], epoch=0))
    for det in dets:
        ks = [k for k in range(det * N_CHANNELS - N_CHANNELS, det * N_CHANNELS) if np.any(np.isfinite(planes[k]))]
        if not ks:
            continue
        stack = np.stack([planes[k] - robust_stats(planes[k])[0] for k in ks])
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)
            img = np.nanmean(stack, axis=0).astype(np.float32)
        med, sig = robust_stats(img)
        frames.append(dict(epoch=0, detector=int(det), n_exp=len(ks), t_mjd=t_rel, t_min=t_rel, t_max=t_rel,
                           t_iso=Time(t_rel, format="mjd").isot[:10],
                           wl_min=float(min(wl[k] for k in ks)), wl_max=float(max(wl[k] for k in ks)),
                           sigma=sig, median=med, data=b64_f32(img), badfrac=b64_u8(badu8)))
    warn = []
    if reason:
        warn.append(reason)
    warn.append(f"Showing the SPHEREx DR1 all-sky cube ({src}, HEALPix tile {cube['tile']}): every visit is combined into one "
                "deep image, so there is no time information — blinking, motion and light curves need the per-visit images "
                "from IRSA. The spectrum comes from the cube's 102 channels.")
    if cube["coverage"] < 0.999:
        warn.append(f"The field crosses the edge of cube tile {cube['tile']}: {100 * (1 - cube['coverage']):.0f}% of it is blank. "
                    "Use a smaller FOV or move the centre.")
    res = dict(params=p, grid=grid_info(out_w, shape), frames=frames, channels=channels, channels_skipped=False,
               exposures=exposures, warnings=warn, failed=[], collections=["spherex_dr1 all-sky cube"],
               bunit=cube["bunit"], mode="deep_cube", cube=dict(url=cube["url"], tile=cube["tile"], source=src,
                                                                mbytes=cube["mbytes"], seconds=cube["seconds"]))
    job.result = res
    job.status = "done"
    job.message = f"DR1 all-sky cube: {len(channels)} channels read ({cube['mbytes']} MB) from {src}."
    return res


def run_job(job: Job):
    try:
        t0 = time.time()
        job.status = "running"
        p = job.params
        ra, dec, fov = p["ra"], p["dec"], p["fov"]
        if p.get("source") == "cube":
            run_cube(job)
            return
        job.message = "Searching SPHEREx archive (SIA)…"
        exps, n_available = job_exposures(p)
        job.total = len(exps)
        job.stats["available"] = n_available
        if not exps and LAST_SIA and all(v.get("error") for v in LAST_SIA.values()):
            first = next(iter(LAST_SIA.values()))["error"].split(" (")[0]
            cfgc = CFG.data.get("dr1_cube", {})
            cube_err = None
            if cfgc.get("enabled", True) and cfgc.get("fallback_when_sia_fails", True):
                try:
                    run_cube(job, reason=f"IRSA's image search (SIA) is not answering ({first}), so the per-visit images "
                                         "could not be found. Press Load again later for the time series.")
                    return
                except Exception as e:
                    cube_err = str(e)[:300]
            job.status = "error"
            job.message = ("The NASA/IPAC IRSA archive is not answering right now "
                           f"({first}). This is on IRSA's side: try Load again in a few minutes. "
                           "The pre-computed challenge targets still work offline."
                           + (f" The DR1 all-sky cube could not be read either: {cube_err}" if cube_err else ""))
            return
        if not exps:
            errs = {c: v.get("error") or (f"columns: {v.get('columns')}" if v.get("rows") and not (v.get("mapped") or {}).get("access_url") else None)
                    for c, v in LAST_SIA.items()}
            errs = {c: e for c, e in errs.items() if e}
            job.status = "done"
            job.message = "No SPHEREx images cover this position yet." + (f" (SIA problems: {errs})" if errs else "")
            job.result = empty_result(p)
            return
        out_w, shape = target_wcs(ra, dec, fov)
        job.message = f"Downloading {len(exps)} of {n_available} SPHEREx cutouts…"
        results = [None] * len(exps)
        finished = []  # indices in completion order
        visit_of = assign_epochs([e["t_mjd"] for e in exps], CFG["epoch_gap_days"], "epoch")
        n_visits = len(set(visit_of))
        job.ctx = dict(exps=exps, results=results, finished=finished, out_w=out_w, shape=shape, visit_of=visit_of,
                       n_visits=n_visits, first_cap=min(len(exps), max(4, 3 * n_visits)))

        def work(i):
            try:
                results[i] = process_exposure(exps[i], ra, dec, out_w, shape, fov, job.stats)
            except Exception as e:
                exps[i]["error"] = str(e)[:200]
                job.failed += 1
            finally:
                with job.lock:
                    finished.append(i)
                job.done += 1

        with cf.ThreadPoolExecutor(max_workers=CFG["download_workers"]) as ex:
            list(ex.map(work, download_order(exps)))
        retry = [i for i in range(len(exps)) if results[i] is None and is_retryable_error(exps[i].get("error", ""))]
        if retry:  # the archive was busy: one slower second pass over what failed
            job.message = f"Archive busy — retrying {len(retry)} cutouts more slowly…"
            time.sleep(5)
            job.failed -= len(retry)
            job.done -= len(retry)
            for i in retry:
                exps[i].pop("error", None)
            with cf.ThreadPoolExecutor(max_workers=3) as ex:
                list(ex.map(work, retry))
        job.message = "Building coadds…"
        job.result = clean_json(assemble(p, exps, results, out_w, shape))
        job.stats["seconds"] = round(time.time() - t0, 1)
        job.result["stats"] = dict(job.stats)
        job.status = "done"
        st = job.stats
        job.message = (f"{len(job.result['exposures'])} exposures, {len(job.result['frames'])} frames · "
                       f"{st['bytes'] / 1e6:.1f} MB downloaded, {st['cache_hits']} from cache, {st['seconds']} s")
        job.ctx = None
        CACHE.prune()
    except Exception as e:
        import traceback
        traceback.print_exc()
        job.status, job.message = "error", f"{type(e).__name__}: {e}"


def partial_result(job: Job, min_new=None):
    """Coadds of whatever has arrived so far (rebuilt only when enough new exposures arrived)."""
    ctx = job.ctx
    if job.status != "running" or not ctx:
        return None
    with job.lock:
        fin = list(ctx["finished"])
    need = min_new if min_new is not None else max(4, int(0.12 * max(job.total, 1)))
    if job.partial is None:  # first view: wait until every visit has a frame (or enough cutouts arrived)
        seen = {ctx["visit_of"][i] for i in fin if ctx["results"][i] is not None}
        ready = len(seen) >= ctx["n_visits"] or len(fin) >= ctx["first_cap"]
    else:
        ready = len(fin) - job.partial_at >= need
    if ready:
        idx = sorted(i for i in fin if ctx["results"][i] is not None)
        if idx:
            exps = [ctx["exps"][i] for i in idx]
            res = [ctx["results"][i] for i in idx]
            job.partial = clean_json(assemble(job.params, exps, res, ctx["out_w"], ctx["shape"]))
            job.partial["warnings"] = []
            job.partial_version += 1
            job.partial_at = len(fin)
    return job.partial


def clean_json(o):
    """NaN/Inf are not valid JSON: turn them into null."""
    if isinstance(o, dict):
        return {k: clean_json(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [clean_json(v) for v in o]
    if isinstance(o, (float, np.floating)):
        return float(o) if math.isfinite(o) else None
    if isinstance(o, np.integer):
        return int(o)
    return o


def empty_result(p):
    out_w, shape = target_wcs(p["ra"], p["dec"], p["fov"])
    return dict(params=p, grid=grid_info(out_w, shape), frames=[], exposures=[],
                collections=CFG.collections)


def grid_info(out_w, shape):
    return dict(nx=shape[1], ny=shape[0], ra=float(out_w.wcs.crval[0]), dec=float(out_w.wcs.crval[1]),
                crpix=[float(c) for c in out_w.wcs.crpix], pixscale_arcsec=CFG["pixel_scale_arcsec"])


def assemble(p, exps, results, out_w, shape):
    good = [(e, r) for e, r in zip(exps, results) if r is not None]
    exposures = []
    for e, r in good:
        exposures.append(dict(
            obs_id=e["obs_id"], collection=e["collection"], t_mjd=e["t_mjd"], t_iso=e["t_iso"],
            detector=e["detector"], wavelength_um=r["wavelength_um"], bandwidth_um=r["bandwidth_um"],
            flux=r["flux"], flux_err=r["flux_err"], center_flags=r["center_flags"],
            ap_bad_frac=round(r["ap_bad_frac"], 3),
            # reliable photometry = no masked pixel inside the aperture and no saturation flag at the target
            phot_ok=bool(r["ap_bad_frac"] == 0 and not set(r["center_flags"]) & SATURATION_FLAGS),
            version=r["version"], url=cutout_url(e["access_url"], p["ra"], p["dec"], round(p["fov"] / 60.0 * 1.42, 4)),
            bunit=r["bunit"]))
    frames = []
    if good:
        times = [e["t_mjd"] for e, _ in good]
        labels = assign_epochs(times, CFG["epoch_gap_days"], p.get("group", "epoch"), p.get("bin_days", 1.0))
        for ep in sorted(set(labels)):
            members = [k for k in range(len(good)) if labels[k] == ep]
            for exp_i in members:
                exposures[exp_i]["epoch"] = int(ep)
            for det in sorted(set(good[k][0]["detector"] for k in members)):
                its = [good[k][1] for k in members if good[k][0]["detector"] == det]
                ts = [good[k][0]["t_mjd"] for k in members if good[k][0]["detector"] == det]
                img, badfrac = coadd(its)
                med, sig = robust_stats(img)
                frames.append(dict(
                    epoch=int(ep), detector=int(det), n_exp=len(its),
                    t_mjd=float(np.mean(ts)), t_min=float(min(ts)), t_max=float(max(ts)),
                    t_iso=Time(float(np.mean(ts)), format="mjd").isot[:10],
                    wl_min=float(np.nanmin([i["wavelength_um"] for i in its])),
                    wl_max=float(np.nanmax([i["wavelength_um"] for i in its])),
                    sigma=sig, median=med, data=b64_f32(img), badfrac=b64_u8(badfrac)))
    # fine wavelength: coadds per (visit, spectral channel) — 17 channels per array, 102 in total
    channels, ch_skipped = [], False
    if good:
        groups = {}
        for k, (e, r) in enumerate(good):
            ch = channel_of(e["detector"], r["wavelength_um"])
            if ch is not None:
                groups.setdefault((exposures[k]["epoch"], e["detector"], ch), []).append(k)
        npix = shape[0] * shape[1]
        if len(groups) * npix * 4 * 1.37 > CFG.data.get("max_channel_payload_mb", 40) * 1e6:
            ch_skipped = True  # field too large to send every channel: the browser falls back to arrays
        else:
            for (ep, det, ch), ks in sorted(groups.items()):
                its = [good[k][1] for k in ks]
                img, badfrac = coadd(its)
                med, sig = robust_stats(img)
                wls = [i["wavelength_um"] for i in its]
                channels.append(dict(epoch=int(ep), detector=int(det), channel=int(ch), global_channel=int((det - 1) * 17 + ch),
                                     wl_center=channel_center(det, ch), wl=float(np.nanmean(wls)), n_exp=len(its),
                                     t_mjd=float(np.mean([good[k][0]["t_mjd"] for k in ks])),
                                     sigma=sig, median=med, data=b64_f32(img), badfrac=b64_u8(badfrac)))
    fails = [e for e, r in zip(exps, results) if r is None]
    warn = []
    if fails:
        kinds = {}
        for e in fails:
            msg = str(e.get("error", "unknown"))
            k = "archive busy (HTTP 503/502/429)" if is_retryable_error(msg) else msg.split(" for url")[0][:120]
            kinds[k] = kinds.get(k, 0) + 1
        detail = "; ".join(f"{n} × {k}" for k, n in sorted(kinds.items(), key=lambda kv: -kv[1]))
        warn.append(f"{len(fails)} of {len(exps)} cutouts could not be downloaded ({detail}). "
                    f"The frames use the rest; press Load again later to retry only the missing ones.")
    warn += [f"SIA {c}: {v['error']} (images from this release are missing)" for c, v in LAST_SIA.items() if v.get("error")]
    warn += [f"SIA {c}: {v['note']}" for c, v in LAST_SIA.items() if v.get("note")]
    if ch_skipped:
        warn.append("Field too large to send all 102 spectral channels: the fine-wavelength selector is off. Use a smaller FOV.")
    return dict(params=p, grid=grid_info(out_w, shape), frames=frames, channels=channels, channels_skipped=ch_skipped,
                exposures=exposures, warnings=warn,
                failed=[dict(obs_id=e["obs_id"], error=e.get("error")) for e, r in zip(exps, results) if r is None],
                collections=CFG.collections, bunit=exposures[0]["bunit"] if exposures else "MJy/sr")


# ----------------------------------------------------------------------------- catalogs & names
# Each catalogue has several mirrors, tried in order; the first that answers wins.
# kinds: "tap" (ADQL query), "scs" (VO Simple Cone Search — IRSA's works even when its TAP is down),
#        "asu" (VizieR's classic URL interface, here through the Harvard CfA mirror).
VIZIER_TAP = "https://tapvizier.cds.unistra.fr/TAPVizieR/tap/sync"
VIZIER_ASU_CFA = "https://vizier.cfa.harvard.edu/viz-bin/votable"
IRSA_TAP = "https://irsa.ipac.caltech.edu/TAP/sync"
IRSA_SCS = "https://irsa.ipac.caltech.edu/SCS"
ESA_GAIA_TAP = "https://gea.esac.esa.int/tap-server/tap/sync"


def _tap(name, url, table, ra, dec, cols):
    return dict(kind="tap", name=name, url=url, table=table, ra=ra, dec=dec, cols=cols)


CATALOGS = {
    "gaia": dict(epoch=2016.0, sources=[
        _tap("ESA Gaia archive", ESA_GAIA_TAP, "gaiadr3.gaia_source", "ra", "dec",
             "ra, dec, pmra, pmdec, phot_g_mean_mag AS mag, source_id AS id, parallax AS plx"),
        dict(kind="asu", name="VizieR (CfA mirror)", url=VIZIER_ASU_CFA, source="I/355/gaiadr3",
             map=dict(ra="RA_ICRS", dec="DE_ICRS", pmra="pmRA", pmdec="pmDE", mag="Gmag", id="Source", plx="Plx")),
        _tap("CDS VizieR", VIZIER_TAP, '"I/355/gaiadr3"', "RA_ICRS", "DE_ICRS",
             "RA_ICRS AS ra, DE_ICRS AS dec, pmRA AS pmra, pmDE AS pmdec, Gmag AS mag, Source AS id, Plx AS plx"),
        dict(kind="scs", name="IRSA cone search", url=IRSA_SCS, table="gaia_dr3_source",
             map=dict(ra="ra", dec="dec", pmra="pmra", pmdec="pmdec", mag="phot_g_mean_mag", id="source_id", plx="parallax")),
    ]),
    "allwise": dict(epoch=2010.5, sources=[
        dict(kind="scs", name="IRSA cone search", url=IRSA_SCS, table="allwise_p3as_psd",
             map=dict(ra="ra", dec="dec", mag="w1mpro", mag2="w2mpro", id="designation")),
        _tap("IRSA TAP", IRSA_TAP, "allwise_p3as_psd", "ra", "dec",
             "ra, dec, w1mpro AS mag, w2mpro AS mag2, designation AS id"),
        dict(kind="asu", name="VizieR (CfA mirror)", url=VIZIER_ASU_CFA, source="II/328/allwise",
             map=dict(ra="RAJ2000", dec="DEJ2000", mag="W1mag", mag2="W2mag", id="AllWISE")),
        _tap("CDS VizieR", VIZIER_TAP, '"II/328/allwise"', "RAJ2000", "DEJ2000",
             "RAJ2000 AS ra, DEJ2000 AS dec, W1mag AS mag, W2mag AS mag2, AllWISE AS id"),
    ]),
    "catwise": dict(epoch=2015.4, sources=[
        dict(kind="scs", name="IRSA cone search", url=IRSA_SCS, table="catwise_2020",
             map=dict(ra="ra", dec="dec", mag="w1mpro", mag2="w2mpro", id="source_name")),
        _tap("IRSA TAP", IRSA_TAP, "catwise_2020", "ra", "dec",
             "ra, dec, w1mpro AS mag, w2mpro AS mag2, source_name AS id"),
        dict(kind="asu", name="VizieR (CfA mirror)", url=VIZIER_ASU_CFA, source="II/365/catwise",
             map=dict(ra="RA_ICRS", dec="DE_ICRS", mag="W1mproPM", mag2="W2mproPM", id="Name")),
        _tap("CDS VizieR", VIZIER_TAP, '"II/365/catwise"', "RA_ICRS", "DE_ICRS",
             "RA_ICRS AS ra, DE_ICRS AS dec, W1mproPM AS mag, W2mproPM AS mag2, Name AS id"),
    ]),
}


def _source_url(src, ra, dec, radius_deg, limit):
    enc = requests.compat.urlencode
    if src["kind"] == "tap":
        q = (f"SELECT TOP {limit} {src['cols']} FROM {src['table']} WHERE 1=CONTAINS(POINT('ICRS', {src['ra']}, {src['dec']}), "
             f"CIRCLE('ICRS', {ra}, {dec}, {radius_deg}))")
        return src["url"] + "?" + enc(dict(REQUEST="doQuery", LANG="ADQL", FORMAT="votable", QUERY=q))
    if src["kind"] == "scs":
        return src["url"] + "?" + enc(dict(table=src["table"], RA=f"{ra:.6f}", DEC=f"{dec:.6f}", SR=f"{radius_deg:.5f}"))
    if src["kind"] == "asu":
        return src["url"] + "?" + enc({"-source": src["source"], "-c": f"{ra:.6f} {dec:+.6f}", "-c.rd": f"{radius_deg:.5f}",
                                       "-out": ",".join(src["map"].values()), "-out.max": str(limit)})
    raise ValueError(src["kind"])


def _rows(tab, mapping=None):
    """Turn a table into [{ra, dec, mag, ...}] using either 'AS' aliases (TAP) or a column map (SCS/ASU)."""
    col = column_finder(tab)
    keys = mapping or {k.lower(): k for k in tab.colnames}
    cols = {out: col(src) for out, src in keys.items()}
    if cols.get("ra") is None or cols.get("dec") is None:
        raise RuntimeError(f"unexpected columns {tab.colnames[:12]}")
    rows = []
    for r in tab:
        d = {}
        for out, c in cols.items():
            if c is None:
                d[out] = None
                continue
            v = r[c]
            try:
                v = None if np.ma.is_masked(v) else (str(v.decode() if isinstance(v, bytes) else v) if out == "id" else float(v))
            except Exception:
                v = None
            d[out] = v
        rows.append(d)
    return rows


def cone_catalog(name, ra, dec, radius_deg, limit=3000):
    cat = CATALOGS[name]
    errors = []
    for src in cat["sources"]:
        try:
            raw = http_get(_source_url(src, ra, dec, radius_deg, limit), timeout=(8, 45), retries=1)
            tab = read_votable(raw)
            rows = _rows(tab, src.get("map"))[:limit]
        except Exception as e:
            msg = str(e)
            if "timed out" in msg.lower() or "max retries" in msg.lower() or "connection" in msg.lower():
                msg = "no response (server unreachable or timed out)"
            errors.append(f"{src['name']}: {msg[:160]}")
            continue
        return dict(catalog=name, epoch=cat["epoch"], rows=rows, source=src["name"], tried=errors)
    raise RuntimeError("all mirrors failed — " + " | ".join(errors))


SIMBAD_TAP = "https://simbad.cds.unistra.fr/simbad/sim-tap/sync"



# ------------------------------------------------------------------ JWST footprints (CADC, MAST as fallback)
# JWST observations that overlap the field, as sky polygons. Metadata only: no JWST pixels are downloaded.
CADC_TAP = "https://ws.cadc-ccda.hia-iha.nrc-cnrc.gc.ca/argus/sync"
CADC_PKG = "https://ws.cadc-ccda.hia-iha.nrc-cnrc.gc.ca/caom2ops/pkg?ID="
MAST_CAOM_TAP = "https://mast.stsci.edu/vo-tap/api/v0.1/caom/sync"
JWST_SOURCES = [
    dict(name="CADC (Canadian Astronomy Data Centre)", url=CADC_TAP, kind="cadc", queries=[
        # full query first; a reduced one in case a column name differs between CAOM versions
        "SELECT TOP {n} o.observationID AS obs_id, o.instrument_name AS instrument, o.target_name AS target, "
        "o.proposal_id AS program, p.energy_bandpassName AS filter, p.time_bounds_lower AS t_mjd, "
        "p.time_exposure AS exptime, p.position_bounds AS s_region, p.planeURI AS plane_uri, p.dataRelease AS release "
        "FROM caom2.Observation AS o JOIN caom2.Plane AS p ON o.obsID = p.obsID "
        "WHERE o.collection = 'JWST' AND p.calibrationLevel >= 3 AND p.dataProductType = 'image' "
        "AND INTERSECTS(p.position_bounds, CIRCLE('ICRS', {ra}, {dec}, {r})) = 1",
        "SELECT TOP {n} o.observationID AS obs_id, o.instrument_name AS instrument, p.energy_bandpassName AS filter, "
        "p.time_bounds_lower AS t_mjd, p.position_bounds AS s_region, p.planeURI AS plane_uri "
        "FROM caom2.Observation AS o JOIN caom2.Plane AS p ON o.obsID = p.obsID "
        "WHERE o.collection = 'JWST' AND p.calibrationLevel >= 3 "
        "AND INTERSECTS(p.position_bounds, CIRCLE('ICRS', {ra}, {dec}, {r})) = 1",
    ]),
    dict(name="MAST (STScI)", url=MAST_CAOM_TAP, kind="obscore", queries=[
        "SELECT TOP {n} obs_id, instrument_name AS instrument, target_name AS target, t_min AS t_mjd, "
        "t_exptime AS exptime, em_min, em_max, s_region "
        "FROM ivoa.obscore WHERE obs_collection = 'JWST' AND calib_level >= 3 AND dataproduct_type = 'image' "
        "AND INTERSECTS(s_region, CIRCLE('ICRS', {ra}, {dec}, {r})) = 1",
    ]),
]
JWST_INSTRUMENTS = ("NIRCAM", "NIRISS", "NIRSPEC", "MIRI", "FGS")


def parse_region(v):
    """Sky polygons from a CAOM position_bounds (array or 'ra dec ra dec …') or an ObsCore s_region
    ('POLYGON ICRS …', 'CIRCLE ICRS ra dec r', several shapes). Returns [[[ra, dec], …], …]."""
    if v is None or (np.ma.is_masked(v) if not isinstance(v, (str, bytes)) else False):
        return []
    if isinstance(v, bytes):
        v = v.decode(errors="ignore")
    if not isinstance(v, str):  # VOTable double array
        nums = [float(x) for x in np.ravel(np.ma.filled(np.ma.asarray(v, dtype=float), np.nan))]
        return _split_polys(nums)
    polys = []
    for part in re.split(r"(?i)(?=\b(?:polygon|circle|box|position)\b)", v):
        kind = (re.match(r"\s*([a-zA-Z]+)", part) or [None, "polygon"])[1].lower()
        nums = [float(x) for x in re.findall(r"[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|nan", part, flags=re.I)]
        if kind == "circle" and len(nums) >= 3:
            ra0, dec0, r = nums[:3]
            c = max(math.cos(math.radians(dec0)), 1e-6)
            polys.append([[ra0 + r * math.cos(a) / c, dec0 + r * math.sin(a)] for a in np.linspace(0, 2 * math.pi, 24, endpoint=False)])
        elif kind == "position":
            continue
        else:
            polys += _split_polys(nums)
    return polys


def _split_polys(nums):
    """Flat ra,dec list → polygons; NaN pairs separate the parts of a multi-polygon."""
    out, cur = [], []
    for k in range(0, len(nums) - 1, 2):
        a, b = nums[k], nums[k + 1]
        if not (math.isfinite(a) and math.isfinite(b)):
            if len(cur) >= 3:
                out.append(cur)
            cur = []
            continue
        cur.append([a % 360.0, b])
    if len(cur) >= 3:
        out.append(cur)
    return out


def jwst_footprints(ra, dec, radius_deg, limit=400):
    radius_deg = max(1e-4, min(radius_deg, 0.5))
    tried = []
    for src in JWST_SOURCES:
        for q in src["queries"]:
            query = q.format(n=limit, ra=f"{ra:.7f}", dec=f"{dec:.7f}", r=f"{radius_deg:.6f}")
            url = src["url"] + "?" + requests.compat.urlencode(dict(REQUEST="doQuery", LANG="ADQL", FORMAT="votable", QUERY=query))
            try:
                raw = http_get(url, timeout=(8, 60), retries=1, cache=True, max_age=12 * 3600)
                tab = read_votable(raw)
            except Exception as e:
                msg = str(e)
                if "timed out" in msg.lower() or "max retries" in msg.lower() or "connection" in msg.lower():
                    msg = "no response (server unreachable or timed out)"
                tried.append(f"{src['name']}: {msg[:160]}")
                continue
            return dict(source=src["name"], tried=tried, radius=radius_deg,
                        rows=_jwst_rows(tab, src["kind"], limit))
    raise RuntimeError("JWST footprints unavailable: " + " | ".join(tried))


def _jwst_rows(tab, kind, limit):
    col = column_finder(tab)
    get = lambda r, name: (None if col(name) is None else r[col(name)])

    def txt(v):
        if v is None or (not isinstance(v, (str, bytes)) and np.ma.is_masked(v)):
            return None
        v = v.decode(errors="ignore") if isinstance(v, bytes) else str(v)
        return v.strip() or None

    def num(v):
        try:
            return None if v is None or np.ma.is_masked(v) else float(v)
        except Exception:
            return None

    rows, seen = [], set()
    now_mjd = Time.now().mjd
    for r in tab:
        polys = parse_region(get(r, "s_region"))
        if not polys:
            continue
        obs = txt(get(r, "obs_id")) or "?"
        filt = txt(get(r, "filter"))
        if filt is None and kind == "obscore":  # ObsCore has no filter name: show the wavelength range instead
            lo, hi = num(get(r, "em_min")), num(get(r, "em_max"))
            filt = f"{lo * 1e6:.2f}–{hi * 1e6:.2f} µm" if lo and hi else None
        inst = (txt(get(r, "instrument")) or "?").upper()
        inst = next((k for k in JWST_INSTRUMENTS if k in inst.replace(" ", "")), inst.split("/")[0])
        key = (obs, filt, tuple(map(tuple, polys[0][:2])))
        if key in seen:
            continue
        seen.add(key)
        rel = get(r, "release")
        rel_txt = txt(rel)
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")  # far-future release dates ("dubious year")
                proprietary = bool(rel_txt is not None and Time(rel_txt.replace("Z", "")).mjd > now_mjd)
        except Exception:
            proprietary = False
        plane = txt(get(r, "plane_uri"))
        rows.append(dict(obs_id=obs, instrument=inst, filter=filt, target=txt(get(r, "target")),
                         program=txt(get(r, "program")), t_mjd=num(get(r, "t_mjd")), exptime=num(get(r, "exptime")),
                         polys=[[[round(a, 6), round(b, 6)] for a, b in p] for p in polys],
                         proprietary=proprietary,
                         download=(CADC_PKG + requests.utils.quote(plane, safe="")) if plane and kind == "cadc" else None))
        if len(rows) >= limit:
            break
    rows.sort(key=lambda d: (d["instrument"], d["filter"] or "", -(d["t_mjd"] or 0)))
    return rows


def resolve(q):
    """Coordinates ('08h55m10.8s -07d14m42s', '133.795 -7.245') or an object name (Simbad, with proper motion)."""
    from astropy.coordinates import SkyCoord
    import astropy.units as u

    q = q.strip()
    try:
        parts = q.replace(",", " ").split()
        if len(parts) == 2 and all(_isfloat(x) for x in parts):
            c = SkyCoord(float(parts[0]), float(parts[1]), unit="deg")
        else:
            c = SkyCoord(q, unit=(u.hourangle, u.deg))
        return dict(ra=c.ra.deg, dec=c.dec.deg, name=None, pmra=0, pmdec=0, epoch=None)
    except Exception:
        pass
    adql = ("SELECT TOP 1 b.ra, b.dec, b.pmra, b.pmdec, b.main_id FROM basic AS b JOIN ident AS i ON b.oid=i.oidref "
            f"WHERE i.id = '{q.replace(chr(39), chr(39) * 2)}'")
    try:
        url = SIMBAD_TAP + "?" + requests.compat.urlencode(dict(REQUEST="doQuery", LANG="ADQL", FORMAT="votable", QUERY=adql))
        tab = read_votable(http_get(url, timeout=(6, 20), retries=1, cache=False))
        if len(tab):
            r = tab[0]
            f = lambda v: 0.0 if np.ma.is_masked(v) else float(v)  # noqa
            return dict(ra=f(r["ra"]), dec=f(r["dec"]), pmra=f(r["pmra"]), pmdec=f(r["pmdec"]),
                        epoch=2000.0, name=str(r["main_id"]))
    except Exception:
        pass
    from astropy.utils.data import conf as data_conf
    with data_conf.set_temp("remote_timeout", 15):
        c = SkyCoord.from_name(q)  # Sesame fallback
    return dict(ra=c.ra.deg, dec=c.dec.deg, name=q, pmra=0, pmdec=0, epoch=2000.0)


def _isfloat(s):
    try:
        float(s)
        return True
    except ValueError:
        return False

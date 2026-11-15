"""SPHEREx DR1 all-sky spectral cube (HEALPix order 5) — read only the piece of sky we need.

The DR1 HiPS cube is split into HEALPix order-5 tiles; each tile is one multi-extension FITS file
(IMAGE 512×512×102, NHITS, FLAGS, SPECTRAL_CHANNELS, WCS-WAVE), about 300 MB. We never download a
whole tile: the FITS headers are read first (a few kB), then only the byte ranges that hold the
requested field, using HTTP Range requests. The files live on IRSA and, for cloud access, on the
public AWS S3 bucket nasa-irsa-spherex; the bases are tried in the order given in config.json.

IMPORTANT: this cube is a *mosaic*: every visit at a position is combined into one image. It has
no time information, so it cannot show motion or variability. It is used for a deep image and a
102-band spectrum of any position, and as a fallback when IRSA's SIA service is down.
"""
from __future__ import annotations

import concurrent.futures as cf
import math
import threading
import time
import warnings

import numpy as np
import requests
from astropy import units as u
from astropy.coordinates import ICRS
from astropy.io import fits
from astropy.wcs import WCS, FITSFixedWarning

BLOCK = 2880
_HDR_CACHE: dict[str, list] = {}
_HDR_LOCK = threading.Lock()
SESSION = requests.Session()
CACHE = None  # set by spherex.py to its DiskCache: byte ranges already read are not downloaded again


class RangeNotSupported(RuntimeError):
    pass


def http_range(url, start, end, timeout=(8, 60), retries=3):
    """Bytes [start, end] (inclusive) of a remote file. Never downloads more than asked for."""
    want = end - start + 1
    key = f"{url}#bytes={start}-{end}"
    if CACHE is not None:
        hit = CACHE.get(key)
        if hit is not None:
            return hit
    data = _http_range(url, start, end, want, timeout, retries)
    if CACHE is not None:
        CACHE.put(key, data)
    return data


def _http_range(url, start, end, want, timeout, retries):
    last = None
    for attempt in range(retries + 1):
        try:
            with SESSION.get(url, headers={"Range": f"bytes={start}-{end}"}, timeout=timeout, stream=True) as r:
                if r.status_code == 416:
                    raise EOFError("range beyond end of file")
                if r.status_code in (429, 500, 502, 503, 504):
                    raise requests.HTTPError(f"{r.status_code} {r.reason}", response=r)
                if r.status_code == 200 and start > 0:
                    raise RangeNotSupported(f"{url.split('/')[2]} ignores partial downloads (HTTP 200 to a Range request)")
                r.raise_for_status()
                buf = bytearray()
                for chunk in r.iter_content(1 << 16):
                    buf += chunk
                    if len(buf) >= want:
                        break
                return bytes(buf[:want])
        except (EOFError, RangeNotSupported):
            raise
        except requests.HTTPError as e:
            last = e
            code = e.response.status_code if e.response is not None else 0
            if code and code not in (429, 500, 502, 503, 504):
                raise
        except requests.RequestException as e:
            last = e
        time.sleep(min(8, 0.6 * 2 ** attempt))
    raise last


def tile_of(ra, dec, order=5):
    from astropy_healpix import HEALPix
    hp = HEALPix(nside=2 ** order, order="nested", frame=ICRS())
    return int(hp.lonlat_to_healpix(ra * u.deg, dec * u.deg))


def tile_path(ipix, order=5):
    return f"Norder{order}/Dir{(ipix // 10000) * 10000}/Npix{ipix}_cube.fits"


def _read_header(url, offset):
    """Header starting at byte `offset`; returns (Header, data_offset)."""
    raw = b""
    n = 0
    while True:
        chunk = http_range(url, offset + n * BLOCK * 4, offset + (n + 1) * BLOCK * 4 - 1)
        raw += chunk
        n += 1
        for k in range(0, len(raw), 80):
            if raw[k:k + 8] == b"END     " or raw[k:k + 80].rstrip() == b"END":
                hlen = int(math.ceil((k + 80) / BLOCK)) * BLOCK
                return fits.Header.fromstring(raw[:k + 80].decode("ascii", "replace")), offset + hlen
        if len(chunk) < BLOCK * 4 or n > 40:
            raise RuntimeError("FITS header without END card")


def _data_size(h):
    nax = int(h.get("NAXIS", 0))
    if nax == 0:
        return 0
    n = 1
    for i in range(1, nax + 1):
        n *= int(h[f"NAXIS{i}"])
    n = abs(int(h["BITPIX"])) // 8 * int(h.get("GCOUNT", 1)) * (int(h.get("PCOUNT", 0)) + n)
    return int(math.ceil(n / BLOCK)) * BLOCK


def layout(url, wanted=("IMAGE", "FLAGS", "NHITS", "SPECTRAL_CHANNELS")):
    """Walk the HDU headers of a remote FITS file: {EXTNAME: (header, data_offset, data_bytes)}."""
    with _HDR_LOCK:
        if url in _HDR_CACHE:
            return _HDR_CACHE[url]
    out, offset = {}, 0
    for k in range(12):
        try:
            h, doff = _read_header(url, offset)
        except EOFError:
            break
        name = str(h.get("EXTNAME", "PRIMARY" if k == 0 else f"HDU{k}")).upper()
        size = _data_size(h)
        out[name] = (h, doff, size)
        offset = doff + size
        if all(w in out for w in wanted):
            break
    if "IMAGE" not in out:
        raise RuntimeError(f"no IMAGE extension in {url}")
    with _HDR_LOCK:
        _HDR_CACHE[url] = out
    return out


def _dtype(h):
    return {8: ">u1", 16: ">i2", 32: ">i4", 64: ">i8", -32: ">f4", -64: ">f8"}[int(h["BITPIX"])]


def read_box(url, h, doff, box, workers=16):
    """Read data[..., y0:y1, x0:x1] of a 2-D or 3-D image HDU (numpy axis order) using range requests.
    box = {numpy_axis: (lo, hi)} for the two celestial axes; other axes are read in full."""
    shape = tuple(int(h[f"NAXIS{i}"]) for i in range(int(h["NAXIS"]), 0, -1))  # numpy order
    dt = np.dtype(_dtype(h))
    item = dt.itemsize
    bscale, bzero = float(h.get("BSCALE", 1.0)), float(h.get("BZERO", 0.0))
    stride = [item * int(np.prod(shape[i + 1:])) for i in range(len(shape))]

    def rng(axis, lo, hi, base):
        a = base + lo * stride[axis]
        return a, base + hi * stride[axis] - 1  # rows lo..hi-1 along `axis`, full along later axes

    def fetch(a, b):
        return np.frombuffer(http_range(url, doff + a, doff + b), dtype=dt)

    lo0, hi0 = box.get(0, (0, shape[0]))
    if 0 in box or len(shape) == 2:  # slowest axis is celestial: one contiguous range
        a, b = rng(0, lo0, hi0, 0)
        arr = fetch(a, b).reshape((hi0 - lo0,) + shape[1:])
        sl = tuple(slice(*box[i]) if i in box and i > 0 else slice(None) for i in range(1, len(shape)))
        arr = arr[(slice(None),) + sl]
    else:  # slowest axis is the spectral one: one range per plane
        lo1, hi1 = box[1]
        def plane(k):
            a, b = rng(1, lo1, hi1, k * stride[0])
            return fetch(a, b).reshape((hi1 - lo1,) + shape[2:])
        with cf.ThreadPoolExecutor(max_workers=workers) as ex:
            planes = list(ex.map(plane, range(shape[0])))
        arr = np.stack(planes)
        if 2 in box:
            arr = arr[:, :, slice(*box[2])]
    arr = arr.astype(np.float32 if dt.kind == "f" else np.int64)
    if dt.kind == "f" and (bscale != 1.0 or bzero != 0.0):
        arr = arr * bscale + bzero
    return arr


def celestial_wcs(h):
    """2-D sky WCS of the cube, whatever the axis order (the wavelength axis may use a lookup table)."""
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            return WCS(h).celestial
        except Exception:
            pass
        h2 = h.copy()
        n = int(h["NAXIS"])
        spec = [i for i in range(1, n + 1) if not str(h.get(f"CTYPE{i}", "")).upper().startswith(("RA", "DEC", "GLON", "GLAT"))]
        for i in spec:
            for key in list(h2.keys()):
                if key[-1:] == str(i) and key[:-1] in ("CTYPE", "CRVAL", "CRPIX", "CDELT", "CUNIT", "NAXIS", "CNAME"):
                    del h2[key]
                if key.startswith((f"PS{i}_", f"PV{i}_")):
                    del h2[key]
        cel = [i for i in range(1, n + 1) if i not in spec]
        hh = fits.Header()
        hh["NAXIS"] = 2
        for new_i, old_i in enumerate(cel, start=1):
            for kw in ("CTYPE", "CRVAL", "CRPIX", "CDELT", "CUNIT", "NAXIS"):
                if f"{kw}{old_i}" in h2:
                    hh[f"{kw}{new_i}"] = h2[f"{kw}{old_i}"]
            for new_j, old_j in enumerate(cel, start=1):
                for kw in ("PC", "CD"):
                    if f"{kw}{old_i}_{old_j}" in h2:
                        hh[f"{kw}{new_i}_{new_j}"] = h2[f"{kw}{old_i}_{old_j}"]
        for kw in ("RADESYS", "EQUINOX", "LONPOLE", "LATPOLE"):
            if kw in h2:
                hh[kw] = h2[kw]
        return WCS(hh)


def axes_info(h):
    """Which numpy axes are RA/Dec and which is wavelength (by CTYPE, else by size 102)."""
    n = int(h["NAXIS"])
    ctypes = [str(h.get(f"CTYPE{i}", "")).upper() for i in range(1, n + 1)]  # FITS order
    fits_spec = next((i for i, c in enumerate(ctypes) if c.startswith(("WAVE", "FREQ", "AWAV", "SPEC"))), None)
    if fits_spec is None and n == 3:
        sizes = [int(h[f"NAXIS{i}"]) for i in range(1, n + 1)]
        fits_spec = next((i for i, s in enumerate(sizes) if s == 102), 2)
    fits_cel = [i for i in range(n) if i != fits_spec]
    to_np = lambda i: n - 1 - i
    # celestial numpy axes, slower first (= the sky 'y' axis), then the faster ('x')
    return sorted(to_np(i) for i in fits_cel), (to_np(fits_spec) if fits_spec is not None else None)


def wavelengths(url, hdus, nplanes, channel_center):
    """Wavelength (µm) of every plane: SPECTRAL_CHANNELS table if readable, else the nominal channel grid."""
    if "SPECTRAL_CHANNELS" in hdus:
        try:
            h, doff, size = hdus["SPECTRAL_CHANNELS"]
            raw = http_range(url, doff, doff + max(size, BLOCK) - 1)
            tab = fits.BinTableHDU.fromstring(h.tostring().encode("ascii") + raw)
            cols = {c.lower(): c for c in tab.columns.names}
            for want in ("wavelength", "wavelength_um", "lambda", "cwave", "wave", "center_wavelength", "wl"):
                if want in cols:
                    w = np.asarray(tab.data[cols[want]], dtype=float).ravel()
                    if len(w) == nplanes and np.nanmax(w) > 0:
                        return (w * 1e6 if np.nanmax(w) < 1e-3 else w).tolist()
        except Exception:
            pass
    return [channel_center(k // 17 + 1, k % 17) for k in range(nplanes)]


def cutout_cube(bases, ra, dec, out_w, shape, channel_center, order=5, log=print):
    """Field (out_w, shape) of the DR1 cube around (ra, dec). Returns dict with planes (102, ny, nx),
    wavelengths, flags mask, nhits, source url and coverage fraction."""
    from reproject import reproject_interp

    ipix = tile_of(ra, dec, order)
    path = tile_path(ipix, order)
    errors = []
    for base in bases:
        url = base.rstrip("/") + "/" + path
        try:
            hdus = layout(url)
        except Exception as e:
            errors.append(f"{url.split('/')[2]}: {str(e)[:140]}")
            continue
        h, doff, _ = hdus["IMAGE"]
        cel_np, spec_np = axes_info(h)
        w = celestial_wcs(h)
        # tile pixels that cover the requested field (+ margin for interpolation)
        ny, nx = shape
        yy, xx = np.mgrid[0:ny:complex(0, 9), 0:nx:complex(0, 9)]
        sra, sdec = out_w.pixel_to_world_values(xx.ravel(), yy.ravel())
        px, py = w.world_to_pixel_values(sra, sdec)
        # numpy axes: cel_np[0] is the slower celestial axis (FITS y), cel_np[1] the faster (FITS x)
        size_y, size_x = int(h[f"NAXIS{int(h['NAXIS']) - cel_np[0]}"]), int(h[f"NAXIS{int(h['NAXIS']) - cel_np[1]}"])
        x0, x1 = int(max(0, math.floor(np.nanmin(px)) - 3)), int(min(size_x, math.ceil(np.nanmax(px)) + 4))
        y0, y1 = int(max(0, math.floor(np.nanmin(py)) - 3)), int(min(size_y, math.ceil(np.nanmax(py)) + 4))
        if x1 <= x0 or y1 <= y0:
            errors.append(f"{url.split('/')[2]}: field outside tile {ipix}")
            continue
        inside = np.mean((px >= 0) & (px < size_x) & (py >= 0) & (py < size_y))
        box = {cel_np[0]: (y0, y1), cel_np[1]: (x0, x1)}
        t0 = time.time()
        cube = read_box(url, h, doff, box)
        if spec_np is not None and spec_np != 0:
            cube = np.moveaxis(cube, spec_np, 0)  # → (planes, y, x)
        sub_w = w.slice((slice(y0, y1), slice(x0, x1)))
        nplanes = cube.shape[0]
        planes = np.full((nplanes, ny, nx), np.nan, np.float32)
        for k in range(nplanes):
            if not np.any(np.isfinite(cube[k])):
                continue
            planes[k], foot = reproject_interp((cube[k], sub_w), out_w, shape_out=shape, order="bilinear")
            planes[k][foot == 0] = np.nan
        bad = np.zeros(shape, bool)
        if "FLAGS" in hdus:
            try:
                fh, fdoff, _ = hdus["FLAGS"]
                fcel, fspec = axes_info(fh) if int(fh["NAXIS"]) == 3 else ([0, 1], None)
                fl = read_box(url, fh, fdoff, {fcel[0]: (y0, y1), fcel[1]: (x0, x1)})
                if fl.ndim == 3:
                    fl = np.bitwise_or.reduce(np.moveaxis(fl, fspec, 0) if fspec else fl, axis=0)
                badbits = 0
                for b in (0, 1, 2, 6, 9, 10, 11, 15, 19, 25, 26, 27):
                    badbits |= 1 << b
                fb, _ = reproject_interp((((fl & badbits) != 0).astype(float), sub_w), out_w, shape_out=shape,
                                         order="nearest-neighbor")
                bad = np.nan_to_num(fb) > 0.5
            except Exception as e:
                log(f"DR1 cube: flags not read ({e})")
        wl = wavelengths(url, hdus, nplanes, channel_center)
        nbytes = cube.nbytes
        return dict(planes=planes, wl=wl, bad=bad, url=url, tile=ipix, coverage=float(inside),
                    bunit=str(h.get("BUNIT", "MJy/sr")), seconds=round(time.time() - t0, 1),
                    mbytes=round(nbytes / 1e6, 1))
    raise RuntimeError("DR1 all-sky cube unavailable: " + " | ".join(errors))

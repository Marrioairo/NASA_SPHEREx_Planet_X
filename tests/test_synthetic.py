"""Offline end-to-end test: fake IRSA responses (SIA VOTable + SPHEREx-like MEF cutouts with a moving
source and a variable source), run the full job and the Flask API.  Run:  python -m tests.test_synthetic"""
import io
import os
import sys
import urllib.parse as up

import numpy as np
from astropy.io import fits
from astropy.io.votable.tree import Field, Resource, Table, VOTableFile
from astropy.wcs import WCS

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import spherex as sx  # noqa: E402

RA0, DEC0 = 133.795129, -7.245147
PM = (-8.1 / 3600, 0.68 / 3600)  # deg / yr, WISE 0855-like
BANDS = {1: (0.75, 1.09), 2: (1.10, 1.62), 3: (1.63, 2.41), 4: (2.42, 3.82), 5: (3.83, 4.41), 6: (4.42, 5.0)}
EXPOSURES = []
rng = np.random.default_rng(1)
for visit, mjd0 in enumerate([60800.0, 60985.0, 61170.0]):
    for k in range(4):
        for det in range(1, 7):
            lo, hi = BANDS[det]
            wl = lo * (hi / lo) ** ((k * 4 + visit + 0.5) / 17)  # different channels in each visit, like the real survey
            EXPOSURES.append(dict(obs_id=f"v{visit}k{k}D{det}", mjd=mjd0 + k * 1.3 + det * 1e-4, det=det, wl=wl,
                                  rot=rng.uniform(0, 360)))


def sia_votable():
    vot = VOTableFile()
    res = Resource(); vot.resources.append(res)
    t = Table(vot); res.tables.append(t)
    t.fields.extend([
        Field(vot, name="obs_id", ID="col_obs_id", datatype="char", arraysize="*"),
        Field(vot, name="access_url", ID="col_access_url", datatype="char", arraysize="*"),
        Field(vot, name="dataproduct_type", datatype="char", arraysize="*"),
        Field(vot, name="t_min", ID="c3", datatype="double"), Field(vot, name="t_max", datatype="double"),
        Field(vot, name="em_min", datatype="double"), Field(vot, name="em_max", datatype="double"),
    ])
    t.create_arrays(len(EXPOSURES))
    for i, e in enumerate(EXPOSURES):
        lo, hi = e["wl"] * 0.995, e["wl"] * 1.005  # per-exposure wavelength at the target (linear-variable filter)
        t.array[i] = (e["obs_id"], f"https://irsa.ipac.caltech.edu/ibe/data/spherex/fake/{e['obs_id']}.fits", "image",
                      e["mjd"], e["mjd"] + 0.001, lo * 1e-6, hi * 1e-6)
    b = io.BytesIO(); vot.to_xml(b); return b.getvalue()


def cutout(obs_id, ra, dec, size):
    e = next(x for x in EXPOSURES if x["obs_id"] == obs_id)
    n = int(size * 3600 / 6.15)
    w = WCS(naxis=2)
    w.wcs.ctype = ["RA---TAN", "DEC--TAN"]; w.wcs.crval = [ra, dec]; w.wcs.crpix = [n / 2, n / 2]
    s = 6.15 / 3600; th = np.radians(e["rot"])
    w.wcs.cd = s * np.array([[-np.cos(th), np.sin(th)], [np.sin(th), np.cos(th)]])
    yy, xx = np.mgrid[0:n, 0:n]
    img = rng.normal(0, 0.05, (n, n)) + 2.0  # zodi-ish background
    yr = 2000 + (e["mjd"] - 51544.5) / 365.25
    def star(r, d, amp):
        x, y = w.world_to_pixel_values(r, d)
        return amp * np.exp(-((xx - x) ** 2 + (yy - y) ** 2) / (2 * 0.9 ** 2))
    dt = yr - 2025.6
    img += star(RA0 + PM[0] * dt / np.cos(np.radians(DEC0)), DEC0 + PM[1] * dt, 3.0 * e["wl"])  # mover, red
    img += star(RA0 + 60 / 3600, DEC0 + 40 / 3600, 2.0)  # static star
    img += star(RA0 - 50 / 3600, DEC0 - 60 / 3600, 1.0 + 0.8 * np.sin(e["mjd"] / 40))  # variable
    flags = np.zeros((n, n), np.int32); flags[5, :] = 1 << 10  # hot row
    hdr = w.to_header(); hdr["BUNIT"] = "MJy/sr"; hdr["DETECTOR"] = e["det"]
    fh = fits.Header(); fh["MSKN0010"] = "HOT"; fh["MSKN0021"] = "SOURCE"
    hl = fits.HDUList([fits.PrimaryHDU(header=fits.Header({"VERSION": "test"})),
                       fits.ImageHDU(img.astype(np.float32), hdr, name="IMAGE"),
                       fits.CompImageHDU(flags, fh, name="FLAGS"),
                       fits.ImageHDU(np.full((n, n), 0.05 ** 2, np.float32), hdr, name="VARIANCE"),
                       fits.ImageHDU(np.full((n, n), 2.0, np.float32), hdr, name="ZODI")])
    b = io.BytesIO(); hl.writeto(b); return b.getvalue()


def fake_get(url, timeout=90, retries=3, cache=True, **kw):
    if "/SIA?" in url:
        return sia_votable() if "spherex_dr1&" in url else sia_votable()  # duplicates in 2nd coll → dedup test
    p = up.urlparse(url); q = up.parse_qs(p.query)
    ra, dec = map(float, q["center"][0].rstrip("d").split(","))
    return cutout(os.path.basename(p.path)[:-5], ra, dec, float(q["size"][0]))


def caching_fake(url, timeout=90, retries=3, cache=True, max_age=None):
    """fake network + the real disk cache, so cache reuse can be tested"""
    if cache:
        hit = sx.CACHE.get(url, max_age=max_age)
        if hit is not None:
            return hit
    data = fake_get(url)
    if cache:
        sx.CACHE.put(url, data)
    return data


def speed_tests():
    import shutil, tempfile
    sx.CACHE.root = tempfile.mkdtemp()
    sx.http_get = caching_fake
    base = dict(ra=RA0, dec=DEC0, detectors=[1, 2, 3, 4, 5, 6], group="epoch", bin_days=1.0, tmin=None, tmax=None)
    def run(**kw):
        j = sx.Job("x", dict(base, **kw)); sx.run_job(j); assert j.status == "done", j.message; return j
    j = run(fov=4.0, per_visit=1)
    assert j.total == 18, j.total  # 3 visits x 6 arrays x 1
    print("quick:", j.message)
    j = run(fov=4.0, per_visit=0)
    print("full, first time:", j.message)
    assert j.stats["downloads"] == 72 - 18 and j.stats["cache_hits"] == 18
    j = run(fov=3.0, per_visit=0)               # smaller FOV → reuse
    print("FOV 4→3:", j.message); assert j.stats["downloads"] == 0
    j = run(fov=4.0, per_visit=0, ra=RA0 + 0.003)  # recentre by ~11 arcsec → reuse
    print("recentre 11\":", j.message); assert j.stats["downloads"] == 0
    j = run(fov=4.0, per_visit=0, detectors=[5, 6])
    assert j.total == 24
    # partial results while running
    import threading
    sx.CACHE.root = tempfile.mkdtemp()
    slow = lambda *a, **k: (__import__("time").sleep(0.05), caching_fake(*a, **k))[1]
    sx.http_get = slow
    jb = sx.Job("p", dict(base, fov=4.0, per_visit=0))
    th = threading.Thread(target=sx.run_job, args=(jb,)); th.start()
    seen = []
    while th.is_alive():
        part = sx.partial_result(jb)
        if part and jb.partial_version not in [v for v, _ in seen]:
            seen.append((jb.partial_version, len({f["epoch"] for f in part["frames"]})))
        __import__("time").sleep(0.05)
    print("partial versions (version, visits shown):", seen[:6])
    assert len(seen) >= 3 and seen[0][1] >= 2 and seen[-1][1] == 3, "all 3 visits should appear in the first partial (round-robin)"
    sx.http_get = fake_get


def main():
    speed_tests()
    sx.http_get = fake_get
    sx.CFG.data["auto_discover"] = False
    sx.CFG.collections = ["spherex_dr1", "spherex_qr3"]
    job = sx.Job("t", dict(ra=RA0, dec=DEC0, fov=4.0, detectors=[1, 2, 3, 4, 5, 6], group="epoch", bin_days=1.0, tmin=None, tmax=None))
    sx.run_job(job)
    assert job.status == "done", job.message
    r = job.result
    print(job.message, "| failed:", r["failed"][:2])
    assert len(r["exposures"]) == len(EXPOSURES), "dedup across collections"
    assert len({f["epoch"] for f in r["frames"]}) == 3 and len(r["frames"]) == 18
    fl = [e["flux"] for e in r["exposures"] if e["detector"] == 6]
    print("D6 fluxes at target:", np.round(fl, 2)[:6])
    print("flags at target sample:", r["exposures"][0]["center_flags"])
    # moving source: peak position should shift between visits (8"/yr * 0.5 yr ≈ 4" ≈ 0.66 px)
    g = r["grid"]; n = g["nx"]
    for ep in range(3):
        f = [x for x in r["frames"] if x["epoch"] == ep and x["detector"] == 6][0]
        a = sx.np.frombuffer(sx.base64.b64decode(f["data"]), "<f4").reshape(n, n)
        c = n // 2; sub = np.nan_to_num(a[c - 4:c + 5, c - 4:c + 5])
        yy, xx = np.mgrid[-4:5, -4:5]; w = np.clip(sub, 0, None)
        print(f"visit {ep}: centroid dx={np.sum(w*xx)/w.sum():+.2f}px dy={np.sum(w*yy)/w.sum():+.2f}px")
    # Flask API
    import importlib.util
    spec = importlib.util.spec_from_file_location("webapp", os.path.join(os.path.dirname(__file__), "..", "app.py"))
    webapp = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(webapp)
    sx.JOBS.clear()
    cl = webapp.app.test_client()
    j = cl.get(f"/api/job?ra={RA0}&dec={DEC0}&fov=3&det=1,2,3").get_json()
    import time
    for _ in range(60):
        s = cl.get(f"/api/job/{j['id']}").get_json()
        if s["status"] in ("done", "error"):
            break
        time.sleep(0.5)
    assert s["status"] == "done", s
    print("API:", s["message"], "frames", len(s["result"]["frames"]))
    assert cl.get("/").status_code == 200
    print("resolve coords:", cl.get("/api/resolve?q=08h55m10.831s -07d14m42.53s").get_json())
    print("OK")


if __name__ == "__main__":
    main()

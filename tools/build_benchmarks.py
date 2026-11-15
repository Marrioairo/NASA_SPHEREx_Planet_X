"""Pre-compute the challenge test targets (and optionally your saved candidates) so they load instantly,
with no network, from data/benchmarks/<key>.json.  Needs internet access to IRSA while it runs.

    python tools/build_benchmarks.py                 # 5 challenge targets, detail = Standard (3)
    python tools/build_benchmarks.py --detail 0      # Full detail (slower, richer spectra)
    python tools/build_benchmarks.py --candidates    # also your saved PX-### candidates
    python tools/build_benchmarks.py barnard rdra    # only some targets
"""
import argparse
import json
import math
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
import spherex as sx  # noqa: E402

OUT = os.path.join(ROOT, "data", "benchmarks")


def propagate(ra, dec, pmra, pmdec, frm, to):
    dt = to - frm
    return ra + pmra * dt / 3.6e6 / math.cos(math.radians(dec)), dec + pmdec * dt / 3.6e6


def targets(with_candidates):
    with open(os.path.join(ROOT, "static", "targets.json")) as f:
        cfg = json.load(f)
    out = {}
    for k, t in cfg["targets"].items():
        ra, dec = propagate(t["ra"], t["dec"], t["pmra"], t["pmdec"], 2000.0, cfg["survey_epoch"])
        out[k] = dict(label=t["label"], ra=ra, dec=dec, fov=t["fov"])
    if with_candidates:
        p = os.path.join(ROOT, "data", "candidates.json")
        if os.path.exists(p):
            for c in json.load(open(p)):
                out[c["id"]] = dict(label=c["id"], ra=c["ra"], dec=c["dec"], fov=c.get("fov", 4))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("keys", nargs="*")
    ap.add_argument("--detail", type=int, default=3, help="exposures per array per visit (0 = all)")
    ap.add_argument("--candidates", action="store_true")
    a = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    tg = targets(a.candidates)
    keys = a.keys or list(tg)
    for k in keys:
        t = tg[k]
        params = dict(ra=round(t["ra"] % 360, 6), dec=round(t["dec"], 6), fov=float(t["fov"]), detectors=[1, 2, 3, 4, 5, 6],
                      group="epoch", bin_days=1.0, tmin=None, tmax=None, per_visit=a.detail)
        print(f"[{k}] {t['label']}: RA {params['ra']} Dec {params['dec']} FOV {params['fov']}′ …", flush=True)
        job = sx.Job(k, params)
        t0 = time.time()
        sx.run_job(job)
        if job.status != "done" or not job.result or not job.result.get("frames"):
            print(f"   ERROR {job.status}: {job.message}")
            continue
        doc = dict(key=k, label=t["label"], built=time.strftime("%Y-%m-%d %H:%M"), message=job.message, result=job.result)
        path = os.path.join(OUT, f"{k}.json")
        with open(path, "w") as f:
            json.dump(doc, f)
        print(f"   {job.message} → {os.path.relpath(path, ROOT)} ({os.path.getsize(path) // 1024} KB, {time.time() - t0:.0f} s)")


if __name__ == "__main__":
    main()

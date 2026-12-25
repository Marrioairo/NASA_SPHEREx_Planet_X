"""SPHEREx Time-Domain Viewer — web server.

Run locally:   run_windows.bat  /  ./run_linux_mac.sh   (or: pip install -r requirements.txt && python app.py) → http://localhost:8001
Production:    gunicorn -w 1 --threads 16 -b 0.0.0.0:8001 app:app   (see Dockerfile)
"""
import hmac
import json
import math
import os
import re
import shutil
import threading
import time

from flask import Flask, Response, abort, jsonify, request, send_from_directory

import spherex as sx

app = Flask(__name__, static_folder="static", static_url_path="/static")


WRITE_TOKEN = os.environ.get("SPHEREX_WRITE_TOKEN", "")  # set on a public server to protect candidate edits


@app.after_request
def cors(resp):  # allow embedding / calling the API from other sites (incl. preflight for POST/PATCH/DELETE)
    resp.headers["Access-Control-Allow-Origin"] = "*"
    resp.headers["Access-Control-Allow-Methods"] = "GET, POST, PATCH, DELETE, OPTIONS"
    resp.headers["Access-Control-Allow-Headers"] = "Content-Type, X-Spherex-Token"
    resp.headers["Access-Control-Max-Age"] = "86400"
    return resp


def _write_allowed():
    return not WRITE_TOKEN or hmac.compare_digest(request.headers.get("X-Spherex-Token", "").encode(), WRITE_TOKEN.encode())


@app.get("/")
def index():
    return send_from_directory("static", "index.html")


@app.get("/<path:fn>")
def static_root(fn):
    """The page uses relative paths, so it also works from `python -m http.server --directory static`
    or `npx serve static`; this serves the same files at the root of this server."""
    if fn.startswith(("api/", "hips/")) or not os.path.isfile(os.path.join(app.static_folder, fn)):
        abort(404)
    return send_from_directory("static", fn)


def _f(name, default=None):
    v = request.values.get(name)
    if v in (None, ""):
        return default
    return float(v)


@app.route("/api/job", methods=["GET", "POST"])
def new_job():
    try:
        ra, dec = _f("ra"), _f("dec")
        if ra is None or dec is None:
            return jsonify(error="ra and dec (degrees) are required"), 400
        fov = min(max(_f("fov", sx.CFG["default_fov_arcmin"]), 0.5), sx.CFG["max_fov_arcmin"])
        dets = request.values.get("det", "1,2,3,4,5,6")
        dets = sorted({int(d) for d in dets.split(",") if d.strip().isdigit() and 1 <= int(d) <= 6}) or [1, 2, 3, 4, 5, 6]
        group = request.values.get("group", "epoch")
        if group not in ("epoch", "bin", "exposure"):
            group = "epoch"
        per_visit = int(_f("per_visit", sx.CFG.data.get("default_per_visit", 3)))
        params = dict(ra=round(ra % 360, 6), dec=round(dec, 6), fov=round(fov, 2), detectors=dets, group=group,
                      bin_days=_f("bin_days", 1.0), tmin=_f("tmin"), tmax=_f("tmax"), per_visit=max(0, per_visit))
        if request.values.get("source") == "cube":  # DR1 all-sky cube (S3/IRSA): deep image + spectrum, no time series
            params["source"] = "cube"
    except ValueError as e:
        return jsonify(error=str(e)), 400
    j = sx.submit_job(params)
    return jsonify(id=j.id, status=j.status)


@app.get("/api/job/<jid>")
def job_status(jid):
    j = sx.JOBS.get(jid)
    if not j:
        return jsonify(error="unknown job"), 404
    out = dict(id=j.id, status=j.status, message=j.message, total=j.total, done=j.done, failed=j.failed,
               stats=dict(j.stats))
    want = request.args.get("result", "1")
    if j.status == "done" and want == "1":
        out["result"] = j.result
    elif want == "partial" and j.status == "running":
        have = int(request.args.get("have", "0") or 0)
        part = sx.partial_result(j)
        if part is not None and j.partial_version > have:
            out["partial"] = part
            out["partial_version"] = j.partial_version
    return jsonify(out)


@app.route("/api/photometry", methods=["POST"])
def api_photometry():
    """Spectrum + light curve of any clicked position: {params: <result.params>, ra, dec}."""
    d = request.get_json(force=True, silent=True) or {}
    try:
        p = d["params"]
        p = dict(ra=float(p["ra"]) % 360, dec=float(p["dec"]), fov=min(max(float(p["fov"]), 0.5), sx.CFG["max_fov_arcmin"]),
                 detectors=[int(x) for x in p.get("detectors") or [1, 2, 3, 4, 5, 6]], group=str(p.get("group", "epoch")),
                 bin_days=float(p.get("bin_days") or 1.0), tmin=p.get("tmin"), tmax=p.get("tmax"),
                 per_visit=int(p.get("per_visit") or 0))
        ra, dec = float(d["ra"]) % 360, float(d["dec"])
    except (KeyError, TypeError, ValueError) as e:
        return jsonify(error=f"bad request: {e}"), 400
    # the clicked point must be inside the loaded field
    if abs(dec - p["dec"]) * 60 > p["fov"] or abs(((ra - p["ra"] + 180) % 360 - 180) * math.cos(math.radians(dec))) * 60 > p["fov"]:
        return jsonify(error="position is outside the loaded field"), 400
    return jsonify(sx.photometry_at(p, ra, dec))


@app.get("/api/resolve")
def api_resolve():
    q = request.args.get("q", "")
    try:
        return jsonify(sx.resolve(q))
    except Exception as e:
        return jsonify(error=f"Could not resolve '{q}': {e}"), 404


@app.get("/api/catalog/<name>")
def api_catalog(name):
    if name not in sx.CATALOGS:
        return jsonify(error="unknown catalog"), 404
    try:
        return jsonify(sx.cone_catalog(name, _f("ra"), _f("dec"), min(_f("radius", 0.05), 0.4)))
    except Exception as e:
        return jsonify(error=str(e)), 502


@app.get("/api/jwst")
def api_jwst():
    """JWST observation footprints overlapping the field (CADC, MAST as fallback)."""
    try:
        return jsonify(sx.jwst_footprints(_f("ra"), _f("dec"), min(_f("radius", 0.05), 0.5)))
    except Exception as e:
        return jsonify(error=str(e)), 502


@app.get("/api/collections")
def api_collections():
    return jsonify(collections=sx.CFG.discover(force=request.args.get("refresh") == "1"))


@app.get("/api/debug/sia")
def debug_sia():
    """Shows what IRSA's SIA returns (column names, rows, mapping) — handy when IRSA changes formats."""
    exps = sx.sia_query(_f("ra", 269.4464), _f("dec", 4.7668))
    return jsonify(collections=sx.CFG.collections, per_collection=sx.LAST_SIA, n_exposures=len(exps), sample=exps[:3])


HIPS_ROOTS = {
    "irsa": ["https://irsa.ipac.caltech.edu/data/hips/"],
    # JWST all-mission HiPS made by ESA (updated daily); CDS keeps a copy under another folder name
    "esa": ["https://skies.esac.esa.int/", ("https://alasky.cds.unistra.fr/ESAC/ESAVO_P_JWST_", "JWST/")],
}
HIPS_TYPES = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".fits": "application/fits", ".webp": "image/webp"}
HIPS_MAX_AGE = {"esa": 3 * 86400}  # maps that grow every day: refresh tiles after a few days


@app.get("/hips/<root>/<path:path>")
def hips_proxy(root, path):
    """Serve HiPS sky-map tiles through this server (cached), so the sky map works without CORS or
    direct access from the browser to the archive."""
    if root not in HIPS_ROOTS or ".." in path or not re.fullmatch(r"[A-Za-z0-9_./\-]+", path):
        abort(404)
    # the description files change when a map is updated: re-check them daily
    max_age = 86400 if path.endswith(("properties", "Moc.fits")) else HIPS_MAX_AGE.get(root)
    data = None
    for base in HIPS_ROOTS[root]:
        if isinstance(base, tuple):  # mirror with another folder layout: JWST/NIRCam_Imaging/… → ESAVO_P_JWST_NIRCam_Imaging/…
            prefix, strip = base
            if not path.startswith(strip):
                continue
            url = prefix + path[len(strip):]
        else:
            url = base + path
        try:
            data = sx.http_get(url, timeout=(8, 30), retries=1, cache=True, max_age=max_age)
            break
        except Exception as e:
            if "404" in str(e):
                break  # tile simply not there (normal in HiPS): no need to ask the mirror
            continue  # server down or busy: try the mirror
    if data is None:
        abort(404)
    ext = os.path.splitext(path)[1].lower()
    mime = HIPS_TYPES.get(ext, "text/plain; charset=utf-8")
    return Response(data, mimetype=mime, headers={"Cache-Control": "public, max-age=86400"})


BENCH_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "benchmarks")
CAND_FILE = os.environ.get("SPHEREX_CANDIDATES_FILE") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "candidates.json")
CAND_LOCK = threading.Lock()


@app.get("/api/benchmarks")
def list_benchmarks():
    """Pre-computed targets (built with tools/build_benchmarks.py) — load instantly, no network."""
    out = {}
    if os.path.isdir(BENCH_DIR):
        for fn in os.listdir(BENCH_DIR):
            if fn.endswith(".json"):
                st = os.stat(os.path.join(BENCH_DIR, fn))
                out[fn[:-5]] = dict(size_kb=st.st_size // 1024, built=time.strftime("%Y-%m-%d %H:%M", time.localtime(st.st_mtime)))
    return jsonify(out)


@app.get("/api/benchmark/<key>")
def get_benchmark(key):
    if not re.fullmatch(r"[A-Za-z0-9_\-]+", key) or not os.path.exists(os.path.join(BENCH_DIR, key + ".json")):
        abort(404)
    return send_from_directory(BENCH_DIR, key + ".json", mimetype="application/json")


def _load_cands():
    for path in (CAND_FILE, CAND_FILE + ".backup"):  # the backup is used if the file is missing or damaged
        try:
            with open(path, encoding="utf-8") as f:
                return json.load(f)
        except (FileNotFoundError, ValueError):
            continue
    return []


def _save_cands(c):
    os.makedirs(os.path.dirname(CAND_FILE), exist_ok=True)
    tmp = CAND_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(c, f, indent=1)
    os.replace(tmp, CAND_FILE)
    try:
        shutil.copyfile(CAND_FILE, CAND_FILE + ".backup")
    except OSError as e:
        app.logger.warning("candidates backup not written: %s", e)


CAND_NUMBERS = ("fov", "rate_arcsec_yr", "pmra_mas_yr", "pmdec_mas_yr", "pa_deg", "sep_arcsec", "dt_yr")
CAND_TEXTS = {"date1": 40, "date2": 40, "detectors": 40, "mode": 40, "url": 500, "notes": 2000}


def _clean_candidate(d):
    """Only the known fields, numbers as numbers and texts cut to a sensible length."""
    out = {}
    for k in CAND_NUMBERS:
        if d.get(k) is not None:
            v = float(d[k])
            if not math.isfinite(v):
                raise ValueError(k)
            out[k] = v
    for k, n in CAND_TEXTS.items():
        if d.get(k) is not None:
            out[k] = str(d[k])[:n]
    return out


@app.route("/api/candidates", methods=["GET", "POST"])
def candidates():
    """User-found moving-object candidates (unconfirmed), stored in data/candidates.json."""
    with CAND_LOCK:
        cands = _load_cands()
        if request.method == "GET":
            return jsonify(cands)
        if not _write_allowed():
            return jsonify(error="write token required"), 403
        d = request.get_json(force=True, silent=True) or {}
        try:
            ra, dec = float(d["ra"]) % 360, float(d["dec"])
            if not (math.isfinite(ra) and -90 <= dec <= 90):
                raise ValueError("ra/dec")
            extra = _clean_candidate(d)
        except (KeyError, TypeError, ValueError):
            return jsonify(error="ra and dec (degrees) required; the other measurements must be numbers"), 400
        n = 1 + max([int(c["id"].split("-")[1]) for c in cands if c.get("id", "").startswith("PX-")] or [0])
        c = dict(id=f"PX-{n:03d}", status="unconfirmed", created=time.strftime("%Y-%m-%d %H:%M"), ra=round(ra, 6), dec=round(dec, 6),
                 **extra)
        cands.append(c)
        _save_cands(cands)
        return jsonify(c)


@app.route("/api/candidates/<cid>", methods=["PATCH", "DELETE"])
def candidate(cid):
    if not _write_allowed():
        return jsonify(error="write token required"), 403
    with CAND_LOCK:
        cands = _load_cands()
        c = next((x for x in cands if x["id"] == cid), None)
        if not c:
            abort(404)
        if request.method == "DELETE":
            cands.remove(c)
        else:
            d = request.get_json(force=True, silent=True) or {}
            for k, n in (("notes", 2000), ("status", 40)):
                if k in d:
                    c[k] = str(d[k])[:n]
        _save_cands(cands)
        return jsonify(ok=True)


@app.get("/healthz")
@app.get("/readyz")
@app.get("/api/health")
def health():
    bench = [f for f in os.listdir(BENCH_DIR) if f.endswith(".json")] if os.path.isdir(BENCH_DIR) else []
    cb = sx.sia_circuit_status()
    return jsonify(ok=True, status="healthy", collections=sx.CFG.collections, benchmarks_available=len(bench),
                   writes_protected=bool(WRITE_TOKEN), circuit_breaker={k: cb[k] for k in ("state", "failures", "last_error")})


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8001))  # 8001: port 8000 is often taken on Windows
    print(f"SPHEREx Time-Domain Viewer → http://localhost:{port}")
    app.run(host="0.0.0.0", port=port, threaded=True)

import os
import json
from fastapi import FastAPI, Query, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
from typing import List, Optional

from app.core.config import config
from app.domain.models import SpherexCandidate
from app.domain.services.astro_calculator import AstroCalculator
from app.services.candidate_service import CandidateService
import app.services.spherex_engine as sx

app = FastAPI(
    title="NASA SPHEREx & Planet X Temporal Observatory API",
    description="Motor analítico de alta velocidad para detección de anomalías y movimiento propio en el catálogo SPHEREx.",
    version="2.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

candidate_service = CandidateService()

# ----------------------------------------------------------------------------- Core Health & Candidates
@app.get("/api/health")
def health_check():
    return {
        "status": "online",
        "mission": config.MISSION_NAME,
        "bands_count": config.SPECTRAL_BANDS_COUNT,
        "engine": "DuckDB + Tangential WCS (OOP Architecture)",
        "collections": sx.DEFAULT_CONFIG["collections"],
        "benchmarks": list(sx.OFFICIAL_BENCHMARKS.keys())
    }

@app.get("/api/candidates", response_model=List[SpherexCandidate])
def get_candidates(limit: int = Query(default=config.DEFAULT_CANDIDATES_QUERY, ge=1, le=config.MAX_CANDIDATES_QUERY)):
    """Retorna candidatos de SPHEREx respetando la cota de payload < 50KB."""
    try:
        return candidate_service.get_candidates(limit=limit)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.get("/api/shift")
def compute_shift(ra1: float, dec1: float, ra2: float, dec2: float):
    """Calcula la separación angular en segundos de arco entre dos coordenadas ecuatoriales."""
    shift = AstroCalculator.calculate_angular_shift_arcsec(ra1, dec1, ra2, dec2)
    return {
        "shift_arcsec": round(shift, 4),
        "is_significant_motion": AstroCalculator.is_significant_motion(shift)
    }

@app.get("/api/search")
def search_candidates_by_coordinates(
    ra: float = Query(..., ge=0.0, le=360.0),
    dec: float = Query(..., ge=-90.0, le=90.0),
    radius_deg: float = Query(default=1.0, ge=0.0001, le=15.0)
):
    """Búsqueda espacial en caliente de candidatos cercanos a un par (RA, Dec)."""
    r_val = float(radius_deg.default if hasattr(radius_deg, "default") else radius_deg)

    if not (0.0 <= ra <= 360.0):
        raise HTTPException(status_code=422, detail="Ascensión Recta (RA) debe estar en [0.0, 360.0] grados.")
    if not (-90.0 <= dec <= 90.0):
        raise HTTPException(status_code=422, detail="Declinación (Dec) debe estar en [-90.0, 90.0] grados.")
    if not (0.0001 <= r_val <= 15.0):
        raise HTTPException(status_code=422, detail="Radio de búsqueda (radius_deg) debe estar en [0.0001, 15.0] grados.")

    repo = candidate_service.repository
    matches = repo.search_by_cone(ra=ra, dec=dec, radius_deg=r_val, limit=5)
    nearest = matches[0] if matches else None
    dist_arcmin = nearest.get("distance_arcmin", 0.0) if nearest else None

    return {
        "status": "success",
        "query": {"ra": ra, "dec": dec, "radius_deg": r_val},
        "count": len(matches),
        "nearest_candidate": nearest,
        "distance_arcmin": dist_arcmin,
        "candidates": matches
    }

# ----------------------------------------------------------------------------- SPHEREx Astronomical Processing Engine
@app.api_route("/api/job", methods=["GET", "POST"])
async def create_spherex_job(
    request: Request,
    ra: Optional[float] = None,
    dec: Optional[float] = None,
    fov: Optional[float] = 4.0,
    det: Optional[str] = "1,2,3,4,5,6",
    group: Optional[str] = "epoch",
    bin_days: Optional[float] = 1.0,
    tmin: Optional[float] = None,
    tmax: Optional[float] = None
):
    if request.method == "POST":
        try:
            body = await request.json()
            ra = body.get("ra", ra)
            dec = body.get("dec", dec)
            fov = body.get("fov", fov)
            det = body.get("det", det)
            group = body.get("group", group)
            bin_days = body.get("bin_days", bin_days)
            tmin = body.get("tmin", tmin)
            tmax = body.get("tmax", tmax)
        except Exception:
            pass

    if ra is None or dec is None:
        raise HTTPException(status_code=400, detail="ra and dec (degrees) are required")

    fov_clamped = min(max(float(fov or 4.0), 0.5), 30.0)
    dets = sorted({int(d) for d in str(det).split(",") if d.strip().isdigit() and 1 <= int(d) <= 6}) or [1, 2, 3, 4, 5, 6]
    group_mode = group if group in ("epoch", "bin", "exposure") else "epoch"

    params = {
        "ra": round(float(ra) % 360, 6),
        "dec": round(float(dec), 6),
        "fov": round(fov_clamped, 2),
        "detectors": dets,
        "group": group_mode,
        "bin_days": float(bin_days or 1.0),
        "tmin": float(tmin) if tmin is not None else None,
        "tmax": float(tmax) if tmax is not None else None
    }

    job = sx.submit_job(params)
    return {"id": job.id, "status": job.status}

@app.get("/api/job/{jid}")
def get_job_status(jid: str, result: str = "1"):
    job = sx.JOBS.get(jid)
    if not job:
        raise HTTPException(status_code=404, detail="unknown job")
    out = {
        "id": job.id,
        "status": job.status,
        "message": job.message,
        "total": job.total,
        "done": job.done,
        "failed": job.failed
    }
    if job.status == "done" and result == "1":
        out["result"] = job.result
    return out

@app.get("/api/resolve")
def api_resolve(q: str = Query(...)):
    """Resuelve nombres celestes mediante SIMBAD, Sesame o coordenadas sexagesimales."""
    try:
        return sx.resolve_target(q)
    except Exception as e:
        raise HTTPException(status_code=404, detail=str(e))

@app.get("/api/catalog/{name}")
def api_catalog(name: str, ra: float = Query(...), dec: float = Query(...), radius: float = 0.05):
    """Consulta conos astronómicos (Gaia DR3) con vectores de movimiento propio."""
    if name != "gaia":
        raise HTTPException(status_code=404, detail="Solo catálogo 'gaia' soportado actualmente")
    try:
        return sx.get_gaia_cone(ra=ra, dec=dec, radius_deg=min(radius, 0.4))
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))

@app.get("/api/benchmark/{name}")
def get_benchmark_dataset(name: str):
    """Retorna un dataset benchmark oficial pre-compilado en milisegundos."""
    name_clean = name.lower().strip()
    if name_clean not in sx.OFFICIAL_BENCHMARKS:
        raise HTTPException(status_code=404, detail=f"Benchmark '{name}' no encontrado")
    return sx.get_or_create_benchmark(name_clean)

@app.get("/api/collections")
def api_collections():
    return {"collections": sx.DEFAULT_CONFIG["collections"]}

# ----------------------------------------------------------------------------- Static Files & UI Mounting
STATIC_DIR = os.path.join(os.getcwd(), "static")
DIST_DIR = os.path.join(os.getcwd(), "dist")
ASSETS_DIR = os.path.join(DIST_DIR, "assets")

if os.path.exists(STATIC_DIR):
    app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

if os.path.exists(ASSETS_DIR):
    app.mount("/assets", StaticFiles(directory=ASSETS_DIR), name="assets")

@app.get("/api/ingest/status")
def get_ingestion_status():
    """Reporta el estado y progreso de ingesta de datasets astronómicos en tiempo real."""
    status_file = os.path.join(os.getcwd(), "data", "ingestion_status.json")
    if os.path.exists(status_file):
        try:
            with open(status_file, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass
    return {
        "status": "idle",
        "processed_records": 20,
        "total_records": 20,
        "percent": 100.0,
        "last_file": "spherex_candidates.parquet"
    }

@app.get("/viewer")
def serve_viewer():
    """Entrega el visualizador espectro-temporal SPHEREx completo."""
    viewer_file = os.path.join(STATIC_DIR, "index.html")
    if os.path.exists(viewer_file):
        return FileResponse(viewer_file, media_type="text/html")
    raise HTTPException(status_code=404, detail="Visualizer not found")

@app.get("/")
def serve_spa_index():
    """Entrega la interfaz principal de la misión: Observatorio Científico SPHEREx."""
    viewer_file = os.path.join(STATIC_DIR, "index.html")
    if os.path.exists(viewer_file):
        return FileResponse(viewer_file, media_type="text/html")
    index_file = os.path.join(DIST_DIR, "index.html")
    if os.path.exists(index_file):
        return FileResponse(index_file, media_type="text/html")
    return JSONResponse(content={"status": "online", "mission": config.MISSION_NAME})

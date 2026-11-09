import os
from fastapi import FastAPI, Query, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
from typing import List
from app.core.config import config
from app.domain.models import SpherexCandidate
from app.domain.services.astro_calculator import AstroCalculator
from app.services.candidate_service import CandidateService

app = FastAPI(
    title="NASA SPHEREx & Planet X Temporal Visualizer API",
    description="Motor analítico de alta velocidad para detección de anomalías y movimiento propio en el catálogo SPHEREx.",
    version="1.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

candidate_service = CandidateService()

@app.get("/api/health")
def health_check():
    return {
        "status": "online",
        "mission": config.MISSION_NAME,
        "bands_count": config.SPECTRAL_BANDS_COUNT,
        "engine": "DuckDB + Tangential WCS (OOP Architecture)"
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
    ra: float = Query(..., ge=0.0, lt=360.0),
    dec: float = Query(..., ge=-90.0, le=90.0),
    radius_deg: float = Query(default=1.0, ge=0.01, le=10.0)
):
    """Búsqueda espacial en caliente de candidatos cercanos a un par (RA, Dec)."""
    repo = candidate_service.repository
    matches = repo.search_by_cone(ra=ra, dec=dec, radius_deg=radius_deg, limit=5)
    nearest = matches[0] if matches else None
    dist_arcmin = nearest.get("distance_arcmin", 0.0) if nearest else None

    return {
        "status": "success",
        "query": {"ra": ra, "dec": dec, "radius_deg": radius_deg},
        "count": len(matches),
        "nearest_candidate": nearest,
        "distance_arcmin": dist_arcmin,
        "candidates": matches
    }

# Montaje automático del Frontend compilado (dist/) para Producción / Docker
DIST_DIR = os.path.join(os.getcwd(), "dist")
ASSETS_DIR = os.path.join(DIST_DIR, "assets")

if os.path.exists(ASSETS_DIR):
    app.mount("/assets", StaticFiles(directory=ASSETS_DIR), name="assets")

@app.get("/")
def serve_spa_index():
    """Entrega la interfaz web pública de producción o el estado del motor."""
    index_file = os.path.join(DIST_DIR, "index.html")
    if os.path.exists(index_file):
        return FileResponse(index_file, media_type="text/html")
    return JSONResponse(content={"status": "online", "mission": config.MISSION_NAME})

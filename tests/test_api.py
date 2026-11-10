import pytest
from app.main import health_check, get_candidates, compute_shift
from app.schemas import SpherexCandidate

def test_health_endpoint():
    data = health_check()
    assert data["status"] == "online"
    assert data["bands_count"] == 102

def test_candidates_endpoint_and_payload_constraint():
    candidates = get_candidates(limit=20)
    assert len(candidates) == 20
    # Validar que cada candidato cumpla el contrato Pydantic y tenga 102 bandas
    for c in candidates:
        validated = SpherexCandidate(**c)
        assert len(validated.spectral_bands) == 102

def test_shift_endpoint():
    data = compute_shift(ra1=180.0, dec1=0.0, ra2=180.001, dec2=0.0)
    assert round(data["shift_arcsec"], 2) == 3.60
    assert data["is_significant_motion"] is True

def test_root_serves_public_web_tool():
    """Verifica que la raíz '/' entregue la interfaz web pública compilada o el estado activo."""
    from app.main import serve_spa_index
    response = serve_spa_index()
    assert response.status_code == 200
    assert "text/html" in response.media_type or hasattr(response, "path")

def test_ingestion_status_endpoint():
    """Verifica que /api/ingest/status reporte el progreso y estado de ingesta en tiempo real."""
    from app.main import get_ingestion_status
    status = get_ingestion_status()
    assert "status" in status
    assert "processed_records" in status
    assert "percent" in status
    assert status["percent"] >= 0.0

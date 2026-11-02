import json
import pytest
from pydantic import ValidationError
from app.schemas import SpherexCandidate
from app.engine import calculate_angular_shift_arcsec, query_candidates_duckdb

def test_invariants_reject_invalid_bands_and_coords():
    """Falla si el LLM alucina menos de 102 bandas o coordenadas fuera de rango."""
    with pytest.raises(ValidationError):
        SpherexCandidate(
            object_id="ERR_01",
            target_type="planet_x",
            ra_e1=365.0,  # Inválido (> 360)
            dec_e1=10.0,
            ra_e2=120.0,
            dec_e2=10.0,
            shift_arcsec=1.5,
            spectral_bands=[0.5] * 50,  # Inválido (no son 102 bandas)
            tile_e1_webp="/tiles/e1.webp",
            tile_e2_webp="/tiles/e2.webp"
        )

def test_keplerian_shift_detection():
    """Verifica el cálculo exacto en segundos de arco entre dos épocas de 6 meses."""
    shift = calculate_angular_shift_arcsec(ra1=180.0, dec1=0.0, ra2=180.001, dec2=0.0)
    assert round(shift, 2) == 3.60

def test_payload_strictly_under_50kb():
    """Garantiza que la respuesta JSON del motor DuckDB no supere los 50 KB."""
    results = query_candidates_duckdb(limit=20)
    payload_bytes = len(json.dumps(results).encode("utf-8"))
    assert payload_bytes < 50 * 1024, f"Payload excede límite: {payload_bytes} bytes"


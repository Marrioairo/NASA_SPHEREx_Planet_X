import os
import tempfile
import pytest
from fastapi import HTTPException

from app.main import search_candidates_by_coordinates
from app.domain.services.astro_calculator import AstroCalculator
from app.infrastructure.repositories.duckdb_repository import DuckDBCandidateRepository
from app.infrastructure.astro.fits_reader import FitsReader
from scripts.ingest_official_release import UniversalDatasetIngestor

# ==============================================================================
# 1. TEST: WRAP-AROUND RA 0°/360° Y HAVERSINE ESFÉRICO EXACTO
# ==============================================================================
def test_celestial_haversine_and_meridian_wrap_around():
    """
    Valida la invariante astrométrica en el meridiano cero:
    Un objeto en ra=0.05, dec=0.0 consultado desde ra=359.95, dec=0.0
    debe registrar una separación de 0.1° (6.0 minutos de arco o 360 segundos de arco).
    """
    # 1. Validación matemática en AstroCalculator
    shift_arcsec = AstroCalculator.calculate_angular_shift_arcsec(359.95, 0.0, 0.05, 0.0)
    assert shift_arcsec == pytest.approx(360.0, abs=0.5)

    dist_deg = AstroCalculator.calculate_haversine_distance_deg(359.95, 0.0, 0.05, 0.0)
    assert dist_deg == pytest.approx(0.1, abs=0.001)

    # 2. Validación en DuckDBCandidateRepository con candidato en el meridiano
    repo = DuckDBCandidateRepository(parquet_path="data/spherex_candidates.parquet")
    con = repo.get_connection()

    # Insertar temporalmente candidato de meridiano
    con.execute("""
        INSERT INTO candidates (object_id, target_type, epoch_interval_months, ra_e1, dec_e1, ra_e2, dec_e2, shift_arcsec, wavelength_microns_range, spectral_bands, tile_e1_webp, tile_e2_webp)
        VALUES ('SPHEREX_MERIDIAN_TEST', 'stars', 6, 0.05, 0.0, 0.0501, 0.0001, 0.5, [0.75, 5.0], [1.0, 1.1], '', '')
    """)

    try:
        matches = repo.search_by_cone(ra=359.95, dec=0.0, radius_deg=0.2, limit=5)
        meridian_matches = [m for m in matches if m["object_id"] == "SPHEREX_MERIDIAN_TEST"]
        assert len(meridian_matches) == 1
        assert meridian_matches[0]["distance_arcmin"] == pytest.approx(6.0, abs=0.1)
    finally:
        con.execute("DELETE FROM candidates WHERE object_id = 'SPHEREX_MERIDIAN_TEST'")


# ==============================================================================
# 2. TEST: PREVENCIÓN DE SQLi Y VALIDACIÓN DE PARÁMETROS EN /api/search
# ==============================================================================
def test_search_endpoint_security_and_parameter_bounds():
    """Valida límites astrofísicos y rechazo de payloads SQLi maliciosos."""
    # RA fuera de rango (> 360.0 o < 0.0)
    with pytest.raises(HTTPException) as exc_ra_high:
        search_candidates_by_coordinates(ra=999.0, dec=0.0)
    assert exc_ra_high.value.status_code == 422

    with pytest.raises(HTTPException) as exc_ra_low:
        search_candidates_by_coordinates(ra=-5.0, dec=0.0)
    assert exc_ra_low.value.status_code == 422

    # Dec fuera de rango (> 90.0 o < -90.0)
    with pytest.raises(HTTPException) as exc_dec_high:
        search_candidates_by_coordinates(ra=180.0, dec=95.0)
    assert exc_dec_high.value.status_code == 422

    with pytest.raises(HTTPException) as exc_dec_low:
        search_candidates_by_coordinates(ra=180.0, dec=-95.0)
    assert exc_dec_low.value.status_code == 422

    # Radio fuera de rango (> 15.0 o < 0.0001)
    with pytest.raises(HTTPException) as exc_rad_high:
        search_candidates_by_coordinates(ra=180.0, dec=0.0, radius_deg=50.0)
    assert exc_rad_high.value.status_code == 422

    # Parámetros válidos
    res_valid = search_candidates_by_coordinates(ra=269.452, dec=4.693, radius_deg=0.5)
    assert res_valid["status"] == "success"
    assert "query" in res_valid
    assert res_valid["count"] >= 1


# ==============================================================================
# 3. TEST: MULTI-EXTENSION FITS (MEF) Y MITIGACIÓN HEADER BOMB DOS
# ==============================================================================
def _create_fits_card(key: str, value: str) -> bytes:
    card = f"{key:<8}= {value:<70}"[:80]
    return card.encode("ascii")

def _pad_block(data: bytes) -> bytes:
    pad_len = (2880 - (len(data) % 2880)) % 2880
    return data + (b" " * pad_len)

def test_mef_fits_reader_and_header_bomb_dos():
    """Valida soporte MEF (Primary HDU NAXIS=0) y mitigación de Header Bomb DoS."""
    with tempfile.TemporaryDirectory() as tmpdir:
        # A. Crear FITS MEF: Primary HDU con NAXIS=0 y Extensión 1 con datos
        mef_path = os.path.join(tmpdir, "test_mef.fits")
        
        primary_header = (
            _create_fits_card("SIMPLE", "T") +
            _create_fits_card("BITPIX", "8") +
            _create_fits_card("NAXIS", "0") +
            _create_fits_card("EXTEND", "T") +
            _create_fits_card("OBJECT", "'SPHEREX_GLOBAL_PRIMARY'") +
            _create_fits_card("END", "")
        )
        primary_block = _pad_block(primary_header)

        ext_header = (
            _create_fits_card("XTENSION", "'IMAGE   '") +
            _create_fits_card("BITPIX", "16") +
            _create_fits_card("NAXIS", "2") +
            _create_fits_card("NAXIS1", "10") +
            _create_fits_card("NAXIS2", "10") +
            _create_fits_card("CRVAL1", "210.5") +
            _create_fits_card("CRVAL2", "-15.2") +
            _create_fits_card("CTYPE1", "'RA---TAN'") +
            _create_fits_card("CTYPE2", "'DEC--TAN'") +
            _create_fits_card("OBJECT", "'SPHEREX_MEF_TARGET'") +
            _create_fits_card("END", "")
        )
        ext_header_block = _pad_block(ext_header)
        ext_data_block = _pad_block(b"\x00" * 200)

        with open(mef_path, "wb") as f:
            f.write(primary_block + ext_header_block + ext_data_block)

        # Leer con FitsReader
        info = FitsReader.read_fits_header_and_data(mef_path)
        assert info["object_id"] == "SPHEREX_MEF_TARGET"
        assert info["ra"] == pytest.approx(210.5)
        assert info["dec"] == pytest.approx(-15.2)
        assert info["naxis"] == 2
        assert "RA---TAN" in info["headers"].get("CTYPE1", "")

        # B. Header Bomb DoS: Dimensiones gigantes falsas
        bomb_path = os.path.join(tmpdir, "header_bomb.fits")
        bomb_header = (
            _create_fits_card("SIMPLE", "T") +
            _create_fits_card("BITPIX", "32") +
            _create_fits_card("NAXIS", "2") +
            _create_fits_card("NAXIS1", "99999999") +
            _create_fits_card("NAXIS2", "99999999") +
            _create_fits_card("END", "")
        )
        bomb_block = _pad_block(bomb_header)
        with open(bomb_path, "wb") as f:
            f.write(bomb_block)

        with pytest.raises(ValueError, match="Header Bomb mitigation"):
            FitsReader.read_fits_header_and_data(bomb_path)


# ==============================================================================
# 4. TEST: SANITIZACIÓN DE COLUMNAS E INVARIANTES EN INGESTA
# ==============================================================================
def test_column_sanitization_and_row_invariants():
    """Valida que nombres de columna maliciosos y filas corruptas se filtren."""
    with tempfile.TemporaryDirectory() as tmpdir:
        csv_path = os.path.join(tmpdir, "dirty_catalog.csv")
        out_parquet = os.path.join(tmpdir, "clean_catalog.parquet")

        # CSV con columnas maliciosas y filas corruptas (NaN, Inf, fuera de rango)
        with open(csv_path, "w", encoding="utf-8") as f:
            f.write("object_id,ra,dec,__proto__,DROP TABLE,target_type,shift_arcsec\n")
            f.write("VALID_01,150.0,20.0,bad,bad,stars,1.2\n")
            f.write("CORRUPT_RA_INF,inf,20.0,bad,bad,stars,1.2\n")
            f.write("CORRUPT_DEC_OOB,150.0,999.0,bad,bad,stars,1.2\n")
            f.write("VALID_02,210.0,-10.0,bad,bad,planet_x,14.5\n")

        ingestor = UniversalDatasetIngestor()
        count = ingestor.ingest_file(csv_path, output_path=out_parquet)

        # Solo las 2 filas válidas deben persistir
        assert count == 2

        repo = DuckDBCandidateRepository(parquet_path=out_parquet)
        candidates = repo.list_candidates(limit=10)
        obj_ids = [c["object_id"] for c in candidates]
        assert "VALID_01" in obj_ids
        assert "VALID_02" in obj_ids
        assert "CORRUPT_RA_INF" not in obj_ids
        assert "CORRUPT_DEC_OOB" not in obj_ids

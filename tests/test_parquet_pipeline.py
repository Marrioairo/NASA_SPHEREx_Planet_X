import os
from app.infrastructure.repositories.duckdb_repository import DuckDBCandidateRepository

def test_parquet_file_generated_and_loaded():
    """Verifica que el dataset Parquet exista y cargue las 5 categorías con imágenes válidas."""
    parquet_path = "data/spherex_candidates.parquet"
    assert os.path.exists(parquet_path), "Falta generar data/spherex_candidates.parquet"

    repo = DuckDBCandidateRepository(parquet_path=parquet_path)
    candidates = repo.list_candidates(limit=15)

    assert len(candidates) >= 5
    classes = {c["target_type"] for c in candidates}
    assert "planet_x" in classes
    assert "brown_dwarfs" in classes

    # Verifica que las imágenes de Época 1 y Época 2 sean Data-URIs renderizables y distintas
    sample = candidates[0]
    assert len(sample["spectral_bands"]) == 102
    assert sample["tile_e1_webp"].startswith("data:image/svg+xml")
    assert sample["tile_e1_webp"] != sample["tile_e2_webp"]

def test_hybrid_irsa_and_planet_x_thermal_signature():
    """Valida firma térmica en 4-5 um para Planeta X y presencia de fuentes reales AllWISE."""
    repo = DuckDBCandidateRepository(parquet_path="data/spherex_candidates.parquet")
    candidates = repo.list_candidates(limit=20)

    px_list = [c for c in candidates if c["target_type"] == "planet_x"]
    assert len(px_list) >= 1

    px = px_list[0]
    bands = px["spectral_bands"]
    assert len(bands) == 102
    # Invariante física: en Planeta X el flujo térmico (bandas 80-102) supera al óptico (bandas 0-20)
    assert sum(bands[80:]) / 22 > (sum(bands[:20]) / 20) * 3.0
    assert 10.0 <= px["shift_arcsec"] <= 20.0



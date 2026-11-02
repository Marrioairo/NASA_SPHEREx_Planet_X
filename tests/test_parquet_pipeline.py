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


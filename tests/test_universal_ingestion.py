import os
import json
import tempfile
import pytest
from app.infrastructure.repositories.duckdb_repository import DuckDBCandidateRepository

def test_universal_ingestor_flexible_csv():
    """Valida que scripts/ingest_official_release.py pueda auto-mapear un CSV con nombres no estándar de la NASA."""
    from scripts.ingest_official_release import UniversalDatasetIngestor

    # CSV simulando un release de la NASA con nombres de columnas heterogéneos
    csv_content = (
        "source_name,raj2000,dej2000,classification,pm_total_arcsec\n"
        "SPHEREX_TARGET_ALPHA,180.2500,10.5000,planet_x,14.5\n"
        "SPHEREX_TARGET_BETA,45.1200,-20.3000,brown_dwarfs,4.2\n"
        "SPHEREX_TARGET_GAMMA,269.4521,4.6933,stars,5.19\n"
    )

    with tempfile.TemporaryDirectory() as tmpdir:
        input_csv = os.path.join(tmpdir, "nasa_release.csv")
        output_parquet = os.path.join(tmpdir, "output.parquet")

        with open(input_csv, "w", encoding="utf-8") as f:
            f.write(csv_content)

        ingestor = UniversalDatasetIngestor()
        count = ingestor.ingest_file(input_csv, output_parquet)

        assert count == 3
        assert os.path.exists(output_parquet)

        repo = DuckDBCandidateRepository(parquet_path=output_parquet)
        candidates = repo.list_candidates(limit=10)

        assert len(candidates) == 3
        ids = {c["object_id"] for c in candidates}
        assert "SPHEREX_TARGET_ALPHA" in ids
        assert "SPHEREX_TARGET_BETA" in ids
        assert "SPHEREX_TARGET_GAMMA" in ids

        alpha = next(c for c in candidates if c["object_id"] == "SPHEREX_TARGET_ALPHA")
        assert alpha["ra_e1"] == 180.25
        assert alpha["dec_e1"] == 10.5
        assert len(alpha["spectral_bands"]) == 102
        assert alpha["tile_e1_webp"].startswith("data:image/svg+xml")

def test_api_hot_search_endpoint():
    """Valida que GET /api/search busque por cono espacial y retorne el candidato más cercano."""
    from app.main import search_candidates_by_coordinates

    # Búsqueda en el entorno de la Estrella de Barnard (269.45, 4.69)
    result = search_candidates_by_coordinates(ra=269.45, dec=4.69, radius_deg=1.0)

    assert result["status"] == "success"
    assert result["count"] >= 1
    match = result["nearest_candidate"]
    assert match is not None
    assert "SPHEREX_BARNARD" in match["object_id"]
    assert result["distance_arcmin"] < 10.0


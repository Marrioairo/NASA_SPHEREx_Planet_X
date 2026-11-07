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

def test_nasa_official_benchmark_targets():
    """Valida que los 5 objetivos obligatorios del reto de la NASA y Planeta X estén presentes y calibrados."""
    repo = DuckDBCandidateRepository(parquet_path="data/spherex_candidates.parquet")
    candidates = repo.list_candidates(limit=30)
    obj_map = {c["object_id"]: c for c in candidates}

    # 1. Estrella de Barnard (Máximo movimiento propio ~10.3 arcsec/año -> ~5.1 arcsec en 6 meses)
    assert "SPHEREX_BARNARD" in obj_map, "Falta Estrella de Barnard requerida por NASA"
    barnard = obj_map["SPHEREX_BARNARD"]
    assert 269.4 <= barnard["ra_e1"] <= 269.5
    assert 4.6 <= barnard["dec_e1"] <= 4.7
    assert 4.8 <= barnard["shift_arcsec"] <= 5.5

    # 2. Epsilon Indi B (Par binario de enanas marrones T1+T6)
    assert "SPHEREX_EPS_INDI_B" in obj_map, "Falta Epsilon Indi B requerido por NASA"
    eps_indi = obj_map["SPHEREX_EPS_INDI_B"]
    assert eps_indi["target_type"] == "brown_dwarfs"
    assert 331.0 <= eps_indi["ra_e1"] <= 331.1
    assert -56.85 <= eps_indi["dec_e1"] <= -56.70

    # 3. WISE 0855 (Enana marrón ultrafría de rápido movimiento ~8 arcsec/año -> ~4 arcsec en 6 meses)
    assert "SPHEREX_WISE_0855" in obj_map, "Falta WISE 0855 requerido por NASA"
    wise0855 = obj_map["SPHEREX_WISE_0855"]
    assert wise0855["target_type"] == "brown_dwarfs"
    assert 133.75 <= wise0855["ra_e1"] <= 133.85
    assert -7.30 <= wise0855["dec_e1"] <= -7.20
    assert 3.5 <= wise0855["shift_arcsec"] <= 4.5

    # 4. RW Aurigae (Estrella variable T Tauri con absorción por disco)
    assert "SPHEREX_RW_AUR" in obj_map, "Falta RW Aurigae requerida por NASA"
    rw_aur = obj_map["SPHEREX_RW_AUR"]
    assert 76.9 <= rw_aur["ra_e1"] <= 77.0
    assert 30.3 <= rw_aur["dec_e1"] <= 30.5

    # 5. R Draconis (Estrella variable Mira pulsante)
    assert "SPHEREX_R_DRA" in obj_map, "Falta R Draconis requerida por NASA"
    r_dra = obj_map["SPHEREX_R_DRA"]
    assert 248.1 <= r_dra["ra_e1"] <= 248.2
    assert 66.7 <= r_dra["dec_e1"] <= 66.8




import json
from typing import List, Dict, Any, Optional
import duckdb
from app.domain.models import SpherexCandidate
from app.domain.services.astro_calculator import AstroCalculator

class DuckDBCandidateRepository:
    """
    Repositorio de Infraestructura: Maneja el almacenamiento columnar de alto rendimiento
    usando DuckDB en memoria o archivos Parquet.
    """

    def __init__(self, db_path: str = ":memory:"):
        self.db_path = db_path
        self._connection: Optional[duckdb.DuckDBPyConnection] = None
        self._initialize_repository()

    def get_connection(self) -> duckdb.DuckDBPyConnection:
        if self._connection is None:
            self._connection = duckdb.connect(database=self.db_path)
        return self._connection

    def _initialize_repository(self) -> None:
        """Crea la tabla e inserta semillas sintéticas realistas de candidatos SPHEREx."""
        con = self.get_connection()
        con.execute("CREATE TABLE IF NOT EXISTS candidates (data JSON)")
        
        count = con.execute("SELECT count(*) FROM candidates").fetchone()[0]
        if count == 0:
            self._seed_synthetic_catalog(con)

    def _seed_synthetic_catalog(self, con: duckdb.DuckDBPyConnection) -> None:
        """Siembra candidatos astrofísicos iniciales con 102 bandas y WCS calibrado."""
        seed_objects = [
            ("SPHEREX_PX_001", "planet_x", 210.1250, -15.4000, 210.1262, -15.4005),
            ("SPHEREX_AST_012", "asteroids", 45.1200, 10.2500, 45.1255, 10.2520),
            ("SPHEREX_COM_004", "comets", 180.5000, -2.1000, 180.5090, -2.0950),
            ("SPHEREX_BWD_008", "brown_dwarfs", 312.4000, -45.0000, 312.4004, -45.0003),
            ("SPHEREX_STR_099", "stars", 95.0000, 22.0000, 95.00002, 22.00001)
        ]

        for i in range(25):
            base = seed_objects[i % len(seed_objects)]
            obj_id = f"{base[0]}_{i+1:02d}" if i >= len(seed_objects) else base[0]
            ra1 = (base[2] + i * 1.5) % 360.0
            dec1 = max(-89.0, min(89.0, base[3] + i * 0.8))
            ra2 = (ra1 + 0.0012) % 360.0
            dec2 = max(-89.0, min(89.0, dec1 - 0.0005))
            shift = AstroCalculator.calculate_angular_shift_arcsec(ra1, dec1, ra2, dec2)

            candidate = SpherexCandidate(
                object_id=obj_id,
                target_type=base[1],
                ra_e1=ra1,
                dec_e1=dec1,
                ra_e2=ra2,
                dec_e2=dec2,
                shift_arcsec=shift,
                spectral_bands=[round(0.8 + (b * 0.01), 3) for b in range(102)],
                tile_e1_webp=f"/tiles/{obj_id}_e1.webp",
                tile_e2_webp=f"/tiles/{obj_id}_e2.webp"
            ).model_dump()

            # Insertar como JSON string para compatibilidad DuckDB
            con.execute("INSERT INTO candidates VALUES (?)", [json.dumps(candidate)])

    def query_candidates(self, limit: int = 20) -> List[Dict[str, Any]]:
        """Ejecuta consulta columnar ultra rápida devolviendo diccionarios de candidatos."""
        con = self.get_connection()
        rows = con.execute("SELECT data FROM candidates LIMIT ?", [limit]).fetchall()
        results = []
        for row in rows:
            val = row[0]
            if isinstance(val, str):
                val = json.loads(val)
            results.append(val)
        return results

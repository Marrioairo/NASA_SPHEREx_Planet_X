import os
import json
import math
from typing import List, Dict, Any, Optional
import duckdb
from app.domain.models import SpherexCandidate
from app.domain.services.astro_calculator import AstroCalculator

class DuckDBCandidateRepository:
    """
    Repositorio de Infraestructura: Maneja el almacenamiento columnar de alto rendimiento
    usando DuckDB con soporte nativo para Parquet, sandbox de seguridad, límites de memoria HPC
    y fallback sintético en memoria.
    """

    def __init__(self, parquet_path: str = "data/spherex_candidates.parquet", db_path: str = ":memory:"):
        self.parquet_path = parquet_path
        self.db_path = db_path
        self._connection: Optional[duckdb.DuckDBPyConnection] = None
        self._initialize_storage()

    def get_connection(self) -> duckdb.DuckDBPyConnection:
        if self._connection is None:
            self._connection = duckdb.connect(database=self.db_path)
        return self._connection

    def _initialize_storage(self) -> None:
        """Inicializa la tabla candidates cargando desde Parquet y activa sandbox y optimización HPC."""
        con = self.get_connection()

        # Configuración de rendimiento y protección de recursos para host local
        try:
            threads = int(os.getenv("DUCKDB_THREADS", "2"))
            max_mem = os.getenv("DUCKDB_MAX_MEMORY", "512MB")
            temp_dir = os.path.normpath("./data/duckdb_tmp")
            os.makedirs(temp_dir, exist_ok=True)
            temp_dir_sql = temp_dir.replace("\\", "/")

            con.execute(f"PRAGMA threads = {threads};")
            con.execute(f"PRAGMA max_memory = '{max_mem}';")
            con.execute(f"PRAGMA temp_directory = '{temp_dir_sql}';")
            con.execute("PRAGMA preserve_insertion_order = false;")
        except Exception:
            pass

        if os.path.exists(self.parquet_path):
            con.execute(
                f"CREATE TABLE IF NOT EXISTS candidates AS SELECT * FROM read_parquet('{self.parquet_path}')"
            )
        else:
            con.execute("CREATE TABLE IF NOT EXISTS candidates (data JSON)")
            count = con.execute("SELECT count(*) FROM candidates").fetchone()[0]
            if count == 0:
                self._seed_synthetic_catalog(con)

        # Sandbox de seguridad: Desactivar acceso externo al sistema de archivos tras el montaje
        try:
            con.execute("SET enable_external_access = false;")
        except Exception:
            pass

    def _seed_synthetic_catalog(self, con: duckdb.DuckDBPyConnection) -> None:
        """Siembra candidatos astrofísicos iniciales con 102 bandas y WCS calibrado."""
        seed_objects = [
            ("SPHEREX_PX_001", "planet_x", 210.1250, -15.4000, 210.1262, -15.4005, 3.60),
            ("SPHEREX_BD_042", "brown_dwarfs", 85.5000, 32.1000, 85.5020, 32.1010, 6.40),
            ("SPHEREX_AST_012", "asteroids", 45.1200, 10.2500, 45.1255, 10.2520, 21.05),
            ("SPHEREX_COM_004", "comets", 180.5000, -2.1000, 180.5090, -2.0950, 37.38),
            ("SPHEREX_BWD_008", "brown_dwarfs", 312.4000, -45.0000, 312.4004, -45.0003, 1.55),
            ("SPHEREX_STR_099", "stars", 95.0000, 22.0000, 95.00002, 22.00001, 0.08)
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
                shift_arcsec=shift if i > 0 else base[6],
                spectral_bands=[round(0.8 + (b * 0.01), 3) for b in range(102)],
                tile_e1_webp=f"/tiles/{obj_id}_e1.webp",
                tile_e2_webp=f"/tiles/{obj_id}_e2.webp"
            ).model_dump()

            con.execute("INSERT INTO candidates VALUES (?)", [json.dumps(candidate)])

    def list_candidates(self, target_type: Optional[str] = None, limit: int = 15) -> List[Dict[str, Any]]:
        """Garantiza consultas sub-segundo y payloads < 50 KB con filtrado opcional."""
        safe_limit = min(limit, 50)
        results = self.query_candidates(limit=safe_limit)
        if target_type and target_type != "all":
            return [r for r in results if r.get("target_type") == target_type]
        return results

    def query_candidates(self, limit: int = 20) -> List[Dict[str, Any]]:
        """Ejecuta consulta columnar ultra rápida devolviendo diccionarios de candidatos."""
        con = self.get_connection()
        cols = [c[0] for c in con.execute("DESCRIBE candidates").fetchall()]
        
        if "data" in cols:
            rows = con.execute("SELECT data FROM candidates LIMIT ?", [limit]).fetchall()
            results = []
            for row in rows:
                val = row[0]
                if isinstance(val, str):
                    val = json.loads(val)
                results.append(val)
            return results
        else:
            cursor = con.execute("SELECT * FROM candidates LIMIT ?", [limit])
            col_names = [desc[0] for desc in cursor.description]
            rows = cursor.fetchall()
            results = []
            for row in rows:
                d = dict(zip(col_names, row))
                if isinstance(d.get("wavelength_microns_range"), (list, tuple)):
                    d["wavelength_microns_range"] = tuple(d["wavelength_microns_range"])
                if isinstance(d.get("spectral_bands"), (list, tuple)):
                    d["spectral_bands"] = list(d["spectral_bands"])
                results.append(d)
            return results

    def search_by_cone(self, ra: float, dec: float, radius_deg: float = 1.0, limit: int = 5) -> List[Dict[str, Any]]:
        """
        Busca candidatos en un cono espacial alrededor de (ra, dec) en grados usando
        pre-filtrado por Bounding Box O(1) y fórmula esférica de Haversine exacta
        con wrap-around del meridiano 0°/360° en DuckDB.
        """
        con = self.get_connection()
        cols = [c[0] for c in con.execute("DESCRIBE candidates").fetchall()]

        if "ra_e1" in cols:
            dec_min = max(-90.0, dec - radius_deg)
            dec_max = min(90.0, dec + radius_deg)

            # Protección polar estricta: cerca de los polos (>= 89°), RA cubre los 360° sin dividir por cos(90°)
            if abs(dec) + radius_deg >= 89.0:
                spatial_filter = "dec_e1 BETWEEN ? AND ?"
                filter_params = [dec_min, dec_max]
            else:
                max_abs_dec = max(abs(dec_min), abs(dec_max))
                cos_dec = math.cos(math.radians(max_abs_dec))
                delta_ra = radius_deg / max(cos_dec, 0.05)

                if delta_ra >= 180.0:
                    spatial_filter = "dec_e1 BETWEEN ? AND ?"
                    filter_params = [dec_min, dec_max]
                elif ra - delta_ra < 0.0 or ra + delta_ra > 360.0:
                    ra_min = (ra - delta_ra) % 360.0
                    ra_max = (ra + delta_ra) % 360.0
                    spatial_filter = "dec_e1 BETWEEN ? AND ? AND (ra_e1 >= ? OR ra_e1 <= ?)"
                    filter_params = [dec_min, dec_max, ra_min, ra_max]
                else:
                    ra_min = ra - delta_ra
                    ra_max = ra + delta_ra
                    spatial_filter = "dec_e1 BETWEEN ? AND ? AND ra_e1 BETWEEN ? AND ?"
                    filter_params = [dec_min, dec_max, ra_min, ra_max]

            # Consulta combinada Bounding Box + Haversine Exacto
            query = f"""
                SELECT *,
                    DEGREES(2.0 * ASIN(SQRT(
                        POWER(SIN(RADIANS(dec_e1 - ?) / 2.0), 2) +
                        COS(RADIANS(?)) * COS(RADIANS(dec_e1)) *
                        POWER(SIN(RADIANS(LEAST(ABS(ra_e1 - ?), 360.0 - ABS(ra_e1 - ?))) / 2.0), 2)
                    ))) AS dist_deg
                FROM candidates
                WHERE {spatial_filter}
                  AND dist_deg <= ?
                ORDER BY dist_deg ASC
                LIMIT ?
            """
            exec_params = [dec, dec, ra, ra] + filter_params + [radius_deg, limit]
            cursor = con.execute(query, exec_params)
            col_names = [desc[0] for desc in cursor.description]
            rows = cursor.fetchall()
            matches = []
            for row in rows:
                d = dict(zip(col_names, row))
                dist_deg = d.pop("dist_deg", 0.0)
                d["distance_arcmin"] = round(dist_deg * 60.0, 2)
                if isinstance(d.get("wavelength_microns_range"), (list, tuple)):
                    d["wavelength_microns_range"] = tuple(d["wavelength_microns_range"])
                if isinstance(d.get("spectral_bands"), (list, tuple)):
                    d["spectral_bands"] = list(d["spectral_bands"])
                matches.append(d)
            return matches
        else:
            candidates = self.query_candidates(limit=100)
            matches = []
            for c in candidates:
                dist_deg = AstroCalculator.calculate_haversine_distance_deg(ra, dec, c["ra_e1"], c["dec_e1"])
                if dist_deg <= radius_deg:
                    c_copy = dict(c)
                    c_copy["distance_arcmin"] = round(dist_deg * 60.0, 2)
                    matches.append(c_copy)
            matches.sort(key=lambda x: x["distance_arcmin"])
            return matches[:limit]

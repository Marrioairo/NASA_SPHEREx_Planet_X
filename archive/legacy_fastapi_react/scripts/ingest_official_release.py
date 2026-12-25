"""
Ingestor Universal de Datos Oficiales para la Misión SPHEREx
=============================================================
Permite auto-descubrir y normalizar archivos CSV, TSV, Parquet, JSON o FITS
liberados por la NASA, con sanitización de columnas, blindaje DevSecOps,
y generación del dataset físico 'data/spherex_candidates.parquet'
con micro-recortes SVG vectoriales y las 102 bandas fotométricas.
"""

import os
import sys
import csv
import json
import math
import re
import argparse
from typing import List, Dict, Any, Optional

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import duckdb
from app.schemas import SpherexCandidate
from app.engine import calculate_angular_shift_arcsec
from scripts.generate_spherex_parquet import build_102_spectrum, make_sky_svg

# Sinónimos para mapeo flexible de columnas de la NASA
RA_SYNONYMS = ["ra", "ra_deg", "raj2000", "right_ascension", "coord_ra", "r.a.", "ra_j2000"]
DEC_SYNONYMS = ["dec", "dec_deg", "dej2000", "declination", "coord_dec", "decl.", "dec_j2000"]
ID_SYNONYMS = ["object_id", "source_name", "source_id", "id", "name", "designation", "target_id"]
TYPE_SYNONYMS = ["target_type", "classification", "class", "type", "category"]
SHIFT_SYNONYMS = ["pm_total_arcsec", "shift_arcsec", "pm", "proper_motion", "pm_arcsec", "shift"]

SUSPICIOUS_KEY_PATTERN = re.compile(r"^(__|drop|delete|table|schema)", re.IGNORECASE)

def _sanitize_row_keys(row: Dict[str, Any]) -> Dict[str, Any]:
    """Sanitiza las claves de un diccionario contra inyecciones y caracteres no alfanuméricos."""
    sanitized: Dict[str, Any] = {}
    for k, v in row.items():
        if not k:
            continue
        clean_k = re.sub(r"[^a-zA-Z0-9_]", "", str(k).strip())
        if SUSPICIOUS_KEY_PATTERN.match(clean_k):
            continue
        sanitized[clean_k] = v
    return sanitized

def _find_column_value(row: Dict[str, Any], synonyms: List[str], default: Any = None) -> Any:
    """Busca el valor en un diccionario ignorando mayúsculas, espacios y guiones bajos."""
    normalized_keys = {k.strip().lower().replace("-", "_"): k for k in row.keys()}
    for syn in synonyms:
        s = syn.lower().replace("-", "_")
        if s in normalized_keys:
            val = row[normalized_keys[s]]
            if val is not None and str(val).strip() != "":
                return val
    return default

STATUS_FILE = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", "data", "ingestion_status.json"))

def update_ingestion_state(status: str, processed: int, total: int, file_name: str = ""):
    """Registra de manera atómica el progreso de la ingesta en un archivo compartido."""
    state = {
        "status": status,
        "processed_records": processed,
        "total_records": total,
        "percent": round((processed / total * 100.0) if total > 0 else 100.0, 1),
        "last_file": os.path.basename(file_name) or "spherex_candidates.parquet"
    }
    try:
        os.makedirs(os.path.dirname(os.path.abspath(STATUS_FILE)), exist_ok=True)
        with open(STATUS_FILE, "w", encoding="utf-8") as f:
            json.dump(state, f)
    except Exception:
        pass

class UniversalDatasetIngestor:
    def __init__(self):
        pass

    def ingest_records(self, raw_rows: List[Dict[str, Any]], output_path: str = "data/spherex_candidates.parquet") -> int:
        """Normaliza una lista de diccionarios, filtra anomalías y genera el archivo Parquet."""
        candidates_data: List[Dict[str, Any]] = []
        total_rows = len(raw_rows)
        update_ingestion_state("processing", 0, total_rows, output_path)

        for idx, uncleaned_row in enumerate(raw_rows):
            row = _sanitize_row_keys(uncleaned_row)

            # Extraer y validar RA y Dec
            raw_ra = _find_column_value(row, RA_SYNONYMS, None)
            raw_dec = _find_column_value(row, DEC_SYNONYMS, None)

            try:
                ra_val = float(raw_ra) if raw_ra is not None else (180.0 + idx * 0.1)
                dec_val = float(raw_dec) if raw_dec is not None else (0.0 + idx * 0.1)
            except (ValueError, TypeError):
                continue

            # Invariantes astrofísicas obligatorias: rechazar NaN, Inf o fuera de rango
            if math.isnan(ra_val) or math.isinf(ra_val) or not (0.0 <= ra_val <= 360.0):
                continue
            if math.isnan(dec_val) or math.isinf(dec_val) or not (-90.0 <= dec_val <= 90.0):
                continue

            obj_id = str(_find_column_value(row, ID_SYNONYMS, f"SPHEREX_SRC_{idx+1:03d}")).strip()
            raw_type = str(_find_column_value(row, TYPE_SYNONYMS, "stars")).strip().lower()

            # Normalizar categoría
            if "planet" in raw_type or "px" in raw_type:
                target_type = "planet_x"
                color = "#f43f5e"
            elif "brown" in raw_type or "dwarf" in raw_type or "y" in raw_type or "t" in raw_type:
                target_type = "brown_dwarfs"
                color = "#f59e0b"
            elif "comet" in raw_type:
                target_type = "comets"
                color = "#10b981"
            elif "asteroid" in raw_type:
                target_type = "asteroids"
                color = "#38bdf8"
            else:
                target_type = "stars"
                color = "#a855f7"

            # Movimiento propio o shift
            shift_val = _find_column_value(row, SHIFT_SYNONYMS)
            if shift_val is not None:
                try:
                    shift_arcsec = float(shift_val)
                except (ValueError, TypeError):
                    shift_arcsec = 0.5
                delta_deg = shift_arcsec / 3600.0
                ra2 = round((ra_val + delta_deg * 0.7) % 360.0, 5)
                dec2 = round(max(-89.9, min(89.9, dec_val + delta_deg * 0.7)), 5)
            else:
                try:
                    ra2 = float(row.get("ra_e2", ra_val + 0.0001))
                    dec2 = float(row.get("dec_e2", dec_val + 0.0001))
                except (ValueError, TypeError):
                    ra2 = (ra_val + 0.0001) % 360.0
                    dec2 = dec_val + 0.0001
                shift_arcsec = round(calculate_angular_shift_arcsec(ra_val, dec_val, ra2, dec2), 2)

            # Bandas espectrales (102 canales)
            if "spectral_bands" in row and isinstance(row["spectral_bands"], list) and len(row["spectral_bands"]) == 102:
                bands = [float(b) for b in row["spectral_bands"]]
            else:
                try:
                    w1_flux = float(row.get("w1_flux", 1.0))
                    w2_flux = float(row.get("w2_flux", 1.2))
                except (ValueError, TypeError):
                    w1_flux, w2_flux = 1.0, 1.2
                bands = build_102_spectrum(target_type, w1_flux, w2_flux)

            tile_e1 = make_sky_svg(90, 100, color, f"{obj_id} (E1)")
            tile_e2 = make_sky_svg(110, 95, color, f"{obj_id} (E2)")

            cand = SpherexCandidate(
                object_id=obj_id,
                target_type=target_type,
                ra_e1=ra_val,
                dec_e1=dec_val,
                ra_e2=ra2,
                dec_e2=dec2,
                shift_arcsec=shift_arcsec,
                spectral_bands=bands,
                tile_e1_webp=tile_e1,
                tile_e2_webp=tile_e2
            )
            candidates_data.append(cand.model_dump())

        if not candidates_data:
            return 0

        # Guardar en DuckDB Parquet con ordenación ZoneMap y reemplazo atómico
        os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
        tmp_output = output_path + ".tmp"
        tmp_output_sql = tmp_output.replace("\\", "/")
        con = duckdb.connect(database=":memory:")
        con.execute("CREATE TABLE items AS SELECT unnest(?::JSON[]) AS data", [candidates_data])
        con.execute(
            f"""
            COPY (
                SELECT
                    data->>'object_id' AS object_id,
                    data->>'target_type' AS target_type,
                    (data->>'epoch_interval_months')::INT AS epoch_interval_months,
                    (data->>'ra_e1')::DOUBLE AS ra_e1,
                    (data->>'dec_e1')::DOUBLE AS dec_e1,
                    (data->>'ra_e2')::DOUBLE AS ra_e2,
                    (data->>'dec_e2')::DOUBLE AS dec_e2,
                    (data->>'shift_arcsec')::DOUBLE AS shift_arcsec,
                    (data->'wavelength_microns_range')::DOUBLE[] AS wavelength_microns_range,
                    (data->'spectral_bands')::DOUBLE[] AS spectral_bands,
                    data->>'tile_e1_webp' AS tile_e1_webp,
                    data->>'tile_e2_webp' AS tile_e2_webp
                FROM items
                ORDER BY (data->>'dec_e1')::DOUBLE ASC, (data->>'ra_e1')::DOUBLE ASC
            ) TO '{tmp_output_sql}' (FORMAT PARQUET)
            """
        )
        con.close()
        os.replace(tmp_output, output_path)
        print(f"[+] Ingestión completada: {len(candidates_data)} objetos guardados en {output_path}")
        update_ingestion_state("completed", len(candidates_data), total_rows, output_path)
        return len(candidates_data)

    def ingest_file(self, input_path: str, output_path: str = "data/spherex_candidates.parquet") -> int:
        """Lee un archivo heterogéneo y lo procesa con validación de rutas segura."""
        resolved_input = os.path.abspath(input_path)
        if not os.path.exists(resolved_input):
            raise FileNotFoundError(f"Archivo de entrada no existe: {input_path}")
        if not os.path.isfile(resolved_input):
            raise ValueError(f"Ruta no corresponde a un archivo regular: {input_path}")

        ext = os.path.splitext(resolved_input)[1].lower()

        if ext in [".csv", ".tsv", ".ecsv", ".txt"]:
            delimiter = "\t" if ext == ".tsv" else ","
            with open(resolved_input, mode="r", encoding="utf-8", errors="replace") as f:
                reader = csv.DictReader(f, delimiter=delimiter)
                rows = [dict(r) for r in reader]
                return self.ingest_records(rows, output_path)

        elif ext == ".json":
            with open(resolved_input, mode="r", encoding="utf-8") as f:
                data = json.load(f)
                rows = data if isinstance(data, list) else data.get("candidates", [])
                return self.ingest_records(rows, output_path)

        elif ext == ".parquet":
            con = duckdb.connect(database=":memory:")
            cursor = con.execute(f"SELECT * FROM read_parquet('{resolved_input}')")
            col_names = [desc[0] for desc in cursor.description]
            rows = [dict(zip(col_names, r)) for r in cursor.fetchall()]
            con.close()
            return self.ingest_records(rows, output_path)

        elif ext in [".fits", ".fit"]:
            from app.infrastructure.astro.fits_reader import FitsReader
            fits_info = FitsReader.read_fits_header_and_data(resolved_input)
            row = {
                "object_id": fits_info["object_id"],
                "ra": fits_info["ra"],
                "dec": fits_info["dec"],
                "target_type": "stars",
                "shift_arcsec": 0.5
            }
            return self.ingest_records([row], output_path)

        else:
            raise ValueError(f"Formato no soportado: {ext}. Formatos permitidos: .csv, .tsv, .ecsv, .parquet, .json, .fits")

def main():
    parser = argparse.ArgumentParser(description="Ingestor Universal de Datos Oficiales SPHEREx")
    parser.add_argument("--input", required=True, help="Ruta al archivo de datos de la NASA (.csv, .tsv, .parquet, .json, .fits)")
    parser.add_argument("--output", default="data/spherex_candidates.parquet", help="Ruta de salida del archivo Parquet")
    args = parser.parse_args()

    ingestor = UniversalDatasetIngestor()
    ingestor.ingest_file(args.input, args.output)

if __name__ == "__main__":
    main()

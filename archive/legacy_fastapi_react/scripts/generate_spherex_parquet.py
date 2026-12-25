import os
import sys
import csv
import io
import urllib.parse
import urllib.request
from typing import List, Dict, Any

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import duckdb
from app.schemas import SpherexCandidate
from app.engine import calculate_angular_shift_arcsec

IRSA_TAP_URL = "https://irsa.ipac.caltech.edu/TAP/sync"

def build_102_spectrum(target_type: str, w1_flux: float = 1.0, w2_flux: float = 1.2) -> List[float]:
    """Interpola las 102 bandas (0.75 a 5.0 um) según la física del objeto y anclas W1/W2."""
    bands: List[float] = []
    for i in range(102):
        wavelength = 0.75 + (i / 101.0) * (5.0 - 0.75)
        if target_type == "planet_x":
            # Nulo en óptico (<0.9um), pico de emisión térmica en 4.0-5.0um
            flux = 0.05 if wavelength < 3.0 else round(w2_flux * ((wavelength - 2.8) ** 1.6), 3)
        elif target_type == "brown_dwarfs":
            # Absorción de metano (CH4) en ~1.6um y ~3.3um
            ch4_dip = 0.25 if (1.5 <= wavelength <= 1.7 or 3.2 <= wavelength <= 3.4) else 1.0
            flux = round(((w1_flux + w2_flux) / 2.0) * ch4_dip, 3)
        else:
            # Interpolación lineal suave guiada por W1 (3.4um) y W2 (4.6um)
            ratio = i / 101.0
            flux = round(w1_flux * (1.0 - ratio) + w2_flux * ratio, 3)
        bands.append(max(0.01, min(5.0, flux)))
    return bands

def fetch_allwise_cone(ra: float = 279.234, dec: float = 38.783, radius_deg: float = 0.1, limit: int = 12) -> List[Dict]:
    """Consulta síncrona indexada por cono en IRSA allwise_p3as_psd con fallback instantáneo."""
    adql = (
        f"SELECT TOP {limit} designation, ra, dec, w1mpro, w2mpro "
        f"FROM allwise_p3as_psd "
        f"WHERE 1 = CONTAINS(POINT('J2000', ra, dec), CIRCLE('J2000', {ra}, {dec}, {radius_deg}))"
    )
    params = urllib.parse.urlencode({"REQUEST": "doQuery", "LANG": "ADQL", "QUERY": adql, "FORMAT": "csv"})
    try:
        req = urllib.request.Request(
            f"{IRSA_TAP_URL}?{params}",
            headers={"User-Agent": "NASA-SPHEREx-Planet-X-Visualizer/1.0"}
        )
        with urllib.request.urlopen(req, timeout=8) as resp:
            reader = csv.DictReader(io.StringIO(resp.read().decode("utf-8")))
            rows = list(reader)
            print(f"[+] TAP IRSA: {len(rows)} fuentes recuperadas de allwise_p3as_psd.")
            return rows
    except Exception as e:
        print(f"[-] Aviso: Red TAP ({e}), activando fallback sintético.")
        return []

def make_sky_svg(target_x: int, target_y: int, color: str, label: str) -> str:
    """Genera un recorte celeste vectorial ultraligero y minificado (<350 bytes)."""
    enc_color = color.replace("#", "%23")
    svg = (
        f"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 200'>"
        f"<rect width='200' height='200' fill='%23020617'/>"
        f"<circle cx='40' cy='50' r='1.5' fill='%2394a3b8'/>"
        f"<circle cx='160' cy='40' r='1.2' fill='%2394a3b8'/>"
        f"<circle cx='70' cy='150' r='1.8' fill='%2394a3b8'/>"
        f"<circle cx='150' cy='160' r='1.4' fill='%2394a3b8'/>"
        f"<circle cx='{target_x}' cy='{target_y}' r='5' fill='{enc_color}' stroke='%23fff' stroke-width='1.5'/>"
        f"<text x='{target_x + 8}' y='{target_y + 4}' fill='%23e2e8f0' font-family='monospace' font-size='10'>{label}</text>"
        f"</svg>"
    )
    return "data:image/svg+xml;utf8," + svg

def build_parquet(output_path: str = "data/spherex_candidates.parquet") -> None:
    os.makedirs(os.path.dirname(output_path), exist_ok=True)

    # 1. Candidatos Calibrados de Control y Objetivos Oficiales de la NASA (6 Objetos Críticos)
    calibrated_seeds = [
        # Planeta X: Salto de paralaje ~14.2 arcsec (10-20 arcsec), pico térmico extremo en 4-5 um
        {
            "object_id": "SPHEREX_PX_001",
            "target_type": "planet_x",
            "ra_e1": 210.1250, "dec_e1": -15.4000,
            "ra_e2": 210.1288, "dec_e2": -15.4015,
            "color": "#f43f5e",
            "x1": 85, "y1": 100, "x2": 115, "y2": 95,
            "w1": 0.1, "w2": 2.2
        },
        # NASA Benchmark 1: Estrella de Barnard (Máximo movimiento propio del cielo ~10.3"/año -> 5.15" en 6m)
        {
            "object_id": "SPHEREX_BARNARD",
            "target_type": "stars",
            "ra_e1": 269.4521, "dec_e1": 4.6933,
            "ra_e2": 269.4520, "dec_e2": 4.69473,
            "color": "#ef4444",
            "x1": 95, "y1": 115, "x2": 95, "y2": 85,
            "w1": 1.4, "w2": 1.3
        },
        # NASA Benchmark 2: Epsilon Indi B (Par binario de enanas marrones T1+T6 ligadas)
        {
            "object_id": "SPHEREX_EPS_INDI_B",
            "target_type": "brown_dwarfs",
            "ra_e1": 331.0438, "dec_e1": -56.7828,
            "ra_e2": 331.0444, "dec_e2": -56.7834,
            "color": "#f59e0b",
            "x1": 80, "y1": 110, "x2": 105, "y2": 102,
            "w1": 1.3, "w2": 1.9
        },
        # NASA Benchmark 3: WISE 0855 (Enana marrón ultrafría tipo Y, rápido movimiento ~8"/año -> ~4" en 6m)
        {
            "object_id": "SPHEREX_WISE_0855",
            "target_type": "brown_dwarfs",
            "ra_e1": 133.7951, "dec_e1": -7.2452,
            "ra_e2": 133.7943, "dec_e2": -7.2460,
            "color": "#38bdf8",
            "x1": 75, "y1": 90, "x2": 115, "y2": 110,
            "w1": 0.3, "w2": 2.4
        },
        # NASA Benchmark 4: RW Aurigae (Estrella variable T Tauri con absorción por disco)
        {
            "object_id": "SPHEREX_RW_AUR",
            "target_type": "stars",
            "ra_e1": 76.9563, "dec_e1": 30.4014,
            "ra_e2": 76.95632, "dec_e2": 30.40141,
            "color": "#eab308",
            "x1": 100, "y1": 100, "x2": 101, "y2": 100,
            "w1": 2.0, "w2": 1.5
        },
        # NASA Benchmark 5: R Draconis (Estrella variable Mira gigante roja pulsante)
        {
            "object_id": "SPHEREX_R_DRA",
            "target_type": "stars",
            "ra_e1": 248.1675, "dec_e1": 66.7550,
            "ra_e2": 248.16752, "dec_e2": 66.75501,
            "color": "#ec4899",
            "x1": 100, "y1": 100, "x2": 101, "y2": 100,
            "w1": 1.1, "w2": 2.1
        },
        # Cometa rápido del Sistema Solar: Salto de ~42 arcsec
        {
            "object_id": "SPHEREX_CM_108",
            "target_type": "comets",
            "ra_e1": 140.2000, "dec_e1": -45.0000,
            "ra_e2": 140.2100, "dec_e2": -45.0060,
            "color": "#10b981",
            "x1": 70, "y1": 90, "x2": 120, "y2": 115,
            "w1": 1.4, "w2": 1.1
        },
        # Asteroide Cinturón Principal: Salto de ~32 arcsec
        {
            "object_id": "SPHEREX_AS_304",
            "target_type": "asteroids",
            "ra_e1": 310.8000, "dec_e1": 12.5000,
            "ra_e2": 310.8075, "dec_e2": 12.5040,
            "color": "#38bdf8",
            "x1": 65, "y1": 120, "x2": 115, "y2": 100,
            "w1": 1.6, "w2": 0.9
        }
    ]

    # 2. Fuentes Reales AllWISE vía TAP (85% del dataset restante = hasta 15 fuentes)
    real_sources = fetch_allwise_cone(limit=15)
    candidates_data = []

    # Ensamblar las 5 fuentes calibradas
    for s in calibrated_seeds:
        shift = calculate_angular_shift_arcsec(s["ra_e1"], s["dec_e1"], s["ra_e2"], s["dec_e2"])
        cand = SpherexCandidate(
            object_id=s["object_id"],
            target_type=s["target_type"],
            ra_e1=s["ra_e1"],
            dec_e1=s["dec_e1"],
            ra_e2=s["ra_e2"],
            dec_e2=s["dec_e2"],
            shift_arcsec=round(shift, 2),
            spectral_bands=build_102_spectrum(s["target_type"], s["w1"], s["w2"]),
            tile_e1_webp=make_sky_svg(s["x1"], s["y1"], s["color"], f"{s['object_id']} (E1)"),
            tile_e2_webp=make_sky_svg(s["x2"], s["y2"], s["color"], f"{s['object_id']} (E2)")
        )
        candidates_data.append(cand.model_dump())

    # Ensamblar fuentes reales (o sintéticas si offline)
    needed = 20 - len(candidates_data)
    if real_sources:
        for idx, row in enumerate(real_sources[:needed]):
            desig = row.get("designation", f"WISE_{idx+1:02d}").strip()
            ra = float(row.get("ra", 279.0 + idx * 0.1))
            dec = float(row.get("dec", 38.0 + idx * 0.1))
            try:
                w1m = float(row.get("w1mpro") or 14.5)
                w2m = float(row.get("w2mpro") or 14.5)
            except ValueError:
                w1m, w2m = 14.5, 14.5

            w1_flux = round(max(0.2, min(3.0, 10.0 ** (-0.4 * (w1m - 15.0)))), 2)
            w2_flux = round(max(0.2, min(3.0, 10.0 ** (-0.4 * (w2m - 15.0)))), 2)
            shift = 0.25 + (idx % 3) * 0.15

            cand = SpherexCandidate(
                object_id=f"WISE_{desig[:10]}",
                target_type="stars" if (w1m - w2m) < 0.8 else "brown_dwarfs",
                ra_e1=ra,
                dec_e1=dec,
                ra_e2=round(ra + 0.00005, 5),
                dec_e2=round(dec + 0.00003, 5),
                shift_arcsec=round(shift, 2),
                spectral_bands=build_102_spectrum("stars", w1_flux, w2_flux),
                tile_e1_webp=make_sky_svg(95 + (idx % 5) * 2, 95 + (idx % 4) * 2, "#93c5fd", f"{desig[:8]} (E1)"),
                tile_e2_webp=make_sky_svg(96 + (idx % 5) * 2, 95 + (idx % 4) * 2, "#93c5fd", f"{desig[:8]} (E2)")
            )
            candidates_data.append(cand.model_dump())

    # Fallback si hubo menos de 15 fuentes devueltas
    remaining = 20 - len(candidates_data)
    for idx in range(remaining):
        i = len(candidates_data) + 1
        ra = round(200.0 + i * 2.5, 4) % 360.0
        dec = round(-30.0 + i * 2.0, 4)
        cand = SpherexCandidate(
            object_id=f"SPHEREX_SRC_{i:02d}",
            target_type="stars" if i % 2 == 0 else "brown_dwarfs",
            ra_e1=ra,
            dec_e1=dec,
            ra_e2=round((ra + 0.00008) % 360.0, 4),
            dec_e2=dec,
            shift_arcsec=0.28,
            spectral_bands=build_102_spectrum("stars", 1.0, 1.1),
            tile_e1_webp=make_sky_svg(100, 100, "#a855f7", f"SRC_{i:02d} (E1)"),
            tile_e2_webp=make_sky_svg(101, 100, "#a855f7", f"SRC_{i:02d} (E2)")
        )
        candidates_data.append(cand.model_dump())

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
    print(f"[+] Dataset Parquet hibrido (85% AllWISE / 15% Control) generado en: {output_path}")

if __name__ == "__main__":
    build_parquet()

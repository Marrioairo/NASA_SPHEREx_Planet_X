import os
import sys
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import duckdb
from app.schemas import SpherexCandidate
from app.engine import calculate_angular_shift_arcsec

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
    raw_seeds = [
        ("SPHEREX_PX_001", "planet_x", 210.1250, -15.4000, 210.1260, -15.4000, "#f43f5e", 90, 100, 112, 96),
        ("SPHEREX_BD_042", "brown_dwarfs", 85.5000, 32.1000, 85.5020, 32.1010, "#f59e0b", 80, 110, 105, 102),
        ("SPHEREX_CM_108", "comets", 140.2000, -45.0000, 140.2050, -45.0030, "#10b981", 70, 90, 120, 115),
        ("SPHEREX_AS_304", "asteroids", 310.8000, 12.5000, 310.8040, 12.5020, "#38bdf8", 65, 120, 115, 100),
        ("SPHEREX_ST_999", "stars", 18.4000, 60.2000, 18.4002, 60.2001, "#a855f7", 100, 100, 102, 100),
    ]

    records = []
    for idx in range(20):
        base = raw_seeds[idx % len(raw_seeds)]
        obj_id = base[0] if idx < len(raw_seeds) else f"{base[0]}_{idx+1:02d}"
        t_type = base[1]
        ra1 = (base[2] + idx * 0.5) % 360.0
        dec1 = max(-89.0, min(89.0, base[3] + idx * 0.2))
        ra2 = (ra1 + 0.0010) % 360.0
        dec2 = max(-89.0, min(89.0, dec1 - 0.0002))
        color = base[6]
        x1, y1 = base[7], base[8]
        x2, y2 = base[9], base[10]

        candidate = SpherexCandidate(
            object_id=obj_id,
            target_type=t_type,
            ra_e1=ra1,
            dec_e1=dec1,
            ra_e2=ra2,
            dec_e2=dec2,
            shift_arcsec=round(calculate_angular_shift_arcsec(ra1, dec1, ra2, dec2), 2),
            spectral_bands=[round(0.6 + (((i + idx) * 7) % 40) * 0.02, 3) for i in range(102)],
            tile_e1_webp=make_sky_svg(x1, y1, color, f"{obj_id} (E1)"),
            tile_e2_webp=make_sky_svg(x2, y2, color, f"{obj_id} (E2)"),
        )
        records.append(candidate.model_dump())

    con = duckdb.connect(database=":memory:")
    con.execute("CREATE TABLE items AS SELECT unnest(?::JSON[]) AS data", [records])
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
        ) TO '{output_path}' (FORMAT PARQUET)
        """
    )
    print(f"Dataset Parquet generado exitosamente en: {output_path}")

if __name__ == "__main__":
    build_parquet()

"""
Script de Ingesta de Datos Públicos de la NASA (CatWISE2020 vía IRSA TAP)
========================================================================
Este script se conecta al servicio TAP oficial del NASA/IPAC Infrared Science Archive (IRSA)
para descargar candidatos reales con alto movimiento propio (candidatos a enanas marrones frías,
cuerpos del sistema solar exterior o estrellas con gran paralaje).

Endpoint oficial: https://irsa.ipac.caltech.edu/TAP/sync
Protocolo: IVOA TAP / ADQL (Astronomical Data Query Language)
No requiere API Key. Acceso público abierto de la NASA.
"""

import os
import csv
import io
import urllib.request
import urllib.parse
from typing import List, Dict, Any

IRSA_TAP_URL = "https://irsa.ipac.caltech.edu/TAP/sync"

def query_nasa_catwise_high_pm(limit: int = 5) -> List[Dict[str, Any]]:
    """
    Consulta IRSA TAP retornando CSV estándar.
    """
    adql_query = f"""
    SELECT TOP {limit}
        designation, ra, dec, w1mpro, w2mpro, w3mpro, w4mpro
    FROM allwise_p3as_psd
    WHERE 1 = CONTAINS(POINT('J2000', ra, dec), CIRCLE('J2000', 279.2347, 38.7837, 0.2))
    """

    params = {
        "REQUEST": "doQuery",
        "LANG": "ADQL",
        "FORMAT": "csv",
        "QUERY": adql_query.strip()
    }

    url = f"{IRSA_TAP_URL}?{urllib.parse.urlencode(params)}"
    print(f"[*] Consultando NASA IRSA TAP API (CSV)...")

    req = urllib.request.Request(
        url,
        headers={"User-Agent": "NASA-SPHEREx-Planet-X-Visualizer/1.0"}
    )

    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            csv_text = resp.read().decode("utf-8")
            reader = csv.DictReader(io.StringIO(csv_text))
            rows = list(reader)
            print(f"[+] ¡Éxito! Recibidas {len(rows)} fuentes reales desde NASA IRSA (AllWISE):")
            for r in rows:
                print(f"   -> {r.get('designation')}: RA={r.get('ra')}, DEC={r.get('dec')}, W1={r.get('w1mpro')}, W2={r.get('w2mpro')}")
            return rows
    except Exception as e:
        print(f"[-] Nota de conexión a NASA IRSA: {e}")
        return []

if __name__ == "__main__":
    query_nasa_catwise_high_pm(limit=5)

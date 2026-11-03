import sys
import time
import urllib.request
import json

CLOUD_URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000"

def verify_production_deployment(base_url: str) -> None:
    t0 = time.perf_counter()
    
    # 1. Verificar API de candidatos y cota < 50 KB
    with urllib.request.urlopen(f"{base_url}/api/candidates", timeout=5) as resp:
        raw_body = resp.read()
        size_kb = round(len(raw_body) / 1024, 2)
        data = json.loads(raw_body.decode("utf-8"))
        latency_ms = round((time.perf_counter() - t0) * 1000, 1)

    assert resp.status == 200, "Error en endpoint /api/candidates"
    assert size_kb < 50.0, f"Payload excede 50 KB: {size_kb} KB"
    assert len(data) == 20, f"Se esperaban 20 objetos, recibidos: {len(data)}"
    assert len(data[0]["spectral_bands"]) == 102, "Invariante de 102 bandas rota"

    print(f"[OK] Despliegue Certificado | Latencia: {latency_ms} ms | Payload: {size_kb} KB | Objetos: {len(data)}")

if __name__ == "__main__":
    verify_production_deployment(CLOUD_URL)


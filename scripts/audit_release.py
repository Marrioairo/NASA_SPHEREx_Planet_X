import json
import sys
import urllib.request

RELEASE_META = {
    "tag": "v1.0.0",
    "commit": "8119741d91f0eaf7e742ff4499ab397c78387757",
    "max_kb": 50.0,
    "expected_bands": 102,
    "expected_objects": 20,
}

def audit_release_endpoint(url: str = "http://127.0.0.1:8000/api/candidates") -> None:
    """Verifica el contrato de producción v1.0.0 en orden estructurado."""
    # 1. Lectura de red y medición de payload
    with urllib.request.urlopen(url, timeout=5) as response:
        raw_bytes = response.read()
        payload_kb = round(len(raw_bytes) / 1024, 2)
        candidates = json.loads(raw_bytes.decode("utf-8"))

    # 2. Validación de invariantes de misión
    assert response.status == 200, "HTTP Status inválido"
    assert payload_kb < RELEASE_META["max_kb"], f"Exceso de payload: {payload_kb} KB"
    assert len(candidates) == RELEASE_META["expected_objects"], "Conteo de objetos incorrecto"
    assert len(candidates[0]["spectral_bands"]) == RELEASE_META["expected_bands"], "Faltan bandas"

    # 3. Reporte de salida
    print(f"[CERTIFICADO {RELEASE_META['tag']}] Commit: {RELEASE_META['commit'][:7]}")
    print(f"Payload: {payload_kb} KB | Objetos: {len(candidates)} | Bandas: 102 | Estado: READY")

if __name__ == "__main__":
    target_url = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000/api/candidates"
    audit_release_endpoint(target_url)


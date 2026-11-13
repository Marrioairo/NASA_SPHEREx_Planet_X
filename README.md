# 🛰️ NASA SPHEREx & Planet X — Temporal Anomaly Visualizer

**NASA Space Apps Challenge 2026 — SPHEREx & Planet X Explorer**

[![Pytest](https://img.shields.io/badge/Pytest-17%20PASS-brightgreen.svg)]()
[![Vitest](https://img.shields.io/badge/Vitest-23%20PASS-brightgreen.svg)]()
[![Total Tests](https://img.shields.io/badge/Tests-40%2F40%20PASS-brightgreen.svg)]()
[![Payload](https://img.shields.io/badge/Payload-%3C%2050%20KB-blue.svg)]()
[![SPHEREx Bands](https://img.shields.io/badge/SPHEREx-102%20Bands%20(0.75--5.0%20μm)-purple.svg)]()
[![Engine](https://img.shields.io/badge/Engine-DuckDB%20(0%20VRAM)-orange.svg)]()
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)]()

> **¿Cómo encuentra la NASA a un planeta oculto a 400 AU del Sol?**
> Detectando un salto de paralaje de **10–20 arcsec** entre dos imágenes infrarrojas tomadas con 6 meses de diferencia — exactamente lo que visualiza esta herramienta con las 102 bandas fotométricas de SPHEREx.

---

## 🌌 1. El Problema Científico

SPHEREx mapea el cielo completo cada 6 meses en **102 bandas espectrales (0.75 – 5.0 μm)**. Al comparar las dos capturas (Época 1 vs Época 2), los objetos del Sistema Solar revelan su naturaleza por dos firmas únicas:

| Objeto | Firma Astrométrica | Firma Espectroscópica |
|:---|:---|:---|
| **Planeta X / Planeta Nueve** | Salto de paralaje **10–20"** por la órbita terrestre (2 AU en 6 meses) | **Nulo en óptico** (<0.9 μm) + **pico de emisión térmica** en 4–5 μm |
| **Enanas Marrones (T/Y)** | Movimiento propio **1–10"** | Profundas bandas de absorción de **CH₄** en 1.6 μm y 3.3 μm |
| **Cometas / Asteroides** | Desplazamiento rápido **>30"** | Curva continua según temperatura de superficie |

---

## 🏛️ 2. Arquitectura del Sistema

```
NASA_SPHEREx_Planet_X/
├── app/                             # Backend Python (Clean Architecture)
│   ├── core/config.py               # Invariantes científicos (50 KB payload, 102 bandas)
│   ├── domain/
│   │   ├── models.py                # Entidad SpherexCandidate (Pydantic v2, tipado estricto)
│   │   └── services/
│   │       └── astro_calculator.py  # Haversine esférico + wrap 0°/360° + protección polar
│   ├── infrastructure/
│   │   ├── astro/fits_reader.py     # Lector FITS/MEF con guard anti Header-Bomb DoS
│   │   └── repositories/
│   │       └── duckdb_repository.py # DuckDB en memoria: ZoneMap, Bounding Box O(1), sandbox
│   ├── services/candidate_service.py# Orquestador con control de payload < 50 KB
│   └── main.py                      # API FastAPI (5 endpoints) + SPA estática montada
│
├── src/                             # Frontend React 19 + TypeScript
│   ├── App.tsx                      # Mission Cockpit Layout (2 paneles, sin scroll)
│   ├── components/
│   │   ├── AllSkyMap.tsx            # Proyección ecuatorial RA/Dec con marcadores por tipo
│   │   ├── SpherexVisualizer.tsx    # Blink Comparator + Inspector 102 bandas + Diff Image
│   │   ├── CoordinateSearch.tsx     # Búsqueda por cono con presets de benchmarks NASA
│   │   └── DatasetUploader.tsx      # Importador CSV/JSON con guard 50 MB y cap 100 objetos
│   ├── utils/
│   │   ├── astroCoordinates.ts      # Haversine en TypeScript, nearest-neighbor
│   │   └── spherexOptics.ts         # Agregación 6 detectores LVF, SVG diff image, Aladin URL
│   └── types/spherex.ts             # Contratos TypeScript sincronizados con el backend
│
├── scripts/
│   ├── generate_spherex_parquet.py  # Genera dataset base con 8 benchmarks calibrados + AllWISE
│   └── ingest_official_release.py   # Ingestor universal: FITS, Parquet, CSV, TSV, JSON
│
├── tests/                           # 17 Pytest (backend)
├── Dockerfile                       # Multi-stage: Node 22 (build) + Python 3.12 (runtime)
├── docker-compose.prod.yml          # Producción: 4 vCPUs, 4 GB DuckDB, volumen persistente
└── data/
    └── spherex_candidates.parquet   # Dataset columnar con ZoneMap físico (dec ASC, ra ASC)
```

---

## 🚀 3. Demo en 60 Segundos (Localhost)

```powershell
# Terminal 1 — Backend (FastAPI + DuckDB)
python -m uvicorn app.main:app --reload --port 8000

# Terminal 2 — Frontend (Vite HMR)
npm run dev
# Abre: http://localhost:5173
```

La interfaz carga en modo **Offline-First**: si el backend no está disponible, la semilla de datos integrada (`OFFLINE_SEED`) muestra todos los componentes funcionales sin errores.

### Cargar datos oficiales de la NASA (Data Drop)

```powershell
# Cuando la NASA libere su dataset (.fits / .csv / .parquet):
python scripts/ingest_official_release.py --input ruta/al/archivo_nasa.fits

# DuckDB procesa y genera automáticamente:
# → data/spherex_candidates.parquet (ordenado ZoneMap dec ASC, ra ASC)
# → data/ingestion_status.json (progreso visible en /api/ingest/status)
```

Formatos soportados automáticamente: **FITS (simple + MEF)**, **Parquet**, **CSV**, **TSV**, **JSON**.

---

## ✅ 4. Suite de Pruebas Automatizadas (40/40 PASS)

```powershell
# Backend (17 Pytest) — < 10 segundos
python -m pytest -v

# Frontend (23 Vitest) — < 10 segundos
npm test -- --run

# Compilación de producción (TypeScript estricto)
npm run build
```

| Suite | Cobertura |
|:---|:---|
| `test_api.py` | 5 endpoints REST, payload < 50 KB, respuestas de error |
| `test_engine.py` | Invariantes astrofísicos, Haversine, rechazo de bandas inválidas |
| `test_parquet_pipeline.py` | Pipeline ZoneMap, benchmarks NASA, firma IR de Planeta X |
| `test_security_and_astrometry.py` | SQLi, Header-Bomb FITS, sanitización de columnas, polos celestes |
| `test_universal_ingestion.py` | Ingesta CSV flexible, búsqueda de cono en caliente |
| `src/__tests__/` (Vitest) | Blink Comparator, 102 bandas, AllSkyMap, CoordinateSearch, integración |

---

## ⚙️ 5. Variables de Entorno

```ini
# Límites locales (desarrollo)
DUCKDB_THREADS=2
DUCKDB_MAX_MEMORY=512MB

# Producción en servidor (D4s_v7: 4 vCPUs, 16 GB RAM)
DUCKDB_THREADS=4
DUCKDB_MAX_MEMORY=4GB
```

---

## 🐳 6. Despliegue en Producción (Docker)

```bash
# Construir y levantar con persistencia de datos
docker compose -f docker-compose.prod.yml up -d --build

# Verificar que el sistema está operativo
curl http://localhost:8000/api/health
```

La imagen Docker multi-stage compila React 19 (Node 22-alpine) y empaqueta el backend Python 3.12-slim en un único contenedor que sirve la SPA estática directamente desde FastAPI — **cero VRAM, cero GPU, cero servicios externos**.

---

## 🔬 7. Benchmarks Científicos Integrados

El dataset base incluye 8 objetos de calibración verificados contra catálogos reales:

| ID | Tipo | RA (E1) | Dec (E1) | Shift | Por qué es benchmark |
|:---|:---|:---:|:---:|:---:|:---|
| `SPHEREX_PX_001` | Planet X | 210.125° | −15.400° | **14.24"** | Paralaje hipotético en límite del Sistema Solar |
| `SPHEREX_BARNARD` | Estrella | 269.452° | +4.693° | **5.15"** | Mayor movimiento propio del cielo (10.3"/año) |
| `SPHEREX_EPS_INDI_B` | Enana Marrón | 331.044° | −56.783° | **2.16"** | Par binario T1+T6 ligado gravitacionalmente |
| `SPHEREX_WISE_0855` | Enana Marrón | 133.795° | −7.245° | **4.05"** | Enana Y ultrafría: Teff ≈ 250 K |
| `SPHEREX_RW_AUR` | Estrella T Tauri | 76.956° | +30.401° | **0.04"** | Absorción por disco protoplanetario |
| `SPHEREX_R_DRA` | Estrella Mira | 248.168° | +66.755° | **0.04"** | Variable gigante roja pulsante |
| `SPHEREX_CM_108` | Cometa | 140.200° | −45.000° | **42.38"** | Cometa rápido del Sistema Solar |
| `SPHEREX_AS_304` | Asteroide | 310.800° | +12.500° | **32.40"** | Asteroide del Cinturón Principal |

---

## 👥 Equipo

Desarrollado para el **NASA Space Apps Challenge 2026**.  
Arquitectura agéntica asistida por **Antigravity** (Google DeepMind) · Licencia Apache 2.0.

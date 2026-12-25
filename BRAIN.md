# 🧠 BRAIN.md — NASA SPHEREx & Planet X Architecture & Memory Matrix

> [!WARNING]
> **Documento histórico.** Describe el prototipo FastAPI + DuckDB + React, archivado en `archive/legacy_fastapi_react/`
> porque generaba datos simulados. El producto actual es **Flask (`app.py`, `spherex.py`) + `static/`**: ver `README.md`.

**Mission:** NASA Space Apps Challenge — Planet X and SPHEREx Explorer  
**System Designation:** `NASA_SPHEREx_Planet_X_Web_Visualizer`  
**Current Phase:** Production Hardened Release — v1.3.0-hardened  
**Target Repository:** `https://github.com/Marrioairo/NASA_SPHEREx_Planet_X`  
**Last Update:** 2026-11-09  

---

## 🧭 1. Resumen Ejecutivo y Estado del Proyecto

| Fase | Descripción | Estado | Métricas Clave |
|---|---|---|---|
| **Fase 1** | Núcleo Backend, Invariantes y Astrometría TDD | [COMPLETED_AND_CERTIFIED] | 6 Pytest, <50KB payload guard |
| **Fase 2** | Blink Comparator y 102 Bandas Espectrales | [COMPLETED_AND_CERTIFIED] | 3 Vitest, WCS toggle, Auto-blink 800ms |
| **Fase 3** | Proyección Celeste All-Sky Map e Integración | [COMPLETED_AND_CERTIFIED] | 1 Vitest, Coordenadas RA/Dec, Resiliencia Offline |
| **Fase 4** | Pipeline Parquet con DuckDB y Micro-Tiles SVG | [COMPLETED_AND_CERTIFIED] | 1 Pytest, 38.09 KB payload total, Proxy Vite |
| **Fase 5** | Unificación ASGI, Despliegue Docker y Public Data | [COMPLETED_AND_CERTIFIED] | 8 Pytest, 4 Vitest, Build 1.70s, StaticFiles |
| **Fase 6** | Pipeline Híbrido AllWISE TAP + Firma Térmica P-X | [COMPLETED_AND_CERTIFIED] | 9 Pytest, 4 Vitest, 39.32 KB Payload |
| **Fase 7 (Completa)** | Objetivos Oficiales NASA + Coordenadas URL + Resta Diff + 6 Detectores + Aladin Lite | [COMPLETED_AND_CERTIFIED] | 10 Pytest, 19 Vitest (29 PASS), 39.50 KB Payload |
| **Fase 8 (Ingesta NASA Drop)** | Ingestor Universal + Lector FITS + Búsqueda en Caliente + Uploader UI | [COMPLETED_AND_CERTIFIED] | 12 Pytest, 21 Vitest (33 PASS), 39.50 KB Payload |
| **Fase 9 (DevSecOps & Astrometría)** | Haversine Esférico (Meridiano 0°/360°) + Sandbox DuckDB + FITS MEF & DoS Shield + DOM 60 FPS | [COMPLETED_AND_CERTIFIED] | 16 Pytest, 23 Vitest (39 PASS), 39.50 KB Payload |
| **Fase 10 (JPL Tactical UI)** | Consola de Misión NASA JPL + Retícula WCS + Inspector Espectral Interactivo + Grid Celeste | [COMPLETED_AND_CERTIFIED] | 16 Pytest, 23 Vitest (39 PASS), Build 1.89s, 0 VRAM |

---

## 🏛️ 2. Decisiones Arquitectónicas Fundamentales (ADR)

### ADR-01: Almacenamiento Columnar con DuckDB y Parquet
* **Contexto:** La app debe operar con 0 VRAM local y responder en $< 50\,\text{ms}$.
* **Decisión:** Almacenar los catálogos en `data/spherex_candidates.parquet` e inicializar consultas analíticas mediante DuckDB en memoria (`:memory:`).
* **Beneficio:** Compresión columnar nativa, lectura instantánea y soporte de arrays vectoriales para las 102 bandas fotométricas.

### ADR-02: Micro-Recortes Celestes Vectoriales (SVG Data-URI)
* **Contexto:** Evitar peticiones HTTP adicionales a servidores de imágenes externos que puedan fallar o incurrir en latencia.
* **Decisión:** Codificar las miniaturas astronómicas directamente como SVG vectoriales en formato `data:image/svg+xml;utf8,...` en el archivo Parquet.
* **Beneficio:** Payload total de 20 candidatos con 102 bandas y 40 imágenes vectoriales es de **39.32 KB**, holgadamente bajo el umbral estricto de **50 KB**.

### ADR-03: Contenedor Unificado ASGI (FastAPI + Vite Static)
* **Contexto:** Despliegue en Azure Container Apps o cualquier Docker runner con cold start mínimo y sin complicaciones de CORS.
* **Decisión:** Compilación multi-stage en Docker (Node 22 para Vite $\rightarrow$ Python 3.12-slim para FastAPI). FastAPI monta `dist/assets` y entrega `dist/index.html` en `/`.
* **Beneficio:** Un solo puerto expuesto (8000), sin necesidad de Nginx redundante, y arranque en $<2$ segundos.

---

## 🧪 3. Matriz de Pruebas Automatizadas (TDD)

```
Test Suites Certificadas:
├── Backend (Pytest): 9/9 PASS (1.41s)
│   ├── tests/test_api.py::test_health_endpoint
│   ├── tests/test_api.py::test_candidates_endpoint
│   ├── tests/test_api.py::test_shift_endpoint
│   ├── tests/test_api.py::test_root_serves_public_web_tool
│   ├── tests/test_engine.py::test_angular_shift_detection
│   ├── tests/test_engine.py::test_category_filtering
│   ├── tests/test_engine.py::test_spectral_bands_count
│   ├── tests/test_parquet_pipeline.py::test_parquet_file_generated_and_loaded
│   └── tests/test_parquet_pipeline.py::test_hybrid_irsa_and_planet_x_thermal_signature
└── Frontend (Vitest): 4/4 PASS (4.61s)
    ├── src/__tests__/AppIntegration.test.tsx::renderiza el mapa celeste, filtra y actualiza
    ├── src/__tests__/SpherexVisualizer.test.tsx::renders metadata and Planet X candidate warning badge
    ├── src/__tests__/SpherexVisualizer.test.tsx::toggles between Epoch 1 and Epoch 2
    └── src/__tests__/SpherexVisualizer.test.tsx::displays all 102 spectral bands correctly
```

---

## 🔭 4. Estrategia de Ingesta de Datos Públicos de la NASA

### ¿Qué está buscando específicamente el reto?
1. **Planeta X / Planeta Nueve:**
   - Objeto hipotético en el cinturón exterior ($300 - 800\text{ AU}$).
   - **Firma espectral:** Prácticamente nulo en el óptico ($<0.9\,\mu\text{m}$), pero con emisión térmica residual medible en longitudes de onda largas de SPHEREx ($4.0 - 5.0\,\mu\text{m}$).
   - **Firma astrométrica:** Desplazamiento aparente por paralaje de hasta $\approx 1375\text{ arcsec}$ a 300 AU, $1031$ a 400 AU y $516$ a 800 AU entre barridos separados por 6 meses ($\Delta\theta \approx 206265 \times 2\text{ AU}/d$): de 84 a 224 píxeles de SPHEREx, más que un campo de 4′. Entre visitas separadas 1 año el paralaje se cancela y queda el movimiento orbital ($\approx 57 - 249\text{ arcsec/año}$ en órbita circular).
2. **Enanas Marrones Frías (Tipo Espectral T e Y):**
   - Temperaturas $< 500\text{ K}$, exhibiendo fuertes bandas de absorción molecular ($\text{CH}_4$ a $1.6\,\mu\text{m}$ y $3.3\,\mu\text{m}$, $\text{H}_2\text{O}$ a $1.4\,\mu\text{m}$ y $1.9\,\mu\text{m}$).
3. **Objetos Cercanos a la Tierra y Cinturón Principal (Asteroides / Cometas):**
   - Movimiento propio aparente muy elevado ($> 50\text{ arcsec}$ en 6 meses).

### Fuentes de Datos Públicas Precursoras de SPHEREx:
Dado que SPHEREx realiza sus barridos celestes a partir de su lanzamiento y calibración, la comunidad científica de la NASA y el reto emplean los catálogos infrarrojos precursores del **NASA/IPAC Infrared Science Archive (IRSA)**:
- **CatWISE2020:** Catálogo de 1.89 mil millones de fuentes combinando WISE y NEOWISE ($3.4\,\mu\text{m}$ y $4.6\,\mu\text{m}$), ideal para medir movimiento propio y paralaje.
- **NEOWISE Single Exposure (L1b):** Detección temporal por épocas para emular el *Blink Comparator*.
- **IRSA TAP Service (Table Access Protocol):** Endpoint público estándar IVOA para consultas astronómicas vía ADQL:
  `https://irsa.ipac.caltech.edu/TAP/sync`

### Ejemplo de Consulta ADQL para Fuentes con Alto Movimiento Propio:
```sql
SELECT TOP 100
    source_name, ra, dec, pmra, pmdec, w1mpro, w2mpro
FROM catwise_2020
WHERE SQRT(POWER(pmra, 2) + POWER(pmdec, 2)) > 500.0  -- mas/yr (>0.5 arcsec/año)
  AND (w1mpro - w2mpro) > 1.5                        -- Color infrarrojo ultra-rojo (indicativo de objeto frío)
```

---

## 🚀 5. Checklist de Entrega y Producción

- [x] Backend Clean Architecture con Pydantic v2 y DuckDB
- [x] Límite estricto de payload $< 50\,\text{KB}$ certificado (38.09 KB)
- [x] 102 Bandas espectrales ($0.75 - 5.0\,\mu\text{m}$) implementadas en dominio y visualizador
- [x] Blink Comparator (Época 1 vs Época 2) con control manual y automático (800ms)
- [x] Vector SVG tiles autónomos en Parquet (cero 404s)
- [x] Servidor unificado FastAPI sirviendo el bundle compilado de Vite
- [x] Dockerfile multi-stage production-ready
- [x] Documentación de usuario (`README.md`, `INSTRUCCIONES_OPERATIVAS.txt`) y de arquitectura (`BRAIN.md`)


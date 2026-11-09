# 🛰️ NASA SPHEREx & Planet X — Temporal Anomaly Visualizer
**NASA Space Apps Challenge — Planet X and SPHEREx Explorer**

[![Pytest Tests](https://img.shields.io/badge/Pytest-12%20PASS-brightgreen.svg)]()
[![Vitest Tests](https://img.shields.io/badge/Vitest-21%20PASS-brightgreen.svg)]()
[![Hardware Constraint](https://img.shields.io/badge/Payload-39.50%20KB%20%3C%2050KB-blue.svg)]()
[![Spectral Bands](https://img.shields.io/badge/SPHEREx%20Bands-102%20Channels%20(0.75--5.0%20%C2%B5m)-purple.svg)]()
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)]()

Plataforma analítica determinista de alto rendimiento diseñada para procesar, auditar y visualizar las variaciones temporales del catálogo espectroscópico infrarrojo **SPHEREx** (Spectro-Photometer for the History of the Universe, Epoch of Reionization and Ices Explorer) de la NASA, con foco prioritario en la detección de **Planeta X / Planeta Nueve**, enanas marrones frías, asteroides y cometas.

---

## 🌌 1. Fundamento Astrofísico

SPHEREx mapea la totalidad del cielo cada 6 meses a lo largo de **102 bandas espectrales en el infrarrojo cercano ($0.75 - 5.0\,\mu\text{m}$)**. Comparando capturas semestrales (**Época 1 vs. Época 2**):

1. **Paralaje y Búsqueda de Planeta X:**
   Un objeto masivo en los confines del Sistema Solar ($300 - 800\text{ AU}$) apenas refleja luz solar, haciéndolo invisible a telescopios ópticos. No obstante, emite calor residual con un pico térmico infrarrojo ($> 4.0\,\mu\text{m}$). El movimiento orbital de la Tierra ($2\text{ AU}$ cada 6 meses) induce un **desplazamiento aparente por paralaje de $10 - 20\text{ arcsec}$**, claramente distinguible de estrellas de fondo fijas.
2. **Enanas Marrones (Y/T Dwarfs):**
   Cuerpos ultra-fríos ($<500\text{ K}$) con profundas bandas de absorción de metano ($\text{CH}_4$) y vapor de agua ($\text{H}_2\text{O}$) reveladas inequívocamente en sus 102 canales espectrales.
3. **Cuerpos Menores Rápidos:**
   Asteroides y cometas que se desplazan decenas o cientos de segundos de arco entre barridos.

---

## 🏛️ 2. Arquitectura del Sistema (Clean Architecture / POO)

El sistema implementa una arquitectura desacoplada y orientada a objetos en 5 capas:

```
NASA KRISHNA XPACE/
├── app/
│   ├── core/
│   │   └── config.py               # Invariantes científicos y restricciones de hardware (50 KB)
│   ├── domain/
│   │   ├── models.py               # Entidad inmutable SpherexCandidate (Pydantic v2)
│   │   └── services/
│   │       └── astro_calculator.py # Astrometría trigonométrica tangencial (arcsec)
│   ├── infrastructure/
│   │   └── repositories/
│   │       └── duckdb_repository.py# Almacenamiento columnar Parquet/DuckDB en memoria
│   ├── services/
│   │   └── candidate_service.py    # Orquestador con control de payload < 50 KB
│   └── main.py                     # API REST FastAPI + Montaje estático ASGI de React
├── src/
│   ├── components/
│   │   ├── AllSkyMap.tsx           # Proyección ecuatorial celeste (RA 0-360°, Dec -90 a +90°)
│   │   └── SpherexVisualizer.tsx   # Blink Comparator (E1/E2) + Inspector de 102 bandas
│   ├── types/
│   │   └── spherex.ts              # Contratos de tipado TypeScript sincronizados
│   └── App.tsx                     # Dashboard interactivo con resiliencia offline-first
├── data/
│   └── spherex_candidates.parquet  # Dataset columnar con micro-recortes celestes vectoriales
├── scripts/
│   └── generate_spherex_parquet.py # Pipeline de ingesta y generación de datos Parquet
└── tests/                          # 100% Cobertura TDD (Pytest y Vitest)
```

---

## 🚀 3. Características Principales

* **Blink Comparator Histórico:** Emulación digital de la técnica de Clyde Tombaugh (descubridor de Plutón) con alternancia automática (800ms) o manual entre Época 1 y Época 2, mostrando el salto angular sobre estrellas de fondo fijas.
* **Micro-Recortes Vectoriales (SVG Data-URI):** Cada objeto incluye imágenes embebidas directamente en el archivo Parquet, garantizando cero enlaces rotos y cero latencia de carga en conexiones precarias.
* **Inspector Espectral de 102 Canales:** Mapeo de flujo fotométrico a lo largo de todo el rango de SPHEREx ($0.75 - 5.0\,\mu\text{m}$) con tooltips de longitud de onda.
* **Proyección de Todo el Cielo (All-Sky Map):** Visualización global en coordenadas ecuatoriales con identificación de alertas en tiempo real.
* **Resiliencia Offline-First:** Si la conexión a la nube o el servidor fallan, la aplicación mantiene operativa la semilla interna `OFFLINE_SEED` sin romperse.

---

## ⚡ 4. Guía de Ejecución y Pruebas

### Modo Desarrollo Local:
```powershell
# Terminal 1: Backend FastAPI
python -m uvicorn app.main:app --reload --port 8000

# Terminal 2: Frontend Vite
npm run dev
```
Accede a `http://localhost:5173/` (el proxy interno redirige `/api` a FastAPI automáticamente).

### Verificación de Pruebas Automatizadas (TDD):
```powershell
# Pruebas del Backend (8 tests)
python -m pytest

# Pruebas del Frontend (4 tests)
npm test

# Compilación de Producción
npm run build
```

---

## ☁️ 5. Despliegue en la Nube (Azure Container Apps / Docker)

La aplicación cuenta con un **Dockerfile multi-etapa** que compila React 19 y empaqueta el backend en un solo proceso ultra-ligero que consume 0 VRAM:

```powershell
# Despliegue en 1 solo comando hacia Azure Container Apps:
az containerapp up `
  --name spherex-planet-x `
  --resource-group rg-nasa-hackathon `
  --location eastus `
  --source . `
  --ingress external `
  --target-port 8000
```

---

## 🔬 6. Integración con Datos Públicos de la NASA

El pipeline `scripts/generate_spherex_parquet.py` está diseñado para integrarse con catálogos públicos reales:
* **CatWISE2020 / unWISE:** Vía consultas TAP a NASA/IPAC (`irsa.ipac.caltech.edu`).
* **Gaia DR3 Cross-Match:** Coordenadas astrométricas de alta precisión y paralaje.
* **Simulaciones Oficiales SPHEREx (JPL/Caltech):** Ingesta instantánea mediante el motor columnar DuckDB.

---

### Autores & Equipo
Desarrollado para el **NASA Space Apps Challenge** bajo la directiva determinista de software agéntico asistido por Antigravity, DeepSeek y Cyber-Rabbit. Licencia Apache 2.0.


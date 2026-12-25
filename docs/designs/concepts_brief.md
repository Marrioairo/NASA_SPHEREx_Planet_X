# CONCEPTS BRIEF — NASA SPHEREx & Planet X Temporal Visualizer
> **Documento histórico** del prototipo archivado en `archive/legacy_fastapi_react/`. El producto actual está en `README.md`.

**Misión:** NASA Space Apps Challenge 2026 — SPHEREx & Planet X Explorer  
**Estatus:** Certified Baseline (v1.4.1-local)  
**Metodología:** Elephant-Goldfish Model (EGM) Spec-First & Modern Web Guidance 1.0  

---

## 1. Declaración del Problema y Objetivos
- **Problema Científico:** Detección de objetos transneptunianos (Planeta Nueve / Planeta X), enanas marrones frías (Y/T), asteroides y cometas analizando la variación temporal entre épocas de observación (Época 1 vs Época 2, separación de 6 meses) del telescopio espacial SPHEREx.
- **Invariantes Astrofísicos:**
  1. *Paralaje Orbital de Planeta X:* $\Delta\theta \approx 206265 \times 2/d_{\text{AU}}$, es decir $\approx 1375\text{ arcsec}$ a 300 AU y $516$ a 800 AU, debido al movimiento de 2 AU de la Tierra en 6 meses.
  2. *Espectro Fotométrico de 102 Bandas ($0.75 - 5.0\,\mu\text{m}$):*
     - Planeta X: nulo en óptico ($<0.9\,\mu\text{m}$) con fuerte emisión térmica infrarroja ($4.0 - 5.0\,\mu\text{m}$).
     - Enanas marrones frías: marcadas líneas de absorción de metano ($\text{CH}_4$) en $1.6\,\mu\text{m}$ y $3.3\,\mu\text{m}$.
     - Estrellas / Calibración: flujo térmico estelar plano/continuo.
  3. *Restricción de Red:* Cota estricta de payload $< 50\text{ KB}$ por consulta para garantizar respuesta sub-segundo en cualquier red.

---

## 2. Arquitectura de Sistema y Componentes
```
[ CLIENT / UI (React 19 + TypeScript + Vite) ]
  ├── Mission Cockpit Layout (2 paneles fijos, 0-scroll principal)
  ├── AllSkyMap (Proyección ecuatorial RA 0-360°, Dec -90° a +90°)
  ├── Clyde Tombaugh Blink Comparator (800ms auto-blink + vector Δθ)
  ├── Inspector Espectral 102 Bandas (Marcadores físicos CH4 y Thermal)
  └── Offline-First Resilience (OFFLINE_SEED integrado ante desconexión)
          │
      REST API (/api/candidates, /api/shift, /api/search, /api/ingest/status)
          │
[ BACKEND (FastAPI + Clean Architecture) ]
  ├── AstroCalculator: Haversine esférico + wrap-around 0°/360° + blindaje polar (>=89°)
  ├── DuckDBCandidateRepository: Base de datos columnar en memoria con ZoneMap físico
  ├── FitsReader: Lector astronómico MEF con guard anti Header-Bomb DoS
  └── Ingestor Universal: Soporte FITS, Parquet, CSV, TSV y JSON sin dependencias pesadas
```

---

## 3. Matriz de Seguridad y Rendimiento Frontend
- **Sanitización XSS:** Micro-recortes SVG generados con plantillas sanitizadas y codificación segura de caracteres URI.
- **Accesibilidad y Semántica:** Elementos semánticos `<header>`, `<main>`, `<aside>`, roles ARIA en alertas de detección.
- **Rendimiento 60 FPS:** Límite DOM de 100 candidatos con ordenación por movimiento propio más significativo, cero re-renders pesados en el bucle de blink.


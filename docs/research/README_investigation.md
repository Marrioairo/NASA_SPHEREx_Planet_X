# 🔭 NASA Space Apps 2026 — Planet X & SPHEREx Research

[![Challenge](https://img.shields.io/badge/NASA%20Space%20Apps-2026-blue?logo=nasa)](https://www.spaceappschallenge.org/nasa-space-apps-challenge/challenges/planet-x-and-spherex/)
[![Difficulty](https://img.shields.io/badge/Difficulty-ADVANCED-red)]()
[![Categories](https://img.shields.io/badge/Categories-Astrophysics%20%7C%20Planets%20%26%20Moons%20%7C%20Software-purple)]()
[![Status](https://img.shields.io/badge/Status-Research%20Only-green)]()
[![License](https://img.shields.io/badge/License-MIT-yellow)](LICENSE)
[![EGM Protocol](https://img.shields.io/badge/Protocol-EGM%20Elephant--Goldfish-orange)]()

> **📚 Repositorio de investigación científica pura.**  
> Este repositorio contiene exclusivamente documentación, análisis y referencias científicas para el reto *Planet X and SPHEREx* del NASA Space Apps Challenge 2026. **No contiene código del proyecto principal** → ver [repositorio de implementación](https://github.com/Marrioairo/NASA_SPHEREx_Planet_X).

---

## 📋 Tabla de Contenidos

1. [El Reto Oficial](#-el-reto-oficial)
2. [Contexto Científico SPHEREx](#️-contexto-científico-spherex)
3. [Las 102 Bandas Espectrales](#-las-102-bandas-espectrales)
4. [Blink Comparator: de Tombaugh a lo Digital](#️-blink-comparator-de-tombaugh-a-lo-digital)
5. [Fuentes de Datos Oficiales](#-fuentes-de-datos-oficiales)
6. [Ecosistema de Acceso a Datos](#-ecosistema-de-acceso-a-datos)
7. [Objetos Benchmark](#-objetos-benchmark)
8. [Criterios de Evaluación del Jurado](#-criterios-de-evaluación-del-jurado)
9. [Referencias Bibliográficas](#-referencias-bibliográficas)

---

## 🎯 El Reto Oficial

| Campo | Valor |
|:---|:---|
| **Título** | *Planet X and SPHEREx* |
| **URL oficial** | [spaceappschallenge.org/…/planet-x-and-spherex](https://www.spaceappschallenge.org/nasa-space-apps-challenge/challenges/planet-x-and-spherex/) |
| **Dificultad** | 🔴 ADVANCED |
| **Categorías** | Astrophysics · Planets & Moons · Software |
| **Técnica clave** | Blink Comparator digital |
| **Inspiración** | [Backyard Worlds: Planet 9](https://www.zooniverse.org/projects/marckuchner/backyard-worlds-planet-9) (Zooniverse) |

### Objetivo

Crear una **herramienta web pública** que permita a cualquier persona:

1. **Visualizar** imágenes del cielo capturadas por el telescopio espacial SPHEREx.
2. **Detectar** objetos que se mueven entre distintas épocas de observación (separadas ~6 meses).
3. **Contribuir** a la búsqueda de objetos transneptunianos (TNOs), enanas marrones y asteroides — incluyendo el **hipotético** *Planet X*.

### La técnica: Blink Comparator digital

El reto menciona explícitamente el **Blink Comparator** como técnica central. Esta técnica consiste en alternar rápidamente entre dos imágenes de la misma región del cielo tomadas en fechas distintas:

- Los objetos **estacionarios** (estrellas de fondo) permanecen fijos.
- Los objetos **en movimiento** (asteroides, TNOs, enanas marrones) "parpadean" desplazándose.

> ⚠️ **Implementación correcta:** Cross-fade animado continuo (≈500 ms/frame), **NO un toggle binario A/B**. La diferencia es fundamental para la detección visual.

---

## 🛰️ Contexto Científico SPHEREx

### La misión

**SPHEREx** (*Spectro-Photometer for the History of the Universe, Epoch of Reionization and Ices Explorer*) es una misión NASA lanzada en **marzo de 2025**. Realiza el primer **mapeo espectroscópico de todo el cielo** en el infrarrojo cercano.

| Parámetro | Valor |
|:---|:---|
| **Lanzamiento** | Marzo 2025 |
| **Apertura del telescopio** | 20 cm |
| **Rango espectral** | 0.75 – 5.0 µm (NIR) |
| **Bandas espectrales** | **102 bandas contiguas** |
| **Resolución espectral (R)** | ≈35–42 (0.75–3.82 µm) · ≈112 (3.83–4.41 µm) · ≈129 (4.42–5.0 µm) |
| **Cobertura** | Todo el cielo cada 6 meses |
| **Mapas completos planificados** | 4 durante la misión |
| **Objetos catalogados** | >1000 millones |
| **Detectores** | Teledyne H2RG HgCdTe con **Linear Variable Filters (LVF)** |
| **Archivo principal** | IRSA/IPAC — [irsa.ipac.caltech.edu](https://irsa.ipac.caltech.edu/Missions/spherex.html) |

### ¿Por qué SPHEREx es ideal para buscar objetos en movimiento?

Los **LVF (Linear Variable Filters)** permiten obtener un **espectro de baja resolución para cada píxel del cielo**, sin partes móviles. Esto es transformador para:

- 🕵️ **Discriminar enanas marrones frías** (T/Y dwarfs) de estrellas de fondo mediante su firma espectral única.
- ❄️ **Identificar hielos** (H₂O, CO₂, CO) en regiones oscuras donde puede esconderse un TNO.
- 🌌 **Medir redshifts fotométricos** de cientos de millones de galaxias como subproducto.

---

## 🌈 Las 102 Bandas Espectrales

Las 102 bandas se distribuyen sobre **6 filtros LVF contiguos**. La siguiente tabla resume su contribución científica por rango:

| Filtro LVF | Rango (µm) | Resolución R | Ciencia principal |
|:---:|:---:|:---:|:---|
| **LVF1** | 0.75 – 1.10 | ≈39 | Estrellas tempranas, polvo circumestelar |
| **LVF2** | 1.10 – 1.64 | ≈41 | Poblaciones estelares, galaxias z~1–2 |
| **LVF3** | 1.64 – 2.42 | ≈41 | 🧊 Hielos (H₂O, CO₂), galaxias z~2–4 |
| **LVF4** | 2.42 – 3.82 | ≈35 | Polvo interestelar, AGN |
| **LVF5** | 3.82 – 4.42 | ≈112 | 🌙 Hielos complejos, **enanas marrones frías** |
| **LVF6** | 4.42 – 5.00 | ≈129 | CO molecular, **objetos muy fríos (T/Y dwarfs)** |

> [!NOTE]
> La distribución exacta de las 102 bandas entre filtros está en los productos de calibración de IRSA. La tabla oficial DR1 está copiada en `data/spectral_channels.json`.

### Firmas espectrales clave para detección de candidatos

| Absorción | Longitud de onda | Qué indica |
|:---|:---:|:---|
| **CH₄ (metano)** | 1.6 µm | Enana marrón tipo T/Y |
| **CH₄ (metano)** | 3.3 µm | Enana marrón tipo T/Y (confirmación) |
| **H₂O (agua)** | 1.4 µm, 1.9 µm | Atmósfera fría, hielo interestelar |
| **CO** | 4.7 µm | Gas frío, objeto substelar |
| **Emisión térmica** | 4.0–5.0 µm | Objeto muy frío (candidato TNO) |
| **Ausencia óptico** | <0.9 µm | TNO/Planet X (nulo en visible) |

---

## 👁️ Blink Comparator: de Tombaugh a lo Digital

### Historia de la técnica

| Año | Hito |
|:---:|:---|
| **1904** | Carl Pulfrich inventa el *stereocomparador* para fotogrametría |
| **1930** | **Clyde Tombaugh** descubre **Plutón** usando un blink comparator en el Observatorio Lowell |
| **1990s** | Digitalización de placas fotográficas → primeros blink comparators software |
| **2017** | **Backyard Worlds: Planet 9** (Zooniverse) — citizen science con datos WISE |
| **2025** | SPHEREx habilita blink **multi-banda** en 102 canales NIR |

### Implementación moderna correcta

Un Blink Comparator digital científicamente válido requiere:

1. **Alineación WCS** — Reproyectar ambas épocas al mismo sistema de coordenadas (Astropy WCS).
2. **Cross-fade animado** — Transición continua de opacidad (NO toggle binario), reduciendo fatiga visual.
3. **Intervalo óptimo** — **~500 ms/frame** (validado por Backyard Worlds / WISEView).
4. **Sliding window** — Ventana temporal de **~0.5 años** entre épocas comparadas.
5. **Filtrado de artefactos** — Rayos cósmicos, trazas de satélites, ghosts ópticos, hot pixels.

### Herramienta de referencia: WISEView

[WISEView](http://byw.tools/wiseview) es la herramienta oficial de Backyard Worlds Planet 9. Define el estándar de UX del Blink Comparator digital:

```
Blink interval: 500 ms   |   Sliding window: 0.5 años
Banda: WISE W2 (4.6 µm)  |   Zoom: 9x    |   Invert pixels: ✓
```

---

## 📡 Fuentes de Datos Oficiales

| Fuente | URL | Tipo | Requerida | Formatos |
|:---|:---|:---:|:---:|:---|
| **SPHEREx Mission** | [spherex.caltech.edu](https://spherex.caltech.edu/) | Misión primaria | ✅ Sí | FITS MEF, VOTable |
| **IRSA/IPAC Archive** | [irsa.ipac.caltech.edu](https://irsa.ipac.caltech.edu/) | Archivo primario | ✅ Sí | FITS MEF, All-Sky Cubes, CSV |
| **IRSA Tutorials** | [caltech-ipac.github.io/irsa-tutorials](https://caltech-ipac.github.io/irsa-tutorials/) | Documentación | ✅ Sí | Jupyter / Python |
| **Gaia DR3 (ESA)** | [gea.esac.esa.int/archive](https://gea.esac.esa.int/archive/) | Catálogo soporte | 🟡 Recomendada | VOTable, CSV, FITS |
| **Gaia @ STScI** | [archive.stsci.edu/gaia](https://archive.stsci.edu/missions-and-data/gaia) | Catálogo soporte | 🟡 Recomendada | VOTable, FITS |
| **NEOSSat (CSA)** | [data.asc-csa.gc.ca/dataset/neossat](https://data.asc-csa.gc.ca/dataset/neossat) | Validación opcional | ⚪ Opcional | FITS (RAW/CLEAN/COR/CORD) |
| **OpenCADC** | [github.com/opencadc](https://github.com/opencadc) | Tooling | ⚪ Opcional | Python/FITS |
| **WISEView** | [byw.tools/wiseview](http://byw.tools/wiseview) | Referencia UX | 📐 Referencia | Visualización web |

---

## 🗄️ Ecosistema de Acceso a Datos

### IRSA/IPAC — Archivo Principal SPHEREx

```
TAP (ADQL):   https://irsa.ipac.caltech.edu/TAP
SIAv2:        https://irsa.ipac.caltech.edu/SIA
HTTP browse:  https://irsa.ipac.caltech.edu/ibe/data/spherex/
Cloud AWS S3: s3://nasa-irsa-spherex
```

> [!IMPORTANT]
> El `collection_id` exacto para SIAv2 debe descubrirse consultando:
> `GET https://irsa.ipac.caltech.edu/SIA/capabilities`
> No usar `COLLECTION=spherex` sin verificación previa.

#### Tablas principales

| Tabla | Descripción |
|:---|:---|
| `spherex.artifact` | Productos individuales (imágenes, cubos, calibración) |
| `spherex.plane` | Huella en el cielo (`poly`), época MJD (`time_bounds_lower`) y banda (`energy_bandpassname`) |
| **JOIN** | `artifact.planeid = plane.planeid` |

#### Releases de datos

| Release | Contenido |
|:---:|:---|
| **QR1–QR3** | Quick Releases — calibración progresiva |
| **DR1** | Data Release 1 — All-Sky Cubes completos |

#### Acceso programático (Python)

```python
# Consulta ADQL via TAP para cutout de WISE J0855-0714
from pyvo.dal import TAPService

tap = TAPService("https://irsa.ipac.caltech.edu/TAP")
result = tap.search("""
    SELECT a.uri, p.time_bounds_lower, p.energy_bandpassname
    FROM spherex.artifact AS a
    JOIN spherex.plane AS p ON a.planeid = p.planeid
    WHERE 1 = CONTAINS(POINT('ICRS', 133.7951, -7.2451), p.poly)
    ORDER BY p.time_bounds_lower ASC
""")
```

### Gaia DR3 — Cross-match Astrométrico

```python
# Criterios heurísticos de la comunidad para enanas marrones (NO definición oficial de Gaia)
query = """
SELECT source_id, ra, dec, parallax, pmra, pmdec, pm, phot_g_mean_mag, bp_rp
FROM gaiadr3.gaia_source
WHERE parallax > 20.0              -- Objeto cercano (<50 pc)
  AND parallax_error/parallax < 0.1 -- Medición limpia
  AND pm > 150.0                   -- Alto proper motion (mas/yr)
  AND phot_g_mean_mag > 18.0       -- Débil en óptico
  AND bp_rp > 2.0                  -- Muy rojo
ORDER BY parallax DESC
"""
# TAP endpoint: https://gea.esac.esa.int/tap-server/tap/sync
```

> [!WARNING]
> Los criterios `parallax>20`, `pm>150`, `g>18`, `bp_rp>2.0` son **heurísticas de la comunidad científica** (Backyard Worlds, etc.), no definiciones oficiales de Gaia. Muchas enanas marrones tardías (T/Y) **no aparecen en Gaia** por ser demasiado débiles en óptico — requieren WISE/2MASS.

### NEOSSat — Fuente Opcional

| Parámetro | Valor |
|:---|:---|
| Telescopio | 15 cm Maksutov |
| Plate scale | ~3"/pixel |
| FOV | 0.85° |
| Referencia WCS | Tycho-2 / CMC |
| Reportes a | Minor Planet Center (MPC) |
| **Requerido por el reto** | ❌ No |

---

## 🎯 Objetos Benchmark

| Objeto | Tipo | RA (°) | Dec (°) | Por qué es útil |
|:---|:---:|:---:|:---:|:---|
| **WISE J0855-0714** | Y4 brown dwarf | 133.786245 | −7.244372 | Validación del Blink Comparator — movimiento confirmado en WISEView |
| TNOs genéricos | Transneptunianos | — | — | Objetivo científico primario del reto |
| Planet X | ❓ Hipotético | Desconocido | Desconocido | Motivación del reto — objeto NO confirmado |
| Asteroides NEO | Near-Earth | — | — | Validación cruzada (NEOSSat, opcional) |

### Criterios para clasificar un candidato

Un objeto detectado en el Blink Comparator se califica como candidato si:

- ✅ **Sin contraparte** en Gaia DR3 (o proper motion inconsistente con estrellas de fondo).
- ✅ **Movimiento** entre épocas > 3σ del error astrométrico instrumental.
- ✅ **Color** consistente con el tipo de objeto esperado (ej. ausencia en LVF1 + emisión en LVF5-6).
- ✅ **No es artefacto** (no coincide temporalmente con rayos cósmicos ni trazas de satélites).

---

## 🏆 Criterios de Evaluación del Jurado

| Criterio | Peso | Descripción |
|:---|:---:|:---|
| **Scientific Accuracy** | 🔴 Alto | Uso correcto de datos SPHEREx, bandas NIR y técnicas de detección comprobadas |
| **Technical Implementation** | 🔴 Alto | Blink Comparator funcional con cross-fade animado, alineación WCS correcta |
| **Public Accessibility** | 🟡 Medio | Web tool pública, UX accesible para citizen scientists sin jerga técnica |
| **Data Provenance** | 🟡 Medio | Trazabilidad a IRSA/IPAC, uso de APIs oficiales, sin datos inventados |
| **Innovation** | 🟡 Medio | Valor añadido sobre Backyard Worlds / WISEView existentes |
| **Documentation** | 🟢 Bajo | README científico riguroso, referencias, reproducibilidad, licencia MIT |

---

## 📚 Referencias Bibliográficas

1. **NASA Space Apps Challenge 2026** — *Planet X and SPHEREx*.  
   https://www.spaceappschallenge.org/nasa-space-apps-challenge/challenges/planet-x-and-spherex/

2. **SPHEREx Mission** — NASA/JPL-Caltech.  
   https://spherex.caltech.edu/ · https://irsa.ipac.caltech.edu/Missions/spherex.html

3. **IRSA/IPAC Tutorials** — Caltech-IPAC.  
   https://caltech-ipac.github.io/irsa-tutorials/

4. **Gaia Collaboration (2023)** — *Gaia Data Release 3: Summary of the content and survey properties*.  
   A&A 674, A1. DOI: 10.1051/0004-6361/202243940

5. **Kuchner, M. et al. (2017)** — *Backyard Worlds: Planet 9*, Zooniverse citizen science project.  
   https://www.zooniverse.org/projects/marckuchner/backyard-worlds-planet-9

6. **Tombaugh, C. W. (1946)** — *The Search for the Ninth Planet, Pluto*. ASP Leaflets, Vol. 5, No. 209.

7. **NEOSSat — Canadian Space Agency**.  
   https://www.asc-csa.gc.ca/eng/satellites/neossat/ · https://data.asc-csa.gc.ca/dataset/neossat

8. **OpenCADC** — Canadian Astronomy Data Centre open tools.  
   https://github.com/opencadc

9. **WISEView** — Backyard Worlds blink comparator tool.  
   http://byw.tools/wiseview

10. **Cushing, M. et al. (2014)** — *WISE J085510.83-071442.5: The Coldest Brown Dwarf Yet*.  
    ApJL, 786, L18.

---

## 📄 Licencia

MIT — ver [LICENSE](LICENSE).

---

## 🤝 Contribuciones

Este repositorio es **solo de investigación científica**. Para contribuciones al código del proyecto implementado, ver [repositorio principal](https://github.com/Marrioairo/NASA_SPHEREx_Planet_X).

---

<p align="center">
  <i>Documento generado bajo protocolo EGM (Elephant-Goldfish Model) · NASA Space Apps Challenge 2026</i><br/>
  <i>Verificado con fuentes oficiales IRSA/IPAC, ESA Gaia Archive, CSA NEOSSat y SpaceAppsChallenge.org</i>
</p>

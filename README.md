# SPHEREx Time-Domain Viewer

A public web tool that lets anyone type a sky position (or an object name), fetch every
SPHEREx image of that patch from NASA/IPAC IRSA, align them north-up and **blink them like a
little movie** to spot moving and variable objects. Built for the NASA Space Apps
challenge, inspired by WiseView.


## What it does

| Challenge idea | How the tool does it |
|---|---|
| Enter RA/Dec, see a blink movie | Name or coordinates (decimal or sexagesimal). Images are reprojected onto a common north-up grid and played as frames (play/pause, speed, step, slider, ←/→/space keys). |
| Easy to update with new releases | `config.json` lists SIA collections in priority order. With `auto_discover: true` the server asks IRSA for every SIA collection containing `spherex` and adds new ones (e.g. a future `spherex_dr2`) automatically. Duplicate exposures across releases are dropped. |
| Use the 102 bands creatively | Each survey visit is coadded **per detector array** (inverse-variance weighting, zodiacal light subtracted). In the browser you choose which of the 6 arrays to stack (noise-normalised stack), or a **false-colour** view: red = D5+D6 (3.8–5 µm), green = D3+D4, blue = D1+D2. Cool brown dwarfs pop out red. |
| Spectra on the fly | Aperture photometry at the target in every exposure; SPHEREx's linear-variable filters give each exposure its own wavelength, read from the image's spectral WCS. Plotted per visit, with an R≈40 median spectrum. |
| Add / subtract images | Modes: plain blink, subtract median of all frames (removes static stars, leaves movers and variables), subtract first frame, subtract previous frame, running sum of N frames. |
| Choose the field of view | 0.5′ – 30′ (limit in `config.json`). |
| Overlay other telescopes | Gaia DR3 (positions **moved to each frame's date** with their proper motions; fast movers drawn in orange with a 5-year motion vector), CatWISE2020, AllWISE, and **JWST footprints** (areas imaged by the James Webb Space Telescope, from the CADC archive with MAST as backup; listed in the JWST tab with instrument, filter, date and a download link). Aladin Lite tab with AllWISE / 2MASS / DSS / Pan-STARRS and Gaia, plus **real JWST images on top** (ESA's all-mission NIRCam / MIRI / NIRISS HiPS maps, updated daily, served through `/hips/esa/` with the CDS copy as backup; adjustable opacity) and the JWST footprints. |
| Coordinates in the URL | `/?ra=133.7951&dec=-7.2451&fov=6&mode=diff-median&color=rgb` or `/?q=R+Draconis` or `/?target=barnard`. `&embed=1` gives a bare viewer for iframes. The Share tab builds the link and embed code. |
| Metadata / contamination flags | Exposures tab: date, array, wavelength, flux and the decoded FLAGS bits at the target (names read from the `MSKN*` header keywords). "Flagged pixels" overlay paints pixels masked in the coadd. |
| Light curves | Flux vs time per array, optionally divided by the median spectrum so variability (RW Aur, R Dra) is separated from spectral shape. |

Test targets are one click away: Barnard's Star, ε Indi B, WISE 0855−0714, RW Aurigae and
R Draconis. With "follow proper motion" on, high-proper-motion targets are re-centred on
their 2025 position (Barnard's Star has moved ~4′ since 2000).

## Speed

Each SPHEREx cutout carries all MEF extensions (including the PSF table), so the per-file cost is roughly
fixed; the tool therefore downloads fewer files and reuses them:

* **Detail** (Quick 1 / Standard 3 / High 6 / Full): exposures per detector array per survey visit
  (each visit has ~17 per array). Standard is the default (`default_per_visit` in `config.json`).
* **Download only checked arrays** (e.g. D5+D6 for brown dwarfs).
* Cutout centres are snapped to a 0.01° grid and sizes rounded up to fixed buckets, so changing the FOV
  or re-centring slightly reuses the disk cache. SIA results are cached for 3 h.
* 16 parallel downloads over pooled keep-alive connections (`download_workers`).
* Frames appear while downloading (visits are interleaved so all show up early).
* The Log reports MB downloaded, cache hits and total seconds for every load.

## Run it

One click: **Windows** → double-click `run_windows.bat`; **Linux/macOS** → `./run_linux_mac.sh`.
They create a virtual environment, install the requirements and open http://localhost:8001
(port 8001 because 8000 is often taken on Windows; change it with the `PORT` environment variable).

Manual: `pip install -r requirements.txt && python app.py`.

### Pre-computed test targets (offline, instant)

The five challenge targets are included as real SPHEREx data (DR1 / QR3, downloaded from IRSA on 2026-12-25, detail Standard) in
`data/benchmarks/<key>.json`. `python tools/build_benchmarks.py` (or `build_benchmarks_windows.bat`) downloads them again. With "use pre-computed" ticked, the
"Try" buttons then load in milliseconds with no network; **Load** always fetches live data.
Add `--candidates` to also pre-compute your saved PX-### candidates, `--detail 0` for full detail.

## Public server (Azure) and remote use

See `deploy/AZURE.md`: open port 8001 in the VM's network security group, then
`sudo bash deploy/azure_setup.sh` installs the viewer as a service and creates a random write token in `/etc/spherex-viewer.env`. Any copy of the page can use a remote
server with `?api=http://<host>:8001` (remembered; `?api=` resets). `SPHEREX_WRITE_TOKEN` protects
public servers so only the team can save or delete candidates (without it anyone can); never commit it.

## Dual stage, measuring motion and candidates

* **Display → Dual**: a WiseView-style blink plate (inverted grey by default) next to a synchronised
  infrared false-colour stage (R = D5+D6 3.8–5 µm, G = D3+D4 1.6–3.8 µm, B = D1+D2 0.75–1.6 µm).
* **7 languages**: English, Español, Português, Français, Italiano, Deutsch, Русский (selector in the header;
  picked from the browser language, remembered, or forced with `?lang=fr`). Texts live in `static/i18n.js`
  (page strings keyed by their English source, run-time templates, and the tour); missing strings fall back to
  English. The technical Log stays in English.
* **? Tour**: a bilingual (English/Spanish) guided tour opens on a visitor's first visit (not on shared links or
  embeds) and ends by loading Barnard's Star; replay it with the ? Tour button, or force it with `?tour=1`.
* **Fine wavelength (102 channels)**: besides the per-array coadds, the server builds one coadd per
  (visit, spectral channel) — 17 channels per array, assigned from each exposure's wavelength at the target with the
  official DR1 channel table (`data/spectral_channels.json`).
  Pick any λ range (log-scale sliders) or a preset feature (Paα, water ice, PAH/CH₄, Brα, CO₂/CO ice,
  brown-dwarf 4.4–4.8 µm window); the blink, the false colour (range split in three) and exports use it, and the
  spectrum shades it. Channel coverage differs between visits, so narrow ranges may skip visits (the UI says so).
  URL: `&lam=4.4,4.8`.
* **Find movers**: automatic moving-object finder (`static/movers.js`, runs in the browser on the loaded
  frames). Sources above 6σ are detected in every visit with windowed (SExtractor-style) centroids that also
  handle saturated cores; first↔last-visit pairs that moved 0.6–8 px are kept only if the shift is > 5× the
  centroid error, neither end is a static source, and the straight track is confirmed in intermediate visits.
  Each candidate is cross-matched with Gaia DR3 (propagated to the mid epoch): *no Gaia counterpart* (pink),
  *known Gaia mover* (green), *Gaia motion differs* (yellow), *Gaia says static → likely spurious* (grey).
  Simulations (`node tests/movers_sim.js <stars> 200`, 6′ fields, 200 per row; "faint" = 12σ, 2 px/yr):

  | Static stars in the field | Bright / saturated | WISE 0855-like (1.35 px/yr) | Faint | False candidates per field |
  |---|---|---|---|---|
  | 15 | 100% | 92% | 78% | 0.06 |
  | 30 | 100% | 84% | 70% | 0.09 |
  | 80 (crowded) | 99.5% | 66% | 40% | 0.35 |

  Movers passing within ~1.5 px (9″) of another star blend and can be missed.
  **What it cannot find: a distant planet.** Between visits 6 months apart the parallax of a body at 300–800 AU is
  1375–516″ (224–84 px), far beyond the 8 px limit and often outside the field; between visits 1 year apart its orbital
  motion (~57–249″/yr on a circular orbit) is also above it. The finder is meant for nearby, fast stars and brown dwarfs.
* **Probe**: click any star in the field to get its own spectrum and light curve (aperture photometry in
  every exposure of the loaded field, re-using the cached cutouts; `POST /api/photometry`), with its nearest
  Gaia DR3 match and the target's spectrum as a dashed reference.
* **Export**: saves the current animation (frames, image math, stretch, dates, speed) as an animated GIF
  or a video (MP4 where the browser supports it, else WebM), one or both stages, with date and credit captions.
  GIF encoding uses gifenc (MIT, bundled in `static/vendor`).
* **Measure**: click an object in one frame, step to another frame and click it again. The click
  snaps to the blob centroid; the tool reports the shift (″ and pixels), time baseline, proper motion
  (″/yr) and position angle, and warns when the shift is below half a pixel.
* **Save candidate** stores the measured object as *your* unconfirmed candidate `PX-001`, `PX-002`…
  in `data/candidates.json` (notes editable in the Candidates tab, one-click buttons in the "Try" row).
  Nothing is labelled as a discovery: check Gaia/WISE overlays, several visits/arrays and FLAGS first.

Docker / any PaaS (Render, Railway, Fly.io, Hugging Face Spaces with Docker):

```bash
docker build -t spherex-viewer . && docker run -p 8001:8001 spherex-viewer
```

Set `SPHEREX_WRITE_TOKEN` there too, or use `docker-compose.prod.yml`, which requires it and keeps candidates in a volume.
Keep **one** gunicorn worker (jobs are kept in memory) with many threads.

## DR1 all-sky cube (AWS S3) — deep image and spectrum without IRSA's search service

`deepcube.py` reads the SPHEREx DR1 all-sky spectral cube (HEALPix order-5 tiles, 512×512×102, ~300 MB each)
straight from the public AWS S3 bucket `nasa-irsa-spherex`, with IRSA as backup (paths in `config.json` → `dr1_cube`).
It computes the tile with `astropy_healpix`, reads the FITS headers, then downloads **only the byte ranges** of the
requested field (a few MB) with HTTP Range requests.

- Choose **Data → DR1 cube (S3)**, or it is used automatically when IRSA's SIA search fails (`fallback_when_sia_fails`).
- It gives a deep image per detector, the 102 channels (fine-wavelength selector) and a 102-band spectrum.
- **It is a mosaic of all visits: no time information.** Blinking, motion and light curves still need the per-visit
  images from IRSA. When IRSA publishes a newer cube, update the `hips_YYYYMMDD` folder in `config.json`.
- The S3 path mirrors IRSA's (`ibe/data/spherex/dr1/...` → `s3://nasa-irsa-spherex/dr1/...`), as for the QR level-2
  images; if it ever differs, the IRSA copy is used.

## How it works

```
browser ──/api/job?ra&dec&fov──► Flask
                                  ├─ IRSA SIA  (every collection in config.json)
                                  ├─ IRSA cutouts  <image>.fits?center=ra,dec&size=deg   (10 in parallel, disk cache)
                                  ├─ per cutout: IMAGE − ZODI, mask FLAGS, reproject (astropy + reproject),
                                  │              aperture photometry, wavelength from WCS-WAVE
                                  └─ group into visits (gap > 30 d) → coadd per (visit, array)
browser ◄── float32 frames + metadata (JSON) ── stretch, stacking, maths, overlays done client-side
```

API: `GET /api/job?ra&dec&fov&group=epoch|bin|exposure&bin_days&det=1,2,…` → `{id}`;
`GET /api/job/<id>` → progress, then result; `GET /api/resolve?q=`; `GET /api/catalog/gaia|allwise|catwise?ra&dec&radius`; `GET /api/jwst?ra&dec&radius` (JWST footprints, CADC TAP `caom2.Plane.position_bounds`, MAST ObsCore as fallback);
`GET /api/collections?refresh=1`; `GET /healthz` (state of the server and of the SIA circuit breaker).

**Circuit breaker**: when every release fails because IRSA is busy, the server stops asking for 30 s and answers at once with the saved
searches or the DR1 cube.

`archive/legacy_fastapi_react/` holds the first prototype. It *simulates* its data and is not part of the product.

## Test offline

`pip install pytest && python -m pytest` runs everything below without network.

`python -m tests.test_synthetic` builds fake SIA results and SPHEREx-like cutouts (a WISE 0855-like
mover, a static star, a variable) and runs the whole pipeline and API.
`python -m tests.serve_fake` serves the UI on port 8765 with that synthetic data.

## Credits

JWST metadata: Canadian Astronomy Data Centre (CADC, NRC Canada) and MAST (STScI). Plotly.js (MIT) is bundled in static/vendor.
SPHEREx data: NASA/IPAC Infrared Science Archive. Gaia DR3 (ESA/DPAC), AllWISE and CatWISE2020 via
CDS VizieR; Simbad and Aladin Lite by CDS Strasbourg. Built with Astropy, reproject and Plotly. Aladin Lite v3.8.2 (GPLv3, see `static/vendor/ALADIN-LICENSE.txt`) is bundled locally; sky-map tiles from IRSA's HiPS node are proxied and cached by the server at `/hips/irsa/…`.
Not an official NASA product.

---

## Resumen (español)

Herramienta web pública: escribes coordenadas o el nombre de un objeto, descarga todas las
imágenes SPHEREx de esa zona desde IRSA, las alinea y las reproduce como una animación
("blink") para detectar objetos en movimiento y estrellas variables. Incluye apilado por
detector, falso color infrarrojo, resta/suma de imágenes, espectros y curvas de luz al vuelo,
superposición de Gaia DR3/CatWISE/AllWISE y huellas de JWST (CADC), banderas de contaminación, campo de visión
ajustable y enlaces con coordenadas en la URL. Para nuevas entregas de datos basta con editar
`config.json` (o dejar `auto_discover` activo).

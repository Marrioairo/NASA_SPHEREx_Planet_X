import React, { useEffect, useState } from "react";
import { SpherexCandidateDTO, TargetClass } from "./types/spherex";
import { AllSkyMap } from "./components/AllSkyMap";
import { SpherexVisualizer } from "./components/SpherexVisualizer";
import { CoordinateSearch } from "./components/CoordinateSearch";
import { DatasetUploader } from "./components/DatasetUploader";
import { findNearestCandidate } from "./utils/astroCoordinates";

const OFFLINE_SEED: SpherexCandidateDTO[] = [
  {
    object_id: "SPHEREX_PX_001",
    target_type: "planet_x",
    epoch_interval_months: 6,
    ra_e1: 210.125,
    dec_e1: -15.4,
    ra_e2: 210.1288,
    dec_e2: -15.4015,
    shift_arcsec: 14.24,
    wavelength_microns_range: [0.75, 5.0],
    spectral_bands: Array.from({ length: 102 }, (_, i) => Number((0.05 + (i > 80 ? (i - 80) * 0.15 : 0)).toFixed(3))),
    tile_e1_webp: "/tiles/px001_e1.webp",
    tile_e2_webp: "/tiles/px001_e2.webp",
  },
  {
    object_id: "SPHEREX_BARNARD",
    target_type: "stars",
    epoch_interval_months: 6,
    ra_e1: 269.4521,
    dec_e1: 4.6933,
    ra_e2: 269.452,
    dec_e2: 4.69473,
    shift_arcsec: 5.15,
    wavelength_microns_range: [0.75, 5.0],
    spectral_bands: Array.from({ length: 102 }, (_, i) => Number((1.2 + (i % 10) * 0.02).toFixed(3))),
    tile_e1_webp: "/tiles/barnard_e1.webp",
    tile_e2_webp: "/tiles/barnard_e2.webp",
  },
  {
    object_id: "SPHEREX_WISE_0855",
    target_type: "brown_dwarfs",
    epoch_interval_months: 6,
    ra_e1: 133.7951,
    dec_e1: -7.2452,
    ra_e2: 133.7943,
    dec_e2: -7.246,
    shift_arcsec: 4.05,
    wavelength_microns_range: [0.75, 5.0],
    spectral_bands: Array.from({ length: 102 }, (_, i) => Number((0.3 + (i > 70 ? (i - 70) * 0.06 : 0)).toFixed(3))),
    tile_e1_webp: "/tiles/wise0855_e1.webp",
    tile_e2_webp: "/tiles/wise0855_e2.webp",
  },
  {
    object_id: "SPHEREX_BD_042",
    target_type: "brown_dwarfs",
    epoch_interval_months: 6,
    ra_e1: 85.5,
    dec_e1: 32.1,
    ra_e2: 85.5012,
    dec_e2: 32.1005,
    shift_arcsec: 4.5,
    wavelength_microns_range: [0.75, 5.0],
    spectral_bands: Array.from({ length: 102 }, (_, i) => Number((0.5 + (i % 15) * 0.03).toFixed(3))),
    tile_e1_webp: "/tiles/bd042_e1.webp",
    tile_e2_webp: "/tiles/bd042_e2.webp",
  },
];

export const App: React.FC = () => {
  const [candidates, setCandidates] = useState<SpherexCandidateDTO[]>(OFFLINE_SEED);
  const [filter, setFilter] = useState<TargetClass | "all">("all");
  const [selected, setSelected] = useState<SpherexCandidateDTO>(OFFLINE_SEED[0]);

  // Selección de candidato con sincronización de URL para deep-linking
  const handleSelectCandidate = (candidate: SpherexCandidateDTO, updateUrl = true) => {
    setSelected(candidate);
    if (updateUrl && typeof window !== "undefined") {
      const newUrl = `${window.location.pathname}?ra=${candidate.ra_e1}&dec=${candidate.dec_e1}`;
      window.history.pushState({ path: newUrl }, "", newUrl);
    }
  };

  useEffect(() => {
    fetch("/api/candidates")
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data: SpherexCandidateDTO[]) => {
        if (data && data.length > 0) {
          setCandidates(data);

          // Deep linking inicial desde URL Query Params (?ra=...&dec=...)
          if (typeof window !== "undefined" && window.location.search) {
            const params = new URLSearchParams(window.location.search);
            const raParam = parseFloat(params.get("ra") || "");
            const decParam = parseFloat(params.get("dec") || "");

            if (!isNaN(raParam) && !isNaN(decParam)) {
              const nearest = findNearestCandidate(raParam, decParam, data);
              if (nearest) {
                setSelected(nearest.candidate);
                return;
              }
            }
          }

          setSelected(data[0]);
        }
      })
      .catch(() => {
        // Mantiene OFFLINE_SEED activo ante desconexión de red
      });
  }, []);

  const filtered = filter === "all" ? candidates : candidates.filter((c) => c.target_type === filter);

  return (
    <main className="jpl-cosmic-bg min-h-screen text-slate-100 p-4 sm:p-6" style={{ minHeight: '100vh', backgroundColor: '#020617', color: '#f1f5f9', padding: '1.5rem', fontFamily: 'system-ui, sans-serif' }}>
      <div className="max-w-4xl mx-auto" style={{ maxWidth: '58rem', margin: '0 auto' }}>

        {/* Barra Táctica Superior: Telemetría de Misión NASA JPL */}
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.75rem',
          padding: '0.5rem 1rem',
          backgroundColor: '#0b0f19',
          border: '1px solid #1e293b',
          borderRadius: '0.5rem',
          marginBottom: '1.25rem',
          fontFamily: 'ui-monospace, "SF Mono", monospace',
          fontSize: '0.75rem',
          color: '#94a3b8'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span className="jpl-live-dot" style={{ backgroundColor: '#10b981', color: '#10b981' }}></span>
            <span style={{ color: '#e2e8f0', fontWeight: 600 }}>DSN LINK: ACTIVE</span>
            <span style={{ color: '#475569' }}>|</span>
            <span style={{ color: '#38bdf8' }}>SPHEREx ORBIT (L2 HALO)</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
            <span>SPECTRA: <strong style={{ color: '#38bdf8' }}>102 BANDS (0.75–5.0 μm)</strong></span>
            <span style={{ color: '#475569' }}>|</span>
            <span>ENGINE: <strong style={{ color: '#10b981' }}>DUCKDB (0 VRAM)</strong></span>
          </div>
        </div>

        {/* Encabezado Principal y Selector de Categoría */}
        <header className="flex flex-wrap justify-between items-center mb-6 gap-4" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', gap: '1rem' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <div style={{
                width: '10px',
                height: '10px',
                borderRadius: '2px',
                background: 'linear-gradient(135deg, #38bdf8, #f43f5e)'
              }}></div>
              <h1 className="text-2xl font-bold tracking-tight" style={{ fontSize: '1.6rem', fontWeight: 700, margin: 0, color: '#f8fafc', letterSpacing: '-0.02em' }}>
                NASA SPHEREx & Planet X Explorer
              </h1>
            </div>
            <p className="text-xs text-slate-400" style={{ fontSize: '0.8rem', color: '#94a3b8', margin: '0.35rem 0 0 0' }}>
              Inspección astrométrica temporal en 102 bandas infrarrojas | Clyde Tombaugh Comparator | NASA Space Apps Challenge 2026
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.75rem', fontFamily: 'monospace', color: '#64748b' }}>FILTER:</span>
            <select
              data-testid="category-filter"
              value={filter}
              onChange={(e) => {
                const nextFilter = e.target.value as TargetClass | "all";
                setFilter(nextFilter);
                const nextList = nextFilter === "all" ? candidates : candidates.filter((c) => c.target_type === nextFilter);
                if (nextList.length > 0) handleSelectCandidate(nextList[0]);
              }}
              className="bg-slate-900 border border-slate-700 text-sm rounded-lg px-3 py-2 text-slate-200"
              style={{
                backgroundColor: '#0f172a',
                border: '1px solid #334155',
                fontSize: '0.85rem',
                borderRadius: '0.5rem',
                padding: '0.5rem 0.85rem',
                color: '#e2e8f0',
                cursor: 'pointer',
                boxShadow: '0 2px 8px rgba(0, 0, 0, 0.4)',
                fontFamily: 'ui-monospace, monospace'
              }}
            >
              <option value="all">TODOS LOS OBJETOS ({candidates.length})</option>
              <option value="planet_x">PLANET X CANDIDATES</option>
              <option value="brown_dwarfs">BROWN DWARFS (ENANAS MARRONES)</option>
              <option value="asteroids">ASTEROIDS (ASTEROIDES)</option>
              <option value="comets">COMETS (COMETAS)</option>
              <option value="stars">STARS (ESTRELLAS / CALIBRACIÓN)</option>
            </select>
          </div>
        </header>

        {/* Importador Universal de Datos Oficiales de la NASA */}
        <DatasetUploader
          onDatasetLoaded={(newCandidates) => {
            setCandidates(newCandidates);
            if (newCandidates.length > 0) handleSelectCandidate(newCandidates[0]);
          }}
        />

        {/* Buscador de Coordenadas y Presets Oficiales de la NASA */}
        <CoordinateSearch
          candidates={candidates}
          onSelectCandidate={(c) => handleSelectCandidate(c)}
          selectedCandidateId={selected.object_id}
        />

        {/* Mapa Celeste Global con Proyección Ecuatorial */}
        <AllSkyMap
          candidates={filtered}
          selectedId={selected.object_id}
          onSelect={(candidate) => handleSelectCandidate(candidate)}
        />

        {/* Visualizador de Épocas e Inspector Espectral */}
        {selected && (
          <div style={{ marginTop: '2rem' }}>
            <SpherexVisualizer candidate={selected} />
          </div>
        )}

        {/* Pie de Página Táctico */}
        <footer style={{
          marginTop: '2.5rem',
          paddingTop: '1rem',
          borderTop: '1px solid #1e293b',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.5rem',
          fontSize: '0.75rem',
          fontFamily: 'ui-monospace, monospace',
          color: '#64748b'
        }}>
          <div>NASA Space Apps 2026 | Mission Status: <span style={{ color: '#10b981' }}>OPERATIONAL</span></div>
          <div>AllWISE Calibrated Hybrid Pipeline | Haversine Spherical WCS</div>
        </footer>

      </div>
    </main>
  );
};

export default App;

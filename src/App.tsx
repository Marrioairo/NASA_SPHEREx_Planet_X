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
    <main className="min-h-screen bg-black text-slate-100 p-6" style={{ minHeight: '100vh', backgroundColor: '#000', color: '#f1f5f9', padding: '1.5rem', fontFamily: 'system-ui, sans-serif' }}>
      <div className="max-w-4xl mx-auto" style={{ maxWidth: '56rem', margin: '0 auto' }}>
        <header className="flex flex-wrap justify-between items-center mb-6 gap-4" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', gap: '1rem' }}>
          <div>
            <h1 className="text-2xl font-bold tracking-tight" style={{ fontSize: '1.5rem', fontWeight: 700, margin: 0, color: '#f8fafc' }}>
              NASA SPHEREx & Planet X Explorer
            </h1>
            <p className="text-xs text-slate-400" style={{ fontSize: '0.75rem', color: '#94a3b8', margin: '0.25rem 0 0 0' }}>
               Detección temporal en 102 bandas infrarrojas (0.75 – 5.0 μm) | NASA Space Apps Challenge
            </p>
          </div>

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
            style={{ backgroundColor: '#0f172a', border: '1px solid #334155', fontSize: '0.875rem', borderRadius: '0.5rem', padding: '0.5rem 0.75rem', color: '#e2e8f0' }}
          >
            <option value="all">Todos los Objetos</option>
            <option value="planet_x">Planet X Candidates</option>
            <option value="brown_dwarfs">Brown Dwarfs</option>
            <option value="asteroids">Asteroids</option>
            <option value="comets">Comets</option>
            <option value="stars">Stars</option>
          </select>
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

        {/* Mapa Celeste Global */}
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
      </div>
    </main>
  );
};

export default App;

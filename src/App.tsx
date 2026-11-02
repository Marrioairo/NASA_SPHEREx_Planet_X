import React, { useEffect, useState } from "react";
import { SpherexCandidateDTO, TargetClass } from "./types/spherex";
import { AllSkyMap } from "./components/AllSkyMap";
import { SpherexVisualizer } from "./components/SpherexVisualizer";

const OFFLINE_SEED: SpherexCandidateDTO[] = [
  {
    object_id: "SPHEREX_PX_001",
    target_type: "planet_x",
    epoch_interval_months: 6,
    ra_e1: 210.125,
    dec_e1: -15.4,
    ra_e2: 210.1262,
    dec_e2: -15.4005,
    shift_arcsec: 3.6,
    wavelength_microns_range: [0.75, 5.0],
    spectral_bands: Array.from({ length: 102 }, (_, i) => Number((0.8 + i * 0.01).toFixed(3))),
    tile_e1_webp: "/tiles/px001_e1.webp",
    tile_e2_webp: "/tiles/px001_e2.webp",
  },
  {
    object_id: "SPHEREX_BD_042",
    target_type: "brown_dwarfs",
    epoch_interval_months: 6,
    ra_e1: 85.5,
    dec_e1: 32.1,
    ra_e2: 85.502,
    dec_e2: 32.101,
    shift_arcsec: 6.4,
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

  useEffect(() => {
    fetch("/api/candidates")
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data: SpherexCandidateDTO[]) => {
        if (data && data.length > 0) {
          setCandidates(data);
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
               Detección temporal en 102 bandas infrarrojas (0.75 – 5.0 μm)
            </p>
          </div>

          <select
            data-testid="category-filter"
            value={filter}
            onChange={(e) => {
              const nextFilter = e.target.value as TargetClass | "all";
              setFilter(nextFilter);
              const nextList = nextFilter === "all" ? candidates : candidates.filter((c) => c.target_type === nextFilter);
              if (nextList.length > 0) setSelected(nextList[0]);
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

        <AllSkyMap
          candidates={filtered}
          selectedId={selected.object_id}
          onSelect={(candidate) => setSelected(candidate)}
        />

        <SpherexVisualizer candidate={selected} />
      </div>
    </main>
  );
};

export default App;


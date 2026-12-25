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

// Colores por tipo de objeto
const TYPE_COLOR: Record<string, string> = {
  planet_x: "#f43f5e",
  brown_dwarfs: "#f59e0b",
  comets: "#10b981",
  asteroids: "#38bdf8",
  stars: "#a855f7",
};
const TYPE_LABEL: Record<string, string> = {
  planet_x: "PLANET X",
  brown_dwarfs: "ENANA MARRÓN",
  comets: "COMETA",
  asteroids: "ASTEROIDE",
  stars: "ESTRELLA",
};

export const App: React.FC = () => {
  const [candidates, setCandidates] = useState<SpherexCandidateDTO[]>(OFFLINE_SEED);
  const [filter, setFilter] = useState<TargetClass | "all">("all");
  const [selected, setSelected] = useState<SpherexCandidateDTO>(OFFLINE_SEED[0]);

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
          if (typeof window !== "undefined" && window.location.search) {
            const params = new URLSearchParams(window.location.search);
            const raParam = parseFloat(params.get("ra") || "");
            const decParam = parseFloat(params.get("dec") || "");
            if (!isNaN(raParam) && !isNaN(decParam)) {
              const nearest = findNearestCandidate(raParam, decParam, data);
              if (nearest) { setSelected(nearest.candidate); return; }
            }
          }
          setSelected(data[0]);
        }
      })
      .catch(() => { /* Mantiene OFFLINE_SEED */ });
  }, []);

  const filtered = filter === "all" ? candidates : candidates.filter((c) => c.target_type === filter);

  return (
    <div style={{
      minHeight: '100vh',
      backgroundColor: '#020617',
      color: '#f1f5f9',
      fontFamily: 'ui-monospace, "SF Mono", monospace',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
    }}>

      {/* ── BARRA SUPERIOR: Telemetría de Misión ── */}
      <header style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '0.5rem',
        padding: '0.4rem 1rem',
        backgroundColor: '#0b0f19',
        borderBottom: '1px solid #1e293b',
        fontSize: '0.72rem',
        color: '#94a3b8',
      }}>
        {/* Logo + Título */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          <div style={{
            width: '8px', height: '8px', borderRadius: '2px',
            background: 'linear-gradient(135deg, #38bdf8, #f43f5e)',
          }} />
          <span style={{ color: '#f8fafc', fontWeight: 700, fontSize: '0.85rem', letterSpacing: '-0.01em' }}>
            NASA SPHEREx &amp; Planet X Explorer
          </span>
          <span style={{ color: '#334155' }}>|</span>
          <span style={{ color: '#38bdf8' }}>Space Apps Challenge 2026</span>
        </div>

        {/* Telemetría central */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <span>
            <span style={{ color: '#475569' }}>DSN: </span>
            <span style={{ color: '#10b981', fontWeight: 700 }}>● ACTIVE</span>
          </span>
          <span style={{ color: '#334155' }}>|</span>
          <span>
            <span style={{ color: '#475569' }}>SPECTRA: </span>
            <strong style={{ color: '#38bdf8' }}>102 BANDS (0.75–5.0 μm)</strong>
          </span>
          <span style={{ color: '#334155' }}>|</span>
          <span>
            <span style={{ color: '#475569' }}>ENGINE: </span>
            <strong style={{ color: '#10b981' }}>DuckDB (0 VRAM)</strong>
          </span>
        </div>

        {/* Filtro + Upload */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <select
            data-testid="category-filter"
            value={filter}
            onChange={(e) => {
              const nextFilter = e.target.value as TargetClass | "all";
              setFilter(nextFilter);
              const nextList = nextFilter === "all" ? candidates : candidates.filter((c) => c.target_type === nextFilter);
              if (nextList.length > 0) handleSelectCandidate(nextList[0]);
            }}
            style={{
              backgroundColor: '#0f172a',
              border: '1px solid #334155',
              fontSize: '0.72rem',
              borderRadius: '0.375rem',
              padding: '0.3rem 0.6rem',
              color: '#e2e8f0',
              cursor: 'pointer',
            }}
          >
            <option value="all">ALL ({candidates.length})</option>
            <option value="planet_x">PLANET X</option>
            <option value="brown_dwarfs">BROWN DWARFS</option>
            <option value="asteroids">ASTEROIDS</option>
            <option value="comets">COMETS</option>
            <option value="stars">STARS</option>
          </select>
          <DatasetUploader
            onDatasetLoaded={(newCandidates) => {
              setCandidates(newCandidates);
              if (newCandidates.length > 0) handleSelectCandidate(newCandidates[0]);
            }}
          />
        </div>
      </header>

      {/* ── COCKPIT PRINCIPAL: 2 COLUMNAS ── */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: '280px 1fr',
        flex: 1,
        gap: 0,
        overflow: 'hidden',
        height: 'calc(100vh - 36px)',
      }}>

        {/* ── PANEL IZQUIERDO: Mapa Celeste + Lista de Candidatos ── */}
        <aside style={{
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: '#060b14',
          borderRight: '1px solid #1e293b',
          overflow: 'hidden',
        }}>
          {/* AllSkyMap compacto */}
          <div style={{ padding: '0.5rem', borderBottom: '1px solid #1e293b' }}>
            <AllSkyMap
              candidates={filtered}
              selectedId={selected.object_id}
              onSelect={(candidate) => handleSelectCandidate(candidate)}
            />
          </div>

          {/* Búsqueda de coordenadas */}
          <div style={{ padding: '0.5rem', borderBottom: '1px solid #1e293b' }}>
            <CoordinateSearch
              candidates={candidates}
              onSelectCandidate={(c) => handleSelectCandidate(c)}
              selectedCandidateId={selected.object_id}
            />
          </div>

          {/* Lista de candidatos */}
          <div style={{
            flex: 1,
            overflowY: 'auto',
            padding: '0.25rem 0',
          }}>
            <div style={{
              padding: '0.3rem 0.75rem',
              fontSize: '0.65rem',
              color: '#475569',
              fontWeight: 700,
              letterSpacing: '0.08em',
              borderBottom: '1px solid #0f172a',
            }}>
              TARGETS — {filtered.length} OBJECTS
            </div>
            {filtered.map((c) => {
              const isActive = c.object_id === selected.object_id;
              const color = TYPE_COLOR[c.target_type] ?? '#94a3b8';
              return (
                <button
                  key={c.object_id}
                  onClick={() => handleSelectCandidate(c)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    width: '100%',
                    padding: '0.45rem 0.75rem',
                    backgroundColor: isActive ? 'rgba(56,189,248,0.08)' : 'transparent',
                    borderLeft: isActive ? `2px solid ${color}` : '2px solid transparent',
                    border: 'none',
                    borderBottom: '1px solid #0f172a',
                    cursor: 'pointer',
                    textAlign: 'left',
                    color: isActive ? '#f8fafc' : '#94a3b8',
                    transition: 'background 0.1s',
                  }}
                >
                  <span style={{
                    width: '7px', height: '7px', borderRadius: '50%',
                    backgroundColor: color, flexShrink: 0,
                  }} />
                  <div style={{ overflow: 'hidden' }}>
                    <div style={{ fontSize: '0.72rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {c.object_id}
                    </div>
                    <div style={{ fontSize: '0.62rem', color: '#475569', display: 'flex', gap: '0.4rem' }}>
                      <span style={{ color }}>{TYPE_LABEL[c.target_type] ?? c.target_type}</span>
                      <span>{c.shift_arcsec.toFixed(2)}&quot;</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Footer izquierdo */}
          <div style={{
            padding: '0.4rem 0.75rem',
            borderTop: '1px solid #1e293b',
            fontSize: '0.6rem',
            color: '#334155',
          }}>
            Haversine Spherical WCS | AllWISE Pipeline
          </div>
        </aside>

        {/* ── PANEL DERECHO: Blink Comparator + Espectro ── */}
        <main style={{
          overflowY: 'auto',
          padding: '0.75rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.75rem',
        }}>
          {selected && <SpherexVisualizer candidate={selected} />}
        </main>
      </div>
    </div>
  );
};

export default App;

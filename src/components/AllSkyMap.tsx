import React from "react";
import { SpherexCandidateDTO } from "../types/spherex";

interface AllSkyMapProps {
  candidates: SpherexCandidateDTO[];
  selectedId: string;
  onSelect: (candidate: SpherexCandidateDTO) => void;
}

export const AllSkyMap: React.FC<AllSkyMapProps> = ({ candidates, selectedId, onSelect }) => {
  // Convierte RA (0..360) a X (0..720) y Dec (-90..90) a Y (360..0)
  const toSvgCoords = (ra: number, dec: number) => ({
    x: (ra / 360) * 720,
    y: 180 - (dec / 90) * 180,
  });

  const getMarkerColor = (targetType: string) => {
    switch (targetType) {
      case "planet_x":
        return "#f43f5e";
      case "brown_dwarfs":
        return "#f59e0b";
      case "comets":
        return "#10b981";
      case "asteroids":
        return "#38bdf8";
      default:
        return "#a855f7";
    }
  };

  return (
    <div className="jpl-hud-panel p-4 mb-6" style={{ backgroundColor: '#0b0f19', padding: '1.25rem', borderRadius: '0.5rem', border: '1px solid #1e293b', marginBottom: '1.5rem', position: 'relative' }}>
      <div className="jpl-corner-accent jpl-corner-tl"></div>
      <div className="jpl-corner-accent jpl-corner-tr"></div>
      <div className="jpl-corner-accent jpl-corner-bl"></div>
      <div className="jpl-corner-accent jpl-corner-br"></div>

      <div className="flex justify-between items-center mb-2" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span style={{ color: '#38bdf8', fontSize: '0.9rem' }}>☩</span>
          <h3 className="text-sm font-semibold text-slate-200" style={{ fontSize: '0.875rem', fontWeight: 600, color: '#f1f5f9', margin: 0, letterSpacing: '0.02em', fontFamily: 'ui-monospace, monospace' }}>
            ESFERA CELESTE SPHEREx (PROYECCIÓN ECUATORIAL RA / DEC)
          </h3>
        </div>
        <span className="text-xs text-slate-500 font-mono" style={{ fontSize: '0.75rem', color: '#64748b', fontFamily: 'ui-monospace, monospace' }}>
          0° ≤ RA &lt; 360° | -90° ≤ DEC ≤ +90°
        </span>
      </div>

      <svg
        data-testid="all-sky-map"
        viewBox="0 0 720 360"
        className="w-full h-56 bg-slate-950 rounded border border-slate-800"
        style={{ width: '100%', height: '14rem', backgroundColor: '#020617', borderRadius: '0.375rem', border: '1px solid #1e293b' }}
      >
        <defs>
          {/* Gradiente radial de fondo estelar */}
          <radialGradient id="skyGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#0f172a" stopOpacity="0.4" />
            <stop offset="100%" stopColor="#020617" stopOpacity="0.9" />
          </radialGradient>
        </defs>

        <rect x="0" y="0" width="720" height="360" fill="url(#skyGlow)" />

        {/* Retícula de Coordenadas Astronómicas */}
        {/* Paralelos de Declinación (-60, -30, 0, +30, +60) */}
        <line x1="0" y1="60" x2="720" y2="60" stroke="#1e293b" strokeDasharray="2 4" strokeWidth="1" />
        <line x1="0" y1="120" x2="720" y2="120" stroke="#1e293b" strokeDasharray="2 4" strokeWidth="1" />
        <line x1="0" y1="180" x2="720" y2="180" stroke="#334155" strokeDasharray="4" strokeWidth="1.2" /> {/* Ecuador */}
        <line x1="0" y1="240" x2="720" y2="240" stroke="#1e293b" strokeDasharray="2 4" strokeWidth="1" />
        <line x1="0" y1="300" x2="720" y2="300" stroke="#1e293b" strokeDasharray="2 4" strokeWidth="1" />

        {/* Meridianos de Ascensión Recta (60°, 120°, 180°, 240°, 300°) */}
        <line x1="120" y1="0" x2="120" y2="360" stroke="#1e293b" strokeDasharray="2 4" strokeWidth="1" />
        <line x1="240" y1="0" x2="240" y2="360" stroke="#1e293b" strokeDasharray="2 4" strokeWidth="1" />
        <line x1="360" y1="0" x2="360" y2="360" stroke="#334155" strokeDasharray="4" strokeWidth="1.2" /> {/* Meridiano 180° */}
        <line x1="480" y1="0" x2="480" y2="360" stroke="#1e293b" strokeDasharray="2 4" strokeWidth="1" />
        <line x1="600" y1="0" x2="600" y2="360" stroke="#1e293b" strokeDasharray="2 4" strokeWidth="1" />

        {/* Etiquetas de Ejes */}
        <text x="10" y="175" fill="#475569" fontSize="8" fontFamily="monospace">DEC 0°</text>
        <text x="10" y="65" fill="#334155" fontSize="8" fontFamily="monospace">+60°</text>
        <text x="10" y="305" fill="#334155" fontSize="8" fontFamily="monospace">-60°</text>
        <text x="365" y="15" fill="#475569" fontSize="8" fontFamily="monospace">RA 180°</text>

        {/* Candidatos Astronómicos y Marcadores */}
        {candidates.map((c) => {
          const { x, y } = toSvgCoords(c.ra_e1, c.dec_e1);
          const isSelected = c.object_id === selectedId;
          const markerColor = getMarkerColor(c.target_type);

          return (
            <g
              key={c.object_id}
              data-testid="sky-marker"
              onClick={() => onSelect(c)}
              className="cursor-pointer"
              style={{ cursor: 'pointer' }}
            >
              {/* Halo de dispersión para candidatos seleccionados o Planeta X */}
              {isSelected && (
                <circle
                  cx={x}
                  cy={y}
                  r={12}
                  fill="none"
                  stroke={markerColor}
                  strokeWidth={1}
                  strokeDasharray="2 2"
                  opacity={0.8}
                />
              )}

              <circle
                cx={x}
                cy={y}
                r={isSelected ? 8 : 5}
                fill={markerColor}
                stroke={isSelected ? "#ffffff" : "rgba(255,255,255,0.4)"}
                strokeWidth={isSelected ? 2 : 1}
              />
              <text
                x={x + 10}
                y={y + 4}
                fill={isSelected ? "#ffffff" : "#cbd5e1"}
                fontSize="10"
                fontFamily="monospace"
                fontWeight={isSelected ? "bold" : "normal"}
              >
                {c.object_id}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export default AllSkyMap;

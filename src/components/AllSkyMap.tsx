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

  return (
    <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 mb-6" style={{ backgroundColor: '#020617', padding: '1rem', borderRadius: '0.75rem', border: '1px solid #1e293b', marginBottom: '1.5rem' }}>
      <div className="flex justify-between items-center mb-2" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
        <h3 className="text-sm font-semibold text-slate-300" style={{ fontSize: '0.875rem', fontWeight: 600, color: '#cbd5e1', margin: 0 }}>
          Esfera Celeste SPHEREx (Proyección Ecuatorial RA / Dec)
        </h3>
        <span className="text-xs text-slate-500 font-mono" style={{ fontSize: '0.75rem', color: '#64748b', fontFamily: 'monospace' }}>
          0° ≤ RA &lt; 360° | -90° ≤ Dec ≤ +90°
        </span>
      </div>

      <svg
        data-testid="all-sky-map"
        viewBox="0 0 720 360"
        className="w-full h-56 bg-slate-900 rounded border border-slate-800"
        style={{ width: '100%', height: '14rem', backgroundColor: '#0f172a', borderRadius: '0.375rem', border: '1px solid #1e293b' }}
      >
        {/* Ecuador Celeste y Meridiano Central */}
        <line x1="0" y1="180" x2="720" y2="180" stroke="#334155" strokeDasharray="4" />
        <line x1="360" y1="0" x2="360" y2="360" stroke="#334155" strokeDasharray="4" />

        {candidates.map((c) => {
          const { x, y } = toSvgCoords(c.ra_e1, c.dec_e1);
          const isSelected = c.object_id === selectedId;
          const isPlanetX = c.target_type === "planet_x";

          return (
            <g
              key={c.object_id}
              data-testid="sky-marker"
              onClick={() => onSelect(c)}
              className="cursor-pointer"
              style={{ cursor: 'pointer' }}
            >
              <circle
                cx={x}
                cy={y}
                r={isSelected ? 8 : 5}
                fill={isPlanetX ? "#f43f5e" : "#38bdf8"}
                stroke={isSelected ? "#ffffff" : "none"}
                strokeWidth={2}
              />
              <text x={x + 10} y={y + 4} fill="#cbd5e1" fontSize="10" fontFamily="monospace">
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


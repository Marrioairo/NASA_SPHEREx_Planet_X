import React, { useState } from "react";
import { SpherexCandidateDTO } from "../types/spherex";
import {
  parseAstroCoordinates,
  findNearestCandidate,
  NASA_OFFICIAL_PRESETS,
  NasaTargetPreset
} from "../utils/astroCoordinates";

interface CoordinateSearchProps {
  candidates: SpherexCandidateDTO[];
  onSelectCandidate: (candidate: SpherexCandidateDTO) => void;
  selectedCandidateId?: string;
}

export const CoordinateSearch: React.FC<CoordinateSearchProps> = ({
  candidates,
  onSelectCandidate,
  selectedCandidateId
}) => {
  const [inputVal, setInputVal] = useState<string>("");
  const [feedback, setFeedback] = useState<{ message: string; isError: boolean } | null>(null);

  const handleSearch = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inputVal.trim()) return;

    const coords = parseAstroCoordinates(inputVal);
    if (!coords) {
      setFeedback({
        message: "Formato no reconocido. Usa '133.795, -7.245' o '08h55m10.8s, -07d14m42.5s'",
        isError: true
      });
      return;
    }

    const match = findNearestCandidate(coords.ra, coords.dec, candidates);
    if (match) {
      onSelectCandidate(match.candidate);
      // Sincronizar URL para deep-linking
      const newUrl = `${window.location.pathname}?ra=${coords.ra}&dec=${coords.dec}`;
      window.history.pushState({ path: newUrl }, "", newUrl);

      setFeedback({
        message: `Focalizado en ${match.candidate.object_id} (Separación: ${match.distanceArcmin} arcmin)`,
        isError: false
      });
    } else {
      setFeedback({
        message: `Coordenadas válidas (RA: ${coords.ra}°, Dec: ${coords.dec}°), pero no hay candidatos SPHEREx cercanos.`,
        isError: true
      });
    }
  };

  const handleSelectPreset = (preset: NasaTargetPreset) => {
    setInputVal(`${preset.ra}, ${preset.dec}`);
    const match = candidates.find((c) => c.object_id === preset.id);
    if (match) {
      onSelectCandidate(match);
      const newUrl = `${window.location.pathname}?ra=${preset.ra}&dec=${preset.dec}`;
      window.history.pushState({ path: newUrl }, "", newUrl);
      setFeedback({
        message: `Objetivo Oficial NASA: ${preset.name} (${preset.category})`,
        isError: false
      });
    } else {
      // Si no coincide exactamente por ID, busca por proximidad
      const nearest = findNearestCandidate(preset.ra, preset.dec, candidates);
      if (nearest) {
        onSelectCandidate(nearest.candidate);
        const newUrl = `${window.location.pathname}?ra=${preset.ra}&dec=${preset.dec}`;
        window.history.pushState({ path: newUrl }, "", newUrl);
        setFeedback({
          message: `Objetivo NASA: ${preset.name} -> Asociado a ${nearest.candidate.object_id}`,
          isError: false
        });
      }
    }
  };

  return (
    <div
      data-testid="coordinate-search-panel"
      style={{
        background: "rgba(15, 23, 42, 0.8)",
        border: "1px solid #334155",
        borderRadius: "0.5rem",
        padding: "1rem",
        marginBottom: "1.5rem"
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem" }}>
        <h3 style={{ margin: 0, fontSize: "1rem", fontWeight: 600, color: "#38bdf8", display: "flex", alignItems: "center", gap: "0.5rem" }}>
          🔭 Explorador por Coordenadas Celestes (RA / Dec)
        </h3>
        <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Deep-Linking URL Activo</span>
      </div>

      <form onSubmit={handleSearch} style={{ display: "flex", gap: "0.5rem", marginBottom: "0.75rem" }}>
        <input
          data-testid="coordinate-input"
          type="text"
          value={inputVal}
          onChange={(e) => setInputVal(e.target.value)}
          placeholder="Ej: 08h55m10.831s, -07d14m42.53s  ó  133.795, -7.245"
          style={{
            flex: 1,
            background: "#020617",
            border: "1px solid #475569",
            borderRadius: "0.375rem",
            padding: "0.5rem 0.75rem",
            color: "#f8fafc",
            fontSize: "0.875rem",
            fontFamily: "monospace"
          }}
        />
        <button
          data-testid="search-coordinate-btn"
          type="submit"
          style={{
            background: "#2563eb",
            color: "#fff",
            border: "none",
            borderRadius: "0.375rem",
            padding: "0.5rem 1rem",
            fontSize: "0.875rem",
            fontWeight: 500,
            cursor: "pointer"
          }}
        >
          Buscar
        </button>
      </form>

      {feedback && (
        <div
          data-testid="search-feedback"
          style={{
            fontSize: "0.8rem",
            marginBottom: "0.75rem",
            padding: "0.35rem 0.6rem",
            borderRadius: "0.25rem",
            background: feedback.isError ? "rgba(239, 68, 68, 0.2)" : "rgba(16, 185, 129, 0.2)",
            color: feedback.isError ? "#f87171" : "#34d399",
            border: `1px solid ${feedback.isError ? "rgba(239, 68, 68, 0.4)" : "rgba(16, 185, 129, 0.4)"}`
          }}
        >
          {feedback.message}
        </div>
      )}

      {/* Objetivos Oficiales de la NASA (1-Clic) */}
      <div>
        <div style={{ fontSize: "0.75rem", color: "#94a3b8", marginBottom: "0.4rem", textTransform: "uppercase", letterSpacing: "0.05em" }}>
          Objetivos de Prueba Oficiales de la NASA (1-Clic):
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
          {NASA_OFFICIAL_PRESETS.map((p) => {
            const isCurrent = selectedCandidateId === p.id;
            return (
              <button
                key={p.id}
                data-testid={`preset-${p.id}`}
                onClick={() => handleSelectPreset(p)}
                type="button"
                style={{
                  background: isCurrent ? "#0284c7" : "#1e293b",
                  color: isCurrent ? "#ffffff" : "#cbd5e1",
                  border: isCurrent ? "1px solid #38bdf8" : "1px solid #334155",
                  borderRadius: "9999px",
                  padding: "0.25rem 0.65rem",
                  fontSize: "0.75rem",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "0.35rem",
                  transition: "all 0.15s ease"
                }}
                title={`${p.name}: ${p.sexagesimal}\n${p.description}`}
              >
                <span>{p.name}</span>
                <span style={{ fontSize: "0.65rem", opacity: 0.7, fontFamily: "monospace" }}>({p.ra}°, {p.dec}°)</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};


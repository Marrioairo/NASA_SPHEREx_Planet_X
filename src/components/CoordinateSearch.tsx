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
      className="jpl-hud-panel"
      style={{
        background: "#0b0f19",
        border: "1px solid #1e293b",
        borderRadius: "0.5rem",
        padding: "1.25rem",
        marginBottom: "1.5rem",
        position: "relative"
      }}
    >
      <div className="jpl-corner-accent jpl-corner-tl"></div>
      <div className="jpl-corner-accent jpl-corner-tr"></div>
      <div className="jpl-corner-accent jpl-corner-bl"></div>
      <div className="jpl-corner-accent jpl-corner-br"></div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem", flexWrap: "wrap", gap: "0.5rem" }}>
        <h3 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 600, color: "#38bdf8", display: "flex", alignItems: "center", gap: "0.5rem", fontFamily: "ui-monospace, monospace" }}>
          <span>🔭</span> EXPLORADOR POR COORDENADAS CELESTES (RA / DEC)
        </h3>
        <span style={{ fontSize: "0.75rem", color: "#10b981", fontFamily: "ui-monospace, monospace", display: "flex", alignItems: "center", gap: "0.3rem" }}>
          <span className="jpl-live-dot" style={{ backgroundColor: "#10b981", color: "#10b981" }}></span>
          DEEP-LINKING URL ACTIVO
        </span>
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
            border: "1px solid #334155",
            borderRadius: "0.375rem",
            padding: "0.55rem 0.85rem",
            color: "#f8fafc",
            fontSize: "0.85rem",
            fontFamily: "ui-monospace, monospace",
            outline: "none"
          }}
        />
        <button
          data-testid="search-coordinate-btn"
          type="submit"
          style={{
            background: "linear-gradient(135deg, #0284c7, #0369a1)",
            color: "#fff",
            border: "1px solid #38bdf8",
            borderRadius: "0.375rem",
            padding: "0.55rem 1.25rem",
            fontSize: "0.85rem",
            fontWeight: 600,
            cursor: "pointer",
            fontFamily: "ui-monospace, monospace",
            letterSpacing: "0.05em"
          }}
        >
          BUSCAR
        </button>
      </form>

      {feedback && (
        <div
          data-testid="search-feedback"
          style={{
            fontSize: "0.8rem",
            marginBottom: "0.75rem",
            padding: "0.4rem 0.75rem",
            borderRadius: "0.375rem",
            background: feedback.isError ? "rgba(239, 68, 68, 0.15)" : "rgba(16, 185, 129, 0.15)",
            color: feedback.isError ? "#f87171" : "#34d399",
            border: `1px solid ${feedback.isError ? "#ef4444" : "#10b981"}`,
            fontFamily: "ui-monospace, monospace"
          }}
        >
          {feedback.message}
        </div>
      )}

      {/* Objetivos Oficiales de la NASA (1-Clic) */}
      <div>
        <div style={{ fontSize: "0.75rem", color: "#94a3b8", marginBottom: "0.5rem", textTransform: "uppercase", letterSpacing: "0.05em", fontFamily: "ui-monospace, monospace" }}>
          OBJETIVOS DE PRUEBA OFICIALES DE LA NASA (PRESETS 1-CLIC):
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
          {NASA_OFFICIAL_PRESETS.map((p) => {
            const isCurrent = selectedCandidateId === p.id;
            const isPlanetX = p.id.includes("PX");
            return (
              <button
                key={p.id}
                data-testid={`preset-${p.id}`}
                onClick={() => handleSelectPreset(p)}
                type="button"
                style={{
                  background: isCurrent ? (isPlanetX ? "#f43f5e" : "#0284c7") : "#0f172a",
                  color: isCurrent ? "#ffffff" : "#cbd5e1",
                  border: isCurrent ? "1px solid #ffffff" : (isPlanetX ? "1px solid rgba(244, 63, 94, 0.4)" : "1px solid #1e293b"),
                  borderRadius: "0.375rem",
                  padding: "0.35rem 0.75rem",
                  fontSize: "0.75rem",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "0.4rem",
                  transition: "all 0.15s ease",
                  fontFamily: "ui-monospace, monospace"
                }}
                title={`${p.name}: ${p.sexagesimal}\n${p.description}`}
              >
                <span style={{ fontWeight: 600 }}>{p.name}</span>
                <span style={{ fontSize: "0.68rem", opacity: 0.7 }}>({p.ra}°, {p.dec}°)</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

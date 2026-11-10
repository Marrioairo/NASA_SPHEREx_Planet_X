import React, { useState } from "react";
import { SpherexCandidateDTO, TargetClass } from "../types/spherex";

interface DatasetUploaderProps {
  onDatasetLoaded: (candidates: SpherexCandidateDTO[]) => void;
}

export const DatasetUploader: React.FC<DatasetUploaderProps> = ({ onDatasetLoaded }) => {
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [fileName, setFileName] = useState<string>("");
  const [statusMessage, setStatusMessage] = useState<{ text: string; isError: boolean } | null>(null);

  const parseCsvText = (csvText: string): SpherexCandidateDTO[] => {
    const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) return [];

    const headers = lines[0].split(",").map((h) => h.trim().toLowerCase().replace(/[-_\s]/g, ""));
    const findIndex = (synonyms: string[]) => {
      return headers.findIndex((h) => synonyms.includes(h));
    };

    const idIdx = findIndex(["objectid", "sourcename", "sourceid", "id", "name", "designation", "targetid"]);
    const raIdx = findIndex(["ra", "radeg", "raj2000", "rightascension", "coordra"]);
    const decIdx = findIndex(["dec", "decdeg", "dej2000", "declination", "coorddec"]);
    const typeIdx = findIndex(["targettype", "classification", "class", "type", "category"]);
    const pmIdx = findIndex(["pmtotalarcsec", "shiftarcsec", "pm", "propermotion"]);

    const results: SpherexCandidateDTO[] = [];

    for (let i = 1; i < lines.length; i++) {
      const parts = lines[i].split(",").map((p) => p.trim());
      if (parts.length < 3) continue;

      const objId = idIdx >= 0 && parts[idIdx] ? parts[idIdx] : `SPHEREX_IMPORT_${i}`;
      const ra1 = raIdx >= 0 && !isNaN(parseFloat(parts[raIdx])) ? parseFloat(parts[raIdx]) : 180.0;
      const dec1 = decIdx >= 0 && !isNaN(parseFloat(parts[decIdx])) ? parseFloat(parts[decIdx]) : 0.0;
      const rawType = typeIdx >= 0 && parts[typeIdx] ? parts[typeIdx].toLowerCase() : "stars";

      let targetType: TargetClass = "stars";
      let color = "#a855f7";
      if (rawType.includes("planet") || rawType.includes("px")) {
        targetType = "planet_x";
        color = "#f43f5e";
      } else if (rawType.includes("brown") || rawType.includes("dwarf") || rawType.includes("y")) {
        targetType = "brown_dwarfs";
        color = "#f59e0b";
      } else if (rawType.includes("comet")) {
        targetType = "comets";
        color = "#10b981";
      } else if (rawType.includes("asteroid")) {
        targetType = "asteroids";
        color = "#38bdf8";
      }

      const shift = pmIdx >= 0 && !isNaN(parseFloat(parts[pmIdx])) ? parseFloat(parts[pmIdx]) : 0.25;
      const deltaDeg = shift / 3600.0;

      // Micro-SVG vectorial autónomo
      const encColor = color.replace("#", "%23");
      const makeSvg = (x: number, y: number, label: string) =>
        `data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 200'><rect width='200' height='200' fill='%23020617'/><circle cx='40' cy='50' r='1.5' fill='%2394a3b8'/><circle cx='160' cy='40' r='1.2' fill='%2394a3b8'/><circle cx='${x}' cy='${y}' r='5' fill='${encColor}' stroke='%23fff' stroke-width='1.5'/><text x='${x + 8}' y='${y + 4}' fill='%23e2e8f0' font-family='monospace' font-size='10'>${label}</text></svg>`;

      // 102 bandas fotométricas
      const bands = Array.from({ length: 102 }, (_, bIdx) =>
        Number((0.8 + ((bIdx * 7) % 30) * 0.03).toFixed(3))
      );

      results.push({
        object_id: objId,
        target_type: targetType,
        epoch_interval_months: 6,
        ra_e1: ra1,
        dec_e1: dec1,
        ra_e2: Number(((ra1 + deltaDeg * 0.7) % 360).toFixed(5)),
        dec_e2: Number(Math.max(-89.9, Math.min(89.9, dec1 + deltaDeg * 0.7)).toFixed(5)),
        shift_arcsec: shift,
        wavelength_microns_range: [0.75, 5.0],
        spectral_bands: bands,
        tile_e1_webp: makeSvg(85, 105, `${objId} (E1)`),
        tile_e2_webp: makeSvg(115, 95, `${objId} (E2)`),
      });
    }

    return results;
  };

  const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);

    // Guard de Seguridad: Evitar colapso de memoria en el navegador
    if (file.size > MAX_FILE_SIZE_BYTES) {
      setStatusMessage({
        text: "El archivo excede el límite de 50 MB",
        isError: true,
      });
      return;
    }

    const reader = new FileReader();

    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        let candidates: SpherexCandidateDTO[] = [];

        if (file.name.endsWith(".json")) {
          const parsed = JSON.parse(text);
          candidates = Array.isArray(parsed) ? parsed : parsed.candidates || [];
        } else {
          candidates = parseCsvText(text);
        }

        if (candidates.length > 0) {
          // Protección DOM a 60 FPS: Si excede 100 candidatos, priorizar los de mayor movimiento propio
          const originalCount = candidates.length;
          if (candidates.length > 100) {
            candidates.sort((a, b) => (b.shift_arcsec || 0) - (a.shift_arcsec || 0));
            candidates = candidates.slice(0, 100);
          }

          onDatasetLoaded(candidates);
          const capNote = originalCount > 100 ? ` (optimizados 100 con mayor desplazamiento)` : "";
          setStatusMessage({
            text: `¡Éxito! ${candidates.length} objetos cargados desde '${file.name}'${capNote}.`,
            isError: false,
          });
        } else {
          setStatusMessage({
            text: "No se encontraron filas válidas en el archivo seleccionado.",
            isError: true,
          });
        }
      } catch (err) {
        setStatusMessage({
          text: `Error al procesar archivo: ${(err as Error).message}`,
          isError: true,
        });
      }
    };

    reader.readAsText(file);
  };

  return (
    <div style={{ marginBottom: "1.25rem" }}>
      <button
        type="button"
        data-testid="toggle-uploader-btn"
        onClick={() => setIsOpen((prev) => !prev)}
        style={{
          background: isOpen ? "#0f766e" : "linear-gradient(135deg, #065f46, #047857)",
          color: "#ecfdf5",
          border: "1px solid #10b981",
          borderRadius: "0.375rem",
          padding: "0.45rem 0.9rem",
          fontSize: "0.8rem",
          fontWeight: 600,
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          gap: "0.45rem",
          fontFamily: "ui-monospace, monospace",
          letterSpacing: "0.03em",
          boxShadow: "0 2px 8px rgba(6, 95, 70, 0.3)"
        }}
      >
        <span className="jpl-live-dot" style={{ backgroundColor: "#34d399", color: "#34d399" }}></span>
        <span>📁 {isOpen ? "CERRAR IMPORTADOR" : "IMPORTAR NUEVOS DATOS SPHEREx (VIERNES)"}</span>
      </button>

      {isOpen && (
        <div
          data-testid="uploader-panel"
          className="jpl-hud-panel"
          style={{
            marginTop: "0.6rem",
            background: "#0b0f19",
            border: "1px dashed #38bdf8",
            borderRadius: "0.5rem",
            padding: "1.25rem",
            textAlign: "center",
            position: "relative"
          }}
        >
          <div className="jpl-corner-accent jpl-corner-tl"></div>
          <div className="jpl-corner-accent jpl-corner-tr"></div>
          <div className="jpl-corner-accent jpl-corner-bl"></div>
          <div className="jpl-corner-accent jpl-corner-br"></div>

          <p style={{ margin: "0 0 0.6rem 0", fontSize: "0.85rem", color: "#cbd5e1", fontFamily: "ui-monospace, monospace" }}>
            MÓDULO DE INGESTA ORBITAL: Arrastra o selecciona el archivo liberado por la NASA (<code>.csv</code>, <code>.tsv</code>, o <code>.json</code>):
          </p>

          <input
            type="file"
            data-testid="dataset-file-input"
            accept=".csv,.tsv,.json,.txt"
            onChange={handleFileUpload}
            style={{
              fontSize: "0.8rem",
              color: "#f8fafc",
              cursor: "pointer",
              background: "#020617",
              padding: "0.5rem 1rem",
              borderRadius: "0.375rem",
              border: "1px solid #334155"
            }}
          />

          {fileName && (
            <div style={{ marginTop: "0.5rem", fontSize: "0.75rem", color: "#38bdf8", fontFamily: "ui-monospace, monospace" }}>
              ARCHIVO EN MEMORIA: <strong>{fileName}</strong>
            </div>
          )}

          {statusMessage && (
            <div
              data-testid="uploader-status"
              style={{
                marginTop: "0.85rem",
                fontSize: "0.8rem",
                padding: "0.45rem 0.75rem",
                borderRadius: "0.375rem",
                background: statusMessage.isError ? "rgba(239, 68, 68, 0.15)" : "rgba(16, 185, 129, 0.15)",
                color: statusMessage.isError ? "#f87171" : "#34d399",
                border: `1px solid ${statusMessage.isError ? "#ef4444" : "#10b981"}`,
                fontFamily: "ui-monospace, monospace"
              }}
            >
              {statusMessage.text}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

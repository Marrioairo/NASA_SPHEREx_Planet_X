import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { DatasetUploader } from "../components/DatasetUploader";

describe("DatasetUploader TDD Suite", () => {
  it("permite abrir y cerrar el panel de carga", () => {
    const onLoaded = vi.fn();
    render(<DatasetUploader onDatasetLoaded={onLoaded} />);

    const toggleBtn = screen.getByTestId("toggle-uploader-btn");
    expect(screen.queryByTestId("uploader-panel")).toBeNull();

    fireEvent.click(toggleBtn);
    expect(screen.getByTestId("uploader-panel")).toBeDefined();
    expect(screen.getByTestId("dataset-file-input")).toBeDefined();
  });

  it("procesa un archivo CSV simulado y despacha los candidatos normalizados", async () => {
    const onLoaded = vi.fn();
    render(<DatasetUploader onDatasetLoaded={onLoaded} />);

    fireEvent.click(screen.getByTestId("toggle-uploader-btn"));
    const fileInput = screen.getByTestId("dataset-file-input") as HTMLInputElement;

    const csvContent =
      "source_name,raj2000,dej2000,classification,pm_total_arcsec\n" +
      "SPHEREX_NEW_01,133.795,-7.245,brown_dwarfs,4.05\n" +
      "SPHEREX_NEW_02,210.125,-15.400,planet_x,14.24\n";

    const file = new File([csvContent], "nasa_drop.csv", { type: "text/csv" });

    // Mock FileReader
    const fileReaderMock = {
      readAsText: vi.fn(function (this: any) {
        this.onload({ target: { result: csvContent } });
      }),
    };
    vi.spyOn(window, "FileReader").mockImplementation(() => fileReaderMock as any);

    fireEvent.change(fileInput, { target: { files: [file] } });

    expect(onLoaded).toHaveBeenCalled();
    const loadedCandidates = onLoaded.mock.calls[0][0];
    expect(loadedCandidates.length).toBe(2);
    expect(loadedCandidates[0].object_id).toBe("SPHEREX_NEW_01");
    expect(loadedCandidates[0].target_type).toBe("brown_dwarfs");
    expect(loadedCandidates[1].target_type).toBe("planet_x");
  });

  it("rechaza archivos mayores a 50 MB con mensaje de advertencia", () => {
    const onLoaded = vi.fn();
    render(<DatasetUploader onDatasetLoaded={onLoaded} />);

    fireEvent.click(screen.getByTestId("toggle-uploader-btn"));
    const fileInput = screen.getByTestId("dataset-file-input") as HTMLInputElement;

    const bigFile = new File(["dummy"], "huge_catalog.csv", { type: "text/csv" });
    Object.defineProperty(bigFile, "size", { value: 60 * 1024 * 1024 }); // 60 MB

    fireEvent.change(fileInput, { target: { files: [bigFile] } });

    expect(onLoaded).not.toHaveBeenCalled();
    const status = screen.getByTestId("uploader-status");
    expect(status.textContent).toContain("El archivo excede el límite de 50 MB");
  });

  it("trunca a los 100 candidatos con mayor movimiento para proteger los 60 FPS", () => {
    const onLoaded = vi.fn();
    render(<DatasetUploader onDatasetLoaded={onLoaded} />);

    fireEvent.click(screen.getByTestId("toggle-uploader-btn"));
    const fileInput = screen.getByTestId("dataset-file-input") as HTMLInputElement;

    // Generar CSV simulado con 150 filas
    let csvContent = "source_name,raj2000,dej2000,classification,pm_total_arcsec\n";
    for (let i = 1; i <= 150; i++) {
      csvContent += `TARGET_${i},180.0,0.0,stars,${i * 0.1}\n`;
    }

    const file = new File([csvContent], "large_drop.csv", { type: "text/csv" });
    const fileReaderMock = {
      readAsText: vi.fn(function (this: any) {
        this.onload({ target: { result: csvContent } });
      }),
    };
    vi.spyOn(window, "FileReader").mockImplementation(() => fileReaderMock as any);

    fireEvent.change(fileInput, { target: { files: [file] } });

    expect(onLoaded).toHaveBeenCalled();
    const loaded = onLoaded.mock.calls[0][0];
    expect(loaded.length).toBe(100);
    // El primer candidato debe ser el de mayor desplazamiento (15.0 arcsec)
    expect(loaded[0].shift_arcsec).toBe(15.0);
    expect(loaded[0].object_id).toBe("TARGET_150");
  });
});

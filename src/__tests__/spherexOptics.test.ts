import { describe, it, expect } from "vitest";
import { aggregateDetectors, generateDifferenceTileSvg, buildAladinLiteUrl } from "../utils/spherexOptics";

describe("SPHEREx Optics & Advanced Processing Suite", () => {
  it("agrupa 102 bandas en exactamente 6 detectores con 17 bandas cada uno", () => {
    // Espectro de prueba con bandas lineales
    const mockBands = Array.from({ length: 102 }, (_, i) => 1.0 + i * 0.01);
    const detectors = aggregateDetectors(mockBands);

    expect(detectors.length).toBe(6);
    detectors.forEach((det, idx) => {
      expect(det.index).toBe(idx + 1);
      expect(det.bandCount).toBe(17);
      expect(det.snrBoostFactor).toBeCloseTo(4.12, 1);
      expect(det.meanFlux).toBeGreaterThan(0);
      expect(det.integratedFlux).toBeGreaterThan(0);
    });

    // Validar rangos de longitud de onda físicos de SPHEREx
    expect(detectors[0].wavelengthRangeUm).toEqual([0.75, 1.11]);
    expect(detectors[5].wavelengthRangeUm).toEqual([4.42, 5.00]);
  });

  it("genera un recorte vectorial SVG válido para la Imagen de Diferencia", () => {
    const svgData = generateDifferenceTileSvg("SPHEREX_BARNARD", 5.15, "stars", 0.1);

    expect(svgData).toContain("data:image/svg+xml");
    expect(svgData).toContain("DIFF (E2-E1)");
    expect(svgData).toContain("-E1");
    expect(svgData).toContain("+E2");
  });

  it("construye la URL de Aladin Lite correctamente con coordenadas y FOV", () => {
    const url = buildAladinLiteUrl(133.7951, -7.2452, 0.25);

    expect(url).toContain("aladin.cds.unistra.fr/AladinLite/");
    expect(url).toContain("target=133.7951%20-7.2452");
    expect(url).toContain("fov=0.25");
    expect(url).toContain("survey=P%2FallWISE%2Fcolor");
  });
});


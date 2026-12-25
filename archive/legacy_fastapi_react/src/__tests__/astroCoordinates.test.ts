import { describe, it, expect } from "vitest";
import { parseAstroCoordinates, NASA_OFFICIAL_PRESETS, findNearestCandidate } from "../utils/astroCoordinates";
import { SpherexCandidateDTO } from "../types/spherex";

describe("AstroCoordinates Parser & NASA Presets Suite", () => {
  it("parsea coordenadas sexagesimales de WISE 0855 correctamente", () => {
    // Coordenadas dadas por la NASA: 08h55m10.831s, -07d14m42.53s
    const coords = parseAstroCoordinates("08h55m10.831s, -07d14m42.53s");
    expect(coords).not.toBeNull();
    expect(coords!.ra).toBeCloseTo(133.795, 2);
    expect(coords!.dec).toBeCloseTo(-7.245, 2);
  });

  it("parsea coordenadas sexagesimales con dos puntos (Estrella de Barnard)", () => {
    // Barnard: 17:57:48.5, +04:41:36
    const coords = parseAstroCoordinates("17:57:48.5, +04:41:36");
    expect(coords).not.toBeNull();
    expect(coords!.ra).toBeCloseTo(269.45, 1);
    expect(coords!.dec).toBeCloseTo(4.69, 1);
  });

  it("parsea coordenadas decimales directas", () => {
    const coords = parseAstroCoordinates("210.125, -15.400");
    expect(coords).toEqual({ ra: 210.125, dec: -15.4 });
  });

  it("contiene los 5 objetos de prueba oficiales de la NASA + Planeta X en presets", () => {
    const ids = NASA_OFFICIAL_PRESETS.map((p) => p.id);
    expect(ids).toContain("SPHEREX_BARNARD");
    expect(ids).toContain("SPHEREX_EPS_INDI_B");
    expect(ids).toContain("SPHEREX_WISE_0855");
    expect(ids).toContain("SPHEREX_RW_AUR");
    expect(ids).toContain("SPHEREX_R_DRA");
    expect(ids).toContain("SPHEREX_PX_001");
  });

  it("encuentra el candidato más cercano por coordenadas", () => {
    const mockList: SpherexCandidateDTO[] = [
      {
        object_id: "SPHEREX_BARNARD",
        target_type: "stars",
        epoch_interval_months: 6,
        ra_e1: 269.452,
        dec_e1: 4.693,
        ra_e2: 269.453,
        dec_e2: 4.694,
        shift_arcsec: 5.15,
        wavelength_microns_range: [0.75, 5.0],
        spectral_bands: Array(102).fill(1.0),
        tile_e1_webp: "",
        tile_e2_webp: ""
      },
      {
        object_id: "SPHEREX_PX_001",
        target_type: "planet_x",
        epoch_interval_months: 6,
        ra_e1: 210.125,
        dec_e1: -15.4,
        ra_e2: 210.128,
        dec_e2: -15.401,
        shift_arcsec: 14.2,
        wavelength_microns_range: [0.75, 5.0],
        spectral_bands: Array(102).fill(1.0),
        tile_e1_webp: "",
        tile_e2_webp: ""
      }
    ];

    const match = findNearestCandidate(269.5, 4.7, mockList);
    expect(match).not.toBeNull();
    expect(match!.candidate.object_id).toBe("SPHEREX_BARNARD");
    expect(match!.distanceArcmin).toBeLessThan(10.0);
  });
});

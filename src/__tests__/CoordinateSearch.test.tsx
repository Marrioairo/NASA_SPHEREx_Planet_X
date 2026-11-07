import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { CoordinateSearch } from "../components/CoordinateSearch";
import { SpherexCandidateDTO } from "../types/spherex";

const mockCandidates: SpherexCandidateDTO[] = [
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
    object_id: "SPHEREX_WISE_0855",
    target_type: "brown_dwarfs",
    epoch_interval_months: 6,
    ra_e1: 133.795,
    dec_e1: -7.245,
    ra_e2: 133.794,
    dec_e2: -7.246,
    shift_arcsec: 4.05,
    wavelength_microns_range: [0.75, 5.0],
    spectral_bands: Array(102).fill(1.0),
    tile_e1_webp: "",
    tile_e2_webp: ""
  }
];

describe("CoordinateSearch Component Test Suite", () => {
  let onSelectMock = vi.fn();

  beforeEach(() => {
    onSelectMock = vi.fn();
    vi.spyOn(window.history, "pushState").mockImplementation(() => {});
  });

  it("renderiza el panel de búsqueda y los botones de presets oficiales de la NASA", () => {
    render(<CoordinateSearch candidates={mockCandidates} onSelectCandidate={onSelectMock} />);

    expect(screen.getByTestId("coordinate-search-panel")).toBeDefined();
    expect(screen.getByTestId("coordinate-input")).toBeDefined();
    expect(screen.getByTestId("preset-SPHEREX_BARNARD")).toBeDefined();
    expect(screen.getByTestId("preset-SPHEREX_WISE_0855")).toBeDefined();
  });

  it("permite seleccionar un preset oficial con 1 clic y dispara el callback y pushState", () => {
    render(<CoordinateSearch candidates={mockCandidates} onSelectCandidate={onSelectMock} />);

    const barnardBtn = screen.getByTestId("preset-SPHEREX_BARNARD");
    fireEvent.click(barnardBtn);

    expect(onSelectMock).toHaveBeenCalledWith(expect.objectContaining({ object_id: "SPHEREX_BARNARD" }));
    expect(window.history.pushState).toHaveBeenCalled();
  });

  it("busca por coordenadas sexagesimales de WISE 0855 y encuentra el candidato", () => {
    render(<CoordinateSearch candidates={mockCandidates} onSelectCandidate={onSelectMock} />);

    const input = screen.getByTestId("coordinate-input");
    fireEvent.change(input, { target: { value: "08h55m10.831s, -07d14m42.53s" } });

    const searchBtn = screen.getByTestId("search-coordinate-btn");
    fireEvent.click(searchBtn);

    expect(onSelectMock).toHaveBeenCalledWith(expect.objectContaining({ object_id: "SPHEREX_WISE_0855" }));
  });

  it("muestra error claro cuando el formato de coordenadas es inválido", () => {
    render(<CoordinateSearch candidates={mockCandidates} onSelectCandidate={onSelectMock} />);

    const input = screen.getByTestId("coordinate-input");
    fireEvent.change(input, { target: { value: "coordenadas_invalidas" } });

    const searchBtn = screen.getByTestId("search-coordinate-btn");
    fireEvent.click(searchBtn);

    expect(screen.getByTestId("search-feedback").textContent).toContain("Formato no reconocido");
  });
});

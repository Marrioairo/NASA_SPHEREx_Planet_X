import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import App from "../App";

describe("Phase 3 Full-Stack Integration TDD", () => {
  it("renderiza el mapa celeste (AllSkyMap), filtra candidatos y actualiza el visualizador", async () => {
    render(<App />);

    // Verifica que el mapa ecuatorial esté presente
    const skyMap = await screen.findByTestId("all-sky-map");
    expect(skyMap).toBeDefined();

    // Filtra por categoría 'planet_x'
    const filterSelect = screen.getByTestId("category-filter");
    fireEvent.change(filterSelect, { target: { value: "planet_x" } });

    // Verifica que el marcador en el mapa sea seleccionable
    const markers = screen.getAllByTestId("sky-marker");
    expect(markers.length).toBeGreaterThan(0);
    fireEvent.click(markers[0]);

    // Confirma que las 102 bandas espectrales siguen activas
    expect(screen.getAllByTestId("spectral-bar").length).toBe(102);
  });
});

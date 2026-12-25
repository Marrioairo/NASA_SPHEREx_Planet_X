import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SpherexVisualizer } from '../components/SpherexVisualizer';
import { SpherexCandidate } from '../types/spherex';

const mockCandidate: SpherexCandidate = {
  object_id: 'SPHEREX_PX_001',
  target_type: 'planet_x',
  epoch_interval_months: 6,
  ra_e1: 210.1250,
  dec_e1: -15.4000,
  ra_e2: 210.1262,
  dec_e2: -15.4005,
  shift_arcsec: 4.54,
  wavelength_microns_range: [0.75, 5.0],
  spectral_bands: Array.from({ length: 102 }, (_, i) => Number((0.8 + i * 0.01).toFixed(3))),
  tile_e1_webp: '/tiles/px001_e1.webp',
  tile_e2_webp: '/tiles/px001_e2.webp'
};

describe('SpherexVisualizer TDD Suite', () => {
  it('renders metadata and Planet X candidate warning badge', () => {
    render(<SpherexVisualizer candidate={mockCandidate} />);

    expect(screen.getByTestId('object-id')).toHaveTextContent('SPHEREX_PX_001');
    expect(screen.getByTestId('target-type-badge')).toHaveTextContent('planet_x');
    expect(screen.getByTestId('shift-display')).toHaveTextContent('4.54');
    expect(screen.getByTestId('planet-x-alert')).toBeInTheDocument();
  });

  it('toggles between Epoch 1 (E1) and Epoch 2 (E2) in Blink Comparator', () => {
    render(<SpherexVisualizer candidate={mockCandidate} />);

    // Por defecto inicia en E1
    const epochBadge = screen.getByTestId('current-epoch-badge');
    expect(epochBadge).toHaveTextContent('Época 1 (E1)');
    const tileImage = screen.getByTestId('epoch-tile-image') as HTMLImageElement;
    expect(tileImage.getAttribute('src')).toBe('/tiles/px001_e1.webp');

    // Click en botón Blink
    const toggleButton = screen.getByTestId('blink-toggle-button');
    fireEvent.click(toggleButton);

    // Ahora debe estar en E2
    expect(screen.getByTestId('current-epoch-badge')).toHaveTextContent('Época 2 (E2)');
    expect(tileImage.getAttribute('src')).toBe('/tiles/px001_e2.webp');
  });

  it('renders exactly 102 spectral bands in the 102-Band Inspector', () => {
    render(<SpherexVisualizer candidate={mockCandidate} />);

    const bandItems = screen.getAllByTestId("spectral-bar");
    expect(bandItems).toHaveLength(102);
    expect(screen.getByTestId('bands-count-badge')).toHaveTextContent('102 Bandas (0.75 - 5.0 µm)');
  });

  it('permite alternar al modo de Imagen de Diferencia (E2 - E1)', () => {
    render(<SpherexVisualizer candidate={mockCandidate} />);

    const diffBtn = screen.getByTestId('diff-toggle-button');
    fireEvent.click(diffBtn);

    expect(screen.getByTestId('current-epoch-badge')).toHaveTextContent('Diferencia (E2 - E1)');
    const tileImage = screen.getByTestId('epoch-tile-image') as HTMLImageElement;
    expect(tileImage.getAttribute('src')).toContain('data:image/svg+xml');
  });

  it('agrupa las 102 bandas en los 6 detectores físicos de SPHEREx', () => {
    render(<SpherexVisualizer candidate={mockCandidate} />);

    const detectorsBtn = screen.getByTestId('detectors-toggle-button');
    fireEvent.click(detectorsBtn);

    const detectorCards = screen.getAllByTestId('detector-card');
    expect(detectorCards).toHaveLength(6);
    expect(detectorCards[0]).toHaveTextContent('Detector 1 (LVF 1)');
    expect(detectorCards[5]).toHaveTextContent('Detector 6 (LVF 6)');
  });

  it('incluye selector de FOV y enlace a Aladin Lite CDS', () => {
    render(<SpherexVisualizer candidate={mockCandidate} />);

    const fovSelect = screen.getByTestId('fov-select') as HTMLSelectElement;
    expect(fovSelect.value).toBe('0.1');

    fireEvent.change(fovSelect, { target: { value: '0.25' } });
    expect(fovSelect.value).toBe('0.25');

    const aladinLink = screen.getByTestId('aladin-lite-link') as HTMLAnchorElement;
    expect(aladinLink.getAttribute('href')).toContain('aladin.cds.unistra.fr/AladinLite');
    expect(aladinLink.getAttribute('href')).toContain('target=210.1250%20-15.4000');
  });

  it('permite calibrar el Blink Comparator de Clyde Tombaugh (velocidad, negativo e imagen onion-skin)', () => {
    render(<SpherexVisualizer candidate={mockCandidate} />);

    // Selector de velocidad
    const speedSelect = screen.getByTestId('blink-speed-select') as HTMLSelectElement;
    expect(speedSelect.value).toBe('800');
    fireEvent.change(speedSelect, { target: { value: '500' } });
    expect(speedSelect.value).toBe('500');

    // Negativo fotográfico (Invertir Píxeles)
    const invertBtn = screen.getByTestId('invert-pixels-button');
    expect(invertBtn).toHaveTextContent('NEGATIVO (TOMBAUGH)');
    fireEvent.click(invertBtn);
    expect(invertBtn).toHaveTextContent('NEGATIVO [ACTIVO]');

    // Superposición Onion-Skin
    const onionBtn = screen.getByTestId('onion-skin-button');
    fireEvent.click(onionBtn);
    expect(screen.getByTestId('current-epoch-badge')).toHaveTextContent('Onion-Skin');
  });

  it('permite desplegar la justificación astrofísica de las 102 bandas frente a 3 filtros', () => {
    render(<SpherexVisualizer candidate={mockCandidate} />);

    // Panel cerrado por defecto
    expect(screen.queryByTestId('spectral-justification-panel')).not.toBeInTheDocument();

    // Click en botón de justificación
    const toggleJustificationBtn = screen.getByTestId('toggle-justification-button');
    fireEvent.click(toggleJustificationBtn);

    // Ahora debe estar visible con la justificación
    const panel = screen.getByTestId('spectral-justification-panel');
    expect(panel).toBeInTheDocument();
    expect(panel).toHaveTextContent('Metano (CH₄)');
    expect(panel).toHaveTextContent('Planeta X');
  });
});



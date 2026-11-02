import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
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

    const bandItems = screen.getAllByTestId(/^spectral-band-/);
    expect(bandItems).toHaveLength(102);
    expect(screen.getByTestId('bands-count-badge')).toHaveTextContent('102 Bandas (0.75 - 5.0 µm)');
  });
});


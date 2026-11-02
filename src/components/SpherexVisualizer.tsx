// src/components/SpherexVisualizer.tsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SpherexCandidate } from '../types/spherex';

/**
 * Props for the SpherexVisualizer component.
 */
export interface SpherexVisualizerProps {
  /** The SPHEREx candidate to visualize. */
  candidate: SpherexCandidate;
  /** Optional auto-blink interval in milliseconds. Defaults to 800ms. */
  autoBlinkIntervalMs?: number;
  /** Optional initial epoch. Defaults to 1. */
  initialEpoch?: 1 | 2;
}

/** Total number of spectral bands expected by the SPHEREx instrument. */
const TOTAL_BANDS = 102;

/** Wavelength range (in microns) covered by the SPHEREx spectral bands. */
const WAVELENGTH_MIN_UM = 0.75;
const WAVELENGTH_MAX_UM = 5.0;

/** Threshold (arcsec) above which a shift is considered significant. */
const SIGNIFICANT_SHIFT_ARCSEC = 1.0;

function formatNumber(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '—';
  return value.toFixed(decimals).replace(/\.?0+$/, '');
}

function bandWavelengthMicrons(index: number): number {
  if (TOTAL_BANDS <= 1) return WAVELENGTH_MIN_UM;
  const ratio = index / (TOTAL_BANDS - 1);
  return WAVELENGTH_MIN_UM + ratio * (WAVELENGTH_MAX_UM - WAVELENGTH_MIN_UM);
}

function normalizeBandIntensity(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/**
 * SpherexVisualizer
 *
 * Renders a SPHEREx candidate with:
 *  - A blink comparator (manual + auto-blink) between Epoch 1 and Epoch 2.
 *  - The corresponding WebP tile with WCS coordinate overlay.
 *  - A 102-band spectral inspector with tooltips.
 *  - Alert badges for Planet X or significant proper motion.
 */
export const SpherexVisualizer: React.FC<SpherexVisualizerProps> = ({
  candidate,
  autoBlinkIntervalMs = 800,
  initialEpoch = 1,
}) => {
  const [epoch, setEpoch] = useState<1 | 2>(initialEpoch);
  const [autoBlink, setAutoBlink] = useState<boolean>(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    setEpoch(initialEpoch);
  }, [candidate.object_id, initialEpoch]);

  useEffect(() => {
    if (!autoBlink) {
      if (intervalRef.current !== null) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      return;
    }

    intervalRef.current = setInterval(() => {
      setEpoch((prev) => (prev === 1 ? 2 : 1));
    }, autoBlinkIntervalMs);

    return () => {
      if (intervalRef.current !== null) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [autoBlink, autoBlinkIntervalMs]);

  const toggleEpoch = useCallback(() => {
    setEpoch((prev) => (prev === 1 ? 2 : 1));
  }, []);

  const toggleAutoBlink = useCallback(() => {
    setAutoBlink((prev) => !prev);
  }, []);

  const isPlanetX = candidate.target_type === 'planet_x';
  const isSignificantShift = candidate.shift_arcsec >= SIGNIFICANT_SHIFT_ARCSEC;
  const showAlert = isPlanetX || isSignificantShift;

  const currentTile = epoch === 1 ? candidate.tile_e1_webp : candidate.tile_e2_webp;
  const currentRa = epoch === 1 ? candidate.ra_e1 : candidate.ra_e2;
  const currentDec = epoch === 1 ? candidate.dec_e1 : candidate.dec_e2;
  const epochLabel = epoch === 1 ? 'Época 1 (E1)' : 'Época 2 (E2)';

  const spectralBands = useMemo(() => {
    const bands = candidate.spectral_bands ?? [];
    return Array.from({ length: TOTAL_BANDS }, (_, i) => bands[i]);
  }, [candidate.spectral_bands]);

  const bandsCountLabel = useMemo(() => {
    const [min, max] = candidate.wavelength_microns_range ?? [
      WAVELENGTH_MIN_UM,
      WAVELENGTH_MAX_UM,
    ];
    return `${TOTAL_BANDS} Bandas (${min.toFixed(2)} - ${max.toFixed(1)} µm)`;
  }, [candidate.wavelength_microns_range]);

  return (
    <section
      className="spherex-visualizer"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '1rem',
        padding: '1.25rem',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        color: '#e5e7eb',
        backgroundColor: '#0b1020',
        borderRadius: '0.75rem',
        border: '1px solid #1f2937',
        maxWidth: '720px',
        margin: '0 auto',
      }}
      aria-label={`SPHEREx candidate ${candidate.object_id}`}
    >
      {/* Header: object id, target type, shift, epoch badge */}
      <header
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '0.5rem',
        }}
      >
        <h2
          data-testid="object-id"
          style={{ margin: 0, fontSize: '1.25rem', fontWeight: 700, color: '#67e8f9' }}
        >
          {candidate.object_id}
        </h2>

        <span
          data-testid="target-type-badge"
          style={{
            padding: '0.2rem 0.6rem',
            borderRadius: '9999px',
            fontSize: '0.75rem',
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
            backgroundColor: isPlanetX ? '#991b1b' : '#1e3a8a',
            color: '#ffffff',
          }}
        >
          {candidate.target_type}
        </span>

        <span
          data-testid="shift-display"
          style={{
            padding: '0.2rem 0.6rem',
            borderRadius: '9999px',
            fontSize: '0.75rem',
            fontWeight: 600,
            backgroundColor: isSignificantShift ? '#78350f' : '#1f2937',
            color: '#fef3c7',
          }}
        >
          Shift: {formatNumber(candidate.shift_arcsec, 2)}″
        </span>

        <span
          data-testid="current-epoch-badge"
          style={{
            padding: '0.2rem 0.6rem',
            borderRadius: '9999px',
            fontSize: '0.75rem',
            fontWeight: 700,
            backgroundColor: epoch === 1 ? '#065f46' : '#0369a1',
            color: '#ffffff',
          }}
        >
          {epochLabel}
        </span>

        <span
          data-testid="bands-count-badge"
          style={{
            marginLeft: 'auto',
            padding: '0.2rem 0.6rem',
            borderRadius: '9999px',
            fontSize: '0.75rem',
            fontWeight: 600,
            backgroundColor: '#312e81',
            color: '#c7d2fe',
          }}
        >
          {bandsCountLabel}
        </span>
      </header>

      {/* Alert banner */}
      {showAlert && (
        <div
          data-testid="planet-x-alert"
          role="alert"
          style={{
            padding: '0.6rem 0.85rem',
            borderRadius: '0.5rem',
            backgroundColor: '#7f1d1d',
            border: '1px solid #ef4444',
            color: '#fee2e2',
            fontWeight: 600,
            fontSize: '0.875rem',
          }}
        >
          {isPlanetX
            ? '⚠️ Alerta Planet X: Candidato anómalo transneptuniano detectado con firma IR fría.'
            : `⚠️ Alerta: Desplazamiento Kepleriano significativo de ${formatNumber(
                candidate.shift_arcsec,
                2,
              )}″ (≥ ${SIGNIFICANT_SHIFT_ARCSEC}″).`}
        </div>
      )}

      {/* Blink comparator */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr)',
          gap: '0.75rem',
        }}
      >
        <div
          style={{
            position: 'relative',
            width: '100%',
            aspectRatio: '16 / 9',
            backgroundColor: '#030712',
            borderRadius: '0.5rem',
            overflow: 'hidden',
            border: '1px solid #1f2937',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <img
            data-testid="epoch-tile-image"
            src={currentTile}
            alt={`SPHEREx tile for ${candidate.object_id} at ${epochLabel}`}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              display: 'block',
            }}
          />

          {/* WCS coordinate overlay */}
          <div
            style={{
              position: 'absolute',
              bottom: '0.5rem',
              left: '0.5rem',
              padding: '0.3rem 0.6rem',
              borderRadius: '0.375rem',
              backgroundColor: 'rgba(0, 0, 0, 0.75)',
              color: '#f9fafb',
              fontSize: '0.75rem',
              fontFamily: 'ui-monospace, monospace',
              lineHeight: 1.4,
              pointerEvents: 'none',
              border: '1px solid rgba(255, 255, 255, 0.1)',
            }}
            aria-label="WCS coordinates"
          >
            <div>RA: {formatNumber(currentRa, 4)}°</div>
            <div>Dec: {formatNumber(currentDec, 4)}°</div>
          </div>
        </div>

        {/* Controls */}
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            data-testid="blink-toggle-button"
            onClick={toggleEpoch}
            style={{
              padding: '0.5rem 1rem',
              borderRadius: '0.5rem',
              border: '1px solid #4b5563',
              backgroundColor: '#1f2937',
              color: '#f9fafb',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 150ms ease',
            }}
          >
            Alternar Época ({epoch === 1 ? 'E1 → E2' : 'E2 → E1'})
          </button>

          <button
            type="button"
            onClick={toggleAutoBlink}
            aria-pressed={autoBlink}
            style={{
              padding: '0.5rem 1rem',
              borderRadius: '0.5rem',
              border: '1px solid #4b5563',
              backgroundColor: autoBlink ? '#059669' : '#1f2937',
              color: '#f9fafb',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {autoBlink ? '⏸ Pausar Blink' : '▶ Iniciar Auto-Blink'}
          </button>
        </div>
      </div>

      {/* Spectral inspector */}
      <div>
        <h3
          style={{
            margin: '0.5rem 0',
            fontSize: '0.875rem',
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
            color: '#9ca3af',
          }}
        >
          Inspector Espectral de 102 Bandas SPHEREx
        </h3>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(102, 1fr)',
            gap: '1px',
            alignItems: 'end',
            height: '90px',
            padding: '0.4rem',
            backgroundColor: '#030712',
            borderRadius: '0.5rem',
            border: '1px solid #1f2937',
          }}
          role="list"
          aria-label="Spectral bands"
        >
          {spectralBands.map((value, index) => {
            const intensity = normalizeBandIntensity(value);
            const wavelength = bandWavelengthMicrons(index);
            const heightPct = Math.max(5, intensity * 100);
            return (
              <div
                key={index}
                data-testid="spectral-bar"
                data-band-index={index}
                role="listitem"
                title={`Banda ${index + 1}: ${formatNumber(wavelength, 3)} µm | Flujo: ${
                  value === undefined ? 'N/A' : formatNumber(value, 3)
                }`}
                style={{
                  height: `${heightPct}%`,
                  minHeight: '2px',
                  backgroundColor: intensity > 0.5 ? '#38bdf8' : '#0284c7',
                  borderRadius: '1px',
                  transition: 'height 120ms ease-out',
                }}
              />
            );
          })}
        </div>
      </div>
    </section>
  );
};

export default SpherexVisualizer;

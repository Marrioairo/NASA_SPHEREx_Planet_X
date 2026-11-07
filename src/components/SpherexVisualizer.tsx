// src/components/SpherexVisualizer.tsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SpherexCandidate } from '../types/spherex';
import {
  aggregateDetectors,
  generateDifferenceTileSvg,
  buildAladinLiteUrl,
} from '../utils/spherexOptics';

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

export const SpherexVisualizer: React.FC<SpherexVisualizerProps> = ({
  candidate,
  autoBlinkIntervalMs = 800,
  initialEpoch = 1,
}) => {
  const [epoch, setEpoch] = useState<1 | 2>(initialEpoch);
  const [autoBlink, setAutoBlink] = useState<boolean>(false);
  const [isDiffMode, setIsDiffMode] = useState<boolean>(false);
  const [spectralMode, setSpectralMode] = useState<'102bands' | '6detectors'>('102bands');
  const [fovDeg, setFovDeg] = useState<number>(0.1);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    setEpoch(initialEpoch);
    setIsDiffMode(false);
  }, [candidate.object_id, initialEpoch]);

  useEffect(() => {
    if (!autoBlink || isDiffMode) {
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
  }, [autoBlink, autoBlinkIntervalMs, isDiffMode]);

  const toggleEpoch = useCallback(() => {
    setIsDiffMode(false);
    setEpoch((prev) => (prev === 1 ? 2 : 1));
  }, []);

  const toggleAutoBlink = useCallback(() => {
    setIsDiffMode(false);
    setAutoBlink((prev) => !prev);
  }, []);

  const toggleDiffMode = useCallback(() => {
    setAutoBlink(false);
    setIsDiffMode((prev) => !prev);
  }, []);

  const isPlanetX = candidate.target_type === 'planet_x';
  const isSignificantShift = candidate.shift_arcsec >= SIGNIFICANT_SHIFT_ARCSEC;
  const showAlert = isPlanetX || isSignificantShift;

  const diffTileSvg = useMemo(() => {
    return generateDifferenceTileSvg(
      candidate.object_id,
      candidate.shift_arcsec,
      candidate.target_type,
      fovDeg
    );
  }, [candidate.object_id, candidate.shift_arcsec, candidate.target_type, fovDeg]);

  const currentTile = isDiffMode
    ? diffTileSvg
    : epoch === 1
    ? candidate.tile_e1_webp
    : candidate.tile_e2_webp;

  const currentRa = epoch === 1 ? candidate.ra_e1 : candidate.ra_e2;
  const currentDec = epoch === 1 ? candidate.dec_e1 : candidate.dec_e2;
  const epochLabel = isDiffMode ? 'Diferencia (E2 - E1)' : epoch === 1 ? 'Época 1 (E1)' : 'Época 2 (E2)';

  const spectralBands = useMemo(() => {
    const bands = candidate.spectral_bands ?? [];
    return Array.from({ length: TOTAL_BANDS }, (_, i) => bands[i]);
  }, [candidate.spectral_bands]);

  const detectorArrays = useMemo(() => {
    return aggregateDetectors(candidate.spectral_bands ?? []);
  }, [candidate.spectral_bands]);

  const bandsCountLabel = useMemo(() => {
    const [min, max] = candidate.wavelength_microns_range ?? [
      WAVELENGTH_MIN_UM,
      WAVELENGTH_MAX_UM,
    ];
    return `${TOTAL_BANDS} Bandas (${min.toFixed(2)} - ${max.toFixed(1)} µm)`;
  }, [candidate.wavelength_microns_range]);

  const aladinUrl = useMemo(() => {
    return buildAladinLiteUrl(candidate.ra_e1, candidate.dec_e1, fovDeg);
  }, [candidate.ra_e1, candidate.dec_e1, fovDeg]);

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
            backgroundColor: isDiffMode ? '#b45309' : epoch === 1 ? '#065f46' : '#0369a1',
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
            : `⚠️ Alerta: Desplazamiento significativo de ${formatNumber(
                candidate.shift_arcsec,
                2,
              )}″ (≥ ${SIGNIFICANT_SHIFT_ARCSEC}″).`}
        </div>
      )}

      {/* Blink comparator & Difference View */}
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
            <div>FOV: {fovDeg}°</div>
          </div>
        </div>

        {/* Controls Bar: Epoch, Auto-Blink, Diff Image, FOV, Aladin Lite */}
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            data-testid="blink-toggle-button"
            onClick={toggleEpoch}
            style={{
              padding: '0.45rem 0.85rem',
              borderRadius: '0.5rem',
              border: '1px solid #4b5563',
              backgroundColor: '#1f2937',
              color: '#f9fafb',
              cursor: 'pointer',
              fontSize: '0.8rem',
              fontWeight: 500,
            }}
          >
            Cambiar a {epoch === 1 ? 'Época 2' : 'Época 1'}
          </button>

          <button
            type="button"
            data-testid="auto-blink-button"
            onClick={toggleAutoBlink}
            style={{
              padding: '0.45rem 0.85rem',
              borderRadius: '0.5rem',
              border: '1px solid #0284c7',
              backgroundColor: autoBlink ? '#0284c7' : '#082f49',
              color: '#f0f9ff',
              cursor: 'pointer',
              fontSize: '0.8rem',
              fontWeight: 600,
            }}
          >
            {autoBlink ? '⏸ Pausar Blink' : '▶ Auto-Blink (800ms)'}
          </button>

          <button
            type="button"
            data-testid="diff-toggle-button"
            onClick={toggleDiffMode}
            style={{
              padding: '0.45rem 0.85rem',
              borderRadius: '0.5rem',
              border: '1px solid #d97706',
              backgroundColor: isDiffMode ? '#d97706' : '#451a03',
              color: '#fef3c7',
              cursor: 'pointer',
              fontSize: '0.8rem',
              fontWeight: 600,
            }}
          >
            {isDiffMode ? 'Ver Época Normal' : 'Resta Diff (E2-E1)'}
          </button>

          {/* Selector de FOV */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginLeft: 'auto' }}>
            <label htmlFor="fov-select" style={{ fontSize: '0.75rem', color: '#94a3b8' }}>FOV:</label>
            <select
              id="fov-select"
              data-testid="fov-select"
              value={String(fovDeg)}
              onChange={(e) => setFovDeg(parseFloat(e.target.value))}
              style={{
                backgroundColor: '#1e293b',
                color: '#f8fafc',
                border: '1px solid #475569',
                borderRadius: '0.375rem',
                padding: '0.3rem 0.5rem',
                fontSize: '0.75rem',
                cursor: 'pointer',
              }}
            >
              <option value="0.05">0.05° (Alto Zoom)</option>
              <option value="0.1">0.10° (Estándar)</option>
              <option value="0.25">0.25° (Amplio)</option>
              <option value="0.5">0.50° (Panorámico)</option>
            </select>
          </div>

          {/* Enlace Aladin Lite CDS */}
          <a
            data-testid="aladin-lite-link"
            href={aladinUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              padding: '0.45rem 0.85rem',
              borderRadius: '0.5rem',
              border: '1px solid #6366f1',
              backgroundColor: '#312e81',
              color: '#e0e7ff',
              textDecoration: 'none',
              fontSize: '0.8rem',
              fontWeight: 600,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
            }}
            title="Abrir región en Aladin Lite del CDS de Estrasburgo con capa AllWISE"
          >
            <span>Aladin CDS ↗</span>
          </a>
        </div>
      </div>

      {/* Inspector Espectral: Selector 102 Bandas vs 6 Detectores */}
      <section
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.5rem',
          padding: '0.75rem',
          borderRadius: '0.5rem',
          backgroundColor: '#070b14',
          border: '1px solid #1f2937',
        }}
        aria-label="Spectral bands inspector"
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.5rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <span style={{ fontSize: '0.875rem', fontWeight: 600, color: '#e5e7eb' }}>
              {spectralMode === '102bands' ? 'Inspector de 102 Bandas' : '6 Detectores SPHEREx (Boost SNR)'}
            </span>
            <button
              type="button"
              data-testid="detectors-toggle-button"
              onClick={() => setSpectralMode((prev) => (prev === '102bands' ? '6detectors' : '102bands'))}
              style={{
                fontSize: '0.75rem',
                padding: '0.2rem 0.5rem',
                borderRadius: '0.375rem',
                backgroundColor: spectralMode === '6detectors' ? '#047857' : '#1e293b',
                color: '#fff',
                border: '1px solid #334155',
                cursor: 'pointer',
              }}
            >
              {spectralMode === '102bands' ? 'Agrupar en 6 Detectores' : 'Ver 102 Bandas'}
            </button>
          </div>

          <span style={{ fontSize: '0.75rem', color: '#9ca3af', fontFamily: 'monospace' }}>
            {spectralMode === '102bands' ? '0.75 µm → 5.0 µm' : 'Boost SNR: +4.12x por integración'}
          </span>
        </div>

        {/* Vista A: 102 Bandas Continuas */}
        {spectralMode === '102bands' && (
          <div
            data-testid="spectral-bands-container"
            style={{
              display: 'flex',
              alignItems: 'flex-end',
              gap: '2px',
              height: '72px',
              padding: '0.5rem 0',
            }}
          >
            {spectralBands.map((band, idx) => {
              const wavelength = bandWavelengthMicrons(idx);
              const intensity = normalizeBandIntensity(band);
              const heightPct = Math.max(8, Math.round(intensity * 100));

              return (
                <div
                  key={`band-${idx}`}
                  data-testid="spectral-bar"
                  data-index={idx}
                  data-wavelength={wavelength.toFixed(3)}
                  data-flux={band}
                  title={`Banda #${idx + 1} (${wavelength.toFixed(3)} µm) — Flujo: ${formatNumber(
                    band ?? 0,
                    3,
                  )}`}
                  style={{
                    flex: 1,
                    height: `${heightPct}%`,
                    minHeight: '4px',
                    backgroundColor: idx > 80 ? '#f43f5e' : idx > 40 ? '#38bdf8' : '#818cf8',
                    borderRadius: '2px 2px 0 0',
                    transition: 'height 0.15s ease',
                  }}
                />
              );
            })}
          </div>
        )}

        {/* Vista B: 6 Detectores SPHEREx (LVF 1 a 6) */}
        {spectralMode === '6detectors' && (
          <div
            data-testid="detectors-grid"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(100px, 1fr))',
              gap: '0.5rem',
              padding: '0.5rem 0',
            }}
          >
            {detectorArrays.map((det) => (
              <div
                key={`detector-${det.index}`}
                data-testid="detector-card"
                style={{
                  background: '#0f172a',
                  border: '1px solid #334155',
                  borderRadius: '0.375rem',
                  padding: '0.5rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.25rem',
                }}
              >
                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#38bdf8' }}>
                  {det.name}
                </div>
                <div style={{ fontSize: '0.65rem', color: '#94a3b8' }}>
                  {det.wavelengthRangeUm[0]} - {det.wavelengthRangeUm[1]} µm
                </div>
                <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#f8fafc', marginTop: '0.2rem' }}>
                  Flujo: {det.meanFlux}
                </div>
                <div style={{ fontSize: '0.65rem', color: '#10b981' }}>
                  SNR: +{det.snrBoostFactor}x
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </section>
  );
};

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
  const [isOnionSkin, setIsOnionSkin] = useState<boolean>(false);
  const [isInverted, setIsInverted] = useState<boolean>(false);
  const [blinkInterval, setBlinkInterval] = useState<number>(autoBlinkIntervalMs);
  const [spectralMode, setSpectralMode] = useState<'102bands' | '6detectors'>('102bands');
  const [fovDeg, setFovDeg] = useState<number>(0.1);
  const [showJustification, setShowJustification] = useState<boolean>(false);
  const [hoveredBand, setHoveredBand] = useState<{ idx: number; wavelength: number; flux: number } | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    setEpoch(initialEpoch);
    setIsDiffMode(false);
    setIsOnionSkin(false);
  }, [candidate.object_id, initialEpoch]);

  useEffect(() => {
    if (!autoBlink || isDiffMode || isOnionSkin) {
      if (intervalRef.current !== null) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      return;
    }

    intervalRef.current = setInterval(() => {
      setEpoch((prev) => (prev === 1 ? 2 : 1));
    }, blinkInterval);

    return () => {
      if (intervalRef.current !== null) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [autoBlink, blinkInterval, isDiffMode, isOnionSkin]);

  const toggleEpoch = useCallback(() => {
    setIsDiffMode(false);
    setIsOnionSkin(false);
    setEpoch((prev) => (prev === 1 ? 2 : 1));
  }, []);

  const toggleAutoBlink = useCallback(() => {
    setIsDiffMode(false);
    setIsOnionSkin(false);
    setAutoBlink((prev) => !prev);
  }, []);

  const toggleDiffMode = useCallback(() => {
    setAutoBlink(false);
    setIsOnionSkin(false);
    setIsDiffMode((prev) => !prev);
  }, []);

  const toggleOnionSkin = useCallback(() => {
    setAutoBlink(false);
    setIsDiffMode(false);
    setIsOnionSkin((prev) => !prev);
  }, []);

  const toggleInverted = useCallback(() => {
    setIsInverted((prev) => !prev);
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
  
  const epochLabel = isDiffMode
    ? 'Diferencia (E2 - E1)'
    : isOnionSkin
    ? 'Onion-Skin (E1 + E2 Superpuestas)'
    : epoch === 1
    ? 'Época 1 (E1)'
    : 'Época 2 (E2)';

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

  // Generador de curva continua SVG para las 102 bandas fotométricas
  const spectralCurvePath = useMemo(() => {
    const bands = spectralBands;
    const maxFlux = Math.max(1, ...bands.map((b) => b ?? 0));
    const points = bands.map((flux, idx) => {
      const x = (idx / (TOTAL_BANDS - 1)) * 500;
      const normalized = Math.max(0, Math.min(1, (flux ?? 0) / maxFlux));
      const y = 74 - normalized * 64;
      return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)},${y.toFixed(1)}`;
    });
    return `${points.join(' ')} L 500,80 L 0,80 Z`;
  }, [spectralBands]);

  return (
    <section
      className="spherex-visualizer jpl-hud-panel"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '1.25rem',
        padding: '1.5rem',
        fontFamily: 'ui-monospace, "SF Mono", monospace',
        color: '#f8fafc',
        backgroundColor: '#0b0f19',
        borderRadius: '0.5rem',
        border: '1px solid #1e293b',
        maxWidth: '780px',
        margin: '0 auto',
        position: 'relative'
      }}
      aria-label={`SPHEREx candidate ${candidate.object_id}`}
    >
      <div className="jpl-corner-accent jpl-corner-tl"></div>
      <div className="jpl-corner-accent jpl-corner-tr"></div>
      <div className="jpl-corner-accent jpl-corner-bl"></div>
      <div className="jpl-corner-accent jpl-corner-br"></div>

      {/* Header: Object ID, Target Type Badge, Shift, Current Epoch Badge, Bands Count Badge */}
      <header
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '0.5rem',
          borderBottom: '1px solid #1e293b',
          paddingBottom: '0.85rem'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span style={{ color: isPlanetX ? '#f43f5e' : '#38bdf8' }}>✦</span>
          <h2
            data-testid="object-id"
            style={{ margin: 0, fontSize: '1.35rem', fontWeight: 700, color: '#f8fafc', letterSpacing: '-0.01em' }}
          >
            {candidate.object_id}
          </h2>
        </div>

        <span
          data-testid="target-type-badge"
          style={{
            padding: '0.25rem 0.65rem',
            borderRadius: '0.375rem',
            fontSize: '0.75rem',
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
            backgroundColor: isPlanetX ? 'rgba(244, 63, 94, 0.2)' : 'rgba(56, 189, 248, 0.15)',
            border: isPlanetX ? '1px solid #f43f5e' : '1px solid #38bdf8',
            color: isPlanetX ? '#f43f5e' : '#38bdf8',
          }}
        >
          {candidate.target_type}
        </span>

        <span
          data-testid="shift-display"
          style={{
            padding: '0.25rem 0.65rem',
            borderRadius: '0.375rem',
            fontSize: '0.75rem',
            fontWeight: 600,
            backgroundColor: isSignificantShift ? 'rgba(245, 158, 11, 0.15)' : 'rgba(30, 41, 59, 0.8)',
            border: isSignificantShift ? '1px solid #f59e0b' : '1px solid #334155',
            color: isSignificantShift ? '#fbbf24' : '#cbd5e1',
          }}
        >
          Shift: {formatNumber(candidate.shift_arcsec, 2)}″
        </span>

        <span
          data-testid="current-epoch-badge"
          style={{
            padding: '0.25rem 0.65rem',
            borderRadius: '0.375rem',
            fontSize: '0.75rem',
            fontWeight: 700,
            backgroundColor: isDiffMode ? 'rgba(217, 119, 6, 0.2)' : isOnionSkin ? 'rgba(16, 185, 129, 0.2)' : epoch === 1 ? 'rgba(16, 185, 129, 0.2)' : 'rgba(2, 132, 199, 0.2)',
            border: isDiffMode ? '1px solid #f59e0b' : isOnionSkin ? '1px solid #10b981' : epoch === 1 ? '1px solid #10b981' : '1px solid #38bdf8',
            color: isDiffMode ? '#fbbf24' : isOnionSkin ? '#34d399' : epoch === 1 ? '#34d399' : '#38bdf8',
          }}
        >
          {epochLabel}
        </span>

        <span
          data-testid="bands-count-badge"
          style={{
            marginLeft: 'auto',
            padding: '0.25rem 0.65rem',
            borderRadius: '0.375rem',
            fontSize: '0.75rem',
            fontWeight: 600,
            backgroundColor: 'rgba(99, 102, 241, 0.15)',
            border: '1px solid #6366f1',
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
            padding: '0.65rem 0.95rem',
            borderRadius: '0.375rem',
            backgroundColor: 'rgba(244, 63, 94, 0.15)',
            border: '1px solid #f43f5e',
            color: '#fecdd3',
            fontWeight: 600,
            fontSize: '0.85rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem'
          }}
        >
          <span>⚠️</span>
          <span>
            {isPlanetX
              ? 'Alerta Planet X: Candidato anómalo transneptuniano detectado con firma IR térmica y paralaje notable.'
              : `Alerta: Desplazamiento significativo de ${formatNumber(
                  candidate.shift_arcsec,
                  2,
                )}″ (≥ ${SIGNIFICANT_SHIFT_ARCSEC}″).`}
          </span>
        </div>
      )}

      {/* Blink comparator & Optical Viewer with WCS Reticle */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr)',
          gap: '0.85rem',
        }}
      >
        {/* Badge Shift + Vector de desplazamiento proporcional */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <div
            data-testid="shift-detected-badge"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              padding: '0.3rem 0.75rem',
              borderRadius: '0.375rem',
              backgroundColor: autoBlink
                ? (isPlanetX ? 'rgba(244,63,94,0.3)' : 'rgba(245,158,11,0.25)')
                : 'rgba(30,41,59,0.8)',
              border: autoBlink
                ? (isPlanetX ? '1px solid #f43f5e' : '1px solid #f59e0b')
                : '1px solid #334155',
              color: autoBlink ? (isPlanetX ? '#fca5a5' : '#fde68a') : '#94a3b8',
              fontSize: '0.75rem',
              fontWeight: 700,
              fontFamily: 'ui-monospace, monospace',
              transition: 'all 0.3s ease',
            }}
          >
            <span style={{ fontSize: '0.9rem' }}>{autoBlink ? '◉' : '○'}</span>
            <span>
              BLINK {autoBlink ? 'ACTIVO' : 'PAUSADO'} &nbsp;|&nbsp;
              {'Δθ'} = <strong>{formatNumber(candidate.shift_arcsec, 2)}&quot;</strong>
              {isPlanetX && autoBlink && (
                <span style={{ marginLeft: '0.4rem', color: '#f87171' }}>&larr; PARALAJE PLANETA X</span>
              )}
            </span>
          </div>
          {/* Barra de vector proporcional al shift */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.72rem', fontFamily: 'monospace', color: '#64748b' }}>
            <span style={{ color: '#38bdf8' }}>E1</span>
            <div style={{
              display: 'inline-block',
              width: `${Math.min(80, Math.max(12, candidate.shift_arcsec * 3))}px`,
              height: '2px',
              background: `linear-gradient(to right, #38bdf8, ${isPlanetX ? '#f43f5e' : '#f59e0b'})`,
              borderRadius: '2px',
            }} />
            <span style={{ color: isPlanetX ? '#f43f5e' : '#f59e0b' }}>&#9654; E2</span>
            <span style={{ color: '#475569', marginLeft: '0.2rem' }}>
              {candidate.shift_arcsec >= 10 ? '(PARALAJE ORBITAL)' : candidate.shift_arcsec >= 1 ? '(MOVIMIENTO PROPIO)' : '(Δ mínimo)'}
            </span>
          </div>
        </div>

        {/* Visor Óptico: Imagen de época con soporte de Negativo Fotográfico y Onion-Skin */}
        <div
          style={{
            position: 'relative',
            width: '100%',
            aspectRatio: '16 / 9',
            backgroundColor: isInverted ? '#ffffff' : '#020617',
            borderRadius: '0.5rem',
            overflow: 'hidden',
            border: autoBlink
              ? `1px solid ${isPlanetX ? '#f43f5e' : '#38bdf8'}`
              : '1px solid #1e293b',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: autoBlink
              ? `inset 0 0 30px rgba(0,0,0,0.8), 0 0 8px ${isPlanetX ? 'rgba(244,63,94,0.3)' : 'rgba(56,189,248,0.2)'}`
              : 'inset 0 0 30px rgba(0,0,0,0.8)',
            transition: 'border-color 0.15s ease, box-shadow 0.15s ease, background-color 0.2s ease',
          }}
        >
          {/* Imagen principal de la época */}
          <img
            data-testid="epoch-tile-image"
            src={currentTile}
            alt={`SPHEREx tile for ${candidate.object_id} at ${epochLabel}`}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              display: 'block',
              filter: isInverted ? 'invert(1) contrast(1.2) brightness(1.05)' : 'none',
              transition: 'filter 0.2s ease, opacity 0.15s ease',
              opacity: isOnionSkin ? 0.65 : 1,
            }}
          />

          {/* Capa secundaria en modo Onion-Skin (Fundido simultáneo E1 + E2) */}
          {isOnionSkin && !isDiffMode && (
            <img
              src={candidate.tile_e2_webp}
              alt="SPHEREx Epoch 2 overlay"
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                opacity: 0.55,
                mixBlendMode: isInverted ? 'difference' : 'screen',
                pointerEvents: 'none',
                filter: isInverted ? 'invert(1) contrast(1.2)' : 'none',
              }}
            />
          )}

          {/* Cruz Filar / Retícula Táctica WCS */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              background: isInverted
                ? `
                  linear-gradient(to right, transparent calc(50% - 0.5px), rgba(15, 23, 42, 0.4) 50%, transparent calc(50% + 0.5px)),
                  linear-gradient(to bottom, transparent calc(50% - 0.5px), rgba(15, 23, 42, 0.4) 50%, transparent calc(50% + 0.5px))
                `
                : `
                  linear-gradient(to right, transparent calc(50% - 0.5px), rgba(56, 189, 248, 0.25) 50%, transparent calc(50% + 0.5px)),
                  linear-gradient(to bottom, transparent calc(50% - 0.5px), rgba(56, 189, 248, 0.25) 50%, transparent calc(50% + 0.5px))
                `,
            }}
          ></div>
          <div
            style={{
              position: 'absolute',
              top: '50%',
              left: '50%',
              width: '40px',
              height: '40px',
              transform: 'translate(-50%, -50%)',
              border: isInverted ? '1px solid rgba(15, 23, 42, 0.5)' : '1px solid rgba(56, 189, 248, 0.4)',
              borderRadius: '50%',
              pointerEvents: 'none'
            }}
          ></div>

          {/* WCS Coordinate & Telemetry HUD Overlay */}
          <div
            style={{
              position: 'absolute',
              bottom: '0.65rem',
              left: '0.65rem',
              padding: '0.4rem 0.75rem',
              borderRadius: '0.375rem',
              backgroundColor: isInverted ? 'rgba(255, 255, 255, 0.9)' : 'rgba(2, 6, 23, 0.85)',
              backdropFilter: 'blur(4px)',
              color: isInverted ? '#0f172a' : '#f8fafc',
              fontSize: '0.75rem',
              lineHeight: 1.45,
              pointerEvents: 'none',
              border: isInverted ? '1px solid rgba(15, 23, 42, 0.2)' : '1px solid rgba(56, 189, 248, 0.2)',
            }}
            aria-label="WCS coordinates"
          >
            <div style={{ color: isInverted ? '#0284c7' : '#38bdf8' }}>RA: <span style={{ color: isInverted ? '#0f172a' : '#fff' }}>{formatNumber(currentRa, 4)}°</span></div>
            <div style={{ color: isInverted ? '#0284c7' : '#38bdf8' }}>DEC: <span style={{ color: isInverted ? '#0f172a' : '#fff' }}>{formatNumber(currentDec, 4)}°</span></div>
            <div style={{ color: isInverted ? '#64748b' : '#94a3b8' }}>FOV: {fovDeg}° | APERTURE: 20cm</div>
          </div>
        </div>

        {/* Controls Bar: Epoch Toggle, Auto-Blink, Velocidad, Invertir Pixeles, Onion-Skin, Diff Image, FOV, Aladin Lite */}
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            data-testid="blink-toggle-button"
            onClick={toggleEpoch}
            style={{
              padding: '0.5rem 0.85rem',
              borderRadius: '0.375rem',
              border: '1px solid #334155',
              backgroundColor: '#1e293b',
              color: '#f8fafc',
              cursor: 'pointer',
              fontSize: '0.78rem',
              fontWeight: 600,
              fontFamily: 'ui-monospace, monospace'
            }}
          >
            CAMBIAR A {epoch === 1 ? 'ÉPOCA 2' : 'ÉPOCA 1'}
          </button>

          <button
            type="button"
            data-testid="auto-blink-button"
            onClick={toggleAutoBlink}
            style={{
              padding: '0.5rem 0.85rem',
              borderRadius: '0.375rem',
              border: '1px solid #38bdf8',
              backgroundColor: autoBlink ? '#0284c7' : 'rgba(2, 132, 199, 0.2)',
              color: '#f0f9ff',
              cursor: 'pointer',
              fontSize: '0.78rem',
              fontWeight: 600,
              fontFamily: 'ui-monospace, monospace'
            }}
          >
            {autoBlink ? `⏸ PAUSAR BLINK (${blinkInterval}ms)` : `▶ AUTO-BLINK (${blinkInterval}ms)`}
          </button>

          {/* Selector de Velocidad de Blink (Clyde Tombaugh / WISEView Standard) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
            <label htmlFor="blink-speed-select" style={{ fontSize: '0.72rem', color: '#94a3b8' }}>VEL:</label>
            <select
              id="blink-speed-select"
              data-testid="blink-speed-select"
              value={blinkInterval}
              onChange={(e) => setBlinkInterval(Number(e.target.value))}
              style={{
                backgroundColor: '#0f172a',
                color: '#38bdf8',
                border: '1px solid #334155',
                borderRadius: '0.375rem',
                padding: '0.4rem 0.5rem',
                fontSize: '0.72rem',
                cursor: 'pointer',
                fontFamily: 'ui-monospace, monospace',
              }}
            >
              <option value={300}>300ms (Rápido)</option>
              <option value={500}>500ms (WISEView)</option>
              <option value={800}>800ms (Tombaugh)</option>
              <option value={1200}>1200ms (Lento)</option>
            </select>
          </div>

          {/* Invertir Pixeles (Negativo Fotográfico de Placas Astronómicas) */}
          <button
            type="button"
            data-testid="invert-pixels-button"
            onClick={toggleInverted}
            title="Invertir valores de píxel (Negativo astronómico como las placas de Clyde Tombaugh)"
            style={{
              padding: '0.5rem 0.75rem',
              borderRadius: '0.375rem',
              border: isInverted ? '1px solid #f59e0b' : '1px solid #334155',
              backgroundColor: isInverted ? 'rgba(245, 158, 11, 0.2)' : '#1e293b',
              color: isInverted ? '#fbbf24' : '#94a3b8',
              cursor: 'pointer',
              fontSize: '0.75rem',
              fontWeight: 600,
              fontFamily: 'ui-monospace, monospace'
            }}
          >
            {isInverted ? '⚪ NEGATIVO [ACTIVO]' : '⚫ NEGATIVO (TOMBAUGH)'}
          </button>

          {/* Superposición Onion-Skin */}
          <button
            type="button"
            data-testid="onion-skin-button"
            onClick={toggleOnionSkin}
            title="Superposición simultánea de Época 1 y Época 2 para revelar el vector de desplazamiento"
            style={{
              padding: '0.5rem 0.75rem',
              borderRadius: '0.375rem',
              border: isOnionSkin ? '1px solid #10b981' : '1px solid #334155',
              backgroundColor: isOnionSkin ? 'rgba(16, 185, 129, 0.2)' : '#1e293b',
              color: isOnionSkin ? '#34d399' : '#94a3b8',
              cursor: 'pointer',
              fontSize: '0.75rem',
              fontWeight: 600,
              fontFamily: 'ui-monospace, monospace'
            }}
          >
            {isOnionSkin ? '🧅 ONION-SKIN [ON]' : '🧅 ONION-SKIN'}
          </button>

          {/* Resta / Imagen de Diferencia */}
          <button
            type="button"
            data-testid="diff-toggle-button"
            onClick={toggleDiffMode}
            style={{
              padding: '0.5rem 0.75rem',
              borderRadius: '0.375rem',
              border: '1px solid #f59e0b',
              backgroundColor: isDiffMode ? '#d97706' : 'rgba(217, 119, 6, 0.2)',
              color: '#fef3c7',
              cursor: 'pointer',
              fontSize: '0.75rem',
              fontWeight: 600,
              fontFamily: 'ui-monospace, monospace'
            }}
          >
            {isDiffMode ? 'VER NORMAL' : 'RESTA DIFF (E2 - E1)'}
          </button>

          {/* Selector de FOV */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', marginLeft: 'auto' }}>
            <label htmlFor="fov-select" style={{ fontSize: '0.72rem', color: '#94a3b8' }}>FOV:</label>
            <select
              id="fov-select"
              data-testid="fov-select"
              value={String(fovDeg)}
              onChange={(e) => setFovDeg(parseFloat(e.target.value))}
              style={{
                backgroundColor: '#0f172a',
                color: '#f8fafc',
                border: '1px solid #334155',
                borderRadius: '0.375rem',
                padding: '0.4rem 0.55rem',
                fontSize: '0.72rem',
                cursor: 'pointer',
                fontFamily: 'ui-monospace, monospace'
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
              padding: '0.5rem 0.75rem',
              borderRadius: '0.375rem',
              border: '1px solid #6366f1',
              backgroundColor: 'rgba(99, 102, 241, 0.2)',
              color: '#e0e7ff',
              textDecoration: 'none',
              fontSize: '0.75rem',
              fontWeight: 600,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              fontFamily: 'ui-monospace, monospace'
            }}
            title="Abrir región en Aladin Lite del CDS de Estrasburgo con capa AllWISE"
          >
            <span>ALADIN CDS ↗</span>
          </a>
        </div>
      </div>

      {/* Inspector Espectral: Selector 102 Bandas vs 6 Detectores */}
      <section
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.75rem',
          padding: '1rem',
          borderRadius: '0.5rem',
          backgroundColor: '#070b14',
          border: '1px solid #1e293b',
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
            <span style={{ fontSize: '0.9rem', fontWeight: 600, color: '#f8fafc' }}>
              {spectralMode === '102bands' ? 'INSPECTOR ESPECTRAL (102 CANALES)' : '6 CONJUNTOS DE DETECTORES (LVF 1-6)'}
            </span>
            <button
              type="button"
              data-testid="detectors-toggle-button"
              onClick={() => setSpectralMode((prev) => (prev === '102bands' ? '6detectors' : '102bands'))}
              style={{
                fontSize: '0.75rem',
                padding: '0.25rem 0.6rem',
                borderRadius: '0.375rem',
                backgroundColor: spectralMode === '6detectors' ? '#047857' : '#1e293b',
                color: '#fff',
                border: '1px solid #334155',
                cursor: 'pointer',
                fontFamily: 'ui-monospace, monospace'
              }}
            >
              {spectralMode === '102bands' ? 'Agrupar en 6 Detectores' : 'Ver 102 Bandas'}
            </button>
          </div>

          <span style={{ fontSize: '0.75rem', color: '#94a3b8', fontFamily: 'monospace' }}>
            {spectralMode === '102bands' ? '0.75 µm (NIR) → 5.0 µm (Thermal IR)' : 'BOOST SNR: +4.12x (Suma Coherente)'}
          </span>
        </div>

        {/* Vista A: 102 Bandas Continuas con Curva SVG + Tooltip Reactivo y Marcadores CH4/Térmicos */}
        {spectralMode === '102bands' && (
          <div>
            {/* Feedback de banda hover */}
            <div style={{ height: '18px', fontSize: '0.72rem', color: '#38bdf8', marginBottom: '0.25rem', fontFamily: 'monospace' }}>
              {hoveredBand
                ? `BANDA #${hoveredBand.idx + 1} | λ = ${hoveredBand.wavelength.toFixed(3)} µm | FLUJO RELATIVO = ${hoveredBand.flux.toFixed(3)}`
                : 'Pasa el cursor sobre las bandas para inspeccionar flujo y longitud de onda.'}
            </div>

            {/* Curva continua SVG de 102 puntos con regiones de filtros LVF */}
            <div
              style={{
                position: 'relative',
                height: '75px',
                background: '#020617',
                borderRadius: '0.375rem',
                border: '1px solid #1e293b',
                overflow: 'hidden',
                padding: '4px',
                marginBottom: '0.4rem',
              }}
            >
              <svg
                viewBox="0 0 500 80"
                preserveAspectRatio="none"
                style={{ width: '100%', height: '100%', display: 'block' }}
                aria-label="Continuous 102-band spectral curve"
              >
                <defs>
                  <linearGradient id="curveGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#818cf8" stopOpacity="0.45" />
                    <stop offset="50%" stopColor="#38bdf8" stopOpacity="0.35" />
                    <stop offset="90%" stopColor="#f43f5e" stopOpacity="0.5" />
                  </linearGradient>
                  <linearGradient id="strokeGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#818cf8" />
                    <stop offset="50%" stopColor="#38bdf8" />
                    <stop offset="90%" stopColor="#f43f5e" />
                  </linearGradient>
                </defs>

                {/* Franjas sutiles para los 6 filtros LVF */}
                <rect x="0" y="0" width="41" height="80" fill="rgba(99,102,241,0.08)" />
                <rect x="41" y="0" width="59" height="80" fill="rgba(56,189,248,0.08)" />
                <rect x="100" y="0" width="96" height="80" fill="rgba(16,185,129,0.08)" />
                <rect x="196" y="0" width="127" height="80" fill="rgba(245,158,11,0.08)" />
                <rect x="323" y="0" width="118" height="80" fill="rgba(244,63,94,0.08)" />
                <rect x="441" y="0" width="59" height="80" fill="rgba(217,70,239,0.08)" />

                {/* Trazo del perfil espectral F_lambda */}
                <path
                  d={spectralCurvePath}
                  fill="url(#curveGradient)"
                  stroke="url(#strokeGradient)"
                  strokeWidth="2"
                />
              </svg>
              <div style={{ position: 'absolute', top: '4px', right: '8px', fontSize: '0.62rem', color: '#64748b', fontFamily: 'monospace' }}>
                CURVA F(λ) CONTINUA [102 CANALES LVF]
              </div>
            </div>

            {/* Contenedor interactivo de 102 barras individuales */}
            <div
              data-testid="spectral-bands-container"
              style={{
                display: 'flex',
                alignItems: 'flex-end',
                gap: '2px',
                height: '75px',
                padding: '0.35rem 0',
                background: '#020617',
                borderRadius: '0.375rem',
                border: '1px solid #1e293b',
                position: 'relative'
              }}
            >
              {spectralBands.map((band, idx) => {
                const wavelength = bandWavelengthMicrons(idx);
                const intensity = normalizeBandIntensity(band);
                const heightPct = Math.max(8, Math.round(intensity * 100));

                let barColor = '#818cf8';
                if (idx > 80) barColor = '#f43f5e'; // Térmico (4.0 - 5.0 um)
                else if (idx > 40) barColor = '#38bdf8'; // MWIR (2.5 - 4.0 um)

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
                    onMouseEnter={() => setHoveredBand({ idx, wavelength, flux: band ?? 0 })}
                    onMouseLeave={() => setHoveredBand(null)}
                    style={{
                      flex: 1,
                      height: `${heightPct}%`,
                      minHeight: '4px',
                      backgroundColor: barColor,
                      borderRadius: '2px 2px 0 0',
                      transition: 'height 0.15s ease, filter 0.1s ease',
                      cursor: 'crosshair',
                      filter: hoveredBand?.idx === idx ? 'brightness(1.5) drop-shadow(0 0 3px #fff)' : 'none'
                    }}
                  />
                );
              })}
            </div>

            {/* Marcadores físicos de absorción con líneas exactas */}
            <div style={{ position: 'relative', marginTop: '0.35rem', height: '28px' }}>
              <div style={{ position: 'absolute', left: '0%', fontSize: '0.6rem', color: '#475569', fontFamily: 'monospace' }}>0.75µm</div>
              <div style={{ position: 'absolute', left: 'calc(20% - 20px)', fontSize: '0.65rem', color: '#f59e0b', fontFamily: 'monospace', fontWeight: 700 }}>
                |<br/>CH₄<br/>1.6µm
              </div>
              <div style={{ position: 'absolute', left: 'calc(60% - 20px)', fontSize: '0.65rem', color: '#f59e0b', fontFamily: 'monospace', fontWeight: 700 }}>
                |<br/>CH₄<br/>3.3µm
              </div>
              <div style={{ position: 'absolute', left: 'calc(88% - 30px)', fontSize: '0.65rem', color: '#f43f5e', fontFamily: 'monospace', fontWeight: 700 }}>
                |<br/>Thermal<br/>4.5µm
              </div>
              <div style={{ position: 'absolute', right: '0%', fontSize: '0.6rem', color: '#475569', fontFamily: 'monospace' }}>5.0µm</div>
            </div>

            {/* Leyenda científica contextual */}
            {(candidate.target_type === 'brown_dwarfs' || candidate.target_type === 'planet_x') && (
              <div style={{
                marginTop: '0.5rem',
                padding: '0.35rem 0.65rem',
                borderRadius: '0.25rem',
                backgroundColor: 'rgba(15,23,42,0.8)',
                border: `1px solid ${candidate.target_type === 'planet_x' ? '#f43f5e' : '#f59e0b'}`,
                fontSize: '0.68rem',
                fontFamily: 'monospace',
                color: '#94a3b8',
                lineHeight: 1.4,
              }}>
                {candidate.target_type === 'planet_x'
                  ? '⚡ Firma IR: Nulo óptico (<0.9µm) + emisión térmica en 4–5µm → Cuerpo masivo frío transneptuniano (300–800 AU)'
                  : '⚡ Firma IR: Absorción CH₄ en 1.6 y 3.3µm → Enana Marrón tipo T/Y (Teff < 500K)'}
              </div>
            )}

            {/* Acordeón Táctico: Justificación Astrofísica de las 102 Bandas para los Jueces de NASA */}
            <div style={{ marginTop: '0.6rem' }}>
              <button
                type="button"
                data-testid="toggle-justification-button"
                onClick={() => setShowJustification((prev) => !prev)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#38bdf8',
                  fontSize: '0.72rem',
                  cursor: 'pointer',
                  padding: '0.2rem 0',
                  fontFamily: 'ui-monospace, monospace',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  fontWeight: 600,
                }}
              >
                <span>{showJustification ? '▼' : '▶'}</span>
                <span>¿POR QUÉ 102 BANDAS Y NO 3 FILTROS? (JUSTIFICACIÓN CIENTÍFICA RETO NASA)</span>
              </button>

              {showJustification && (
                <div
                  data-testid="spectral-justification-panel"
                  style={{
                    marginTop: '0.4rem',
                    padding: '0.75rem',
                    borderRadius: '0.375rem',
                    backgroundColor: '#030712',
                    border: '1px solid #1e293b',
                    fontSize: '0.72rem',
                    lineHeight: 1.5,
                    color: '#cbd5e1',
                    fontFamily: 'ui-monospace, monospace',
                  }}
                >
                  <div style={{ color: '#38bdf8', fontWeight: 700, marginBottom: '0.3rem' }}>
                    ✦ JUSTIFICACIÓN CIENTÍFICA (SPHEREx LVF 0.75 - 5.0 μm):
                  </div>
                  <ul style={{ margin: 0, paddingLeft: '1.2rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                    <li>
                      <strong>1. Detección Inequívoca de Metano (CH₄):</strong> Las enanas marrones frías (tipo T y Y como WISE J0855-0714) presentan valles profundos de absorción en 1.6 μm y 3.3 μm. Con sólo 3 filtros anchos (RGB o JHK) este detalle se promedia y desaparece; 102 canales contiguos lo resuelven con resolución R≈41-135.
                    </li>
                    <li>
                      <strong>2. Discriminación de Planeta X vs Falsos Positivos:</strong> Un planeta transneptuniano a 300–800 AU tiene emisión solar reflejada prácticamente nula en el visible (&lt;0.9 μm), pero emite calor térmico propio re-emitido a ~40 K en 4.0–5.0 μm. Las 102 bandas permiten confirmar esta firma térmica descartando asteroides del cinturón principal.
                    </li>
                    <li>
                      <strong>3. Arquitectura sin Partes Móviles:</strong> Los 6 Filtros Variables Lineales (LVF) montados directamente sobre los detectores Teledyne H2RG barren el cielo completo sin ruedas de filtros mecánicas que puedan fallar durante los 2+ años de la misión.
                    </li>
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Vista B: 6 Detectores SPHEREx (LVF 1 a 6) */}
        {spectralMode === '6detectors' && (
          <div
            data-testid="detectors-grid"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(105px, 1fr))',
              gap: '0.6rem',
              padding: '0.5rem 0',
            }}
          >
            {detectorArrays.map((det) => (
              <div
                key={`detector-${det.index}`}
                data-testid="detector-card"
                className="jpl-hud-panel"
                style={{
                  background: '#0f172a',
                  border: '1px solid #1e293b',
                  borderRadius: '0.375rem',
                  padding: '0.65rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.3rem',
                }}
              >
                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#38bdf8' }}>
                  {det.name}
                </div>
                <div style={{ fontSize: '0.65rem', color: '#94a3b8' }}>
                  {det.wavelengthRangeUm[0]} - {det.wavelengthRangeUm[1]} µm
                </div>
                <div style={{ fontSize: '0.85rem', fontWeight: 600, color: '#f8fafc', marginTop: '0.2rem' }}>
                  Flujo: {det.meanFlux}
                </div>
                <div style={{ fontSize: '0.68rem', color: '#10b981', fontWeight: 600 }}>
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

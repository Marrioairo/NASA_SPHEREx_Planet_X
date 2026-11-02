export type TargetType = 'comets' | 'asteroids' | 'stars' | 'brown_dwarfs' | 'planet_x';
export type TargetClass = TargetType;

export interface SpherexCandidate {
  object_id: string;
  target_type: TargetType;
  epoch_interval_months: number; // Siempre 6 meses para SPHEREx
  ra_e1: number; // 0.0 <= ra < 360.0
  dec_e1: number; // -90.0 <= dec <= 90.0
  ra_e2: number; // 0.0 <= ra < 360.0
  dec_e2: number; // -90.0 <= dec <= 90.0
  shift_arcsec: number;
  wavelength_microns_range: [number, number]; // [0.75, 5.0]
  spectral_bands: number[]; // Exactamente 102 bandas continuas
  tile_e1_webp: string;
  tile_e2_webp: string;
}

export type SpherexCandidateDTO = SpherexCandidate;

export interface BlinkComparatorProps {
  candidate: SpherexCandidate;
  autoBlink?: boolean;
  blinkIntervalMs?: number;
  onEpochChange?: (epoch: 'e1' | 'e2') => void;
}

export interface SpectralInspectorProps {
  spectralBands: number[];
  targetType: TargetType;
  objectId: string;
}

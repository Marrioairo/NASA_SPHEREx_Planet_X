import { SpherexCandidateDTO } from "../types/spherex";

export interface AstroCoordinates {
  ra: number;
  dec: number;
}

export interface NasaTargetPreset {
  id: string;
  name: string;
  category: string;
  ra: number;
  dec: number;
  sexagesimal: string;
  description: string;
}

export const NASA_OFFICIAL_PRESETS: NasaTargetPreset[] = [
  {
    id: "SPHEREX_BARNARD",
    name: "Estrella de Barnard",
    category: "Estrella (Alto Movimiento Propio)",
    ra: 269.4521,
    dec: 4.6933,
    sexagesimal: "17h 57m 48.5s, +04d 41m 36s",
    description: "Mayor movimiento propio del cielo (~10.3 arcsec/año). Salto evidente en 6 meses."
  },
  {
    id: "SPHEREX_EPS_INDI_B",
    name: "Epsilon Indi B",
    category: "Par Binario Enanas Marrones (T1+T6)",
    ra: 331.0438,
    dec: -56.7828,
    sexagesimal: "22h 04m 10.5s, -56d 46m 58s",
    description: "Sistema binario frío con fuertes bandas de absorción molecular de metano."
  },
  {
    id: "SPHEREX_WISE_0855",
    name: "WISE 0855-0714",
    category: "Enana Marrón Ultrafría (Tipo Y)",
    ra: 133.7951,
    dec: -7.2452,
    sexagesimal: "08h 55m 10.831s, -07d 14m 42.53s",
    description: "El 4º sistema más cercano al Sol, con temperatura bajo cero y rápido desplazamiento."
  },
  {
    id: "SPHEREX_RW_AUR",
    name: "RW Aurigae",
    category: "Estrella Variable T Tauri",
    ra: 76.9563,
    dec: 30.4014,
    sexagesimal: "05h 07m 49.5s, +30d 24m 05s",
    description: "Variabilidad fotométrica por discos circunestelares y eyección de material."
  },
  {
    id: "SPHEREX_R_DRA",
    name: "R Draconis",
    category: "Variable Mira Pulsante",
    ra: 248.1675,
    dec: 66.7550,
    sexagesimal: "16h 32m 40.2s, +66d 45m 18s",
    description: "Estrella gigante roja pulsante con dramática oscilación de magnitud infrarroja."
  },
  {
    id: "SPHEREX_PX_001",
    name: "Candidato Planeta X",
    category: "Cuerpo Transneptuniano (500 AU)",
    ra: 210.1250,
    dec: -15.4000,
    sexagesimal: "14h 00m 30.0s, -15d 24m 00s",
    description: "Salto de paralaje orbital de ~14.2 arcsec y emisión térmica residual pura (>4.0 µm)."
  }
];

/**
 * Parsea una componente de ascensión recta (en horas o grados).
 * Si contiene 'h', ':' o formato sexagesimal, convierte horas -> grados (* 15).
 */
export function parseRA(raStr: string): number | null {
  const clean = raStr.trim();
  if (!clean) return null;

  // Formato sexagesimal con h/m/s: ej. 08h55m10.831s
  const hmsMatch = clean.match(/^(\d+(?:\.\d+)?)h(?:[\s:]*(\d+(?:\.\d+)?)m)?(?:[\s:]*(\d+(?:\.\d+)?)s?)?$/i);
  if (hmsMatch) {
    const h = parseFloat(hmsMatch[1]);
    const m = hmsMatch[2] ? parseFloat(hmsMatch[2]) : 0;
    const s = hmsMatch[3] ? parseFloat(hmsMatch[3]) : 0;
    const deg = (h + m / 60 + s / 3600) * 15;
    return (deg >= 0 && deg < 360) ? deg : null;
  }

  // Formato sexagesimal con dos puntos: ej. 17:57:48.5
  const colonMatch = clean.match(/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)(?::(\d+(?:\.\d+)?))?$/);
  if (colonMatch) {
    const h = parseFloat(colonMatch[1]);
    const m = parseFloat(colonMatch[2]);
    const s = colonMatch[3] ? parseFloat(colonMatch[3]) : 0;
    const deg = (h + m / 60 + s / 3600) * 15;
    return (deg >= 0 && deg < 360) ? deg : null;
  }

  // Formato decimal directo
  const decVal = parseFloat(clean);
  if (!isNaN(decVal) && decVal >= 0 && decVal < 360) {
    return decVal;
  }

  return null;
}

/**
 * Parsea una componente de declinación (en grados sexagesimales o decimales).
 */
export function parseDec(decStr: string): number | null {
  const clean = decStr.trim();
  if (!clean) return null;

  const sign = clean.startsWith("-") ? -1 : 1;
  const unsigned = clean.replace(/^[+-]/, "");

  // Formato sexagesimal con d/m/s: ej. -07d14m42.53s o 30d24m05s
  const dmsMatch = unsigned.match(/^(\d+(?:\.\d+)?)d(?:[\s:]*(\d+(?:\.\d+)?)m)?(?:[\s:]*(\d+(?:\.\d+)?)s?)?$/i);
  if (dmsMatch) {
    const d = parseFloat(dmsMatch[1]);
    const m = dmsMatch[2] ? parseFloat(dmsMatch[2]) : 0;
    const s = dmsMatch[3] ? parseFloat(dmsMatch[3]) : 0;
    const deg = sign * (d + m / 60 + s / 3600);
    return (deg >= -90 && deg <= 90) ? deg : null;
  }

  // Formato sexagesimal con dos puntos: ej. +04:41:36
  const colonMatch = unsigned.match(/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)(?::(\d+(?:\.\d+)?))?$/);
  if (colonMatch) {
    const d = parseFloat(colonMatch[1]);
    const m = parseFloat(colonMatch[2]);
    const s = colonMatch[3] ? parseFloat(colonMatch[3]) : 0;
    const deg = sign * (d + m / 60 + s / 3600);
    return (deg >= -90 && deg <= 90) ? deg : null;
  }

  // Formato decimal directo
  const decVal = parseFloat(clean);
  if (!isNaN(decVal) && decVal >= -90 && decVal <= 90) {
    return decVal;
  }

  return null;
}

/**
 * Parsea un string que contiene ambas coordenadas separadas por coma o espacio.
 */
export function parseAstroCoordinates(input: string): AstroCoordinates | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  let parts: string[] = [];
  if (trimmed.includes(",")) {
    parts = trimmed.split(",").map((s) => s.trim());
  } else {
    // Si no hay coma, busca el split por espacio inteligente
    const splitSpace = trimmed.split(/\s+/);
    if (splitSpace.length === 2) {
      parts = splitSpace;
    }
  }

  if (parts.length !== 2) return null;

  const ra = parseRA(parts[0]);
  const dec = parseDec(parts[1]);

  if (ra === null || dec === null) return null;

  return { ra: Number(ra.toFixed(4)), dec: Number(dec.toFixed(4)) };
}

/**
 * Encuentra el candidato más cercano en la esfera celeste (distancia esférica de Haversine).
 */
export function findNearestCandidate(
  targetRa: number,
  targetDec: number,
  candidates: SpherexCandidateDTO[]
): { candidate: SpherexCandidateDTO; distanceArcmin: number } | null {
  if (!candidates.length) return null;

  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const ra1 = toRad(targetRa);
  const dec1 = toRad(targetDec);

  let nearest: SpherexCandidateDTO = candidates[0];
  let minSepRad = Infinity;

  for (const c of candidates) {
    const ra2 = toRad(c.ra_e1);
    const dec2 = toRad(c.dec_e1);

    const dRa = ra2 - ra1;
    const dDec = dec2 - dec1;

    // Fórmula del semiverseno (Haversine)
    const a =
      Math.sin(dDec / 2) ** 2 +
      Math.cos(dec1) * Math.cos(dec2) * Math.sin(dRa / 2) ** 2;
    const cSep = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    if (cSep < minSepRad) {
      minSepRad = cSep;
      nearest = c;
    }
  }

  // Convertir radianes a minutos de arco
  const distanceArcmin = (minSepRad * 180 * 60) / Math.PI;

  return { candidate: nearest, distanceArcmin: Number(distanceArcmin.toFixed(2)) };
}


export interface SpherexDetectorArray {
  index: number;
  name: string;
  wavelengthRangeUm: [number, number];
  bandCount: number;
  meanFlux: number;
  integratedFlux: number;
  snrBoostFactor: number;
  description: string;
}

export const SPHEREX_DETECTOR_CONFIGS = [
  { index: 1, name: "Detector 1 (LVF 1)", range: [0.75, 1.11] as [number, number], desc: "Óptico / NIR temprano" },
  { index: 2, name: "Detector 2 (LVF 2)", range: [1.11, 1.64] as [number, number], desc: "Absorción CH4 (1.6 µm)" },
  { index: 3, name: "Detector 3 (LVF 3)", range: [1.64, 2.42] as [number, number], desc: "Transición Infrarroja" },
  { index: 4, name: "Detector 4 (LVF 4)", range: [2.42, 3.82] as [number, number], desc: "Absorción CH4 (3.3 µm)" },
  { index: 5, name: "Detector 5 (LVF 5)", range: [3.82, 4.42] as [number, number], desc: "Emisión Térmica Media" },
  { index: 6, name: "Detector 6 (LVF 6)", range: [4.42, 5.00] as [number, number], desc: "Infrarrojo Térmico Profundo (P-X Peak)" },
];

/**
 * Agrupa las 102 bandas fotométricas en los 6 conjuntos de detectores de SPHEREx.
 * Cada detector agrupa 17 canales espectrales adyacentes.
 * Al sumar las bandas, la relación señal/ruido (SNR) mejora en un factor de aprox sqrt(17) ~= 4.12x.
 */
export function aggregateDetectors(spectralBands: number[]): SpherexDetectorArray[] {
  const bands = spectralBands.length === 102 ? spectralBands : Array(102).fill(1.0);
  const BANDS_PER_DETECTOR = 17;
  const SNR_BOOST = Number(Math.sqrt(BANDS_PER_DETECTOR).toFixed(2)); // ~4.12x

  return SPHEREX_DETECTOR_CONFIGS.map((cfg, i) => {
    const slice = bands.slice(i * BANDS_PER_DETECTOR, (i + 1) * BANDS_PER_DETECTOR);
    const sum = slice.reduce((acc, val) => acc + val, 0);
    const mean = slice.length > 0 ? sum / slice.length : 0;

    return {
      index: cfg.index,
      name: cfg.name,
      wavelengthRangeUm: cfg.range,
      bandCount: slice.length,
      meanFlux: Number(mean.toFixed(3)),
      integratedFlux: Number(sum.toFixed(3)),
      snrBoostFactor: SNR_BOOST,
      description: cfg.desc,
    };
  });
}

/**
 * Genera el recorte vectorial SVG de la Imagen de Diferencia (E2 - E1).
 * En astronomía de diferencia, las estrellas de fondo fijas se anulan a un fondo gris/negro suprimido,
 * y el objeto con desplazamiento o variabilidad aparece como un dipolo (halo negativo en E1, punto positivo en E2).
 */
export function generateDifferenceTileSvg(
  _objectId: string,
  shiftArcsec: number,
  _targetType: string,
  fovDeg: number = 0.1
): string {
  // Posiciones estándar del dipolo en el recuadro de 200x200
  const x1 = 85;
  const y1 = 110;
  // Desplazamiento proporcional al shift astronómico y FOV
  const scaleFactor = Math.min(60, Math.max(10, (shiftArcsec / (fovDeg * 3600)) * 200));
  const x2 = x1 + Math.round(scaleFactor * 0.7);
  const y2 = y1 - Math.round(scaleFactor * 0.4);

  const svg = (
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 200'>` +
    // Fondo neutro suprimido (estrellas fijas anuladas)
    `<rect width='200' height='200' fill='%23050b14'/>` +
    // Retícula de alineación residual
    `<circle cx='40' cy='50' r='1.5' fill='%231e293b'/>` +
    `<circle cx='160' cy='40' r='1.2' fill='%231e293b'/>` +
    `<circle cx='70' cy='150' r='1.8' fill='%231e293b'/>` +
    `<circle cx='150' cy='160' r='1.4' fill='%231e293b'/>` +
    // Dipolo astrométrico: Halo negativo en Época 1 (-E1)
    `<circle cx='${x1}' cy='${y1}' r='6' fill='none' stroke='%2338bdf8' stroke-width='1.5' stroke-dasharray='2,2'/>` +
    `<text x='${x1 - 18}' y='${y1 + 14}' fill='%2338bdf8' font-family='monospace' font-size='8'>-E1</text>` +
    // Vector de desplazamiento (Flecha)
    `<line x1='${x1}' y1='${y1}' x2='${x2}' y2='${y2}' stroke='%23fbbf24' stroke-width='1.2' stroke-dasharray='2,2'/>` +
    // Dipolo astrométrico: Punto positivo en Época 2 (+E2)
    `<circle cx='${x2}' cy='${y2}' r='6' fill='%23f43f5e' stroke='%23ffffff' stroke-width='1.5'/>` +
    `<text x='${x2 + 8}' y='${y2 + 4}' fill='%23f43f5e' font-family='monospace' font-size='8'>+E2</text>` +
    // Encabezado de Imagen de Diferencia
    `<rect x='4' y='4' width='192' height='18' rx='3' fill='rgba(15,23,42,0.85)'/>` +
    `<text x='8' y='16' fill='%23fbbf24' font-family='monospace' font-size='9' font-weight='bold'>DIFF (E2-E1) | \u0394\u03b8=${shiftArcsec}\"</text>` +
    `</svg>`
  );

  return `data:image/svg+xml;utf8,${svg}`;
}

/**
 * Construye la URL externa para abrir la misma región y coordenadas en Aladin Lite (CDS de Estrasburgo).
 */
export function buildAladinLiteUrl(ra: number, dec: number, fovDeg: number = 0.1): string {
  const encRa = encodeURIComponent(ra.toFixed(4));
  const encDec = encodeURIComponent(dec.toFixed(4));
  return `https://aladin.cds.unistra.fr/AladinLite/?target=${encRa}%20${encDec}&fov=${fovDeg}&survey=P%2FallWISE%2Fcolor`;
}

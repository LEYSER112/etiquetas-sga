/**
 * Tamaños de etiqueta según la Resolución 773 de 2021 (SGA - Colombia).
 *
 * Fuente: hoja "Normativa_Dimensiones" del generador en Google Sheets.
 *
 * - `pictogramaNormaMm`: lado mínimo del pictograma que indica la tabla.
 * - `pictogramaMm`: tamaño que usa el generador. Se toma el mayor entre la
 *   tabla y la regla "cada pictograma cubre al menos 1/15 de la superficie
 *   de la etiqueta". Para A8 esa regla da 16 mm (la tabla dice 10 mm).
 */
export const TAMANOS_ETIQUETA = Object.freeze([
  {
    id: 'A8',
    nombre: 'Hasta 3 L',
    capacidadMaxL: 3,
    anchoMm: 52,
    altoMm: 74,
    pictogramaNormaMm: 10,
    pictogramaMm: 16,
    aplicacion: 'Frascos, botellas, reactivos y recipientes menores',
  },
  {
    id: 'A7',
    nombre: 'Más de 3 L hasta 50 L',
    capacidadMaxL: 50,
    anchoMm: 74,
    altoMm: 105,
    pictogramaNormaMm: 23,
    pictogramaMm: 23,
    aplicacion: 'Galones, garrafas, bidones y cuñetes',
  },
  {
    id: 'A6',
    nombre: 'Más de 50 L hasta 500 L',
    capacidadMaxL: 500,
    anchoMm: 105,
    altoMm: 148,
    pictogramaNormaMm: 32,
    pictogramaMm: 32,
    aplicacion: 'Tambores y canecas industriales (55 gal / 208 L)',
  },
  {
    id: 'A5',
    nombre: 'Más de 500 L',
    capacidadMaxL: Infinity,
    anchoMm: 148,
    altoMm: 210,
    pictogramaNormaMm: 46,
    pictogramaMm: 46,
    aplicacion: 'Contenedores IBC (1000 L) y tanques',
  },
]);

/** Fracción mínima de la superficie de la etiqueta que debe cubrir cada pictograma. */
export const FRACCION_MIN_PICTOGRAMA = 1 / 15;

/**
 * Devuelve el tamaño mínimo exigido para una capacidad de envase.
 * @param {number} litros
 */
export function tamanoPorCapacidad(litros) {
  if (!Number.isFinite(litros) || litros <= 0) return null;
  return TAMANOS_ETIQUETA.find((t) => litros <= t.capacidadMaxL) ?? null;
}

/** @param {string} id */
export function obtenerTamano(id) {
  return TAMANOS_ETIQUETA.find((t) => t.id === id) ?? null;
}

/** Índice del tamaño (sirve para comparar cuál es mayor). */
export function indiceTamano(id) {
  return TAMANOS_ETIQUETA.findIndex((t) => t.id === id);
}

/** Límites para el tamaño personalizado (mm). */
export const LIMITES_PERSONALIZADO = Object.freeze({ minMm: 30, maxMm: 400 });

/**
 * Lado del pictograma para una etiqueta de cualquier medida.
 * Se toma el mayor entre:
 *  - la regla de la norma "cada pictograma cubre al menos 1/15 de la superficie"
 *    (para los tamaños de la tabla da 16, 23, 32 y 46 mm, igual que la tabla), y
 *  - el mínimo de la tabla para la capacidad del envase, si se conoce,
 * redondeado al medio milímetro y nunca menor de 10 mm.
 * @param {number} largoMm
 * @param {number} anchoMm
 * @param {number|null} [capacidadL]
 */
export function pictogramaParaMedidas(largoMm, anchoMm, capacidadL = null) {
  const porArea = Math.sqrt(largoMm * anchoMm * FRACCION_MIN_PICTOGRAMA);
  const porCapacidad = tamanoPorCapacidad(capacidadL)?.pictogramaNormaMm ?? 0;
  // Al medio milímetro hacia arriba (con 0,05 mm de tolerancia para no subir por decimales sueltos).
  return Math.ceil((Math.max(10, porArea, porCapacidad) - 0.05) * 2) / 2;
}

/**
 * Medidas personalizadas válidas o null.
 * @returns {{largoMm:number, anchoMm:number}|null}  largo ≥ ancho.
 */
export function medidasPersonalizadas(largo, ancho) {
  const a = Number(largo);
  const b = Number(ancho);
  const { minMm, maxMm } = LIMITES_PERSONALIZADO;
  if (![a, b].every((v) => Number.isFinite(v) && v >= minMm && v <= maxMm)) return null;
  return { largoMm: Math.max(a, b), anchoMm: Math.min(a, b) };
}

/**
 * ¿Unas medidas cumplen el mínimo de la norma para la capacidad?
 * Se compara lado corto con lado corto y largo con largo.
 * @returns {object|null} El tamaño mínimo que no se cumple, o null si cumple.
 */
export function incumpleMinimo(largoMm, anchoMm, capacidadL) {
  const minimo = tamanoPorCapacidad(capacidadL);
  if (!minimo) return null;
  const corto = Math.min(minimo.anchoMm, minimo.altoMm);
  const largo = Math.max(minimo.anchoMm, minimo.altoMm);
  return Math.max(largoMm, anchoMm) + 1e-6 >= largo && Math.min(largoMm, anchoMm) + 1e-6 >= corto
    ? null
    : minimo;
}

/**
 * Dimensiones finales según la orientación.
 * @param {{anchoMm:number, altoMm:number}} tamano
 * @param {'vertical'|'horizontal'} orientacion
 */
export function dimensionesOrientadas(tamano, orientacion) {
  const corto = Math.min(tamano.anchoMm, tamano.altoMm);
  const largo = Math.max(tamano.anchoMm, tamano.altoMm);
  return orientacion === 'horizontal' ? { anchoMm: largo, altoMm: corto } : { anchoMm: corto, altoMm: largo };
}

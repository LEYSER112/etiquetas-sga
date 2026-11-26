/**
 * Recuerda en este navegador el tamaño personalizado marcado como
 * "Usar este tamaño en todas las etiquetas", para que se aplique a cada
 * etiqueta nueva y sobreviva a recargar la página.
 */
const CLAVE = 'etiquetas-sga:tamano-fijo:v1';

/** @returns {{largoMm:number, anchoMm:number, orientacion:string}|null} */
export function cargarTamanoFijo() {
  try {
    const t = JSON.parse(localStorage.getItem(CLAVE) ?? 'null');
    if (t && Number.isFinite(t.largoMm) && Number.isFinite(t.anchoMm)) {
      return { largoMm: t.largoMm, anchoMm: t.anchoMm, orientacion: t.orientacion || 'auto' };
    }
  } catch {
    // Sin almacenamiento disponible: se trabaja sin recordar.
  }
  return null;
}

export function guardarTamanoFijo({ largoMm, anchoMm, orientacion }) {
  try {
    localStorage.setItem(CLAVE, JSON.stringify({ largoMm, anchoMm, orientacion }));
  } catch {
    // Sin almacenamiento: se aplica solo mientras la página esté abierta.
  }
}

export function borrarTamanoFijo() {
  try {
    localStorage.removeItem(CLAVE);
  } catch {
    // nada que hacer
  }
}

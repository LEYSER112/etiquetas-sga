/**
 * Punto de entrada: conecta la interfaz con el análisis de la FDS y el PDF.
 */
import { analizarFds } from './core/analizador-fds.js';
import { pictogramasDesdeH } from './core/reglas-sga.js';
import { validarEtiqueta } from './core/validaciones.js';
import { nombreArchivo } from './core/texto.js';
import { TAMANOS_ETIQUETA } from './config/tamanos-etiqueta.js';
import { formatosCandidatos } from './core/ajuste-tamano.js';
import { IMPRESION } from './config/empresa.js';
import { validarEan13 } from './core/ean13.js';
import { validarQr } from './core/qr.js';
import { pictogramaPorCodigo } from './data/pictogramas.js';
import { generarPdf, generarHojasPdf } from './services/generador-pdf.js';
import { svgAPng } from './services/rasterizador-svg.js';
import { leerFormulario, escribirAnalisis } from './ui/formulario.js';
import { crearSelectorPictogramas } from './ui/selector-pictogramas.js';
import { mostrarAvisos } from './ui/avisos.js';
import { configurarZonaCarga } from './ui/zona-carga.js';
import { crearVistaPrevia } from './ui/vista-previa.js';
import { crearPanelGrupo } from './ui/panel-grupo.js';
import { cargarTamanoFijo, guardarTamanoFijo, borrarTamanoFijo } from './services/tamano-fijo.js';
import { LIMITES_PERSONALIZADO, medidasPersonalizadas } from './config/tamanos-etiqueta.js';

const $ = (id) => document.getElementById(id);

const form = /** @type {HTMLFormElement} */ ($('formulario'));
const estado = $('estado-carga');
const botonSugeridos = $('usar-sugeridos');
const listaAvisos = $('avisos');

const vista = crearVistaPrevia({
  marco: $('marco'),
  iframe: $('vista-pdf'),
  vacia: $('vista-vacia'),
  cota: $('cota'),
});
const selector = crearSelectorPictogramas($('pictogramas'), programarActualizacion);

let avisosAnalisis = [];
/** Última etiqueta generada: PDF, datos, formato elegido y avisos. */
let ultimoPdf = null;
/** true mientras la vista previa muestra las hojas del grupo. */
let mostrandoHojas = false;

const grupo = crearPanelGrupo(
  {
    lista: $('grupo-lista'),
    vacio: $('grupo-vacio'),
    resumen: $('grupo-resumen'),
    hoja: $('hoja'),
    separacion: $('separacion'),
    contador: $('grupo-contador'),
  },
  () => {
    grupo.mostrarResumen('');
    if (mostrandoHojas) verHojas();
  },
);
const obtenerPictograma = (codigo, ladoMm) =>
  svgAPng(pictogramaPorCodigo(codigo).archivo, ladoMm, IMPRESION.dpiPictogramas);
let temporizador = null;
let generacion = 0;

// --- Inicio --------------------------------------------------------------

llenarSelectorTamanos();
reiniciar();
configurarZonaCarga($('zona-carga'), $('archivo-fds'), cargarFds);
form.addEventListener('input', programarActualizacion);
form.addEventListener('change', (evento) => {
  if (evento.target.name === 'tamano' && evento.target.value === 'personalizado') {
    completarMedidasPersonalizadas();
  }
  // El campo del código cambia al instante; la vista previa se actualiza después.
  if (evento.target.name === 'codigoTipo') {
    mostrarCampoCodigo(evento.target.value === 'qr');
    (evento.target.value === 'qr' ? $('qr-texto') : $('ean13')).focus();
  }
  programarActualizacion();
});
botonSugeridos.addEventListener('click', () => {
  selector.establecer(pictogramasSugeridos());
  programarActualizacion();
});
$('guardar').addEventListener('click', guardarEnGrupo);
$('descargar').addEventListener('click', descargar);
$('limpiar').addEventListener('click', reiniciar);
$('grupo-ver').addEventListener('click', verHojas);
$('grupo-descargar').addEventListener('click', async () => {
  const pdf = await verHojas();
  if (pdf)
    descargarBytes(pdf.bytes, `etiquetas-sga-${pdf.papel.nombre.toLowerCase().replace(/\s+/g, '-')}.pdf`);
});
$('grupo-imprimir').addEventListener('click', async () => {
  if (await verHojas()) setTimeout(() => vista.imprimir(), 400);
});
// Vaciar pide un segundo clic para confirmar (evita perder el grupo por error).
let confirmarVaciado = null;
$('grupo-vaciar').addEventListener('click', (evento) => {
  const boton = evento.currentTarget;
  if (!grupo.obtener().items.length) return;
  if (!confirmarVaciado) {
    boton.textContent = 'Clic de nuevo para vaciar';
    confirmarVaciado = setTimeout(() => {
      boton.textContent = 'Vaciar grupo';
      confirmarVaciado = null;
    }, 4000);
    return;
  }
  clearTimeout(confirmarVaciado);
  confirmarVaciado = null;
  boton.textContent = 'Vaciar grupo';
  grupo.vaciar();
  if (mostrandoHojas) {
    mostrandoHojas = false;
    actualizar();
  }
});

function llenarSelectorTamanos() {
  const opciones = [new Option('Automático (se ajusta al texto)', 'auto')];
  for (const t of TAMANOS_ETIQUETA) {
    opciones.push(new Option(`${t.anchoMm} x ${t.altoMm} mm · ${t.nombre}`, t.id));
  }
  opciones.push(new Option('Personalizado', 'personalizado'));
  $('tamano').replaceChildren(...opciones);
}

// --- Tamaño personalizado -------------------------------------------------

/** Pone en el formulario el tamaño fijo guardado (si hay). */
function aplicarTamanoFijo() {
  const fijo = cargarTamanoFijo();
  if (!fijo) return;
  form.elements.namedItem('tamano').value = 'personalizado';
  form.elements.namedItem('largoMm').value = String(fijo.largoMm);
  form.elements.namedItem('anchoMm').value = String(fijo.anchoMm);
  form.elements.namedItem('orientacion').value = fijo.orientacion;
  form.elements.namedItem('tamanoFijo').checked = true;
}

/**
 * Al pasar a "Personalizado" con los campos vacíos, se llenan con la medida que
 * se estaba viendo (o 100 x 70 mm), para que la vista previa no desaparezca.
 */
function completarMedidasPersonalizadas() {
  const largo = form.elements.namedItem('largoMm');
  const ancho = form.elements.namedItem('anchoMm');
  if (largo.value.trim() && ancho.value.trim()) return;
  const f = ultimoPdf?.formato;
  const medidas = f ? [Math.max(f.anchoMm, f.altoMm), Math.min(f.anchoMm, f.altoMm)] : [100, 70];
  if (!largo.value.trim()) largo.value = String(medidas[0]);
  if (!ancho.value.trim()) ancho.value = String(medidas[1]);
}

/** Marca en rojo el largo o el ancho que falta o se sale del rango. */
function marcarMedidasInvalidas(datos) {
  const { minMm, maxMm } = LIMITES_PERSONALIZADO;
  const valida = (v) => Number.isFinite(v) && v >= minMm && v <= maxMm;
  const personalizado = datos.tamano === 'personalizado';
  form.elements
    .namedItem('largoMm')
    .setAttribute('aria-invalid', String(personalizado && !valida(datos.largoMm)));
  form.elements
    .namedItem('anchoMm')
    .setAttribute('aria-invalid', String(personalizado && !valida(datos.anchoMm)));
}

/** Muestra los campos de largo y ancho y guarda o borra el tamaño fijo. */
function sincronizarTamanoPersonalizado(datos) {
  const personalizado = datos.tamano === 'personalizado';
  $('campo-personalizado').hidden = !personalizado;
  marcarMedidasInvalidas(datos);
  if (personalizado && datos.tamanoFijo) {
    const medidas = medidasPersonalizadas(datos.largoMm, datos.anchoMm);
    if (medidas)
      guardarTamanoFijo({ largoMm: datos.largoMm, anchoMm: datos.anchoMm, orientacion: datos.orientacion });
  } else {
    borrarTamanoFijo();
  }
}

function reiniciar() {
  const tipoCodigo = form.elements.namedItem('codigoTipo').value;
  form.reset();
  form.elements.namedItem('codigoTipo').value = tipoCodigo;
  aplicarTamanoFijo();
  selector.establecer([]);
  avisosAnalisis = [];
  ultimoPdf = null;
  mostrarEstado('');
  $('tamano-elegido').textContent = '';
  $('estado-guardado').textContent = '';
  vista.limpiar();
  actualizar();
}

// --- Carga de la FDS -----------------------------------------------------

async function cargarFds(archivo) {
  if (!/\.pdf$/i.test(archivo.name) && archivo.type !== 'application/pdf') {
    mostrarEstado('El archivo debe ser un PDF.', 'error');
    return;
  }
  mostrarEstado(`Leyendo ${archivo.name}…`);
  try {
    // pdf.js se carga solo cuando se necesita (pesa ~2 MB).
    const { extraerTextoPdf } = await import('./services/lector-pdf.js');
    const { texto, paginas } = await extraerTextoPdf(await archivo.arrayBuffer());
    const resultado = analizarFds(texto);

    escribirAnalisis(form, resultado);
    selector.establecer(resultado.pictogramas);
    avisosAnalisis = resultado.avisos;
    mostrarEstado(
      `Se leyeron ${paginas} página(s) de ${archivo.name}: ${resultado.frasesH.length} frases H, ` +
        `${resultado.frasesP.length} frases P y ${resultado.pictogramas.length} pictograma(s). Revisa los datos.`,
      'ok',
    );
    actualizar();
  } catch (error) {
    console.error(error);
    mostrarEstado(`No se pudo leer el PDF (${error.message}). Diligencia los datos manualmente.`, 'error');
  }
}

function mostrarEstado(mensaje, tipo = '') {
  estado.textContent = mensaje;
  estado.dataset.tipo = tipo;
}

// --- Generación ----------------------------------------------------------

function programarActualizacion() {
  clearTimeout(temporizador);
  temporizador = setTimeout(actualizar, 350);
}

function pictogramasSugeridos() {
  const datos = leerFormulario(form, []);
  return pictogramasDesdeH(datos.frasesH.map((f) => f.codigo).filter(Boolean));
}

async function actualizar() {
  const id = ++generacion;
  mostrandoHojas = false;
  const datos = leerFormulario(form, selector.obtener());
  prepararCodigo(datos);
  sincronizarTamanoPersonalizado(datos);

  const sugeridos = pictogramasSugeridos();
  botonSugeridos.hidden = sugeridos.join() === datos.pictogramas.join();

  const vacio = !datos.nombreProducto && datos.frasesH.length === 0 && datos.frasesP.length === 0;
  if (vacio) {
    ultimoPdf = null;
    vista.limpiar();
    mostrarAvisos(listaAvisos, avisosAnalisis);
    return;
  }

  // Tamaños candidatos: desde el mínimo de la norma, horizontal primero.
  const candidatos = formatosCandidatos(datos);
  if (!candidatos.length) {
    ultimoPdf = null;
    const { minMm, maxMm } = LIMITES_PERSONALIZADO;
    const mensaje = `Escribe el largo y el ancho de la etiqueta (entre ${minMm} y ${maxMm} mm) para ver la vista previa.`;
    vista.limpiar(mensaje);
    $('tamano-elegido').textContent = mensaje;
    $('tamano-elegido').dataset.tipo = 'error';
    return;
  }
  try {
    const { bytes, avisos, formato } = await generarPdf(datos, candidatos, {
      borde: datos.borde,
      cuadroLote: datos.cuadroLote,
      obtenerPictograma,
    });
    if (id !== generacion) return; // llegó una versión más reciente

    datos.tamanoId = formato.id;
    datos.formatoMm =
      formato.id === 'Personalizado' ? { anchoMm: formato.anchoMm, altoMm: formato.altoMm } : null;
    mostrarTamanoElegido(formato, datos);
    vista.mostrar(bytes, formato);
    const avisoCapacidad = datos.capacidadL
      ? []
      : [
          {
            nivel: 'info',
            mensaje: 'Indica la capacidad del envase para respetar el tamaño mínimo de la norma.',
          },
        ];
    const todos = [...validarEtiqueta(datos), ...avisos, ...avisoCapacidad, ...avisosAnalisis];
    ultimoPdf = {
      bytes,
      datos,
      formato,
      avisos: todos,
      nombre: nombreArchivo(`etiqueta-${datos.nombreProducto}`),
    };
    mostrarAvisos(listaAvisos, todos);
  } catch (error) {
    console.error(error);
    if (id === generacion) {
      mostrarAvisos(listaAvisos, [
        { nivel: 'error', mensaje: `No se pudo generar el PDF: ${error.message}` },
      ]);
    }
  }
}

/** Muestra el campo del EAN-13 o el del QR. */
function mostrarCampoCodigo(esQr) {
  $('campo-ean').hidden = esQr;
  $('campo-qr').hidden = !esQr;
}

/**
 * Según el tipo elegido, deja en `datos` el EAN-13 o el texto del QR listos
 * para imprimir (o vacíos), muestra el campo que corresponde y su ayuda.
 */
function prepararCodigo(datos) {
  const esQr = datos.codigoTipo === 'qr';
  mostrarCampoCodigo(esQr);
  const ayuda = $('ayuda-codigo');

  let resultado;
  if (esQr) {
    resultado = validarQr(datos.qrTexto);
    datos.qr = resultado.valido ? resultado.texto : '';
    datos.ean13 = '';
  } else {
    resultado = validarEan13(datos.ean13Texto);
    datos.ean13 = resultado.valido ? resultado.codigo : '';
    datos.qr = '';
  }

  const vacio = esQr
    ? 'Opcional. Escribe el texto que debe leer el celular o el lector (máximo 300 caracteres).'
    : 'Opcional. Escribe 12 dígitos y el último se calcula solo.';
  ayuda.textContent = resultado.vacio ? vacio : resultado.mensaje;
  ayuda.dataset.tipo = resultado.vacio ? '' : resultado.valido ? 'ok' : 'error';
}

function mostrarTamanoElegido(formato, datos) {
  const automatico = datos.tamano === 'auto' || datos.orientacion === 'auto';
  const nombre = formato.id === 'Personalizado' ? 'personalizado' : formato.id;
  const texto = `${formato.anchoMm} x ${formato.altoMm} mm (${nombre}, ${formato.orientacion})`;
  const fijo =
    datos.tamano === 'personalizado' && datos.tamanoFijo ? ' Se usará en todas las etiquetas.' : '';
  $('tamano-elegido').textContent = (automatico ? `Tamaño elegido: ${texto}.` : `Tamaño: ${texto}.`) + fijo;
  $('tamano-elegido').dataset.tipo = '';
}

function descargar() {
  if (!ultimoPdf) {
    mostrarAvisos(listaAvisos, [
      { nivel: 'error', mensaje: 'Primero carga una FDS o escribe el nombre del producto.' },
    ]);
    return;
  }
  descargarBytes(ultimoPdf.bytes, ultimoPdf.nombre);
}

function descargarBytes(bytes, nombre) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const enlace = Object.assign(document.createElement('a'), { href: url, download: nombre });
  document.body.append(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// --- Grupo de impresión ---------------------------------------------------

/** Guarda la etiqueta revisada en el grupo y deja el formulario listo para la siguiente. */
async function guardarEnGrupo() {
  const boton = $('guardar');
  if (boton.disabled) return;
  boton.disabled = true;
  boton.textContent = 'Guardando…';
  try {
    await guardarEnGrupoSinBloqueo();
  } finally {
    boton.disabled = false;
    boton.textContent = 'Guardar en el grupo';
  }
}

async function guardarEnGrupoSinBloqueo() {
  clearTimeout(temporizador);
  await actualizar(); // asegura que se guarda lo último que se escribió
  const aviso = $('estado-guardado');
  if (!ultimoPdf) {
    aviso.textContent = 'Primero carga una FDS o escribe el nombre del producto.';
    aviso.dataset.tipo = 'error';
    return;
  }
  const errores = ultimoPdf.avisos.filter((a) => a.nivel === 'error');
  if (errores.length) {
    aviso.textContent = `Corrige ${errores.length === 1 ? 'el error' : `los ${errores.length} errores`} de la lista antes de guardar.`;
    aviso.dataset.tipo = 'error';
    return;
  }

  const { datos, formato } = ultimoPdf;
  grupo.agregar({ datos, formato, borde: datos.borde, cuadroLote: datos.cuadroLote, copias: datos.copias });
  const nombre = datos.nombreProducto;
  reiniciar();
  aviso.textContent = `«${nombre}» se guardó en el grupo. Sube la siguiente FDS.`;
  aviso.dataset.tipo = 'ok';
  $('zona-carga').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

/** Genera el PDF con las hojas del grupo y lo muestra en la vista previa. */
async function verHojas() {
  const { items, hoja, separacion } = grupo.obtener();
  if (!items.length) {
    grupo.mostrarResumen('El grupo está vacío. Guarda al menos una etiqueta.');
    return null;
  }
  grupo.mostrarResumen('Acomodando etiquetas…');
  try {
    const pdf = await generarHojasPdf(items, { hoja, separacionMm: separacion, obtenerPictograma });
    generacion += 1; // invalida una vista previa de etiqueta que esté en camino
    mostrandoHojas = true;
    vista.mostrar(pdf.bytes, pdf.papel);
    mostrarAvisos(listaAvisos, [
      {
        nivel: 'info',
        mensaje: 'Imprime al 100 % (tamaño real, sin "Ajustar a la página") para conservar las medidas.',
      },
    ]);
    grupo.mostrarResumen(`${pdf.etiquetas} etiqueta(s) en ${pdf.hojas} hoja(s) ${pdf.papel.nombre}.`);
    return pdf;
  } catch (error) {
    console.error(error);
    grupo.mostrarResumen(`No se pudo armar el PDF: ${error.message}`);
    return null;
  }
}

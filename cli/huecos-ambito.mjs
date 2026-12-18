// Huecos del detector de ámbito: términos de los nodos que, dentro de una pregunta con fórmula genérica
// ("¿cómo funcionan las X?"), quedarían como conocimiento general y terminarían en contacto sin buscar.
// Usa clasificarAmbito, la misma función del chat.
import { crearTerminos } from '../src/motor/normalizar.js';
import { prepararAmbito, clasificarAmbito, terminosGenericos } from '../src/motor/ambito.js';

/** Plantillas de pregunta con fórmula genérica. {X} es el término del nodo. */
export const PLANTILLAS = ['¿Qué es {X}?', '¿Cómo funciona {X}?', '¿Cómo funcionan los {X}?', '¿Para qué sirve {X}?'];

const sinPuntos = (t) => String(t ?? '').trim();

/**
 * Para cada keyword y título de los nodos, prueba las plantillas y recoge las que caen en `general`.
 * Los términos de ambito.marcas ya son del sitio y no aparecen. validar.ambito_ignorar: [términos]
 * silencia palabras comunes que un nodo usa como keyword ("ayuda", "sistema").
 * Devuelve [{ termino, nodos, consultas }], ordenado por término.
 */
export function huecosAmbito(sitio, nodos, plantillas = PLANTILLAS) {
  const terminos = crearTerminos(sitio.diccionario ?? {});
  const ambito = prepararAmbito(sitio.ambito ?? {}, nodos, terminos);
  const ignorar = new Set((sitio.validar?.ambito_ignorar ?? []).flatMap((x) => terminos(String(x))));
  // Palabras repartidas en muchos nodos: no son un tema del sitio, así que no se sugiere como marca.
  const comunes = new Set(terminosGenericos(nodos, terminos).map((g) => g.termino));
  const porTermino = new Map();
  for (const n of nodos) {
    if (n.tipo === 'saludo' || n.id === 'contacto' || n.tipo === 'contacto') continue;
    for (const crudo of [n.titulo, ...(n.keywords ?? [])]) {
      const texto = sinPuntos(crudo);
      const partes = terminos(texto);
      if (!texto || !partes.length || partes.every((t) => ignorar.has(t) || comunes.has(t))) continue;
      const consultas = plantillas
        .map((p) => p.replace('{X}', texto))
        .filter((c) => clasificarAmbito(c, ambito).tipo === 'general');
      if (!consultas.length) continue;
      const clave = texto.toLowerCase();
      const previo = porTermino.get(clave) ?? { termino: texto, nodos: new Set(), consultas: new Set() };
      previo.nodos.add(n.id);
      for (const c of consultas) previo.consultas.add(c);
      porTermino.set(clave, previo);
    }
  }
  return [...porTermino.values()]
    .map((h) => ({ termino: h.termino, nodos: [...h.nodos], consultas: [...h.consultas] }))
    .sort((a, b) => a.termino.localeCompare(b.termino, 'es'));
}

/**
 * Preguntas de ejemplo de los nodos que el detector trataría como conocimiento general. Son preguntas que el
 * propio autor del nodo considera del sitio, así que cada una es un hueco seguro (sin falsos positivos).
 * Devuelve [{ nodo, pregunta, genericas }].
 */
export function preguntasEnGeneral(sitio, nodos) {
  const terminos = crearTerminos(sitio.diccionario ?? {});
  const ambito = prepararAmbito(sitio.ambito ?? {}, nodos, terminos);
  const salida = [];
  for (const n of nodos) {
    for (const pregunta of n.preguntas ?? []) {
      const r = clasificarAmbito(pregunta, ambito);
      if (r.tipo === 'general') salida.push({ nodo: n.id, pregunta, genericas: r.senales.genericas, excluir: r.senales.excluir });
    }
  }
  return salida;
}

/** Avisos de validar: una pregunta de ejemplo de un nodo que iría a contacto sin buscar. */
export function avisosHuecosAmbito(sitio, nodos) {
  return preguntasEnGeneral(sitio, nodos).map((h) => {
    const causa = h.excluir.length && !h.genericas.length ? `el tema ajeno «${h.excluir[0]}» (ambito.excluir_si)` : `la fórmula genérica «${h.genericas[0]}»`;
    return `${h.nodo}: su pregunta de ejemplo "${h.pregunta}" iría a contacto sin buscar: ${causa} no trae marca ni oferta del sitio. Agrega el tema a ambito.marcas o reformula la pregunta (pregunta-al-sitio ambito lista más casos)`;
  });
}

/** Informe del comando `ambito`: términos de los nodos y las plantillas que caerían en general. */
export function informeHuecos(sitio, nodos) {
  const huecos = huecosAmbito(sitio, nodos);
  return { huecos, preguntas: preguntasEnGeneral(sitio, nodos) };
}

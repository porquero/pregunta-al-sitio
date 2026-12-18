// Detector de ámbito: decide si una consulta es sobre el sitio, conocimiento general o un tema que se deriva.
// Las reglas llegan en el índice, en la clave "ambito":
//   marcas         nombres propios del sitio, sus productos o el asistente
//   oferta         segunda persona y verbos de oferta ("ustedes", "ofrecen")
//   necesidad      necesidad propia del visitante ("mi empresa", "necesitamos")
//   genericas      fórmulas de conocimiento general ("que es", "como funciona")
//   derivar        temas fuera de las preguntas del chat (empleo, blog…): mensaje de derivación
//   derivar_salvo  palabras que anulan la derivación
//   excluir_si     palabras de temas ajenos ("clima", "horoscopo"): sin una marca, la consulta es general
//   palabras_clave_max  una consulta de hasta tantos términos con una keyword del catálogo es del sitio
//   marcasDesdeNodos          true: los términos de titulo, keywords y sinonimos de los nodos cuentan como marcas
//                             cuando hay una fórmula genérica ("¿cómo funcionan las fórmulas?" es del sitio si
//                             "fórmulas" está en un nodo). Los términos que aparecen en muchos nodos se excluyen.
//   marcasDesdeNodos_excluir  términos que no deben contar como marca aunque estén en un nodo
//
// Las listas se comparan como frases sobre el texto normalizado, sin aplicar el diccionario. derivar y
// excluir_si además se comparan por términos, con el diccionario aplicado y sin palabras vacías ni
// derivación: "precio sistema" en derivar también detecta "¿cuánto cuesta un sistema?".
//
// Resultado:
//   sitio    hay referencia al sitio: se busca normalmente.
//   general  fórmula de conocimiento general sin referencia al sitio: va a contacto aunque el puntaje sea alto.
//   mixto    fórmula general con una necesidad propia, sin marca ni segunda persona: chips
//            "Ver cómo lo trabajan" y "Escribir al equipo".
//   neutro   sin señales: decide el puntaje del buscador.
//   derivar  tema fuera de las preguntas del chat: mensaje de derivación.
import { normalizar, terminos as terminosBase } from './normalizar.js';

/**
 * Prepara las reglas una sola vez: normaliza frases y arma el vocabulario del catálogo.
 * `terminos` es la función de términos del sitio (crearTerminos con su diccionario).
 */
// Un término es demasiado genérico para ser marca si está en al menos esta fracción de los nodos (y en
// MIN_NODOS_GENERICO o más): "sitio", "empresa", "servicio" no distinguen al sitio de la cultura general.
export const FRACCION_GENERICO = 0.2;
export const MIN_NODOS_GENERICO = 4;

/** Nodos que aportan marcas: el saludo y el contacto no hablan de un tema del sitio. */
const aportaMarcas = (n) => n.tipo !== 'saludo' && n.tipo !== 'contacto' && n.id !== 'contacto' && n.id !== 'saludo';

/**
 * Términos de titulo, keywords y sinonimos de los nodos: término → ids de los nodos que lo traen.
 */
export function terminosDeNodos(nodos, terminos = terminosBase) {
  const mapa = new Map();
  for (const n of nodos) {
    if (!aportaMarcas(n)) continue;
    for (const texto of [n.titulo, ...(n.keywords ?? []), ...(n.sinonimos ?? [])]) {
      for (const t of terminos(texto ?? '')) {
        if (!mapa.has(t)) mapa.set(t, new Set());
        mapa.get(t).add(n.id);
      }
    }
  }
  return mapa;
}

/** Términos que aparecen en tantos nodos que no sirven de marca: [{ termino, nodos }]. */
export function terminosGenericos(nodos, terminos = terminosBase) {
  const total = nodos.filter(aportaMarcas).length;
  const minimo = Math.max(MIN_NODOS_GENERICO, Math.ceil(total * FRACCION_GENERICO));
  return [...terminosDeNodos(nodos, terminos)]
    .filter(([, ids]) => ids.size >= minimo)
    .map(([termino, ids]) => ({ termino, nodos: [...ids] }))
    .sort((a, b) => b.nodos.length - a.nodos.length);
}

export function prepararAmbito(reglas, nodos = [], terminos = terminosBase) {
  const lista = (clave) => (reglas?.[clave] ?? []).map(normalizar).filter(Boolean);
  // Términos sin derivar ("empleo" no debe calzar con "empleados").
  const porTerminos = (clave) => lista(clave).map((f) => terminos(f, { derivar: false })).filter((t) => t.length);
  const catalogoTerminos = new Set();
  for (const n of nodos) {
    for (const k of n.keywords ?? []) {
      for (const t of terminos(k)) catalogoTerminos.add(t);
    }
  }
  // Marcas implícitas: términos de los nodos, sin los genéricos ni los que el sitio excluye.
  const marcasNodo = new Set();
  if (reglas?.marcasDesdeNodos === true) {
    const genericos = new Set(terminosGenericos(nodos, terminos).map((g) => g.termino));
    const excluidos = new Set((reglas.marcasDesdeNodos_excluir ?? []).flatMap((e) => terminos(String(e))));
    for (const t of terminosDeNodos(nodos, terminos).keys()) {
      if (!genericos.has(t) && !excluidos.has(t)) marcasNodo.add(t);
    }
  }
  return {
    marcasNodo,
    marcas: lista('marcas'),
    oferta: lista('oferta'),
    necesidad: lista('necesidad'),
    genericas: lista('genericas'),
    derivar: lista('derivar'),
    derivarSalvo: lista('derivar_salvo'),
    derivarTerminos: porTerminos('derivar'),
    excluir: lista('excluir_si'),
    excluirTerminos: porTerminos('excluir_si'),
    palabrasClaveMax: Number(reglas?.palabras_clave_max ?? 3),
    catalogoTerminos,
    terminos,
  };
}

const contiene = (texto, frase) => ` ${texto} `.includes(` ${frase} `);
const encontradas = (texto, frases) => frases.filter((f) => contiene(texto, f));
/** ¿Aparece la secuencia de términos `frase` seguida dentro de `lista`? */
const contieneTerminos = (lista, frase) => lista.some((_, i) => frase.every((t, j) => lista[i + j] === t));

/** Clasifica una consulta. `ambito` es el resultado de prepararAmbito. */
export function clasificarAmbito(consulta, ambito) {
  const terminos = ambito.terminos ?? terminosBase;
  const texto = normalizar(consulta);
  const genericas = encontradas(texto, ambito.genericas);
  // Las palabras de una fórmula genérica no cuentan como señal ("que son" no es "son").
  let resto = ` ${texto} `;
  for (const g of genericas) resto = resto.replaceAll(` ${g} `, ' ');
  resto = resto.trim();

  const senales = {
    marcas: encontradas(resto, ambito.marcas),
    oferta: encontradas(resto, ambito.oferta),
    necesidad: encontradas(resto, ambito.necesidad),
    genericas,
  };
  const utiles = terminos(texto);
  const palabraClave = utiles.length > 0
    && utiles.length <= ambito.palabrasClaveMax
    && utiles.some((t) => ambito.catalogoTerminos.has(t));

  const sinDerivar = terminos(texto, { derivar: false });
  const porFrase = (frases, porTerm) => [
    ...encontradas(texto, frases ?? []),
    ...(porTerm ?? []).filter((f) => contieneTerminos(sinDerivar, f)).map((f) => f.join(' ')),
  ];
  // Con una fórmula genérica, un término de un nodo ("¿cómo funcionan las fórmulas?") hace la consulta del sitio.
  senales.marcasNodo = genericas.length && ambito.marcasNodo?.size
    ? [...new Set(terminos(resto))].filter((t) => ambito.marcasNodo.has(t))
    : [];
  senales.derivar = porFrase(ambito.derivar, ambito.derivarTerminos);
  senales.excluir = porFrase(ambito.excluir, ambito.excluirTerminos);
  const salvo = encontradas(texto, ambito.derivarSalvo ?? []).length > 0;

  let tipo;
  if (senales.derivar.length > 0 && !salvo) {
    tipo = 'derivar';
  } else if (senales.excluir.length > 0 && !senales.marcas.length) {
    tipo = 'general';
  } else if (genericas.length > 0) {
    if (senales.marcas.length || senales.oferta.length || senales.marcasNodo.length) tipo = 'sitio';
    else if (senales.necesidad.length) tipo = 'mixto';
    else tipo = 'general';
  } else if (senales.marcas.length || senales.oferta.length || senales.necesidad.length || palabraClave) {
    tipo = 'sitio';
  } else {
    tipo = 'neutro';
  }
  return { tipo, senales, palabraClave };
}

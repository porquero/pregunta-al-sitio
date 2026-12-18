// vocabulario: palabras y frases frecuentes de las fuentes que el chat no responde.
// Un visitante que escribe una palabra que el documento usa decenas de veces ("evento", "caudal") espera
// una respuesta. Este comando cuenta las palabras y frases de las fuentes, consulta cada una al resolvedor
// y separa lo que no responde de lo que responde solo en frase o ya está cubierto.
//
// Con fuentes técnicas grandes la frecuencia bruta se llena de vocabulario interno (nombres de clases,
// rutas, términos en inglés de código, nombres de autores). Por eso:
//   - se ordena por número de fuentes distintas que traen la palabra (document frequency); la frecuencia
//     bruta solo desempata, y se exige un mínimo de fuentes (--min-fuentes, por defecto 2);
//   - se quitan bloques de código, código en línea, identificadores (CamelCase, snake_case, `::`, `()`,
//     rutas) y las filas de tablas de rutas de archivo;
//   - las fuentes no públicas se excluyen con sitio.yaml > vocabulario.fuentes_excluir o --excluir (glob);
//   - las palabras en inglés típicas de código van aparte, como "técnicas" (lista editable en
//     sitio.yaml > vocabulario.tecnicas);
//   - se incluyen frases de dos palabras ("campo calculado") y de la forma "A de B" ("reglas de selección").
// Las palabras administrativas que no deben tener nodo se declaran en sitio.yaml > vocabulario.ignorar.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { crearResolver } from '../src/motor/resolver.js';
import { normalizar, STOPWORDS } from '../src/motor/normalizar.js';

const EXTENSIONES = /\.(md|markdown|txt)$/i;

/** Palabras en inglés frecuentes en documentación de código. El sitio agrega las suyas en vocabulario.tecnicas. */
export const TECNICAS = `
entity entities field fields schema schemas class classes package packages namespace layout label default
database table column columns query queries index indexes service services controller controllers handler
interface interfaces trait abstract extends implements public private protected static return returns
string integer boolean array object value values key keys token tokens request response session user users
admin account accounts definition definitions actor actors type types name names code build config
configuration setting settings option options status state event events listener subscriber factory
repository manager provider resolver builder helper utils util test tests mock fixture migration migrations
dataaccess synchronizer template templates route routes view views model models bundle bundles vendor
function functions method methods property properties parameter parameters argument arguments exception
error errors debug cache logger log logs deploy script scripts command commands input output format
`.split(/\s+/).filter(Boolean);

/**
 * Palabras comunes del español (adverbios, determinantes, formas de verbos auxiliares) que ninguna consulta
 * de un visitante necesita como nodo. Se descartan; las propias del sitio van en vocabulario.ignorar.
 */
export const COMUNES = `
nunca siempre igual igualmente existe existen existia muestra muestran unico unica unicos unicas exactamente
todavia ademas arriba abajo hasta hacia habia habian tenia tenian estaba estaban estuvo mientras ambos ambas
ninguno ninguna ningun nadie todas todos toda todo mismo misma mismos mismas distinto distinta distintos
distintas otros otras otro otra cualquier cualquiera ahora antes despues luego entonces tambien tampoco aunque
porque sino segun durante mediante cuando donde ahi alli aqui solo solamente apenas casi bastante demasiado
menos mucho muchos mucha muchas varios varias algunos algunas cierto cierta tanto tantos primero primera
segundo segunda tercero tercera ultimo ultima nuevo nueva nuevos nuevas puede pueden podria podrian debe deben
debera deberia tiene tienen tenga tengan tener hace hacen hacer hecho hizo dice dicen dijo queda quedan sigue
siguen seguir sera seran seria serian fueron sido siendo esta estan estar estado estamos tambien ejemplo
ejemplos caso casos forma formas manera cosa cosas parte partes tipo tipos lugar veces vez vuelve volver
llama llamar pasa pasar pidio pedir lleva llevar viene vienen cuenta mejor peor mayor menor mismo medio
entre sobre bajo tras contra desde hacia cada cual cuales quien quienes cuyo
`.split(/\s+/).filter(Boolean);

function archivos(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? archivos(join(dir, e.name)) : EXTENSIONES.test(e.name) ? [join(dir, e.name)] : [],
  );
}

/** Glob simple → RegExp: ** cruza carpetas, * no, ? es un carácter. Sin barra, calza con el nombre del archivo. */
export function globARegex(glob) {
  const g = String(glob).replaceAll('\\', '/').replace(/^\.\//, '');
  const cuerpo = g
    .replace(/[.+^${}()|[\]]/g, '\\$&')
    .replace(/\/\*\*$/, '/\u0001') // carpeta/** : todo lo que hay dentro
    .replace(/\*\*\/?/g, '\u0000')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/\u0000/g, '(?:.*/)?')
    .replace(/\u0001/g, '.*');
  return new RegExp(g.includes('/') ? `^${cuerpo}$` : `(?:^|/)${cuerpo}$`, 'i');
}

/** Texto sin imágenes incrustadas (base64) ni enlaces. */
const sinImagenes = (t) =>
  t
    .replace(/!\[[^\]]*\]\(data:[^)]*\)/g, ' ')
    .replace(/data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, ' ')
    .replace(/https?:\/\/\S+/g, ' ');

/**
 * Fuentes como [{ archivo, texto }] (archivo relativo a la carpeta, con "/"). `excluir`: globs de fuentes que
 * no son públicas y no deben aportar vocabulario.
 */
export function leerFuentesPorArchivo(dirFuentes, { excluir = [] } = {}) {
  if (!existsSync(dirFuentes)) throw new Error(`no existe la carpeta de fuentes ${dirFuentes}`);
  const fuera = excluir.map(globARegex);
  return archivos(dirFuentes)
    .sort()
    .map((f) => ({ archivo: relative(dirFuentes, f).split(sep).join('/'), ruta: f }))
    .filter(({ archivo }) => !fuera.some((re) => re.test(archivo)))
    .map(({ archivo, ruta }) => ({ archivo, texto: sinImagenes(readFileSync(ruta, 'utf8')) }));
}

/** Texto de todas las fuentes junto, sin imágenes incrustadas ni enlaces. */
export function leerFuentes(dirFuentes, opciones = {}) {
  return leerFuentesPorArchivo(dirFuentes, opciones)
    .map((f) => f.texto)
    .join('\n');
}

// Identificadores de código: se quitan antes de contar palabras.
const MINUSCULA = 'a-záéíóúñü';
const MAYUSCULA = 'A-ZÁÉÍÓÚÑÜ';
const IDENTIFICADOR = new RegExp(
  [
    '\\S*(?:::|\\(\\)|->|=>|\\$[\\w{]|\\\\|_)\\S*', // Foo::bar, foo(), $x, a\\b, snake_case
    '\\S*\\/\\S*', // rutas: src/Entity, docs/03
    `\\S*[${MINUSCULA}\\d][${MAYUSCULA}]\\S*`, // camelCase: getValue, dataAccess
    `\\S*[${MAYUSCULA}][${MINUSCULA}]+[${MAYUSCULA}]\\S*`, // PascalCase: SchemaSynchronizer
    `\\S*[${MAYUSCULA}]{2,}[${MINUSCULA}]\\S*`, // ORMEntity
    '\\S*\\.(?:php|js|ts|twig|yaml|yml|json|md|sql|xml|html|css|sh|env|lock)\\b\\S*', // archivos
  ].join('|'),
  'gu',
);

/**
 * Texto de prosa de una fuente: sin bloques ni código en línea, sin filas de tablas de rutas ni dibujos de
 * árboles de carpetas, y sin identificadores.
 */
export function limpiarFuente(texto) {
  return sinImagenes(texto)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .split('\n')
    .filter((l) => !/[├└│]/u.test(l) && !(/^\s*\|/.test(l) && /[\w.-]+\/[\w./-]+|\.\w{2,4}\b(?!\w)/.test(l) && /\/|\.(?:php|js|ts|twig|ya?ml|json|md|sql|xml)\b/.test(l)))
    .join('\n')
    .replace(IDENTIFICADOR, ' ');
}

/** Segmentos de palabras normalizadas: la puntuación y los saltos de línea cortan las frases. */
function segmentos(texto) {
  return limpiarFuente(texto)
    .split(/[.,;:!?¿¡()[\]{}"«»|\n\r—–]+/u)
    .map((s) => normalizar(s).split(' ').filter(Boolean))
    .filter((s) => s.length);
}

const esPalabra = (w, largo) => w.length >= largo && /^[a-zñ]+$/.test(w) && !STOPWORDS.has(w);
const COMUNES_SET = new Set(COMUNES);

/** Palabras de `texto` con su número de apariciones: sin tildes, solo letras, sin stopwords ni identificadores. */
export function contarPalabras(texto, { largoMin = 5 } = {}) {
  const cuenta = new Map();
  for (const seg of segmentos(texto)) {
    for (const w of seg) if (esPalabra(w, largoMin)) cuenta.set(w, (cuenta.get(w) ?? 0) + 1);
  }
  return cuenta;
}

/** Frases de dos palabras ("campo calculado") y de la forma "A de B" ("reglas de seleccion") con su cuenta. */
export function contarFrases(texto, { largoMin = 4 } = {}) {
  const cuenta = new Map();
  const suma = (f) => cuenta.set(f, (cuenta.get(f) ?? 0) + 1);
  for (const seg of segmentos(texto)) {
    for (let i = 0; i < seg.length; i++) {
      if (!esPalabra(seg[i], largoMin)) continue;
      if (esPalabra(seg[i + 1] ?? '', largoMin)) suma(`${seg[i]} ${seg[i + 1]}`);
      else if ((seg[i + 1] === 'de' || seg[i + 1] === 'del') && esPalabra(seg[i + 2] ?? '', largoMin)) suma(`${seg[i]} ${seg[i + 1]} ${seg[i + 2]}`);
    }
  }
  return cuenta;
}

/** Normaliza `fuentes`: un texto, una lista de textos o una lista de { archivo, texto } → [{ texto }]. */
const comoFuentes = (f) => (Array.isArray(f) ? f : [f]).map((x) => (typeof x === 'string' ? { texto: x } : x));

/**
 * Candidatas (palabras y frases) con su número de fuentes y de apariciones.
 * Devuelve Map clave → { texto, frase, fuentes, veces }.
 */
function candidatas(fuentes, { largoMin, soloPalabras }) {
  const salida = new Map();
  const anotar = (clave, frase, n) => {
    const x = salida.get(clave) ?? { texto: clave, frase, fuentes: 0, veces: 0 };
    x.fuentes += 1;
    x.veces += n;
    salida.set(clave, x);
  };
  for (const { texto } of fuentes) {
    for (const [w, n] of contarPalabras(texto, { largoMin })) anotar(w, false, n);
    if (!soloPalabras) for (const [f, n] of contarFrases(texto)) anotar(f, true, n);
  }
  return salida;
}

/**
 * Evalúa las palabras y frases frecuentes de las fuentes contra el resolvedor.
 *
 * Opciones: min (apariciones mínimas), minFuentes (fuentes distintas mínimas), maxFuentes (fracción de las
 * fuentes a partir de la cual una palabra es de relleno; 0.5), largoMin, ignorar (palabras que
 * el sitio decidió no cubrir), tecnicas (palabras técnicas extra), frases (false: solo palabras).
 *
 * Devuelve:
 *   total          candidatas evaluadas (sin técnicas ni ignoradas)
 *   sinResultado   [{ palabra, fuentes, veces, frase }] que terminan en contacto: contenido por agregar
 *   soloEnFrase    [{ palabra, fuentes, veces, enFrase: 'campo calculado' }]: sola va a contacto, pero una frase
 *                  frecuente que la contiene sí responde
 *   cubiertas      [{ palabra, fuentes, veces, frase }] que ya responde un nodo
 *   tecnicas       [{ palabra, fuentes, veces }] vocabulario de código, aparte
 * Orden: más fuentes primero; la frecuencia bruta solo desempata.
 */
export function vocabulario(datos, fuentes, { min = 5, minFuentes = 2, maxFuentes = 0.5, largoMin = 5, ignorar = [], tecnicas = [], frases = true } = {}) {
  const r = crearResolver(datos);
  const omitir = new Set(ignorar.map((x) => normalizar(x)));
  const tec = new Set([...TECNICAS, ...tecnicas].map((x) => normalizar(x)));
  const orden = (a, b) => b.fuentes - a.fuentes || b.veces - a.veces || a.palabra.localeCompare(b.palabra);

  const lista = comoFuentes(fuentes);
  const todas = candidatas(lista, { largoMin, soloPalabras: !frases });
  // Una palabra que está en la mitad de las fuentes o más es de relleno, no un tema (solo con varias fuentes).
  const tope = lista.length >= 6 ? Math.floor(lista.length * maxFuentes) : Infinity;
  const elegidas = [];
  const tecnicasHalladas = [];
  for (const c of todas.values()) {
    if (c.veces < min || c.fuentes < minFuentes || c.fuentes > tope) continue;
    const partes = c.texto.split(' ').filter((w) => w !== 'de' && w !== 'del');
    if (partes.some((w) => COMUNES_SET.has(w))) continue;
    if (partes.some((w) => omitir.has(w)) || omitir.has(c.texto)) continue;
    const item = { palabra: c.texto, fuentes: c.fuentes, veces: c.veces, frase: c.frase };
    if (partes.some((w) => tec.has(w))) tecnicasHalladas.push(item);
    else elegidas.push(item);
  }

  const resuelve = new Map(elegidas.map((x) => [x.palabra, r.resolver(x.palabra).zona !== 'baja']));
  const respondonas = elegidas.filter((x) => x.frase && resuelve.get(x.palabra));
  const sinResultado = [];
  const soloEnFrase = [];
  const cubiertas = [];
  for (const x of elegidas) {
    if (resuelve.get(x.palabra)) {
      cubiertas.push(x);
      continue;
    }
    // Una palabra suelta sin resultado, pero con una frase frecuente que la contiene y responde.
    const frase = x.frase ? null : respondonas.find((f) => f.palabra.split(' ').includes(x.palabra));
    if (frase) soloEnFrase.push({ ...x, enFrase: frase.palabra });
    else sinResultado.push(x);
  }
  return {
    total: elegidas.length,
    sinResultado: sinResultado.sort(orden),
    soloEnFrase: soloEnFrase.sort(orden),
    cubiertas: cubiertas.sort(orden),
    tecnicas: tecnicasHalladas.sort(orden),
  };
}

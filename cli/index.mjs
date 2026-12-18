// pregunta-al-sitio: CLI para preparar el contenido de un sitio.
//
// La carpeta del sitio contiene:
//   sitio.yaml       nombre, ambito, diccionario, config (la escribe calibrar) y validar
//   nodos/*.md       un nodo por archivo
//   preguntas.yaml   set de evaluación (para evaluar y calibrar)
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { parseDocument } from 'yaml';
import { construirIndice } from './build.mjs';
import { validarSitio } from './validar.mjs';
import { evaluar, FACTOR_MOVIL } from './evaluacion/evaluar.mjs';
import { calibrar } from './evaluacion/calibrar.mjs';
import { cargarIndice, cargarPreguntas } from './evaluacion/datos.mjs';
import { cumple, resumen, intervalos, objetivoDeSitio, OBJETIVO, OBJETIVO_CALIBRACION, esAdversaria } from './evaluacion/metricas.mjs';
import { revisarPreguntas } from './evaluacion/preguntas.mjs';
import { iniciarSitio, instalarSkill } from './iniciar.mjs';
import { widgetAlDia } from './empaquetar.mjs';
import { cobertura } from './cobertura.mjs';
import { vocabulario, leerFuentesPorArchivo } from './vocabulario.mjs';
import { leerSitio } from './contenido/leer.mjs';
import { crearResolver } from '../src/motor/resolver.js';
import { informeHuecos, PLANTILLAS } from './huecos-ambito.mjs';
import { formatear, paraJson } from '../src/motor/explicar.js';
import { paginaLocal, MARCA } from './documento.mjs';

const AYUDA = `Uso: pregunta-al-sitio <comando> [carpeta] [opciones]

Comandos:
  iniciar   crea la carpeta de un sitio nuevo con plantillas (no sobrescribe)
              --nombre <texto>      nombre del sitio
              --sitio <dominio>     dominio principal (misitio.cl): el chat solo enlaza ahí
  skill     copia la guía de contenido como skill de Claude Code
              (en <carpeta>/.claude/skills/pregunta-al-sitio-contenido)
  build     arma indice.json desde sitio.yaml y nodos/*.md
              -o, --salida <ruta>   destino (por defecto <carpeta>/indice.json)
              --borradores          incluye los nodos en borrador
              --widget              copia pregunta-al-sitio.js junto al índice
              Con sitio: localhost escribe además index.html junto al índice: todos los nodos como
              secciones y el chat dentro; los enlaces del chat llevan a cada sección (sirve para documentos).
  validar   revisa los nodos; sale con código 1 si hay errores
              --silencioso          no muestra los avisos
  evaluar   revisa preguntas.yaml y mide el resolvedor con él
              --preguntas <ruta>    set de evaluación (por defecto <carpeta>/preguntas.yaml)
              --indice <ruta>       usa un indice.json ya armado en vez de la carpeta
              --json <ruta>         guarda el informe completo
              --borradores          incluye los nodos en borrador
  calibrar  elige parámetros del motor y umbrales de zona con preguntas.yaml
              --preguntas <ruta>
              --escribir            guarda el resultado en la clave config de sitio.yaml
              --max-falso-rechazo <n>  máximo de falso rechazo (0.05 o 5%; por defecto el objetivo, 5 %)
              --peso-fuga <n>       peso de la fuga frente al falso rechazo al elegir umbrales (1; menos la perdona)
              Objetivo del sitio: sitio.yaml > validar > objetivo { falso_rechazo_max, fuga_max, peso_fuga }.
              --borradores
  ambito    busca huecos del detector de ámbito: preguntas de ejemplo de los nodos que irían a contacto y, para cada
            keyword y título, las plantillas con fórmula genérica ("¿Qué es X?", "¿Cómo funciona X?"…) que el chat
            trataría como conocimiento general sin buscar. Sugiere ambito.marcas. Muchos avisos son palabras
            comunes: revisa y deja las palabras comunes en validar.ambito_ignorar. validar ya avisa de las
            preguntas de ejemplo.
              --borradores          incluye los nodos en borrador
  explicar  muestra por qué una consulta fue a una zona: términos, ámbito y sus señales, puntaje por campo,
            señales contra los umbrales y la causa. Acepta varias consultas:
              pregunta-al-sitio explicar <carpeta> "consulta uno" "consulta dos"
              --json                imprime el diagnóstico como JSON
              --indice <ruta>       usa un indice.json ya armado
              --borradores          incluye los nodos en borrador
  cobertura lista las fuentes con línea URL: sin un nodo cuyo enlace sea esa URL
              --fuentes <carpeta>   carpeta de fuentes (por defecto fuentes/ junto a la carpeta)
              --normalizar          ignora ".html", "index.html" y la barra final al comparar
              Sale con código 1 si alguna fuente no tiene nodo.
  vocabulario lista las palabras y frases frecuentes de las fuentes que el chat no responde
              --fuentes <carpeta>   carpeta de fuentes (por defecto fuentes/ junto a la carpeta)
              --min <n>             apariciones mínimas (por defecto 5)
              --min-fuentes <n>     fuentes distintas mínimas (por defecto 2); se ordena por fuentes
              --largo <n>           largo mínimo de la palabra (por defecto 5)
              --excluir <glob>      fuente que no es pública (repetible); también vocabulario.fuentes_excluir
              --max <n>             máximo de líneas por lista (por defecto 100)
              --sin-frases          solo palabras sueltas, sin frases de dos palabras
              --cubiertas           lista también las que ya responde un nodo
              --borradores          incluye los nodos en borrador
              Distingue: sin resultado (contenido por agregar), responde solo en frase, ya cubierta por un nodo
              y técnicas (código en inglés, aparte; lista editable en vocabulario.tecnicas).
              Se descartan bloques de código, identificadores y tablas de rutas.
              Las palabras que no deben tener nodo van en sitio.yaml > vocabulario.ignorar.
              Sale con código 1 si alguna palabra o frase queda sin resultado.

La carpeta por defecto es la actual.`;

const OPCIONES = {
  salida: { type: 'string', short: 'o' },
  borradores: { type: 'boolean', default: false },
  silencioso: { type: 'boolean', default: false },
  preguntas: { type: 'string' },
  indice: { type: 'string' },
  json: { type: 'string' },
  'json-explicar': { type: 'boolean', default: false },
  escribir: { type: 'boolean', default: false },
  nombre: { type: 'string' },
  sitio: { type: 'string' },
  widget: { type: 'boolean', default: false },
  fuentes: { type: 'string' },
  normalizar: { type: 'boolean', default: false },
  min: { type: 'string' },
  largo: { type: 'string' },
  'max-falso-rechazo': { type: 'string' },
  'min-fuentes': { type: 'string' },
  'peso-fuga': { type: 'string' },
  max: { type: 'string' },
  excluir: { type: 'string', multiple: true },
  'sin-frases': { type: 'boolean', default: false },
  cubiertas: { type: 'boolean', default: false },
  ayuda: { type: 'boolean', short: 'h', default: false },
};

const p = (x) => `${(x * 100).toFixed(1)}%`;

/** "5%", "5" o "0.05" → 0.05. */
function porcentaje(texto) {
  const n = Number(String(texto).replace('%', '').replace(',', '.').trim());
  if (!Number.isFinite(n) || n < 0) throw new Error(`valor inválido: ${texto}`);
  return String(texto).includes('%') || n > 1 ? n / 100 : n;
}

/** Objetivo de calidad del sitio (sitio.yaml > validar > objetivo) sobre `base`. Sin sitio.yaml, el de siempre. */
function objetivoDe(dir, base = OBJETIVO) {
  try {
    return objetivoDeSitio(leerSitio(dir), base);
  } catch {
    return base;
  }
}

function indiceDe(dir, valores) {
  if (valores.indice) return cargarIndice(valores.indice);
  const { indice, errores } = construirIndice(dir, { borradores: valores.borradores });
  for (const e of errores) console.error(`ERROR  ${e}`);
  return indice;
}

const comandos = {
  ambito(dir, v) {
    const sitio = leerSitio(dir);
    const { nodos } = indiceDe(dir, v);
    const { huecos, preguntas } = informeHuecos(sitio, nodos);
    console.log(`Preguntas de ejemplo de los nodos que irían a contacto: ${preguntas.length}`);
    for (const h of preguntas) console.log(`  ${h.nodo}: "${h.pregunta}"  (${h.genericas.concat(h.excluir).map((x) => `«${x}»`).join(', ')})`);
    console.log(`\nTérminos de nodo con plantilla genérica en ámbito general: ${huecos.length} (plantillas: ${PLANTILLAS.length})`);
    for (const h of huecos) console.log(`  ${h.termino}  [${h.nodos.slice(0, 3).join(', ')}${h.nodos.length > 3 ? '…' : ''}]  ${h.consultas.length}/${PLANTILLAS.length}`);
    if (huecos.length || preguntas.length) {
      console.log(`
Si un término es un tema propio del sitio, agrégalo a sitio.yaml > ambito.marcas.
Si es una palabra común ("ayuda", "datos"), agrégalo a validar.ambito_ignorar para no verlo más.
ambito.marcasDesdeNodos: true lo resuelve para todos, pero deja pasar preguntas de cultura general: mide con evaluar antes.`);
    }
    return 0;
  },

  explicar(dir, v, consultas) {
    if (!consultas.length) {
      console.error('Falta la consulta: pregunta-al-sitio explicar <carpeta> "consulta"');
      return 2;
    }
    const resolver = crearResolver(indiceDe(dir, v));
    const diagnosticos = consultas.map((c) => resolver.explicar(c));
    if (v['json-explicar']) console.log(JSON.stringify(diagnosticos.map(paraJson), null, 2));
    else console.log(diagnosticos.map(formatear).join('\n\n'));
    return 0;
  },

  cobertura(dir, v) {
    const carpeta = v.fuentes ?? join(dir, '..', 'fuentes');
    const { fuentes, sinNodo } = cobertura(dir, carpeta, { normalizar: v.normalizar });
    for (const s of sinNodo) console.log(`sin nodo  ${s.url}  (${s.archivo})`);
    const excluidas = fuentes.filter((x) => x.excluida).length;
    console.log(`\n${fuentes.length} fuentes con URL · ${fuentes.length - sinNodo.length - excluidas} con nodo · ${excluidas} excluidas · ${sinNodo.length} sin nodo`);
    console.log(
      v.normalizar
        ? 'URL normalizadas: sin ".html", "index.html" ni barra final.'
        : 'URL comparadas tal cual, sin barra final. Si las fuentes traen ".html" y el sitio no, usa --normalizar.',
    );
    if (sinNodo.length) {
      console.log('Regla: una fuente con URL: es un nodo con enlace igual a esa URL (excepciones en sitio.yaml > cobertura.excluir).');
    }
    return sinNodo.length ? 1 : 0;
  },

  vocabulario(dir, v) {
    const carpeta = v.fuentes ?? join(dir, '..', 'fuentes');
    const entero = (x, defecto) => (x === undefined ? defecto : Math.max(1, Number.parseInt(x, 10) || defecto));
    const sitio = leerSitio(dir);
    const excluir = [...(sitio.vocabulario?.fuentes_excluir ?? []), ...(v.excluir ?? [])];
    const fuentes = leerFuentesPorArchivo(carpeta, { excluir });
    const r = vocabulario(indiceDe(dir, v), fuentes, {
      min: entero(v.min, 5),
      minFuentes: entero(v['min-fuentes'], 2),
      largoMin: entero(v.largo, 5),
      ignorar: sitio.vocabulario?.ignorar ?? [],
      tecnicas: sitio.vocabulario?.tecnicas ?? [],
      frases: !v['sin-frases'],
    });
    const cuenta = (x) => `${x.fuentes} fuente${x.fuentes === 1 ? '' : 's'} · ${x.veces} veces`;
    const tope = entero(v.max, 100);
    const listar = (lista, linea) => {
      for (const x of lista.slice(0, tope)) console.log(linea(x));
      if (lista.length > tope) console.log(`  … y ${lista.length - tope} más (--max ${lista.length} las muestra todas)`);
    };
    listar(r.sinResultado, (s) => `sin resultado  ${s.palabra}  (${cuenta(s)})`);
    listar(r.soloEnFrase, (s) => `solo en frase  ${s.palabra}  → «${s.enFrase}»  (${cuenta(s)})`);
    if (v.cubiertas) listar(r.cubiertas, (s) => `cubierta       ${s.palabra}  (${cuenta(s)})`);
    if (r.tecnicas.length) {
      const lista = r.tecnicas.slice(0, 40).map((t) => t.palabra).join(', ');
      console.log(`técnicas       ${r.tecnicas.length}: ${lista}${r.tecnicas.length > 40 ? '…' : ''}`);
    }
    console.log(`
${fuentes.length} fuentes · ${r.total} candidatas · ${r.cubiertas.length} ya cubiertas · ${r.soloEnFrase.length} responden solo en frase · ${r.sinResultado.length} sin resultado · ${r.tecnicas.length} técnicas aparte`);
    if (r.sinResultado.length) {
      console.log('Agrega cada una a keywords o sinonimos del nodo que corresponda, crea un nodo si el tema falta, o a sitio.yaml > vocabulario.ignorar si es administrativa.');
    }
    if (r.soloEnFrase.length) console.log('Las que responden solo en frase: agrega la palabra suelta a keywords del nodo de la frase.');
    return r.sinResultado.length ? 1 : 0;
  },

  skill(dir) {
    console.log(`Guía instalada en ${instalarSkill(dir)}`);
    return 0;
  },

  iniciar(dir, v) {
    const creados = iniciarSitio(dir, { nombre: v.nombre, sitio: v.sitio });
    for (const f of creados) console.log(`creado  ${join(dir, f)}`);
    console.log(
      '\nSiguiente: deja las páginas y documentos del sitio en fuentes/, corre `pregunta-al-sitio skill`' +
        '\ny pide a Claude Code "Prepara el contenido de pregunta-al-sitio a partir de fuentes/".',
    );
    return 0;
  },

  build(dir, v) {
    // El widget se comprueba antes de escribir nada: si está viejo, build falla sin dejar medio trabajo.
    const { indice, errores, avisos, omitidos, dominios, documento } = construirIndice(dir, { borradores: v.borradores });
    // El documento local (sitio: localhost) lleva el widget dentro, así que también lo necesita.
    const widget = v.widget || documento ? widgetAlDia() : null;
    const html = documento ? join(dirname(resolve(v.salida ?? join(dir, 'indice.json'))), 'index.html') : null;
    if (html && existsSync(html) && !readFileSync(html, 'utf8').includes(MARCA)) {
      console.error(`ERROR  ${html} existe y no lo generó pregunta-al-sitio: no se reemplaza. Usa otra --salida.`);
      return 1;
    }
    for (const e of errores) console.error(`ERROR  ${e}`);
    for (const a of avisos) console.log(`aviso  ${a}`);
    const salida = v.salida ?? join(dir, 'indice.json');
    mkdirSync(dirname(resolve(salida)), { recursive: true });
    writeFileSync(salida, `${JSON.stringify(indice)}\n`);
    console.log(`${indice.nodos.length} nodos en el chat · versión ${indice.version} · ${salida}`);
    if (omitidos) {
      console.log(`${omitidos} enlace(s) omitido(s) por estar fuera de ${dominios.join(', ') || 'las rutas del sitio (falta sitio)'} · detalle: pregunta-al-sitio validar`);
    }
    if (widget && v.widget) {
      const destino = join(dirname(resolve(salida)), 'pregunta-al-sitio.js');
      copyFileSync(widget.ruta, destino);
      console.log(`widget ${widget.empaquetado ? 'empaquetado y ' : ''}copiado en ${destino}`);
    }
    if (documento) {
      const pagina = paginaLocal({ indice, nodos: documento.secciones, sitio: leerSitio(dir), widget: readFileSync(widget.ruta, 'utf8'), url: documento.url });
      writeFileSync(html, pagina);
      console.log(`documento local (sitio: localhost): ${documento.secciones.length} secciones · ${html}`);
    }
    return errores.length ? 1 : 0;
  },

  validar(dir, v) {
    const { errores, avisos, nodos } = validarSitio(dir);
    for (const e of errores) console.error(`ERROR  ${e}`);
    if (!v.silencioso) for (const a of avisos) console.log(`aviso  ${a}`);
    const aprobados = nodos.filter((n) => n.estado === 'aprobado').length;
    console.log(`\n${nodos.length} nodos (${aprobados} aprobados, ${nodos.length - aprobados} en borrador) · ${errores.length} errores · ${avisos.length} avisos`);
    return errores.length ? 1 : 0;
  },

  evaluar(dir, v) {
    const datos = indiceDe(dir, v);
    const consultas = cargarPreguntas(v.preguntas ?? join(dir, 'preguntas.yaml'));
    const revision = revisarPreguntas(consultas, datos);
    for (const e of revision.errores) console.error(`ERROR  ${e}`);
    for (const a of revision.avisos) console.log(`aviso  ${a}`);
    if (revision.errores.length) return 1;
    if (revision.avisos.length) console.log('');
    const s = evaluar(datos, consultas);
    const objetivo = objetivoDe(dir);
    const propio = objetivo.falsoRechazo !== OBJETIVO.falsoRechazo || objetivo.fuga !== OBJETIVO.fuga;
    console.log(`Índice ${s.version} · ${datos.nodos.length} nodos · ajuste ${s.tamanos.ajuste} · validación ${s.tamanos.validacion}\n`);
    if (propio) console.log(`Objetivo del sitio: falso rechazo ≤ ${p(objetivo.falsoRechazo)} · fuga ≤ ${p(objetivo.fuga)}\n`);
    console.log(`Validación: ${resumen(s.validacion)}`, cumple(s.validacion, objetivo) ? '· cumple' : '· NO cumple');
    console.log(`Ajuste:     ${resumen(s.ajuste)}`);
    console.log(`Intervalos de validación (Wilson 95 %): ${intervalos(s.validacion)}`);
    for (const a of s.avisos) console.log(`aviso  ${a}`);
    const adv = s.adversarias;
    if (adv.n) {
      console.log(`\nVisitantes del sitio (validación sin ajena ni fuera): ${resumen(s.visitantes)}`);
      const detalle = Object.entries(adv.porTipo).filter(([, x]) => x.n).map(([t, x]) => `${t} ${x.respondidas} de ${x.n}`).join(' · ');
      console.log(`Adversarias o curiosas (ajena y fuera, n ${adv.n}): responde con un nodo ${adv.respondidas} (${p(adv.respondidas / adv.n)}) · ${detalle}`);
    }
    if (s.porFamilia) {
      console.log('\nValidación por familia de nodo (config.tipos):');
      for (const [fam, m] of Object.entries(s.porFamilia)) console.log(`  ${fam.padEnd(9)} n ${String(m.n).padStart(3)} · ${resumen(m)}`);
    }
    if (s.segundaVuelta) {
      console.log(`Resueltas en la segunda vuelta (nodos de respaldo): validación ${s.segundaVuelta.validacion} · ajuste ${s.segundaVuelta.ajuste}`);
    }
    console.log('\nValidación por tipo:');
    for (const [t, m] of Object.entries(s.validacionPorTipo)) {
      console.log(`  ${t.padEnd(12)} n ${String(m.n).padStart(3)} · acierto ${p(m.aciertoTotal)} · top-3 ${p(m.top3)}`);
    }
    console.log(`\nFuga sin detector de ámbito (solo puntaje): ${p(s.fugaSinDetector)}`);
    if (s.seguimiento.n) {
      console.log(`Seguimiento (${s.seguimiento.n}, fuera de las métricas: el chat responde sin contexto): acierto ${p(s.seguimiento.acierto)}`);
    }
    const linea = (e) => `  [${e.tipo}] "${e.consulta}" → ${e.zona} ${e.obtenido.join(', ')} (esperado ${e.esperado.join(' | ')})`;
    // Los de ajuste son los que se corrigen; los de validación muestran cuánto generaliza.
    console.log(`\nErrores en ajuste (${s.erroresAjuste.length}):`);
    for (const e of s.erroresAjuste) console.log(linea(e));
    const deVisitantes = s.errores.filter((e) => !esAdversaria(e));
    const deAdversarias = s.errores.filter((e) => esAdversaria(e));
    console.log(`\nErrores en validación (${s.errores.length}${deAdversarias.length ? `: ${deVisitantes.length} de visitantes, ${deAdversarias.length} de adversarias` : ''}):`);
    for (const e of deVisitantes) console.log(linea(e));
    if (deAdversarias.length) {
      console.log('  — adversarias o curiosas (ajena, fuera) —');
      for (const e of deAdversarias) console.log(linea(e));
    }
    const t = s.medicion;
    console.log(
      `\nÍndice ${(t.indice / 1024).toFixed(1)} KB (${(t.indiceGz / 1024).toFixed(1)} KB gzip) · carga ${t.carga.toFixed(1)} ms` +
        ` · consulta ${t.consulta.toFixed(3)} ms · móvil est. ${(t.carga * FACTOR_MOVIL).toFixed(0)} ms / ${(t.consulta * FACTOR_MOVIL).toFixed(2)} ms`,
    );
    if (v.json) writeFileSync(v.json, JSON.stringify(s, null, 2));
    return cumple(s.validacion, objetivo) ? 0 : 1;
  },

  calibrar(dir, v) {
    const datos = indiceDe(dir, v);
    const maxFalsoRechazo = v['max-falso-rechazo'] === undefined ? null : porcentaje(v['max-falso-rechazo']);
    const objetivo = objetivoDe(dir, OBJETIVO_CALIBRACION);
    if (v['peso-fuga'] !== undefined) {
      objetivo.pesoFuga = Number(String(v['peso-fuga']).replace(',', '.'));
      if (!(objetivo.pesoFuga >= 0 && objetivo.pesoFuga <= 10)) throw new Error(`valor inválido: --peso-fuga ${v['peso-fuga']} (0 a 10)`);
    }
    const r = calibrar(datos, cargarPreguntas(v.preguntas ?? join(dir, 'preguntas.yaml')), { objetivo, maxFalsoRechazo });
    console.log('motor', JSON.stringify(r.config.motor));
    console.log('zonas', JSON.stringify(r.config.zonas));
    console.log(`Escala del puntaje: ${r.escala.toFixed(2)}`);
    console.log(
      r.Mu
        ? `Zona media con un candidato claro (Mu ${r.Mu}): responde directo cuando el segundo puntúa ${p(1 - r.Mu)} o menos del primero · pasan de media a alta: ${r.promovidas.validacion} en validación y ${r.promovidas.ajuste} en ajuste, ${p(r.promovidas.precision)} bien respondidas`
        : `Zona media con un candidato claro (Mu): ningún valor responde bien lo que promovería (mínimo ${p(OBJETIVO.precisionAlta)}) o la fuga empeoraría; se mantiene "¿Te refieres a…?"`,
    );
    console.log(`Ajuste (${r.ajuste.n}): ${resumen(r.ajuste.metricas)}`);
    console.log(`Validación (${r.validacion.n}): ${resumen(r.validacion.metricas)}`, cumple(r.validacion.metricas) ? '· cumple' : '· NO cumple');
    const peso = r.pesoFuga ?? 1;
    console.log(`\nCompromiso falso rechazo / fuga por umbral Cm (falso rechazo ≤ ${p(r.objetivo.falsoRechazo)}, fuga ≤ ${p(r.objetivo.fuga)}; costo = falso rechazo + ${peso} × fuga${r.pesoFuga === null ? ', criterio de siempre: acierto total' : ', se elige el menor'}):`);
    console.log('  Cm    ajuste: f. rechazo  fuga  costo   · validación: f. rechazo  fuga  costo');
    for (const c of r.compromiso) {
      const col = (x) => p(x).padStart(6);
      console.log(`  ${c.Cm.toFixed(2)}          ${col(c.ajuste.falsoRechazo)} ${col(c.ajuste.fuga)} ${col(c.ajuste.costo)}   ·             ${col(c.validacion.falsoRechazo)} ${col(c.validacion.fuga)} ${col(c.validacion.costo)}${c.elegido ? '  ← elegido' : ''}`);
    }
    console.log(`
Intervalos de validación (Wilson 95 %): ${intervalos(r.validacion.metricas)}`);
    for (const a of r.avisos) console.log(`aviso  ${a}`);
    console.log(`Normalización por largo de consulta: ${r.config.normaPorTerminos ? 'sí' : 'no'} · saturación en preguntas: ${r.config.motor.tfLog?.length ? 'sí' : 'no'}`);
    const s = r.sintetica;
    console.log(`
Comprobación sintética (título corto y primera keyword de cada nodo): ${s.aContacto.length} de ${s.total} terminan en contacto`);
    for (const x of s.aContacto) console.log(`  "${x.consulta}" (${x.nodo})`);
    if (r.validacion.metricas.falsoRechazo > r.objetivo.falsoRechazo) {
      console.log(`Ningún umbral deja el falso rechazo de validación bajo ${p(r.objetivo.falsoRechazo)}: revisa los errores con evaluar.`);
    }
    if (v.escribir) {
      const ruta = join(dir, 'sitio.yaml');
      // parseDocument conserva los comentarios del archivo.
      const doc = parseDocument(existsSync(ruta) ? readFileSync(ruta, 'utf8') : '{}');
      doc.setIn(['config', 'motor'], doc.createNode(r.config.motor));
      doc.setIn(['config', 'zonas'], doc.createNode(r.config.zonas));
      doc.setIn(['config', 'normaPorTerminos'], r.config.normaPorTerminos);
      writeFileSync(ruta, doc.toString({ lineWidth: 0 }));
      console.log(`config escrita en ${ruta}; vuelve a correr build`);
    }
    return 0;
  },
};

export function main(argv = process.argv.slice(2)) {
  // En `explicar`, --json es un interruptor (en evaluar recibe una ruta): se traduce antes de leer los argumentos.
  if (argv[0] === 'explicar') argv = argv.map((a) => (a === '--json' ? '--json-explicar' : a));
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPCIONES, allowPositionals: true });
  } catch (e) {
    console.error(e.message);
    return 2;
  }
  const [comando, dir = '.', ...resto] = parsed.positionals;
  if (parsed.values.ayuda || !comando) {
    console.log(AYUDA);
    return comando || parsed.values.ayuda ? 0 : 2;
  }
  if (!Object.hasOwn(comandos, comando)) {
    console.error(`Comando desconocido: ${comando}\n\n${AYUDA}`);
    return 2;
  }
  try {
    return comandos[comando](dir, parsed.values, resto);
  } catch (e) {
    console.error(`ERROR  ${e.message}`);
    return 1;
  }
}

// vocabulario: palabras frecuentes de las fuentes que el chat no responde.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contarPalabras, contarFrases, leerFuentes, leerFuentesPorArchivo, limpiarFuente, vocabulario, globARegex } from '../../cli/vocabulario.mjs';

const BIN = fileURLToPath(new URL('../../cli/bin.mjs', import.meta.url));

function proyecto(sitio = 'nombre: Prueba\n') {
  const raiz = mkdtempSync(join(tmpdir(), 'pas-voc-'));
  const contenido = join(raiz, 'contenido');
  mkdirSync(join(contenido, 'nodos'), { recursive: true });
  mkdirSync(join(raiz, 'fuentes'), { recursive: true });
  writeFileSync(join(contenido, 'sitio.yaml'), sitio);
  writeFileSync(
    join(contenido, 'nodos', 'ruido.md'),
    `---\nid: ruido\ntipo: tema\ntitulo: Ruido y vibraciones\nrespuesta_corta: El ruido proviene de la maquinaria y de las tronaduras del proyecto.\npreguntas:\n  - ¿Habrá ruido?\n  - ¿Hay vibraciones?\nkeywords: [ruido, vibraciones]\nestado: aprobado\n---\n`,
  );
  const imagen = '![Image](data:image/png;base64,' + 'iVBORw0KGgo'.repeat(200) + ')';
  writeFileSync(
    join(contenido, '..', 'fuentes', 'doc.md'),
    `${imagen}\nURL: https://sitio.cl/evento\n` +
      'Ruido ruido. '.repeat(3) +
      'Evento. '.repeat(6) +
      'Aviso. '.repeat(2),
  );
  return { raiz, contenido, fuentes: join(raiz, 'fuentes') };
}

test('contarPalabras ignora stopwords, palabras cortas y signos', () => {
  const c = contarPalabras('El evento del evento; la AUTORIDAD y el ruido. Otra vez el evento, 123 y sí.');
  assert.equal(c.get('evento'), 3);
  assert.equal(c.get('autoridad'), 1);
  assert.ok(!c.has('123') && !c.has('del') && !c.has('si'));
});

test('leerFuentes quita imágenes base64 y enlaces', () => {
  const p = proyecto();
  const t = leerFuentes(p.fuentes);
  assert.ok(!/base64|iVBOR|https?:/.test(t));
  assert.match(t, /Ruido ruido/);
});

test('lista las palabras frecuentes sin resultado y respeta ignorar y min', () => {
  const p = proyecto();
  const datos = JSON.parse(
    JSON.stringify({
      nodos: [{ id: 'ruido', tipo: 'tema', titulo: 'Ruido y vibraciones', preguntas: ['¿Habrá ruido?'], keywords: ['ruido'], sinonimos: [], aristas: [] }],
    }),
  );
  const texto = leerFuentes(p.fuentes);
  const r = vocabulario(datos, texto, { min: 5, minFuentes: 1, frases: false });
  assert.deepEqual(r.sinResultado.map((x) => x.palabra), ['evento'], '"ruido" responde; "aviso" aparece menos de 5 veces');
  assert.equal(r.sinResultado[0].veces, 6);
  assert.deepEqual(vocabulario(datos, texto, { min: 5, minFuentes: 1, frases: false, ignorar: ['evento'] }).sinResultado, []);
  assert.ok(vocabulario(datos, texto, { min: 2, minFuentes: 1, frases: false }).sinResultado.some((x) => x.palabra === 'aviso'));
});

test('comando vocabulario: sale con 1 si hay palabras sin resultado y con 0 al cubrirlas', () => {
  const p = proyecto();
  const correr = () => spawnSync(process.execPath, [BIN, 'vocabulario', p.contenido, '--fuentes', p.fuentes, '--min-fuentes', '1', '--sin-frases'], { encoding: 'utf8' });
  let r = correr();
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /sin resultado {2}evento {2}\(1 fuente · 6 veces\)/);
  writeFileSync(join(p.contenido, 'sitio.yaml'), 'nombre: Prueba\nvocabulario:\n  ignorar: [evento]\n');
  r = correr();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /0 sin resultado/);
});

// ---- Fuentes grandes: document frequency, código, exclusiones, técnicas y frases ----

const nodoDe = (id, titulo, keywords) => ({ id, tipo: 'tema', titulo, preguntas: [`¿${titulo}?`], keywords, sinonimos: [], aristas: [] });
const datosSinteticos = { nodos: [nodoDe('formulas', 'Campos calculados', ['campo calculado', 'formula']), nodoDe('ruido', 'Ruido', ['ruido'])] };
const fuente = (archivo, texto) => ({ archivo, texto });

test('ordena por fuentes distintas, no por frecuencia bruta', () => {
  const fuentes = [
    fuente('a.md', 'Caudal caudal caudal caudal caudal caudal caudal caudal caudal caudal. Tronadura. Tronadura.'),
    fuente('b.md', 'La tronadura afecta. Tronadura de noche. Tronadura diaria. Tronadura.'),
    fuente('c.md', 'Tronadura programada.'),
  ];
  const r = vocabulario(datosSinteticos, fuentes, { min: 2, minFuentes: 1, frases: false, maxFuentes: 1 });
  assert.deepEqual(r.sinResultado.map((x) => x.palabra), ['tronadura', 'caudal'], 'tronadura: 3 fuentes; caudal: 1 fuente aunque se repita más');
  assert.equal(r.sinResultado[0].fuentes, 3);
});

test('--min-fuentes descarta lo que está en una sola fuente', () => {
  const fuentes = [fuente('a.md', 'Caudal '.repeat(9)), fuente('b.md', 'Tronadura. '.repeat(3)), fuente('c.md', 'Tronadura. '.repeat(3))];
  const r = vocabulario(datosSinteticos, fuentes, { min: 5, minFuentes: 2, frases: false, maxFuentes: 1 });
  assert.deepEqual(r.sinResultado.map((x) => x.palabra), ['tronadura']);
});

test('limpiarFuente quita bloques de código, identificadores, rutas y tablas de rutas', () => {
  const texto = [
    'La tronadura ocurre de día.',
    '```php',
    'class Evaporacion extends Base { public function calcular() {} }',
    '```',
    'Se usa `vaporizador` en línea y SchemaSynchronizer::sincronizar() con dataAccess y snake_case_valor.',
    '| src/Entity/Pozo.php | Entidad del pozo |',
    '├── packages/nucleo',
    '| Concepto | Explicación del bombeo |',
    'Mira docs/03-capa-acceso.md y composer.json.',
  ].join('\n');
  const limpio = limpiarFuente(texto);
  for (const fuera of ['Evaporacion', 'calcular', 'vaporizador', 'SchemaSynchronizer', 'sincronizar', 'dataAccess', 'snake_case_valor', 'Pozo', 'nucleo', 'docs/03', 'composer']) {
    assert.ok(!limpio.includes(fuera), `${fuera} debería quitarse: ${limpio}`);
  }
  assert.match(limpio, /tronadura/);
  assert.match(limpio, /bombeo/, 'una tabla de prosa se conserva');
});

test('palabras en inglés de código van aparte como técnicas, y el sitio puede agregar las suyas', () => {
  const fuentes = [fuente('a.md', 'Entity entity entity. Bombeo bombeo. Sprint sprint.'), fuente('b.md', 'Entity entity. Bombeo bombeo. Sprint sprint.')];
  const r = vocabulario(datosSinteticos, fuentes, { min: 2, frases: false, maxFuentes: 1 });
  assert.deepEqual(r.tecnicas.map((x) => x.palabra), ['entity']);
  assert.ok(!r.sinResultado.some((x) => x.palabra === 'entity'));
  const r2 = vocabulario(datosSinteticos, fuentes, { min: 2, frases: false, maxFuentes: 1, tecnicas: ['sprint'] });
  assert.deepEqual(r2.tecnicas.map((x) => x.palabra).sort(), ['entity', 'sprint']);
  assert.deepEqual(r2.sinResultado.map((x) => x.palabra), ['bombeo']);
});

test('incluye frases de dos palabras y "A de B"', () => {
  const f = contarFrases('Las reglas de selección fijan el campo calculado. El campo calculado. Reglas de selección.');
  assert.equal(f.get('campo calculado'), 2);
  assert.equal(f.get('reglas de seleccion'), 2);
  assert.ok(!f.has('selecci\u00f3n el'));
});

test('distingue sin resultado, responde solo en frase y ya cubierta', () => {
  const fuentes = [
    fuente('a.md', 'El campo calculado resuelve. Un campo calculado nuevo. El ruido molesta. Ruido ruido. Bombeo constante. Bombeo.'),
    fuente('b.md', 'Cada campo calculado. Campo calculado de nuevo. Ruido alto. Bombeo. Bombeo. Calculado.'),
  ];
  const r = vocabulario(datosSinteticos, fuentes, { min: 2, minFuentes: 2, maxFuentes: 1 });
  const nombres = (l) => l.map((x) => x.palabra);
  assert.ok(nombres(r.cubiertas).includes('ruido'), 'un nodo responde "ruido"');
  assert.ok(nombres(r.cubiertas).includes('campo calculado'), 'la frase tiene nodo');
  assert.ok(nombres(r.sinResultado).includes('bombeo'));
  assert.ok(!nombres(r.sinResultado).includes('ruido'));
});

test('globARegex y exclusión de fuentes no públicas', () => {
  assert.ok(globARegex('internas/**').test('internas/a/b.md'));
  assert.ok(globARegex('*.borrador.md').test('docs/x.borrador.md'));
  assert.ok(globARegex('00-decisiones*').test('00-decisiones-y-contrapuntos.md'));
  assert.ok(!globARegex('internas/*').test('internas/a/b.md'));
  const p = proyecto();
  mkdirSync(join(p.fuentes, 'internas'), { recursive: true });
  writeFileSync(join(p.fuentes, 'internas', 'secreto.md'), 'Confidencial. '.repeat(8));
  assert.ok(leerFuentesPorArchivo(p.fuentes).some((f) => f.archivo === 'internas/secreto.md'));
  assert.ok(!leerFuentesPorArchivo(p.fuentes, { excluir: ['internas/**'] }).some((f) => f.archivo === 'internas/secreto.md'));
  const correr = (...extra) => spawnSync(process.execPath, [BIN, 'vocabulario', p.contenido, '--fuentes', p.fuentes, '--min-fuentes', '1', '--sin-frases', ...extra], { encoding: 'utf8' });
  assert.match(correr().stdout, /confidencial/);
  assert.doesNotMatch(correr('--excluir', 'internas/**').stdout, /confidencial/);
  writeFileSync(join(p.contenido, 'sitio.yaml'), 'nombre: Prueba\nvocabulario:\n  fuentes_excluir: [internas/**]\n');
  assert.doesNotMatch(correr().stdout, /confidencial/);
});

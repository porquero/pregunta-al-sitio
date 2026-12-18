// Objetivo del sitio: validar > objetivo (falso_rechazo_max, fuga_max, peso_fuga), calibración ponderada y
// separación de las consultas adversarias en evaluar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDocument } from 'yaml';
import { calibrar, claveZonas } from '../../cli/evaluacion/calibrar.mjs';
import { evaluar } from '../../cli/evaluacion/evaluar.mjs';
import { objetivoDeSitio, erroresObjetivo, costo, OBJETIVO, OBJETIVO_CALIBRACION, esAdversaria } from '../../cli/evaluacion/metricas.mjs';
import { cargarIndice, cargarPreguntas, particion, medibles, FIXTURE_PLAYA } from '../../cli/evaluacion/datos.mjs';

const BIN = fileURLToPath(new URL('../../cli/bin.mjs', import.meta.url));
const m = (falsoRechazo, fuga) => ({ falsoRechazo, fuga, precisionAlta: 1, aciertoTotal: 0.9, top1: 0.9, altas: 0.4 });

test('objetivoDeSitio toma lo declarado y deja el resto', () => {
  assert.deepEqual(objetivoDeSitio({}), OBJETIVO);
  const o = objetivoDeSitio({ validar: { objetivo: { falso_rechazo_max: '3%', fuga_max: 0.2, peso_fuga: 0.25 } } });
  assert.equal(o.falsoRechazo, 0.03);
  assert.equal(o.fuga, 0.2);
  assert.equal(o.pesoFuga, 0.25);
  assert.equal(o.top3, OBJETIVO.top3);
  assert.equal('pesoFuga' in objetivoDeSitio({ validar: { objetivo: { fuga_max: 0.2 } } }), false);
  assert.equal(objetivoDeSitio({ validar: { objetivo: { falso_rechazo_max: 0.1 } } }, OBJETIVO_CALIBRACION).precisionAlta, 0.99);
});

test('erroresObjetivo rechaza claves y rangos inválidos', () => {
  assert.deepEqual(erroresObjetivo({}), []);
  assert.deepEqual(erroresObjetivo({ validar: { objetivo: { falso_rechazo_max: 0.05, fuga_max: '3%', peso_fuga: 0.25 } } }), []);
  assert.match(erroresObjetivo({ validar: { objetivo: { fuga_maxima: 1 } } })[0], /fuga_maxima no existe/);
  assert.match(erroresObjetivo({ validar: { objetivo: { falso_rechazo_max: 5 } } })[0], /entre 0 y 1/);
  assert.match(erroresObjetivo({ validar: { objetivo: { peso_fuga: -1 } } })[0], /peso_fuga/);
  assert.match(erroresObjetivo({ validar: { objetivo: [1] } })[0], /objeto/);
});

test('el peso de la fuga cambia qué configuración de zonas se prefiere', () => {
  const objetivo = { ...OBJETIVO_CALIBRACION, falsoRechazo: 0.2, fuga: 0.2, precisionAlta: 0 };
  const estricta = m(0.1, 0.01); // rechaza más al visitante, casi no deja pasar
  const abierta = m(0.02, 0.1); // deja pasar más, rechaza poco
  const gana = (peso) => (claveZonas(abierta, abierta, objetivo, peso).some((x, i) => x !== claveZonas(estricta, estricta, objetivo, peso)[i]) ? comparar(claveZonas(abierta, abierta, objetivo, peso), claveZonas(estricta, estricta, objetivo, peso)) : 0);
  function comparar(a, b) {
    for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 1e-9) return a[i] - b[i];
    return 0;
  }
  assert.ok(Math.abs(costo(abierta, 1) - 0.12) < 1e-9 && Math.abs(costo(estricta, 1) - 0.11) < 1e-9);
  assert.ok(gana(1) < 0, 'con peso 1 gana la estricta (costo 0,11 frente a 0,12)');
  assert.ok(gana(0.25) > 0, 'con peso 0,25 gana la abierta (0,045 frente a 0,1025)');
  assert.ok(gana(0) > 0);
});

test('sin peso_fuga la calibración conserva su criterio de siempre', () => {
  const r = calibrar(cargarIndice(), cargarPreguntas());
  assert.deepEqual(r.config.zonas, { Ta: 1, Ca: 0.5, Ma: 0, Tm: 0.3, Cm: 0.2 });
  assert.equal(r.pesoFuga, null);
});

test('con un peso bajo y fuga permitida, calibrar rechaza menos al visitante sin pasar su máximo de fuga', () => {
  const normal = calibrar(cargarIndice(), cargarPreguntas());
  const objetivo = { ...OBJETIVO_CALIBRACION, falsoRechazo: 0.05, fuga: 0.5, pesoFuga: 0.05 };
  const abierta = calibrar(cargarIndice(), cargarPreguntas(), { objetivo });
  assert.equal(abierta.pesoFuga, 0.05);
  assert.ok(abierta.ajuste.metricas.falsoRechazo <= normal.ajuste.metricas.falsoRechazo + 1e-9);
  assert.ok(abierta.ajuste.metricas.fuga <= 0.5);
  assert.ok(abierta.compromiso.every((c) => 'costo' in c.ajuste && 'costo' in c.validacion));
});

test('evaluar separa las consultas adversarias de los visitantes', () => {
  const consultas = cargarPreguntas();
  const s = evaluar(cargarIndice(), consultas, { medicion: false });
  const { validacion } = particion(medibles(consultas));
  const adversarias = validacion.filter(esAdversaria).length;
  assert.equal(s.adversarias.n, adversarias);
  assert.equal(s.visitantes.n, validacion.length - adversarias);
  assert.equal(s.adversarias.porTipo.ajena.n + s.adversarias.porTipo.fuera.n, adversarias);
  assert.ok(s.adversarias.respondidas <= adversarias);
});

function copia() {
  const dir = mkdtempSync(join(tmpdir(), 'pas-objetivo-'));
  cpSync(FIXTURE_PLAYA, dir, { recursive: true });
  return dir;
}
const correr = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });

/** Escribe validar.objetivo en el sitio.yaml de la copia, conservando lo demás. */
function declarar(dir, objetivo) {
  const ruta = join(dir, 'sitio.yaml');
  const doc = parseDocument(readFileSync(ruta, 'utf8'));
  doc.setIn(['validar', 'objetivo'], doc.createNode(objetivo));
  writeFileSync(ruta, doc.toString({ lineWidth: 0 }));
}

test('validar da error con un objetivo inválido', () => {
  const dir = copia();
  assert.equal(correr('validar', dir).status, 0);
  declarar(dir, { peso_fuga: -2 });
  const malo = correr('validar', dir);
  assert.equal(malo.status, 1, malo.stdout + malo.stderr);
  assert.match(malo.stderr, /validar\.objetivo\.peso_fuga/);
  declarar(dir, { falso_rechazo_max: 0.08, fuga_max: 0.2, peso_fuga: 0.25 });
  assert.equal(correr('validar', dir).status, 0);
});

test('el comando evaluar imprime el objetivo propio y las dos lecturas', () => {
  const dir = copia();
  declarar(dir, { falso_rechazo_max: 0.08, fuga_max: 0.2 });
  const r = correr('evaluar', dir);
  assert.match(r.stdout, /Objetivo del sitio: falso rechazo ≤ 8\.0% · fuga ≤ 20\.0%/);
  assert.match(r.stdout, /Visitantes del sitio/);
  assert.match(r.stdout, /Adversarias o curiosas/);
});

test('calibrar usa el objetivo del sitio y --peso-fuga', () => {
  const dir = copia();
  declarar(dir, { falso_rechazo_max: 0.08, fuga_max: 0.2, peso_fuga: 0.25 });
  const r = correr('calibrar', dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /falso rechazo ≤ 8\.0%, fuga ≤ 20\.0%; costo = falso rechazo \+ 0\.25 × fuga, se elige el menor/);
  const r2 = correr('calibrar', dir, '--peso-fuga', '0.5');
  assert.match(r2.stdout, /costo = falso rechazo \+ 0\.5 × fuga/);
  assert.notEqual(correr('calibrar', dir, '--peso-fuga', '-3').status, 0);
});

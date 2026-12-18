// explicar: el diagnóstico reutiliza el resolvedor y su causa coincide con la zona real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { crearResolver } from '../../src/motor/resolver.js';
import { causaDe, formatear } from '../../src/motor/explicar.js';
import { cargarIndice, cargarPreguntas, FIXTURE_PLAYA } from '../../cli/evaluacion/datos.mjs';

const r = crearResolver(cargarIndice());
const consultas = cargarPreguntas().map((p) => p.consulta ?? p.pregunta ?? p.texto).filter(Boolean);

test('explicar coincide con resolver en zona, nodos y señales', () => {
  assert.ok(consultas.length > 10);
  for (const c of consultas) {
    const e = r.explicar(c);
    const x = r.resolver(c);
    assert.equal(e.resultado.zona, x.zona, c);
    assert.deepEqual(e.resultado.nodos, x.nodos, c);
    assert.deepEqual(e.resultado.senales, x.senales, c);
  }
});

test('el desglose por campo suma el puntaje sin la frase', () => {
  const e = r.explicar('hosting empresarial');
  assert.ok(e.nodos.length);
  for (const n of e.nodos) {
    const suma = Object.values(n.campos).reduce((a, b) => a + b, 0) + n.frase;
    assert.ok(Math.abs(suma - n.base) < 1e-9, `${n.id}: ${suma} vs ${n.base}`);
  }
});

test('la causa nombra la regla que decidió', () => {
  const generica = r.explicar('que es el clima');
  assert.equal(generica.resultado.zona, 'baja');
  assert.match(causaDe(generica), /fuera de ámbito/);
  const derivada = r.explicar('trabaja con nosotros empleo');
  if (derivada.ambito.tipo === 'derivar') assert.match(causaDe(derivada), /tema derivado/);
  const zonas = new Set();
  for (const c of consultas) {
    const e = r.explicar(c);
    zonas.add(e.resultado.zona);
    const causa = causaDe(e);
    assert.ok(causa.length > 10, c);
    if (e.ambito.tipo === 'sitio' || e.ambito.tipo === 'neutro') assert.match(causa, new RegExp(`zona ${e.resultado.zona}|ningún nodo`), c);
  }
  assert.ok(zonas.has('alta') && zonas.has('baja'));
});

test('formatear incluye términos, ámbito, señales y causa', () => {
  const texto = formatear(r.explicar('hosting empresarial'));
  for (const parte of ['Términos:', 'Ámbito:', 'Nodos (BM25F', 'Señales:', 'Zona:', 'Causa:']) assert.ok(texto.includes(parte), parte);
});

test('el comando acepta varias consultas y --json', () => {
  const bin = fileURLToPath(new URL('../../cli/bin.mjs', import.meta.url));
  const correr = (...a) => spawnSync(process.execPath, [bin, 'explicar', FIXTURE_PLAYA, ...a], { encoding: 'utf8' });
  const texto = correr('hosting', 'que es el clima');
  assert.equal(texto.status, 0, texto.stderr);
  assert.equal((texto.stdout.match(/^Consulta:/gm) ?? []).length, 2);
  const json = JSON.parse(correr('hosting', '--json').stdout);
  assert.equal(json[0].consulta, 'hosting');
  assert.ok(json[0].causa);
  assert.equal(correr().status, 2);
});

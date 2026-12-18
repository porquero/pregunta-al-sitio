// Huecos del detector de ámbito: preguntas de ejemplo y plantillas genéricas sobre los términos de los nodos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { huecosAmbito, preguntasEnGeneral, avisosHuecosAmbito, PLANTILLAS } from '../../cli/huecos-ambito.mjs';
import { FIXTURE_PLAYA } from '../../cli/evaluacion/datos.mjs';
import { leerSitio, leerNodos } from '../../cli/contenido/leer.mjs';

const nodo = (id, titulo, keywords = [], preguntas = [], extra = {}) => ({ id, titulo, keywords, sinonimos: [], preguntas, ...extra });
const nodos = [
  nodo('formulas', 'Fórmulas', ['fórmula', 'campo calculado'], ['¿Cómo funcionan las fórmulas?', '¿Cuánto cuestan?']),
  nodo('tableros', 'Tableros', ['tablero'], ['¿Qué es un tablero?']),
  nodo('permisos', 'Permisos', ['rol', 'sistema']),
  nodo('costos', 'Costos', ['precio', 'sistema']),
  nodo('datos', 'Datos', ['respaldo', 'sistema']),
  nodo('reglas', 'Reglas', ['regla', 'sistema']),
  nodo('saludo', 'Hola', ['hola'], [], { tipo: 'saludo' }),
];
const base = { ambito: { genericas: ['que es', 'como funciona', 'como funcionan'], marcas: ['tablero'] } };

test('una pregunta de ejemplo con fórmula genérica sin marca es un hueco', () => {
  const huecos = preguntasEnGeneral(base, nodos);
  assert.deepEqual(huecos.map((h) => h.nodo), ['formulas']);
  assert.equal(huecos[0].pregunta, '¿Cómo funcionan las fórmulas?');
  assert.deepEqual(huecos[0].genericas, ['como funcionan']);
});

test('con la marca en ambito.marcas el hueco desaparece', () => {
  const sitio = { ambito: { ...base.ambito, marcas: ['tablero', 'formulas'] } };
  assert.deepEqual(preguntasEnGeneral(sitio, nodos), []);
  assert.deepEqual(avisosHuecosAmbito(sitio, nodos), []);
});

test('las plantillas encuentran los términos de nodo que caerían en general', () => {
  const huecos = huecosAmbito(base, nodos);
  const terminos = huecos.map((h) => h.termino);
  assert.ok(terminos.includes('fórmula') && terminos.includes('campo calculado'));
  assert.ok(!terminos.includes('tablero'), 'una marca no es hueco');
  assert.ok(!terminos.includes('hola'), 'el saludo no aporta');
  assert.ok(!terminos.includes('sistema'), 'una palabra repartida en muchos nodos no se sugiere');
  // "¿Para qué sirve X?" no calza con las genéricas de este sitio, así que no cuenta.
  assert.equal(huecos.find((h) => h.termino === 'fórmula').consultas.length, PLANTILLAS.length - 1);
});

test('validar.ambito_ignorar silencia una palabra común', () => {
  const sitio = { ambito: base.ambito, validar: { ambito_ignorar: ['fórmula', 'campo calculado', 'fórmulas'] } };
  assert.ok(!huecosAmbito(sitio, nodos).some((h) => /f[óo]rmula|calculado/i.test(h.termino)));
});

test('validar avisa de la pregunta de ejemplo', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pas-huecos-'));
  cpSync(FIXTURE_PLAYA, dir, { recursive: true });
  const ruta = join(dir, 'nodos', 'agente-conversacional.md');
  writeFileSync(ruta, readFileSync(ruta, 'utf8').replace('preguntas:\n', 'preguntas:\n  - ¿Qué es un unicornio de mármol?\n'));
  const bin = fileURLToPath(new URL('../../cli/bin.mjs', import.meta.url));
  const r = spawnSync(process.execPath, [bin, 'validar', dir], { encoding: 'utf8' });
  assert.match(r.stdout, /agente-conversacional: su pregunta de ejemplo "¿Qué es un unicornio de mármol\?" iría a contacto/);
});

test('el contenido de Playa no da avisos de ámbito', () => {
  const sitio = leerSitio(FIXTURE_PLAYA);
  const { nodos: ns } = leerNodos(FIXTURE_PLAYA);
  assert.deepEqual(avisosHuecosAmbito(sitio, ns), []);
});

test('el comando ambito informa y sale con 0', () => {
  const bin = fileURLToPath(new URL('../../cli/bin.mjs', import.meta.url));
  const r = spawnSync(process.execPath, [bin, 'ambito', FIXTURE_PLAYA], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Preguntas de ejemplo de los nodos que irían a contacto: 0/);
  assert.match(r.stdout, /Términos de nodo con plantilla genérica/);
});

// marcasDesdeNodos: los términos de los nodos cuentan como marca cuando hay una fórmula genérica.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearTerminos } from '../../src/motor/normalizar.js';
import { prepararAmbito, clasificarAmbito, terminosGenericos, terminosDeNodos } from '../../src/motor/ambito.js';
import { avisosAmbito } from '../../cli/validar.mjs';

const nodo = (id, titulo, keywords = [], extra = {}) => ({ id, titulo, keywords, sinonimos: [], preguntas: [], ...extra });
const nodos = [
  nodo('formulas', 'Fórmulas y campos calculados', ['fórmula', 'campo calculado']),
  nodo('reglas', 'Reglas automáticas', ['regla', 'aprobación']),
  nodo('tableros', 'Tableros', ['tablero', 'informe', 'sistema']),
  nodo('permisos', 'Permisos', ['rol', 'sistema']),
  nodo('costos', 'Costos', ['precio', 'sistema']),
  nodo('datos', 'Tus datos', ['respaldo', 'sistema']),
  nodo('saludo', 'Hola', ['hola', 'ayuda'], { tipo: 'saludo' }),
];
const genericas = ['que es', 'como funciona', 'como funcionan'];
const terminos = crearTerminos({});
const preparar = (extra = {}) => prepararAmbito({ genericas, ...extra }, nodos, terminos);
const tipo = (consulta, ambito) => clasificarAmbito(consulta, ambito).tipo;

test('sin la opción, una fórmula genérica con un término de nodo sigue siendo general', () => {
  assert.equal(tipo('como funcionan las formulas', preparar()), 'general');
  assert.equal(preparar().marcasNodo.size, 0);
});

test('con la opción: genérica + término de nodo → sitio', () => {
  const a = preparar({ marcasDesdeNodos: true });
  assert.equal(tipo('como funcionan las formulas', a), 'sitio');
  assert.equal(tipo('que es un campo calculado', a), 'sitio');
  assert.deepEqual(clasificarAmbito('como funcionan las formulas', a).senales.marcasNodo, ['formul']);
});

test('con la opción: genérica + término ajeno → general', () => {
  const a = preparar({ marcasDesdeNodos: true });
  assert.equal(tipo('como funciona un agujero negro', a), 'general');
  assert.equal(tipo('que es el clima', a), 'general');
});

test('el resto de la clasificación no cambia', () => {
  const sin = preparar({ marcas: ['xplaya'], oferta: ['ustedes'], necesidad: ['mi empresa'], excluir_si: ['clima'], derivar: ['empleo'] });
  const con = preparar({ marcas: ['xplaya'], oferta: ['ustedes'], necesidad: ['mi empresa'], excluir_si: ['clima'], derivar: ['empleo'], marcasDesdeNodos: true });
  for (const c of ['que es xplaya', 'ustedes tienen tableros', 'que es un crm para mi empresa', 'como funciona el clima', 'trabajo en ustedes empleo', 'hola buenas', 'tablero', 'que es un agujero negro']) {
    assert.equal(tipo(c, con), tipo(c, sin), c);
  }
});

test('los términos del saludo no son marca', () => {
  const a = preparar({ marcasDesdeNodos: true });
  assert.equal(tipo('que es hola', a), 'general');
  assert.ok(!terminosDeNodos(nodos, terminos).has('hola'));
});

test('marcasDesdeNodos_excluir quita un término', () => {
  const a = preparar({ marcasDesdeNodos: true, marcasDesdeNodos_excluir: ['fórmulas'] });
  assert.equal(tipo('como funcionan las formulas', a), 'general');
  assert.equal(tipo('que es un tablero', a), 'sitio');
});

test('un término repartido en muchos nodos es genérico y no cuenta como marca', () => {
  const g = terminosGenericos(nodos, terminos);
  assert.deepEqual(g.map((x) => x.termino), ['sistem']);
  assert.equal(g[0].nodos.length, 4);
  assert.equal(tipo('que es un sistema', preparar({ marcasDesdeNodos: true })), 'general');
});

test('validar avisa del término genérico solo con la opción activa', () => {
  assert.deepEqual(avisosAmbito({ ambito: {} }, nodos), []);
  const avisos = avisosAmbito({ ambito: { marcasDesdeNodos: true } }, nodos);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /marcasDesdeNodos excluye 'sistem'.*4 nodos/);
});

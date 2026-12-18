// Mu: la zona media con un candidato claro responde directo en vez de "¿Te refieres a A o B?".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearResolver, zonaDe, zonaVueltas } from '../../src/motor/resolver.js';
import { causaDe } from '../../src/motor/explicar.js';
import { calibrar, GRILLA_MU } from '../../cli/evaluacion/calibrar.mjs';
import { cargarIndice, cargarPreguntas } from '../../cli/evaluacion/datos.mjs';

const U = { Ta: 0.7, Ca: 0.5, Ma: 0.3, Tm: 0.2, Cm: 0.2 };
const media = { norm: 0.4, cobertura: 1, margen: 1 };

test('sin Mu la zona media no cambia', () => {
  assert.equal(zonaDe('sitio', media, U), 'media');
  assert.equal(zonaDe('sitio', { ...media, margen: 0.1 }, U), 'media');
  for (const Mu of [undefined, null, 0, false]) assert.equal(zonaDe('sitio', media, { ...U, Mu }), 'media');
});

test('con Mu, un margen suficiente pasa de media a alta', () => {
  assert.equal(zonaDe('sitio', media, { ...U, Mu: 0.8 }), 'alta', 'un solo candidato (margen 1)');
  assert.equal(zonaDe('sitio', { ...media, margen: 0.8 }, { ...U, Mu: 0.8 }), 'alta');
  assert.equal(zonaDe('sitio', { ...media, margen: 0.5 }, { ...U, Mu: 0.8 }), 'media', 'el segundo está cerca');
});

test('Mu no sube lo que no llega a zona media ni cambia ámbito', () => {
  const Ub = { ...U, Mu: 0.5 };
  assert.equal(zonaDe('sitio', { norm: 0.1, cobertura: 1, margen: 1 }, Ub), 'baja', 'norm bajo Tm');
  assert.equal(zonaDe('sitio', { norm: 0.4, cobertura: 0.1, margen: 1 }, Ub), 'baja', 'cobertura bajo Cm');
  assert.equal(zonaDe('general', media, Ub), 'baja');
  assert.equal(zonaDe('derivar', media, Ub), 'baja');
  assert.equal(zonaDe('mixto', media, Ub), 'mixta');
  assert.equal(zonaDe('sitio', { norm: 0.9, cobertura: 1, margen: 0.5 }, Ub), 'alta');
});

test('zonaVueltas usa Mu en cada vuelta', () => {
  const baja = { norm: 0, cobertura: 0, margen: 0 };
  assert.deepEqual(zonaVueltas('sitio', [baja, media], { ...U, Mu: 0.8 }), { zona: 'alta', vuelta: 1 });
  assert.deepEqual(zonaVueltas('sitio', [baja, media], U), { zona: 'media', vuelta: 1 });
});

const datos = cargarIndice();
const consultas = cargarPreguntas().map((p) => p.consulta);

test('el resolvedor responde el nodo cuando Mu lo permite y no toca el resto', () => {
  const sin = crearResolver(datos);
  const mu = 0.8;
  const con = crearResolver(datos, { zonas: { ...sin.config.zonas, Mu: mu } });
  let promovidas = 0;
  for (const c of consultas) {
    const a = sin.resolver(c);
    const b = con.resolver(c);
    if (a.zona === 'media' && b.zona === 'alta') {
      promovidas += 1;
      assert.ok(b.senales.margen >= mu, c);
      assert.deepEqual(b.nodos, [a.nodos[0]], `${c}: responde el primer candidato`);
      assert.match(causaDe(con.explicar(c)), /por margen/);
    } else {
      assert.equal(b.zona, a.zona, c);
      assert.deepEqual(b.nodos, a.nodos, c);
    }
  }
  assert.ok(promovidas > 0, 'el set tiene al menos una consulta de zona media con candidato claro');
});

test('calibrar informa Mu; solo lo escribe en las zonas si lo elige', () => {
  const r = calibrar(datos, cargarPreguntas());
  if (r.Mu === null) {
    assert.ok(!('Mu' in r.config.zonas));
    assert.equal(r.promovidas.precision, null);
  } else {
    assert.ok(GRILLA_MU.includes(r.Mu));
    assert.equal(r.config.zonas.Mu, r.Mu);
    assert.ok(r.promovidas.precision >= 0.95);
  }
  assert.ok(r.validacion.metricas.precisionAlta >= 0.95 && r.validacion.metricas.fuga <= 0.03);
});

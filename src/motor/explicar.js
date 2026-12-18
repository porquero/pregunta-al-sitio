// Causa de una zona en una frase, a partir del diagnóstico de crearResolver().explicar().
// Solo interpreta datos ya calculados: la decisión la toma el resolvedor.

const n2 = (x) => x.toFixed(2).replace('.', ',');
const lista = (xs) => [...new Set(xs)].map((x) => `«${x}»`).join(', ');

/** Frase con la razón por la que la consulta cayó en su zona. */
export function causaDe(e) {
  const { ambito, resultado: r, zonas: u } = e;
  const s = ambito.senales;
  if (ambito.tipo === 'derivar') return `tema derivado: ${lista(s.derivar)} está en ambito.derivar y no hay palabra de ambito.derivar_salvo`;
  if (ambito.tipo === 'general') {
    if (s.excluir.length && !s.marcas.length) return `fuera de ámbito: tema ajeno ${lista(s.excluir)} (ambito.excluir_si) sin marca del sitio`;
    return `fuera de ámbito: fórmula genérica ${lista(s.genericas)} sin marca ni oferta del sitio; la búsqueda no se ejecutó`;
  }
  if (ambito.tipo === 'mixto') return `conocimiento general con necesidad propia (${lista(s.necesidad)}) sin marca ni oferta: chips «Ver cómo lo trabajan» y «Escribir al equipo»`;
  const sg = r.senales;
  const vuelta = r.vuelta === 1 ? ' (segunda vuelta, con nodos de respaldo)' : '';
  if (!e.nodos.length) return 'ningún nodo comparte términos con la consulta (puntaje 0)';
  if (r.zona === 'alta' && sg.norm < u.Ta) return `zona alta${vuelta} por margen: norm ${n2(sg.norm)} < Ta ${n2(u.Ta)}, pero el margen ${n2(sg.margen)} ≥ Mu ${n2(u.Mu)} (el segundo candidato queda muy por debajo)`;
  if (r.zona === 'alta') return `zona alta${vuelta}: norm ${n2(sg.norm)} ≥ ${n2(u.Ta)}, cobertura ${n2(sg.cobertura)} ≥ ${n2(u.Ca)}, margen ${n2(sg.margen)} ≥ ${n2(u.Ma)}`;
  if (r.zona === 'media') {
    const falla = [];
    if (sg.norm < u.Ta) falla.push(`norm ${n2(sg.norm)} < Ta ${n2(u.Ta)}`);
    if (sg.cobertura < u.Ca) falla.push(`cobertura ${n2(sg.cobertura)} < Ca ${n2(u.Ca)}`);
    if (sg.margen < u.Ma) falla.push(`margen ${n2(sg.margen)} < Ma ${n2(u.Ma)}`);
    return `zona media${vuelta}: ${falla.join(', ')}${u.Mu > 0 ? `; margen ${n2(sg.margen)} < Mu ${n2(u.Mu)}, no alcanza para responder directo` : ''}`;
  }
  if (r.zona === 'mixta') return 'zona mixta';
  const falla = [];
  if (sg.norm < u.Tm) falla.push(`norm ${n2(sg.norm)} < Tm ${n2(u.Tm)}`);
  if (sg.cobertura < u.Cm) falla.push(`cobertura ${n2(sg.cobertura)} < Cm ${n2(u.Cm)}`);
  return `zona baja: ${falla.join(', ') || 'bajo los umbrales'}`;
}

/** Texto para la terminal. */
export function formatear(e) {
  const { ambito, resultado: r, zonas: u } = e;
  const s = ambito.senales;
  const f = (xs) => (xs.length ? lista(xs) : '—');
  const l = [`Consulta: «${e.consulta}»`];
  l.push(`Términos: ${e.terminos.map((t) => (t.como && t.como !== t.termino ? `${t.termino}→${t.como} (${n2(t.similitud)})` : t.como ? t.termino : `${t.termino} (sin coincidencia)`)).join(' · ') || '—'}`);
  l.push(`Ámbito: ${ambito.tipo}`);
  l.push(`  marcas ${f(s.marcas)} · oferta ${f(s.oferta)} · necesidad ${f(s.necesidad)} · genéricas ${f(s.genericas)}`);
  l.push(`  derivar ${f(s.derivar)} · excluir ${f(s.excluir)} · palabraClave ${ambito.palabraClave ? 'sí' : 'no'}`);
  if (e.nodos.length) {
    const sinUso = ambito.tipo === 'general' || ambito.tipo === 'derivar';
    l.push(`Nodos (BM25F por campo${sinUso ? '; no se usaron: el ámbito decidió' : ''}):`);
    for (const x of e.nodos) {
      const campos = Object.entries(x.campos).filter(([, v]) => v > 0).map(([c, v]) => `${c} ${v.toFixed(2)}`).join(' · ');
      const ajuste = x.base !== x.puntaje ? ` (base ${x.base.toFixed(2)} × tipo ${x.tipo})` : '';
      const respaldo = e.respaldo.includes(x.id) ? ' [respaldo]' : '';
      l.push(`  ${x.puntaje.toFixed(2).padStart(6)}${ajuste}  ${x.id}${respaldo}  cobertura ${n2(x.cobertura)}  ${campos}${x.frase ? ` · frase ${x.frase.toFixed(2)}` : ''}`);
    }
  } else {
    l.push('Nodos: ninguno puntúa.');
  }
  const sg = r.senales;
  const ok = (v, min) => (v >= min ? '≥' : '<');
  l.push(`Señales: norm ${n2(sg.norm)} (Ta ${n2(u.Ta)} ${ok(sg.norm, u.Ta)}, Tm ${n2(u.Tm)} ${ok(sg.norm, u.Tm)}) · cobertura ${n2(sg.cobertura)} (Ca ${n2(u.Ca)}, Cm ${n2(u.Cm)}) · margen ${n2(sg.margen)} (Ma ${n2(u.Ma)}${u.Mu > 0 ? `, Mu ${n2(u.Mu)}` : ''})`);
  l.push(`Zona: ${r.zona}${r.vuelta === 1 ? ' (segunda vuelta)' : ''} → ${r.nodos.join(', ')}`);
  l.push(`Causa: ${causaDe(e)}`);
  return l.join('\n');
}

/** Versión para --json: sin funciones ni estructuras internas. */
export function paraJson(e) {
  return { ...e, causa: causaDe(e) };
}

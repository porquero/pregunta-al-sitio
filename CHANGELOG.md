# Cambios

## 0.1.0

Primera versión publicada. Chat flotante que responde con el contenido del sitio: buscador BM25F en el
navegador, sin LLM ni backend al responder.

### Widget
- Elemento `<pregunta-al-sitio>` con tres zonas de confianza: respuesta directa, "¿Te refieres a…?" y contacto.
- Detector de ámbito para derivar la cultura general y los temas que el sitio no responde.
- Conversación guardada en el navegador y contacto por enlace o formulario.
- Ícono de ayuda con la descripción del asistente.
- Opción `metricas` para registrar de forma anónima las consultas escritas, con recolector PHP en
  `servidor/recolector/`.

### CLI
- `iniciar`, `skill`, `build`, `validar`, `evaluar`, `calibrar`, `cobertura`, `vocabulario`, `ambito` y
  `explicar`.
- Documento navegable con el chat dentro para `sitio: localhost`.
- Objetivo propio del sitio en `validar.objetivo` (falso rechazo, fuga y peso de la fuga).

### Opcional y apagado por defecto
- `ambito.marcasDesdeNodos`: los términos de los nodos cuentan como marcas. Puede dejar pasar preguntas de
  cultura general; mide con `evaluar` antes de activarlo.
- `config.zonas.Mu`: responde directo en zona media cuando hay un candidato claro.

### Requisitos
Node 20 o superior. PHP 8.1 o superior solo para el recolector de consultas.

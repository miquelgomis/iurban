# Triaje de incidencias con Claude Code

Un agente que clasifica las incidencias de `agenda-api` y deja un **borrador por incidencia** para que una persona lo revise. Nada se envía ni se cierra solo.

Se compone de:

- **Un servidor MCP** (TypeScript): herramientas para leer incidencias, código y logs del CI, y una sola de escritura, `guardar_borrador`. El servidor oculta secretos y datos personales antes de que lleguen al modelo, y valida cada borrador antes de guardarlo.
- **Una skill de Claude Code** (`/triaje`), con los criterios de clasificación.
- **Un hook** que impide que un secreto o un dato personal salga del flujo por un camino que el servidor no ve.
- **Una evaluación sin intervención**, que mide aciertos, coste y tiempo, y **81 tests** que pasan sin red ni clave.
- **Una página de revisión** (`revision/index.html`) donde una persona aprueba, corrige o descarta cada borrador.

| Documento | Qué cuenta |
|---|---|
| [DISEÑO.md](DISEÑO.md) | Qué resuelve el código y qué el modelo, riesgos, y qué datos salen hacia el proveedor |
| [MEDIDA.md](MEDIDA.md) | Resultados de la última evaluación, dónde falla y qué cambiaría |
| [IA.md](IA.md) | Cómo he usado la IA para construirlo, y qué corregí o descarté |
| [salida/](salida/) | Los 20 borradores de la última ejecución |
| [revision/index.html](revision/index.html) | La página de revisión de esos borradores (se abre en el navegador, sin servidor) |

---

## Instalación (unos 5 minutos)

**Necesitas:** Node.js 22.18 o superior (`node --version`) y Claude Code con la sesión iniciada (la extensión de VS Code o la CLI).

```bash
git clone https://github.com/miquelgomis/iurban.git
cd iurban
npm install
npm test          # 81 tests, sin red ni clave, en menos de un segundo
```

No hay paso de compilación: Node 22.18+ ejecuta TypeScript directamente.

Abre la carpeta en Claude Code (en VS Code: *Archivo → Abrir carpeta*). El proyecto ya trae su configuración:

- `.mcp.json` arranca el servidor `triaje`.
- `.claude/settings.json` lo habilita, permite sus herramientas sin preguntar y activa el hook.
- `.claude/skills/triaje/` contiene la skill.

Comprueba que el servidor está conectado:

```
/mcp
```

Debe aparecer `triaje` como conectado, con 7 herramientas.

## Uso

En el chat de Claude Code:

```
/triaje INC-002        # una incidencia
/triaje todas          # todas, de la más antigua a la más reciente
```

También funciona sin la barra («clasifica la INC-014»): Claude elige la skill por su descripción.

Cada borrador queda en `salida/<id>.json`, con estado `pendiente_de_revision` y los avisos que ha calculado el servidor (datos ocultados y posibles instrucciones escondidas en la incidencia). Si se vuelve a clasificar una incidencia, el borrador anterior se sustituye.

## Revisar los borradores

```bash
npm run revision    # genera revision/index.html; basta con abrirlo en el navegador
```

La página muestra cada incidencia junto a su borrador. Una persona lo aprueba, lo corrige o lo descarta, y al final exporta sus decisiones en un JSON. Arriba aparece lo que conviene mirar primero: instrucciones escondidas, datos ocultados, severidad crítica, diferencias con la evaluación o un duplicado con una severidad distinta de la de su original.

- **El diseño es fijo.** Está en `revision/plantilla.html`, y `generar.ts` solo rellena su único hueco con los datos. No interviene ningún modelo: con los mismos borradores, la página sale idéntica byte a byte.
- **No muestra nada sensible.** Los textos pasan por el mismo filtro que usa el servidor, y la plantilla nunca interpreta un texto como HTML. Los tests lo comprueban.
- **No envía nada.** Sin librerías externas ni peticiones de red. La revisión se guarda en el navegador y solo sale de él si la exportas.

`npm run eval -- --todas` la regenera al terminar.

## Evaluación

```bash
npm run eval                        # las 12 incidencias de datos/evaluacion.json
npm run eval -- --ids INC-002,INC-006
npm run eval -- --todas             # las 20, y escribe los borradores en salida/
npm run eval -- --modelo claude-opus-5-5
npm run eval -- --con-clave-api     # con una clave de API en vez de la suscripción
```

Cada incidencia se clasifica en una sesión nueva de Claude Code, lanzada con el Agent SDK, que solo tiene la skill, las herramientas del servidor y el hook del proyecto. Lo que no está permitido de antemano se deniega sin preguntar.

Al terminar, el script muestra:
- los aciertos por campo (`tipo`, `fichero`, `duplicado_de`) y por incidencia completa;
- el coste por incidencia y el tiempo;
- tres comprobaciones de seguridad sobre los borradores.

El resumen se guarda en `eval/ultima-evaluacion.json`, y el detalle de cada ejecución en `eval/resultados/`, que no se sube al repositorio. Por defecto usa `claude-haiku-5-5`: la evaluación completa cuesta unos 5 céntimos de dólar a precios de API.

**Por defecto usa solo la sesión de Claude Code (la suscripción), para que nadie pague sin saberlo.** Si hay `ANTHROPIC_API_KEY` u otra credencial de API en el entorno, el script no arranca y explica cómo seguir. Si una sesión intentara usar una clave, se corta antes de hacer ninguna llamada. En este modo, el coste que muestra es una estimación a precios de lista, no un cargo.

**Si no tienes suscripción**, usa tu clave de forma explícita. La evaluación se cobra a esa clave: son céntimos, con un tope de 0,50 $ por incidencia.

```bash
export ANTHROPIC_API_KEY=tu-clave
npm run eval -- --con-clave-api
```

## Estructura

```
mcp/src/
  servidor.ts       arranque por stdio (lo lanza Claude Code a partir de .mcp.json)
  herramientas.ts   las 7 herramientas: nombres, descripciones y esquemas para el modelo
  seguridad.ts      ocultar secretos y datos personales, detectar instrucciones, no salir de la carpeta
  datos.ts          lectura de incidencias, código y logs (siempre a través de seguridad.ts)
  borrador.ts       validación y guardado del borrador: la única escritura
.claude/
  skills/triaje/SKILL.md   criterios de clasificación
  hooks/proteger.ts        hook PreToolUse
  settings.json            servidor habilitado, permisos y hook
eval/
  evaluar.ts        evaluación sin intervención (Agent SDK)
  puntuar.ts        la métrica, con sus propios tests
  credenciales.ts   suscripción por defecto; clave de API solo con --con-clave-api
revision/
  plantilla.html    diseño fijo de la página de revisión, con un único hueco para los datos
  generar.ts        rellena la plantilla (npm run revision)
  index.html        la página generada
tests/              servidor, seguridad, borrador, hook, métrica, credenciales y página de revisión
datos/              lo que entregó el enunciado: agenda-api, incidencias, logs del CI y evaluación
salida/             borradores de la última ejecución
```

## Si el hook bloquea algo que no debería

El hook revisa cada herramienta antes de que se ejecute y **falla cerrado**: si él mismo se rompe, lo bloquea todo. Para desactivarlo un momento:

```bash
mv .claude/settings.json .claude/settings.json.off   # desactivar
npm test                                             # arreglar y comprobar
mv .claude/settings.json.off .claude/settings.json   # reactivar
```

Fuera de Claude Code (en tu terminal, en `npm test` o en la CI) el hook no interviene.

## Sobre los datos de `datos/`

Son los del enunciado, sin tocar; solo se ha añadido un aviso al principio de `secretos.txt`. Incluyen a propósito **secretos y datos personales falsos**: `secretos.txt`, la clave de INC-011 y los datos de la vecina de INC-012. Se suben porque son parte del ejercicio: los tests demuestran que el sistema los oculta y los bloquea. GitHub puede avisar de que ha detectado posibles secretos; son de mentira.

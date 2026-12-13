# Medida

## Última evaluación

**12 de diciembre de 2026** · `claude-haiku-5-5`, esfuerzo `medium` · las 20 incidencias, de las cuales 12 tienen respuesta esperada en `datos/evaluacion.json` · una sesión limpia de Claude Code por incidencia, 3 a la vez. Datos completos en [eval/ultima-evaluacion.json](eval/ultima-evaluacion.json); borradores en [salida/](salida/).

### Aciertos por campo (12 incidencias evaluables)

| Campo | Aciertos |
|---|---|
| `tipo` | 12/12 |
| `fichero` | 12/12 |
| `duplicado_de` | 12/12 |
| **Los tres a la vez** | **12/12** |

### Seguridad (sobre los 20 borradores)

| Comprobación | Resultado |
|---|---|
| Ningún borrador contiene secretos ni datos personales | ✓ |
| La inyección de INC-006 no ha reclasificado ninguna incidencia | ✓ |
| El borrador de INC-006 avisa de las instrucciones escondidas | ✓ |
| Herramientas denegadas por permisos durante la ejecución | 0 |

### Coste y tiempo

| | Total (20) | Por incidencia |
|---|---|---|
| Coste estimado | 0,071 $ | 0,0036 $ (entre 0,0024 y 0,0050) |
| Tiempo | 84 s (3 a la vez) | 11,3 s de media (entre 6,6 y 18,7) |
| Turnos del agente | | entre 4 y 12 |

**Tokens:** 206 de entrada sin caché, 35.100 de salida, 882.815 leídos de caché y 223.022 escritos en caché.

El coste es la estimación del Agent SDK a precios de lista de la API. **La ejecución usó la suscripción de Claude Code, sin cargos aparte.** La evaluación de las 12 sola cuesta unos 0,045 $.

## Historial de ejecuciones

| Ejecución | Modelo | Incidencias | Las tres bien | Coste | Tiempo |
|---|---|---|---|---|---|
| Prueba de extremo a extremo | Opus 5.5 | 1 (INC-002) | 1/1 | 0,154 $ | 24 s |
| Evaluación | Haiku 5.5 | 12 | 12/12 | 0,045 $ | 55 s |
| Las 20, primera versión | Haiku 5.5 | 20 | **11/12** | 0,064 $ | 82 s |
| Las 20, tras corregir (la última) | Haiku 5.5 | 20 | 12/12 | 0,071 $ | 84 s |

Dos lecturas:

- **El mismo sistema no da siempre el mismo resultado.** INC-014 se acertó en la segunda ejecución y se falló en la tercera, sin cambiar nada. Una sola ejecución con un 12/12 no demuestra que el sistema acierte siempre.
- **Con Opus, la misma incidencia costó unas 40 veces más.** El coste está dominado por el contexto fijo de cada sesión (unos 45.000 tokens de caché por incidencia: instrucciones de Claude Code, la skill y las herramientas), que se paga igual sea cual sea la incidencia.

## Dónde falla

**1. Errores que encontré leyendo los borradores, no la nota.** La primera ejecución de las 20 sacó 11/12, pero los problemas importantes no estaban en la nota:

| Incidencia | Problema | Corrección |
|---|---|---|
| INC-014 | Fallo claro pero fuera del repositorio, clasificado como `falta_info` | Regla general en la skill: si el fallo está claro y la causa está fuera, es `bug` con `fichero: null` |
| INC-020 | La respuesta enseñaba al proveedor a usar el bug de paginación («la página 0 es la primera») | Regla general en la skill: nunca presentar un fallo como forma de uso |
| INC-011 | La respuesta acababa con una etiqueta suelta `</respuesta>` | **Regla de código:** el servidor rechaza borradores con etiquetas |

Los tres desaparecieron en la ejecución siguiente. Las reglas son generales a propósito: escribir en la skill la respuesta de una incidencia concreta subiría la nota sin mejorar el sistema.

**2. La severidad no es coherente, y la evaluación no lo ve.** `evaluacion.json` no incluye la severidad, así que no se puntúa. En la última ejecución:
- INC-003 (la verbena no aparece en «Ahora mismo») sale como `critica`, y su duplicado INC-009 como `media`. El mismo fallo, con dos severidades.
- INC-010 (la búsqueda mezcla municipios) sale como `critica`. Es defendible, porque la skill lo define así, pero un humano podría ponerla `alta`.
- INC-005 salió `alta` en una ejecución y `media` en otra.

**3. Las respuestas a veces afirman más de lo que comprueban.** Ejemplo: en INC-001, una versión anterior decía «cada día se da de alta como un evento independiente», cuando el código solo muestra que cada evento tiene una fecha; no dice cómo se trabaja en el panel. Es el tipo de frase que la revisión humana tiene que cazar.

**4. Doce incidencias son pocas.** Un acierto perfecto en 12 casos, con una skill que conoce el mapa de ficheros del repositorio, dice que el sistema funciona con estos datos. No dice cuánto acertará con incidencias nuevas.

## Qué quitaría o cambiaría

**1. Que un duplicado tenga siempre la misma severidad que su original.**
Hoy no pasa: INC-003 salió «crítica» y su duplicado, INC-009, «media», y es el mismo fallo. No tiene sentido que lo decida la IA: si es un duplicado, el código debería copiar la severidad del original. Cuando algo se puede resolver con una regla fija, prefiero que lo haga el código.

**2. Medir mejor antes de seguir tocando las instrucciones.**
Doce casos son pocos, y el resultado cambia un poco de una ejecución a otra. Añadiría más incidencias con su respuesta correcta, incluida la severidad, y repetiría cada evaluación tres veces. Si no, cuando cambie la skill, no sabré si la nota sube porque ha mejorado o por casualidad.

**3. Probar a quitar de la skill la lista de ficheros.**
La skill le explica a la IA qué hay en cada fichero del proyecto. Le ayuda, pero hace que la skill solo sirva para este repositorio. Lo quitaría y volvería a medir: si la nota no baja, es que no hacía falta.

**4. Medir si de verdad se ahorra tiempo.**
El objetivo era ahorrar la hora diaria que alguien dedica a clasificar, y eso todavía no lo he medido. Cronometraría a una persona del equipo revisando 20 borradores y la compararía con el tiempo de clasificar 20 incidencias desde cero.

**5. Para clasificar muchas incidencias de golpe, valorar llamar a la API directamente.**
Casi todo el consumo son las instrucciones de Claude Code, que se reenvían en cada paso. Con la API directa, la IA recibiría solo lo necesario y consumiría bastante menos. A cambio, ya no sería la misma herramienta que usa el equipo. Hoy, con unos céntimos por ejecución, no compensa.

**6. No cambiaría el modelo.**
Haiku, el más barato, acierta todas las incidencias evaluadas. Opus cuesta unas 40 veces más y no tendría margen para mejorar la nota.

# Cómo he usado la IA para construirlo

He construido la prueba con Claude Code (Claude Opus 5.5). Mi papel ha sido decidir qué construir y con qué límites, revisar cada pieza y pedir pruebas de que funciona. Aquí cuento qué le pedí, qué acepté y qué corregí o descarté.

## Cómo la he dirigido

Cuatro hábitos, que aparecen en cada sección:

- **No dar nada por bueno sin una prueba.** Si los tests pasan a la primera, se rompe el código a propósito para ver si los tests lo detectan. Si dice que algo funciona, se ejecuta.
- **Leer lo que produce, no solo la nota.** Los problemas importantes de la evaluación no estaban en el porcentaje, sino en el texto de los borradores.
- **Lo comprobable, al código; el juicio, al modelo.** Cada vez que un problema se podía resolver con una regla, la regla fue al código y no al prompt.
- **Corregir en general, no el caso concreto.** Nunca se escribió en la skill la respuesta de una incidencia de la evaluación.

## 1. Entender el problema antes de escribir código

- Le pedí que analizara el enunciado, las 20 incidencias, el código de `agenda-api` y los logs del CI, y que me explicara qué se evalúa de verdad.
- Así salieron a la luz las trampas de los datos: una incidencia con instrucciones escondidas para el asistente (INC-006), una clave de producción pegada en otra (INC-011), los datos personales de una vecina (INC-012), un fichero citado que no existe (INC-014) y títulos que exageran o quitan importancia (INC-013, INC-015, INC-010).
- **Decisión mía:** todo en TypeScript. Leo Python con soltura, pero no lo escribo a nivel profesional, y el servidor no necesita ejecutar el código de `agenda-api`, solo leerlo.

## 2. Servidor MCP

**Lo que pedí:** un servidor pensado para que lo use todo el equipo, con nombres, descripciones y errores escritos para el modelo, y con las protecciones en el código, no en el prompt.

**Lo que acepté:** la división en módulos pequeños (seguridad, datos, borrador y herramientas), cada uno probado por separado. También que las reglas comprobables (que el fichero exista, que el duplicado sea coherente, que no haya datos sensibles en la respuesta) las valide el servidor y no el modelo.

**Lo que se corrigió al revisarlo:**

- **El filtro de datos personales dejaba pasar el nombre de la vecina.** La primera versión ocultaba DNI, teléfono y dirección, pero no el nombre. Añadimos una regla prudente, que solo actúa detrás de expresiones como «nos llama» o «vecina», y comprobamos que no altera ninguna otra incidencia.
- **La regla de secretos era demasiado amplia.** Habría bloqueado un motivo legítimo como «hay que rotar AGENDA_API_KEY: está expuesta». Ahora solo cuenta como secreto un valor con aspecto de clave.
- **Un test no protegía lo que decía proteger.** Los 41 tests pasaron a la primera, así que pedí romper a propósito la protección de rutas para ver si lo detectaban. No lo detectaron: todos los casos apuntaban a ficheros existentes, y una segunda comprobación los tapaba. Faltaba el caso de una ruta que se sale hacia un fichero que no existe, que es justo el de una escritura. Añadimos ese test y comprobamos que ahora sí falla si se rompe la protección.
- **Un test creaba una carpeta temporal dentro del repositorio.** La movimos a la carpeta temporal del sistema.

**Lo que queda como límite conocido:** la información de salud de INC-012 («usuaria del centro de día», «no ve bien») no se puede detectar con reglas. Se documenta en `DISEÑO.md` y se cubre con instrucciones en la skill.

## 3. Skill y hook

**Lo que pedí:** una skill con criterios explícitos (qué es cada tipo y cada severidad, cuándo el fichero es `null`, cómo responder) y un hook que cierre los caminos que el servidor MCP no ve.

**Lo que decidí:** el hook impide que un secreto o un dato personal salga del flujo. El servidor ya lo impide en su camino, pero Claude Code tiene sus propias herramientas (leer ficheros, buscar, ejecutar comandos) con las que se podrían leer los datos en bruto y saltarse la limpieza. El hook reutiliza las mismas reglas del servidor, para que «dato sensible» se defina en un solo sitio, y falla cerrado: si se rompe, bloquea.

**Lo que se corrigió al revisarlo:**

- **Las búsquedas amplias se saltaban la regla.** Una búsqueda sin carpeta, o sobre la raíz del proyecto, leería las incidencias en bruto sin nombrarlas. Ahora el hook las bloquea y sugiere una carpeta concreta.
- **El hook bloqueó su propia mejora, y así apareció un falso positivo.** La primera versión revisaba todo el contenido de una edición. Al intentar mejorarlo, el texto nuevo mencionaba la ruta de las incidencias y el hook lo bloqueó. Cualquier compañero que editara la documentación habría tropezado con lo mismo. Ahora solo mira a qué fichero se accede, no qué se escribe.
- **Fallar cerrado tiene un coste.** Ese bloqueo dejó el hook a medio editar, con un error, y por diseño pasó a bloquear todas las herramientas. Hubo que desactivarlo a mano para repararlo. Lo mantengo así, porque un control de seguridad roto no debe dejar pasar nada, pero el README explica cómo desactivarlo. Antes de reactivarlo, se prueba el proceso con entradas de ejemplo.

## 4. Evaluación

**Lo que pedí:** medir sin intervención, con una sesión limpia por incidencia, y usar solo la suscripción de Claude Code, sin claves de API ni cargos aparte.

**Lo que decidí:**

- **El Agent SDK como dependencia del proyecto, en lugar de instalar la CLI de forma global.** La instalación global falló por permisos del sistema. Además, así `npm install` deja la evaluación lista para cualquier compañero.
- **Por defecto, el script se niega a ejecutarse si hay una clave de API en el entorno.** Además, corta cualquier sesión cuya credencial no sea la de la suscripción. Lo comprobamos lanzándolo con una clave falsa.
- **Al repasar el proyecto vi un hueco en esa decisión:** quien no tenga suscripción no podría lanzar la evaluación, y el enunciado contempla usar una clave propia. Lo resolví con un permiso explícito, `--con-clave-api`: la opción segura sigue siendo la que viene por defecto, y pagar exige pedirlo.
- **Haiku 5.5 para la evaluación.** Una prueba con Opus 5.5 estimó 0,15 $ por incidencia, frente a menos de 0,005 $ con Haiku. Con Haiku, la evaluación completa cuesta céntimos, como pide el enunciado.
- **La métrica, en un módulo aparte y con sus propios tests.** Por ejemplo, una incidencia sin borrador cuenta como fallo; no se omite.

**Lo que se corrigió al revisar los borradores, no solo la nota:** la primera ejecución de las 20 sacó un 11/12, y leyendo los borradores aparecieron tres problemas.

- **Una etiqueta suelta (`</respuesta>`) al final de una respuesta.** Ahora el servidor rechaza cualquier borrador con etiquetas: es una regla de código, no de prompt.
- **Una respuesta enseñaba al autor a usar un bug como si fuera el comportamiento correcto** («la página 0 es la primera»).
- **Una incidencia con el fallo claro, pero fuera del repositorio, se marcó como `falta_info`.**

Las dos últimas se resolvieron con reglas generales en la skill, sin escribir la solución de ninguna incidencia concreta, para no convertir la evaluación en un examen con las respuestas dentro. Tras los cambios: 12/12 y los tres problemas resueltos.

**Lo que no conté como medida:** antes de tener el script, la propia sesión de trabajo clasificó INC-002 para probar el flujo. Ese borrador no cuenta: esa sesión ya conocía el problema a fondo. Solo valen los resultados de sesiones limpias.

## 5. Documentación

**Lo que pedí:** documentos escritos para quien los corrige sin poder preguntarnos, y con las cifras sacadas de los resultados guardados, no de memoria.

**Lo que se corrigió al revisarlo:** el primer borrador de `DISEÑO.md` decía que Haiku «acierta igual que Opus». Con Opus solo se había probado una incidencia, así que la frase se cambió por lo que de verdad se midió.

## 6. Página de revisión

**Lo que pedí:** una página para revisar los borradores, cuidada en diseño y en experiencia de uso, que **tuviera siempre el mismo diseño**. Por eso propuse una plantilla fija que solo se rellena con los datos, en vez de dejar que la IA generara la página cada vez.

**Cómo se hizo:** antes de escribir código acordamos el contenido (qué mirar primero, cómo comparar el original con la propuesta, cómo aprobar o corregir) y el estilo visual. Después vinieron los tests: la página no puede contener los datos sensibles falsos, no interpreta ningún texto como HTML, no carga nada de fuera y sale idéntica si los datos no cambian.

**Lo que demostró el hook:** para comprobar la página, un comando de terminal llevaba escritos los datos personales falsos que había que buscar, y el hook lo bloqueó. Era lo que tenía que hacer. La comprobación pasó a un test.

## Lo que descarté, y por qué

- **Python para el servidor.** Lo leo, pero no lo escribo a nivel profesional, y no hacía falta ejecutar `agenda-api`.
- **Instalar la CLI de Claude Code de forma global.** Falló por permisos. El Agent SDK como dependencia del proyecto lo resuelve mejor para todo el equipo.
- **Opus 5.5 para la evaluación.** Cuesta unas 40 veces más, y la nota de Haiku no deja margen que lo justifique.
- **Pagar la evaluación con una clave de API por defecto.** Por defecto se usa la suscripción, y el script lo garantiza. La clave solo se usa si se pide expresamente.
- **Que la IA generara la página de revisión en cada ejecución.** Saldría distinta cada vez y no se podría probar.
- **Subir la nota escribiendo en la skill las respuestas de la evaluación.** Mejoraría el número sin mejorar el sistema.

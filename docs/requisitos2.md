#  Trabajo Práctico Integrador {#trabajo-práctico-integrador}

*(version preliminar 1.0)*

[Trabajo Práctico Integrador](#trabajo-práctico-integrador)

[Objetivo General](#objetivo-general)

[Alcance General](#alcance-general)

[Mejora de requerimientos por los grupos](#mejora-de-requerimientos-por-los-grupos)

[Proceso de acuerdo de cada entrega](#proceso-de-acuerdo-de-cada-entrega)

[Equipos de Proyectos](#equipos-de-proyectos)

[Libertad tecnológica orientada](#libertad-tecnológica-orientada)

[Prácticas mínimas comunes](#prácticas-mínimas-comunes)

[Servicios e infraestructura externos](#servicios-e-infraestructura-externos)

[Contenedores y portabilidad](#contenedores-y-portabilidad)

[1\. Entregas incrementales (trabajos prácticos 1, 2 y 3\)](#entregas-incrementales-\(trabajos-prácticos-1,-2-y-3\))

[TP1:  Contrato ejecutable y núcleo funcional](#tp1:-contrato-ejecutable-y-núcleo-funcional)

[Alcance mínimo](#alcance-mínimo)

[Evidencias requeridas](#evidencias-requeridas)

[Criterios de aceptación](#criterios-de-aceptación)

[TP 1 Propuesta de Rubrica](#tp-1-propuesta-de-rubrica)

[TP2:  Integración con servicios de otros grupos](#tp2:-integración-con-servicios-de-otros-grupos)

[Alcance mínimo](#alcance-mínimo-1)

[Evidencias requeridas](#evidencias-requeridas-1)

[Criterios de aceptación](#criterios-de-aceptación-1)

[TP 2 Propuesta de Rubrica](#tp-2-propuesta-de-rubrica)

[TP3: Plataforma completa y coloquio final](#tp3:-plataforma-completa-y-coloquio-final)

[Alcance mínimo](#alcance-mínimo-2)

[Evidencias requeridas](#evidencias-requeridas-2)

[Criterios de aceptación](#criterios-de-aceptación-2)

[TP 3 Propuesta de Rubrica](#tp-3-propuesta-de-rubrica)

[Anexo 1: Escenario](#anexo-1:-escenario)

[Escenario: Plataforma distribuida de movilidad urbana bajo demanda](#escenario:-plataforma-distribuida-de-movilidad-urbana-bajo-demanda)

[Actores](#actores)

[Dominio de la solucion](#dominio-de-la-solucion)

[Módulos](#módulos)

[Requerimientos funcionales](#requerimientos-funcionales)

[M1: Identidad y Acceso](#m1:-identidad-y-acceso)

[M2:  Clientes](#m2:-clientes)

[M3: Conductores y Vehículos](#m3:-conductores-y-vehículos)

[M4: Ubicación y Disponibilidad](#m4:-ubicación-y-disponibilidad)

[M5: Solicitud y Despacho](#m5:-solicitud-y-despacho)

[M6: Viajes y Ciclo de Vida](#m6:-viajes-y-ciclo-de-vida)

[M7: Tarifas, Pagos y Liquidaciones](#m7:-tarifas,-pagos-y-liquidaciones)

[M8:  Notificaciones, Documentos y Soporte](#m8:-notificaciones,-documentos-y-soporte)

[M9: Reservas de Viajes](#m9:-reservas-de-viajes)

[Requerimientos técnicos y no funcionales transversales](#requerimientos-técnicos-y-no-funcionales-transversales)

[Evaluación, seguimiento y evidencias](#evaluación,-seguimiento-y-evidencias)

[Dimensiones de las rubrica por entrega](#dimensiones-de-las-rubrica-por-entrega)

[Instancias de seguimiento/entregas](#instancias-de-seguimiento/entregas)

[Uso responsable de inteligencia artificial](#uso-responsable-de-inteligencia-artificial)

[Criterios de entrega final del escenario](#criterios-de-entrega-final-del-escenario)

### Objetivo General {#objetivo-general}

Diseñar, implementar, probar e integrar incrementalmente los módulos de una plataforma distribuida de movilidad urbana, aplicando arquitectura multicapa y orientada a servicios, contratos interoperables, prácticas actuales de desarrollo en equipo, contenerización, seguridad y evidencias de calidad, hasta conformar una solución funcional de punta a punta

### Alcance General {#alcance-general}

El producto de referencia será una **plataforma distribuida de movilidad urbana bajo demanda**. La plataforma permitirá gestionar clientes, conductores y vehículos, ubicación y disponibilidad, solicitudes de viaje, despacho, ciclo de vida del viaje, tarifas y pagos, comunicaciones y documentación, además de reservas de viajes para una fecha y hora futura.

El escenario define un alcance integral para que todos los grupos comprendan el sistema completo. Sin embargo, cada grupo implementará en profundidad un módulo asignado. La funcionalidad exigible en cada entrega quedará registrada en un Acta de Alcance Incremental acordada entre el grupo y la cátedra. Esa acta identificará requerimientos, endpoints, eventos, reglas, dependencias, pruebas y evidencias comprometidas.

### Mejora de requerimientos por los grupos {#mejora-de-requerimientos-por-los-grupos}

Los requerimientos funcionales incluidos al final de este documento constituyen una línea base. Cada grupo podrá proponer aclaraciones, nuevas reglas o funcionalidades adicionales cuando aporten valor al escenario y sean viables dentro del calendario. La propuesta deberá ser aprobada por la cátedra antes de incorporarse al alcance evaluable.

* Una mejora no podrá eliminar ni debilitar un requerimiento mínimo sin una decisión explícita de la cátedra.  
* Desde la segunda entrega, las extensiones de API deberán ser compatibles hacia atrás o introducir una versión claramente identificada.  
* Un cambio que afecte a consumidores deberá comunicarse y acordarse con los grupos dependientes antes de integrarse.  
* Las decisiones relevantes se registrarán mediante una nota de arquitectura, ADR o mecanismo equivalente.  
* Las mejoras serán evaluadas por su utilidad, consistencia y calidad, no por la cantidad de endpoints o tecnologías agregadas

### Proceso de acuerdo de cada entrega {#proceso-de-acuerdo-de-cada-entrega}

1. El grupo seleccionará del backlog los requerimientos y reglas que propone completar en el incremento.

2. Identificará las dependencias externas, los contratos necesarios y los riesgos de integración.

3. La cátedra revisará que el alcance sea suficiente, coherente y comparable con el de los demás grupos.

4. El alcance aprobado se congelará para la entrega. Los cambios posteriores quedarán registrados y justificados.

5. En la revisión se comparará lo comprometido con las evidencias efectivamente producidas.

### Equipos de Proyectos {#equipos-de-proyectos}

Los estudiantes trabajarán en equipos. Cada equipo mantendrá un repositorio propio y asumirá la responsabilidad integral del sistema: análisis del alcance, diseño, implementación, datos, pruebas, documentación, contenedor, soporte de integración y defensa. La distribución interna de tareas no eximirá a ningún integrante de comprender el producto completo del grupo

### Libertad tecnológica orientada {#libertad-tecnológica-orientada}

El escenario no impondrá un lenguaje único. Cada grupo podrá proponer lenguajes a utilizar o la catedra indicara algunos para su evaluación en el grupo (Ejemplo, C\#, Java, TypeScript, Python, Go u otra alternativa), junto con un framework compatible, siempre que la cátedra apruebe la elección final. La orientación docente considerará el dominio del equipo, la disponibilidad de bibliotecas de pruebas, soporte OpenAPI, seguridad, persistencia, creación de contenedores y capacidad de integración con el resto de la plataforma.

### Prácticas mínimas comunes {#prácticas-mínimas-comunes}

* Repositorio Git remoto con estrategia de ramas simple, revisiones por pull request y versiones identificables.  
* Convenciones de código, formateador y análisis estático propios del ecosistema seleccionado(utilización de servicios free para alumnos o universidad en servicios externos)  
* Separación de responsabilidades, principios SOLID, alta cohesión y bajo acoplamiento.  
* API REST documentada con OpenAPI, ejemplos, errores consistentes y esquema de seguridad.  
* Persistencia encapsulada por servicio mediante un motor y framework aprobados. No habrá consultas cruzadas entre bases de módulos.  
* Pruebas unitarias, de integración, de contrato y End-to-End según la etapa.  
* Configuración por variables de entorno y ausencia de secretos en el repositorio.  
* Dockerfile o equivalente OCI por servicio e instrucciones reproducibles de ejecución.  
* Versionado semántico de contratos e imágenes, evitando depender exclusivamente de la etiqueta latest.  
* README con preparación, construcción, ejecución, pruebas, health checks, dependencias y resolución de problemas frecuentes.

### Servicios e infraestructura externos {#servicios-e-infraestructura-externos}

Los grupos utilizarán servicios externos o de infraestructura cuando el dominio lo requiera. Podrán ejecutarse como contenedores locales, servicios remotos provistos por otros grupos o alternativas cloud aprobadas. La integración deberá estar abstraída, configurada externamente y cubierta por pruebas o simuladores.

* Bases de datos relacionales o no relacionales según las necesidades del módulo.  
* Redis o alternativa aprobada para caché, disponibilidad, ubicación y datos con vencimiento.  
* RabbitMQ o alternativa aprobada para eventos, colas, reintentos y procesamiento asíncrono.  
* Proveedor de identidad OAuth 2.0 u OpenID Connect para autenticación y autorización.  
* Servicios de mapas, geocodificación y estimación de distancia, reales o simulados.  
* Pasarela de pagos en sandbox o simulador de autorización y captura.  
* Canales de notificación y almacenamiento de documentos, reales o simulados.

### Contenedores y portabilidad {#contenedores-y-portabilidad}

La contenerización se utilizará tanto para consumir servicios construidos por otros grupos como para publicar el propio módulo. Cada imagen deberá ejecutarse sin herramientas internas del equipo autor y exponer su configuración, puertos y health checks. La solución completa deberá poder iniciarse localmente mediante composición. Cuando los recursos y lineamientos institucionales o de la catedra lo permitan, los mismos artefactos podrán publicarse en un entorno cloud como extensión del trabajo, sin convertir un proveedor específico en requisito excluyente.

1. ## Entregas incrementales (trabajos prácticos 1, 2 y 3\) {#entregas-incrementales-(trabajos-prácticos-1,-2-y-3)}

Regla general: Las tres entregas corresponden a incrementos del mismo producto y repositorio. Cada versión deberá conservar lo aprobado en la anterior, incorporar las correcciones solicitadas y presentar una release identificable. Las fechas y el alcance exacto se establecerán en el cronograma y validando los conocimientos impartidos por la catedra en teoría y práctica.

## TP1:  Contrato ejecutable y núcleo funcional {#tp1:-contrato-ejecutable-y-núcleo-funcional}

El objetivo del primer incremento será demostrar que el grupo comprende el límite de su módulo y puede expresar e implementar un contrato estable. Las dependencias con otros servicios podrán simularse para evitar que el avance dependa del calendario de terceros.

### Alcance mínimo {#alcance-mínimo}

* Requerimientos y reglas del módulo acordados con la cátedra, identificados por código y prioridad.  
* Contrato OpenAPI completo para las operaciones comprometidas, incluyendo parámetros, esquemas, validaciones, ejemplos, respuestas exitosas, errores y seguridad prevista.  
* Servicio ejecutable que implemente el contrato y las reglas principales del incremento.  
* Pruebas unitarias de las reglas de negocio y casos límite seleccionados.  
* Pruebas de integración que ejecuten la API y verifiquen que solicitudes y respuestas respetan OpenAPI.  
* Mocks o stubs de dependencias construidos a partir de sus contratos OpenAPI. Los dobles deberán reproducir casos exitosos, errores y demoras relevantes.  
* Persistencia mínima real o simulada según el acuerdo, sin comprometer una estructura compartida con otros módulos.  
* Contenedor del servicio y de sus dependencias propias, con comandos reproducibles de construcción y ejecución.

### Evidencias requeridas {#evidencias-requeridas}

* Repositorio, README, backlog inicial y release TP1.  
* Archivo OpenAPI versionado y visualización interactiva local.  
* Código fuente, Dockerfile, configuración de ejemplo y datos mínimos de prueba.  
* Suite automatizada con reporte de pruebas unitarias y de integración.  
* Matriz de trazabilidad entre requerimiento, operación OpenAPI, regla implementada y prueba.  
* Demostración breve del módulo en aislamiento y explicación de sus decisiones principales.

### Criterios de aceptación {#criterios-de-aceptación}

* El contrato puede ser interpretado y consumido sin consultar el código interno.  
* La API ejecutable coincide con el contrato publicado.  
* Las reglas acordadas se verifican automáticamente y los casos de error son observables.  
* El servicio puede iniciarse desde un entorno limpio siguiendo el README.  
* Cada integrante puede explicar al menos una regla, una operación y una prueba relevante

### TP 1 Propuesta de Rubrica	 {#tp-1-propuesta-de-rubrica}

| Dimensión | Aspectos observables | Puntaje |
| :---- | :---- | ----- |
| **Funcionalidad** | Requerimientos acordados implementados, reglas principales, validaciones y casos de error demostrables. | 15 |
| **Arquitectura y código** | Límite del módulo, separación de responsabilidades, código mantenible, estándares y persistencia desacoplada. | 15 |
| **Contratos e interoperabilidad** | OpenAPI completo y válido; coincidencia entre contrato y API, mocks o stubs basados en contratos externos. | 20 |
| **Calidad** | Pruebas unitarias de reglas y casos límite; pruebas de integración de la API, matriz de trazabilidad. | 20 |
| **Operación** | Dockerfile, configuración externa, ejecución desde un entorno limpio y README reproducible. | 10 |
| **Seguridad y datos** | Validación de entradas, tratamiento de errores, ausencia de secretos en el repositorio y propiedad de los datos. | 5 |
| **Trabajo en equipo** | Backlog, distribución de tareas, uso del repositorio, revisiones y evidencia de participación equilibrada. | 5 |
| **Defensa** | Demostración del módulo y explicación individual de una regla, una operación OpenAPI y una prueba | 10 |
| **Total** |  | **100** |

## TP2:  Integración con servicios de otros grupos {#tp2:-integración-con-servicios-de-otros-grupos}

El objetivo del segundo incremento será reemplazar dependencias simuladas por servicios reales y comprobar que los contratos permiten colaboración entre equipos. El módulo deberá integrarse los servicios desarrollados por otros grupos, ejecutados como contenedores locales o mediante endpoints remotos acordados.

### Alcance mínimo {#alcance-mínimo-1}

* Integración funcional con un mínimo de tres módulos externos necesarios para el recorrido del servicio.  
* Consumo de imágenes versionadas publicadas por los equipos proveedores o acceso a un entorno remoto estable.  
* Al menos una integración síncrona y una asíncrona cuando la responsabilidad del módulo lo justifique. Las excepciones deberán acordarse con la cátedra.  
* Configuración externa de URLs, credenciales, colas, puertos y tiempos de espera.  
* Pruebas de integración y contrato entre consumidores y proveedores, incluyendo respuestas inválidas, indisponibilidad y demora.  
* Tratamiento de reintentos, idempotencia, vencimientos o concurrencia en al menos un caso relevante del módulo.  
* Autenticación y autorización básica entre el cliente y las APIs protegidas.  
* Actualización compatible del contrato y publicación de la imagen del módulo en una registry accesible para la cátedra y los demás grupos.

### Evidencias requeridas {#evidencias-requeridas-1}

* Release TP2 e imagen con etiqueta de versión explícita.  
* Archivo compose o instrucciones equivalentes para iniciar el módulo y sus tres integraciones.  
* Catálogo de dependencias, endpoints, eventos, colas y versiones utilizadas.  
* Resultados de pruebas de integración y registro de incidentes encontrados entre grupos.  
* Logs con identificador de correlación que permitan seguir al menos un recorrido distribuido.  
* Demostración del caso exitoso y de una falla controlada sin acceder a bases de datos ajenas.

### Criterios de aceptación {#criterios-de-aceptación-1}

* Las tres integraciones se ejecutan de forma reproducible y cumplen una funcionalidad acordada.  
* La indisponibilidad de una dependencia produce una respuesta controlada y diagnosticable.  
* No existen acoplamientos a tablas, clases o archivos internos de otro grupo.  
* Las versiones de contratos e imágenes utilizadas están documentadas.  
* Los defectos de integración fueron registrados y resueltos colaborativamente (existen evidencias en issue en el repositorio)

### TP 2 Propuesta de Rubrica	 {#tp-2-propuesta-de-rubrica}

| Dimensión | Aspectos observables | Puntaje |
| :---- | :---- | ----- |
| **Funcionalidad** | Recorrido acordado funcionando mediante, como mínimo, tres servicios externos reales. | 10 |
| **Arquitectura y código** | Integraciones desacopladas, responsabilidades claras y tratamiento adecuado de comunicaciones síncronas y asíncronas. | 10 |
| **Contratos e interoperabilidad** | Compatibilidad consumidor-proveedor, versionado de APIs e imágenes, eventos y colas documentados. | 20 |
| **Calidad** | Pruebas de integración y contrato, casos de demora, respuestas inválidas e indisponibilidad; concurrencia o idempotencia. | 15 |
| **Operación** | Imágenes versionadas, registry, archivo compose o equivalente, configuración externa, health checks y logs correlacionados. | 15 |
| **Seguridad y datos** | Autenticación, autorización, gestión de secretos y ausencia de acceso directo a bases de datos de otros grupos. | 10 |
| **Trabajo en equipo** | Coordinación con proveedores y consumidores, issues, acuerdos, revisiones e incidentes resueltos colaborativamente. | 10 |
| **Defensa** | Demostración de un caso exitoso y una falla controlada, explicación individual de las integraciones. | 10 |
| **Total** |  | **100** |

## TP3: Plataforma completa y coloquio final {#tp3:-plataforma-completa-y-coloquio-final}

El tercer incremento integrará los nueve módulos en una plataforma funcional. Cada consorcio deberá demostrar que los componentes de distintos grupos colaboran de punta a punta y que la solución puede operarse, probarse y diagnosticarse como un sistema distribuido.

### Alcance mínimo {#alcance-mínimo-2}

* Composición integrada de una implementación de cada módulo M1 a M9.  
* Cliente web responsivo común o conjunto coherente de interfaces que permita ejecutar los recorridos críticos sin invocar manualmente cada API.  
* Recorrido completo de viaje inmediato: identidad, perfiles, disponibilidad, ubicación, solicitud, despacho, aceptación, viaje, tarifa, pago y notificación o comprobante.  
* Recorrido completo de reserva: creación para una fecha futura, confirmación, recordatorio, activación en despacho, viaje y cierre o cancelación según las reglas acordadas.  
* Demostración de al menos un caso de concurrencia, como aceptación simultánea, activación duplicada de reserva o doble intento de cobro, sin efectos duplicados.  
* Pruebas End-to-End automatizadas sobre los contenedores, además de las pruebas de cada módulo.  
* Health checks, logs correlacionados y tratamiento de una falla parcial durante un recorrido crítico.  
* Ejecución local completa obligatoria. Publicación cloud opcional o acordada cuando existan recursos y condiciones institucionales.  
* Presentación conjunta del consorcio y coloquio individual sobre el módulo propio y su participación en el sistema completo.

### Evidencias requeridas {#evidencias-requeridas-2}

* Release final de cada módulo y manifiesto de versiones de la plataforma.  
* Composición completa, guía de operación, datos de prueba y procedimiento de recuperación.  
* Diagrama actualizado de componentes, despliegue, datos y secuencias de los dos recorridos críticos.  
* Resultados de pruebas End-to-End, concurrencia y seguridad seleccionadas.  
* Informe de integración con decisiones, incidentes, correcciones y aprendizajes del consorcio.  
* Presentación funcional y defensa de responsabilidades, contratos y trade-offs.

### Criterios de aceptación {#criterios-de-aceptación-2}

* Los dos recorridos críticos pueden completarse a través de interfaces públicas.  
* La plataforma no depende de pasos manuales ocultos ni de acceso directo a bases de datos.  
* Las fallas demostradas son visibles, controladas y no generan estados imposibles o efectos duplicados.  
* La versión de cada módulo puede identificarse y sustituirse conforme al contrato acordado.  
* Los integrantes pueden explicar tanto su módulo como sus interacciones dentro de la solución integral.

### TP 3 Propuesta de Rubrica	 {#tp-3-propuesta-de-rubrica}

| Dimensión | Aspectos observables | Puntaje |
| :---- | :---- | ----- |
| **Funcionalidad** | Recorrido completo de viaje inmediato y recorrido completo de reserva mediante interfaces públicas. | 20 |
| **Arquitectura y código** | Integración coherente de M1 a M9, módulos sustituibles, responsabilidades preservadas y correcciones anteriores incorporadas. | 10 |
| **Contratos e interoperabilidad** | Compatibilidad final de APIs y eventos; manifiesto de versiones; ausencia de integraciones mediante mecanismos internos. | 10 |
| **Calidad** | Pruebas End-to-End, concurrencia, idempotencia, fallas parciales, regresión y evidencia automatizada. | 15 |
| **Operación** | Composición completa, guía de ejecución, datos de prueba, health checks, logs correlacionados y recuperación. | 10 |
| **Seguridad y datos** | Autorización en recorridos completos, privacidad, auditoría, gestión de secretos y controles básicos de seguridad. | 10 |
| **Trabajo en equipo** | Coordinación del consorcio, integración de nueve módulos, resolución de incidentes y aportes verificables. | 10 |
| **Defensa** | Presentación conjunta y coloquio individual sobre el módulo, contratos, decisiones, interacciones y trade-offs. | 15 |
| **Total** |  | **100** |

# Anexo 1: Escenario {#anexo-1:-escenario}

## Escenario: Plataforma distribuida de movilidad urbana bajo demanda {#escenario:-plataforma-distribuida-de-movilidad-urbana-bajo-demanda}

La plataforma conectará clientes que necesitan trasladarse con conductores habilitados que ofrecen servicios en auto o moto. Deberá admitir solicitudes inmediatas y reservas para una fecha futura, acompañar el ciclo completo del viaje y coordinar identidad, datos de perfiles, ubicación, despacho, pagos y comunicaciones mediante servicios independientes

## Actores  {#actores}

* **Cliente:** persona que administra su perfil, solicita o reserva viajes, selecciona el tipo de vehículo, paga, cancela y califica.  
* **Conductor:** persona habilitada que administra vehículos, publica disponibilidad y ubicación, responde ofertas, ejecuta viajes y califica.  
* **Operador o administrador:** rol que gestiona habilitaciones, bloqueos, parámetros, incidentes y consultas operativas.  
* **Servicios externos:** proveedores de identidad, mapas, pagos, mensajería y almacenamiento, reales o simulados según la etapa.  
* **Equipo integrador:** conjunto de grupos que opera una instancia completa y acuerda versiones, configuración y datos de demostración.

## Dominio de la solucion {#dominio-de-la-solucion}

* Un viaje tendrá un ciclo de vida controlado y un historial de transiciones no destructivo.  
* Una solicitud sólo podrá quedar asignada a un conductor, incluso ante respuestas concurrentes.  
* Una reserva activada originará como máximo una solicitud de despacho, aunque el evento se procese más de una vez.  
* Un pago o reintegro deberá ser idempotente y auditable.  
* Cada módulo será propietario de sus datos y colaborará mediante APIs o eventos.  
* La ausencia o demora de un servicio externo deberá producir un comportamiento explícito, nunca un bloqueo indefinido.

## Módulos {#módulos}

| ID | Módulo | Responsabilidad  | Integraciones clave |
| :---- | :---- | :---- | :---- |
| **M1** | **Identidad y Acceso** | Credenciales, autenticación, roles, permisos y revocación. | Todos los módulos protegidos. |
| **M2** | **Clientes** | Perfil, preferencias, direcciones, historial resumido y calificaciones. | M1, M6, M9. |
| **M3** | **Conductores y Vehículos** | Perfil, habilitación, vehículos, documentación y estado operativo. | M1, M4, M5, M6. |
| **M4** | **Ubicación y Disponibilidad** | Posición vigente, disponibilidad, proximidad, distancia y ETA (Estimated Time of Arrival /Tiempo Estimado de Llegada). | M3, M5, mapas. |
| **M5** | **Solicitud y Despacho** | Solicitudes inmediatas o activadas por reserva, candidatos, ofertas y asignación única. | M2, M3, M4, M6, M9. |
| **M6** | **Viajes y Ciclo de Vida** | Estados, arribo, inicio, finalización, cancelación y auditoría. | M5, M7, M8. |
| **M7** | **Tarifas, Pagos y Liquidaciones** | Estimación, cobro, cancelación, reintegro y liquidación. | M4, M6, M9, pasarela. |
| **M8** | **Notificaciones, Documentos y Soporte** | Avisos, QR, comprobantes, seguimiento de envíos y tickets. | Eventos de M5, M6, M7 y M9. |
| **M9** | **Reservas de Viajes** | Programación futura, modificación, confirmación, recordatorio y activación. | M2, M4, M5, M7, M8. |

## Requerimientos funcionales  {#requerimientos-funcionales}

Los siguientes requerimientos constituyen la línea base común. La cátedra definirá cuáles integran cada entrega y podrá ajustar su profundidad. Las reglas adicionales acordadas por un grupo deberán conservar la numeración o incorporar un identificador nuevo para mantener la trazabilidad.

## M1: Identidad y Acceso {#m1:-identidad-y-acceso}

| ID | Requerimiento | Descripción funcional |
| :---- | :---- | :---- |
| **RF-1.1** | **Registro de identidad** | El sistema deberá permitir registrar clientes y conductores con los datos mínimos definidos por la cátedra, validando unicidad y formato. |
| **RF-1.2** | **Autenticación** | El sistema deberá permitir iniciar sesión y obtener una credencial de acceso para consumir operaciones protegidas. |
| **RF-1.3** | **Roles y permisos** | El sistema deberá diferenciar, como mínimo, los roles Cliente, Conductor y Operador o Administrador, y autorizar cada operación según el rol. |
| **RF-1.4** | **Validación de credenciales** | El servicio deberá permitir a los demás módulos validar la identidad y los permisos sin compartir contraseñas ni datos internos. |
| **RF-1.5** | **Recuperación y revocación** | El sistema deberá permitir recuperar el acceso y revocar credenciales o sesiones cuando corresponda. |
| **RF-1.6** | **Identidad federada** | La evolución del módulo deberá admitir OAuth 2.0, OpenID Connect o un mecanismo equivalente aprobado por la cátedra. |

## M2:  Clientes {#m2:-clientes}

| ID | Requerimiento | Descripción funcional |
| :---- | :---- | :---- |
| **RF-2.1** | **Perfil de cliente** | El sistema deberá permitir crear, consultar y actualizar los datos del perfil del cliente. |
| **RF-2.2** | **Direcciones frecuentes** | El sistema deberá permitir registrar orígenes y destinos favoritos o recientes sin depender de datos internos del módulo de ubicación. |
| **RF-2.3** | **Preferencias** | El sistema deberá permitir guardar preferencias de tipo de vehículo, comunicación y accesibilidad definidas para el escenario. |
| **RF-2.4** | **Historial de viajes** | El cliente deberá poder consultar un historial resumido obtenido mediante APIs del módulo de viajes y no mediante acceso directo a su base de datos. |
| **RF-2.5** | **Calificación del conductor** | El cliente deberá poder registrar una valoración posterior a un viaje completado, evitando duplicados para el mismo viaje. |
| **RF-2.6** | **Estado de cuenta** | El cliente y el operador autorizado deberán poder consultar el estado del perfil y los bloqueos administrativos vigentes. |

## M3: Conductores y Vehículos {#m3:-conductores-y-vehículos}

| ID | Requerimiento | Descripción funcional |
| :---- | :---- | :---- |
| **RF-3.1** | **Perfil de conductor** | El sistema deberá permitir crear y consultar los datos del conductor y su estado de habilitación. |
| **RF-3.2** | **Vehículos Auto y Moto** | El sistema deberá permitir registrar uno o más vehículos e indicar los tipos de servicio para los que se encuentran habilitados. |
| **RF-3.3** | **Documentación** | El sistema deberá registrar metadatos de licencia, seguro y documentación del vehículo, incluyendo vencimientos. |
| **RF-3.4** | **Habilitación** | Un operador autorizado deberá poder aprobar, observar, suspender o rechazar una habilitación con motivo trazable. |
| **RF-3.5** | **Estado operativo** | El sistema deberá impedir que un conductor o vehículo no habilitado participe del despacho. |
| **RF-3.6** | **Disponibilidad** | El conductor deberá poder declararse conectado o desconectado y disponible o no disponible, coordinando ese estado con M4. |
| **RF-3.7** | **Calificación del cliente** | El conductor deberá poder valorar al cliente después de un viaje completado, evitando registros duplicados. |

## M4: Ubicación y Disponibilidad {#m4:-ubicación-y-disponibilidad}

| ID | Requerimiento | Descripción funcional |
| :---- | :---- | :---- |
| **RF-4.1** | **Actualización de ubicación** | El sistema deberá recibir coordenadas del conductor con marca temporal mientras se encuentre conectado. |
| **RF-4.2** | **Conductores cercanos** | El sistema deberá consultar conductores disponibles próximos a un origen y compatibles con el tipo de vehículo solicitado. |
| **RF-4.3** | **Vencimiento de ubicación** | El sistema deberá excluir ubicaciones antiguas mediante un tiempo de vida configurable para evitar conductores fantasma. |
| **RF-4.4** | **Cambio de disponibilidad** | El sistema deberá reflejar cambios de disponibilidad y reservar temporalmente a un conductor cuando participe de una oferta o viaje. |
| **RF-4.5** | **Geocodificación** | El sistema deberá resolver direcciones y coordenadas mediante un proveedor externo o un servicio simulado. |
| **RF-4.6** | **ETA y distancia** | El sistema deberá obtener o estimar distancia y tiempo para apoyar el despacho, la reserva y el cálculo de tarifa. |
| **RF-4.7** | **Privacidad de ubicación** | El sistema deberá limitar la conservación y exposición de coordenadas al propósito y período definidos para el escenario. |

## M5: Solicitud y Despacho {#m5:-solicitud-y-despacho}

| ID | Requerimiento | Descripción funcional |
| :---- | :---- | :---- |
| **RF-5.1** | **Solicitud de viaje** | El cliente deberá poder solicitar un viaje inmediato indicando origen, destino y tipo de vehículo. |
| **RF-5.2** | **Solicitud desde reserva** | El módulo deberá aceptar la activación de una reserva vigente y crear como máximo una solicitud de despacho asociada. |
| **RF-5.3** | **Búsqueda de candidatos** | El sistema deberá seleccionar conductores disponibles según proximidad, habilitación y tipo de vehículo. |
| **RF-5.4** | **Oferta con vencimiento** | El sistema deberá enviar una oferta a uno o más conductores con un tiempo máximo de respuesta. |
| **RF-5.5** | **Aceptar o rechazar** | El conductor deberá poder aceptar o rechazar una oferta mientras se encuentre vigente. |
| **RF-5.6** | **Asignación única** | Ante respuestas concurrentes, el sistema deberá garantizar que sólo un conductor quede asignado a la solicitud. |
| **RF-5.7** | **Cancelación previa** | El cliente deberá poder cancelar antes de la asignación o conforme a las reglas acordadas. |
| **RF-5.8** | **Sin disponibilidad** | El sistema deberá informar cuando no existan candidatos adecuados o finalice el período de búsqueda. |
| **RF-5.9** | **Trazabilidad del despacho** | El sistema deberá registrar eventos de búsqueda, oferta, rechazo, vencimiento, aceptación y cancelación. |

## M6: Viajes y Ciclo de Vida {#m6:-viajes-y-ciclo-de-vida}

| ID | Requerimiento | Descripción funcional |
| :---- | :---- | :---- |
| **RF-6.1** | **Estados del viaje** | El sistema deberá administrar estados válidos y transiciones controladas del viaje. |
| **RF-6.2** | **Consulta de estado** | Clientes, conductores y operadores autorizados deberán poder consultar el estado actual y un resumen del viaje. |
| **RF-6.3** | **Arribo del conductor** | El conductor asignado deberá poder indicar que llegó al punto de retiro. |
| **RF-6.4** | **Inicio validado** | El viaje sólo deberá iniciarse cuando se cumpla la condición de verificación acordada, por ejemplo un QR de un solo uso. |
| **RF-6.5** | **Finalización** | El conductor deberá poder finalizar el viaje registrando los datos necesarios de tiempo, distancia y cierre. |
| **RF-6.6** | **Cancelación por cliente** | El cliente deberá poder cancelar con un motivo, respetando el estado y el eventual cargo definido. |
| **RF-6.7** | **Cancelación por conductor** | El conductor deberá poder cancelar con un motivo y devolver la solicitud al despacho cuando corresponda. |
| **RF-6.8** | **Historial de transiciones** | El sistema deberá mantener un historial no destructivo de estados, actores, fechas y motivos. |

## M7: Tarifas, Pagos y Liquidaciones {#m7:-tarifas,-pagos-y-liquidaciones}

| ID | Requerimiento | Descripción funcional |
| :---- | :---- | :---- |
| **RF-7.1** | **Estimación de tarifa** | El sistema deberá calcular una estimación basada en tipo de vehículo, distancia, tiempo y parámetros configurables. |
| **RF-7.2** | **Método de pago** | El cliente deberá poder registrar o seleccionar un medio de pago permitido por el escenario. |
| **RF-7.3** | **Autorización y captura** | El sistema deberá simular o integrar la autorización y captura del pago conforme al estado del viaje. |
| **RF-7.4** | **Cargo de cancelación** | El sistema deberá calcular y registrar un cargo de cancelación cuando las reglas lo indiquen. |
| **RF-7.5** | **Reintegro** | El sistema deberá registrar un reintegro total o parcial ante una cancelación o ajuste válido posterior al cobro. |
| **RF-7.6** | **Idempotencia de pago** | La repetición de una misma orden de cobro o reintegro no deberá generar operaciones financieras duplicadas. |
| **RF-7.7** | **Historial financiero** | El sistema deberá conservar la trazabilidad de autorizaciones, capturas, rechazos, cargos y reintegros. |
| **RF-7.8** | **Liquidación al conductor** | El sistema deberá calcular o simular el importe a liquidar al conductor y registrar su estado. |

## M8:  Notificaciones, Documentos y Soporte {#m8:-notificaciones,-documentos-y-soporte}

| ID | Requerimiento | Descripción funcional |
| :---- | :---- | :---- |
| **RF-8.1** | **Notificaciones de viaje** | El sistema deberá notificar los hitos de solicitud, asignación, arribo, inicio, cancelación y finalización por uno o más canales. |
| **RF-8.2** | **Notificaciones de reserva** | El sistema deberá notificar creación, modificación, confirmación, recordatorio, activación y cancelación de reservas. |
| **RF-8.3** | **QR de verificación** | El sistema deberá generar un QR temporal y de un solo uso asociado al viaje, sin exponer datos sensibles. |
| **RF-8.4** | **Comprobante PDF** | El sistema deberá generar un comprobante posterior a la finalización o pago con identificadores, fechas e importe. |
| **RF-8.5** | **Reenvío de comprobante** | El usuario autorizado deberá poder volver a solicitar el enlace o envío del comprobante. |
| **RF-8.6** | **Seguimiento de entrega** | El sistema deberá registrar el estado de los intentos de notificación y permitir reintentos controlados. |
| **RF-8.7** | **Soporte asociado** | El sistema deberá crear y consultar tickets asociados a un viaje, reserva o pago y registrar su estado. |
| **RF-8.8** | **Consumo asíncrono** | El módulo deberá procesar eventos desde una cola para que comunicaciones y documentos no bloqueen el flujo principal. |

##  M9: Reservas de Viajes {#m9:-reservas-de-viajes}

| ID | Requerimiento | Descripción funcional |
| :---- | :---- | :---- |
| **RF-9.1** | **Crear reserva** | El cliente deberá poder reservar un viaje indicando origen, destino, tipo de vehículo, fecha, hora y zona horaria. |
| **RF-9.2** | **Ventana de anticipación** | El sistema deberá validar la anticipación mínima y máxima permitida para crear o modificar una reserva. |
| **RF-9.3** | **Validación de datos** | El sistema deberá validar cliente habilitado, direcciones, cobertura, tipo de vehículo y condiciones definidas para la fecha solicitada. |
| **RF-9.4** | **Estimación y condiciones** | El sistema deberá solicitar una estimación de tarifa y presentar condiciones de confirmación, modificación y cancelación. |
| **RF-9.5** | **Confirmación** | El sistema deberá registrar la reserva en estado pendiente o confirmada según las reglas y dependencias acordadas. |
| **RF-9.6** | **Modificar o reprogramar** | El cliente deberá poder modificar datos permitidos o reprogramar mientras la reserva no haya sido activada ni supere el límite temporal. |
| **RF-9.7** | **Cancelar reserva** | El cliente u operador autorizado deberá poder cancelar con motivo y eventual cargo según las reglas vigentes. |
| **RF-9.8** | **Recordatorios** | El sistema deberá solicitar notificaciones previas configurables para cliente y, cuando corresponda, conductor. |
| **RF-9.9** | **Activación en despacho** | Al llegar el momento configurado, el sistema deberá solicitar a M5 la creación de una solicitud de viaje vinculada a la reserva. |
| **RF-9.10** | **Activación idempotente** | Los reintentos o eventos duplicados deberán producir como máximo una solicitud de despacho para la misma reserva. |
| **RF-9.11** | **Vencimiento y no disponibilidad** | El sistema deberá registrar la expiración o imposibilidad de servicio y notificar alternativas o cancelación según el alcance acordado. |
| **RF-9.12** | **Historial de reserva** | El sistema deberá conservar un historial de creación, confirmación, cambios, recordatorios, activación y cancelación. |

## Requerimientos técnicos y no funcionales transversales {#requerimientos-técnicos-y-no-funcionales-transversales}

| ID | Atributo | Condición mínima | Etapa |
| :---- | :---- | :---- | :---- |
| **RNF-01** | **Libertad tecnológica** | Lenguaje y framework a elección del grupo, con aprobación y justificación técnica. | TP1 |
| **RNF-02** | **Arquitectura modular** | Nueve servicios con límites y responsabilidades explícitas. Dos implementaciones independientes por módulo cuando la matrícula lo permita. | TP1 |
| **RNF-03** | **Contratos** | APIs síncronas definidas con OpenAPI y errores consistentes. Eventos documentados en un catálogo común. | TP1 |
| **RNF-04** | **Contenedores** | Cada módulo y dependencia deberá ejecutarse mediante imágenes OCI reproducibles y versionadas. | TP1 |
| **RNF-05** | **Propiedad de datos** | Cada servicio controlará su persistencia. Quedará prohibido consultar directamente tablas de otro módulo. | TP1-TP2 |
| **RNF-06** | **Configuración y secretos** | URLs, puertos, credenciales y claves se configurarán externamente y no se almacenarán en el repositorio. | TP1 |
| **RNF-07** | **Pruebas** | Pruebas unitarias y de integración desde TP1, de integración distribuida en TP2 y End-to-End en TP3. | TP1-TP3 |
| **RNF-08** | **Concurrencia** | La solución impedirá doble asignación, doble activación, doble finalización y doble cobro ante solicitudes concurrentes. | TP1-TP3 |
| **RNF-09** | **Idempotencia** | Operaciones críticas y consumidores de mensajes tolerarán reintentos sin duplicar efectos. | TP2 |
| **RNF-10** | **Mensajería** | Se utilizará RabbitMQ o alternativa aprobada para flujos asíncronos acordados. | TP2 |
| **RNF-11** | **Caché y vencimiento** | Redis o alternativa aprobada administrará estado efímero, TTL e invalidación cuando corresponda. | TP2 |
| **RNF-12** | **Seguridad** | Autenticación, autorización, validación, HTTPS en entornos publicados y controles básicos de vulnerabilidades web. | TP2-TP3 |
| **RNF-13** | **Resiliencia** | Timeouts, reintentos limitados y tratamiento explícito de indisponibilidad sin bloqueos indefinidos. | TP2-TP3 |
| **RNF-14** | **Salud y diagnóstico** | Health checks, logs estructurados y correlación por identificador de solicitud, viaje o reserva. | TP2-TP3 |
| **RNF-15** | **Usabilidad** | Cliente responsivo con estados claros de espera, confirmación, rechazo, cancelación, error y recuperación. | TP3 |
| **RNF-16** | **Performance** | El consorcio definirá y medirá al menos una meta del recorrido crítico. | TP3 |
| **RNF-17** | **Automatización** | El repositorio ejecutará build y pruebas automáticamente. La publicación de imágenes será recomendada mediante pipeline. | TP2-TP3 |
| **RNF-18** | **Portabilidad** | La solución completa se ejecutará localmente y podrá publicarse en cloud sin modificar el código de negocio. | TP3 |
| **RNF-19** | **Privacidad y auditoría** | No se expondrán datos sensibles en logs, QR o URLs. Las operaciones críticas conservarán trazabilidad. | TP3 |
| **RNF-20** | **Documentación** | README, diagramas, contratos, decisiones y procedimientos deberán mantenerse junto con la versión correspondiente. | TP1-TP3 |

## Evaluación, seguimiento y evidencias {#evaluación,-seguimiento-y-evidencias}

La evaluación considerará el producto obtenido y el proceso de ingeniería utilizado para construirlo. Se valorará el cumplimiento del alcance acordado, la calidad del contrato, la corrección de las reglas, la automatización de pruebas, la integración con terceros, la seguridad, la reproducibilidad y la capacidad de explicar decisiones. La cátedra utilizará una rúbrica específica por entrega y podrá complementar la evidencia grupal con preguntas individuales.

## Dimensiones de las rubrica por entrega {#dimensiones-de-las-rubrica-por-entrega}

* **Funcionalidad:** requerimientos acordados completos, consistentes y demostrables  
* **Arquitectura y código:** responsabilidades claras, diseño mantenible y uso adecuado de las herramientas elegidas  
* **Contratos e interoperabilidad:** OpenAPI correcto, compatible y suficiente para consumidores externos  
* **Calidad:** pruebas relevantes, casos límite, trazabilidad y evidencia reproducible  
* **Operación:** contenedores, configuración, health checks, logs y procedimiento de ejecución  
* **Seguridad y datos:** autorización, validación, secretos, propiedad de datos y ausencia de accesos indebidos  
* **Trabajo en equipo:** planificación, aportes equilibrados, revisiones, comunicación e incidentes resueltos  
* **Defensa:** comprensión individual del módulo, sus contratos y su participación en los recorridos completos

## Instancias de seguimiento/entregas {#instancias-de-seguimiento/entregas}

* Revisión breve del backlog y riesgos antes de congelar el alcance de cada entrega  
* Clínicas de contrato entre proveedores y consumidores antes de TP2.  
* Pruebas de homologación de imágenes y contratos en fechas intermedias.  
* Revisión de integración por consorcio antes de TP3  
* Retroalimentación posterior a cada entrega con correcciones que deberán incorporarse en la siguiente release.

## Uso responsable de inteligencia artificial {#uso-responsable-de-inteligencia-artificial}

Las herramientas de inteligencia artificial generativa podrán utilizarse como apoyo para explorar alternativas, generar borradores de código o pruebas y revisar documentación técnica, conforme a los lineamientos de la cátedra. Todo resultado deberá ser revisado, adaptado, probado y comprendido. El grupo será responsable por seguridad, licencias, funcionamiento y autoría, y cada integrante deberá poder defender lo incorporado.

## Criterios de entrega final del escenario {#criterios-de-entrega-final-del-escenario}

* Cada requerimiento seleccionado para una entrega se vincula con una operación, implementación, prueba y evidencia.  
* Cada módulo puede construirse y probarse en forma aislada mediante contratos, pero demuestra integración real en las etapas correspondientes.  
* Los servicios de otros grupos se consumen mediante APIs, eventos o imágenes versionadas, nunca mediante atajos internos.  
* Los recorridos de viaje inmediato y reserva funcionan de punta a punta en la plataforma integrada.  
* Las situaciones concurrentes no producen asignaciones, activaciones, finalizaciones o cobros duplicados.  
* Las fallas de red y servicios externos tienen tratamiento explícito y quedan registradas para su diagnóstico.  
* La solución completa puede ejecutarse siguiendo instrucciones reproducibles y sin depender del entorno personal de un integrante.  
* Las decisiones y cambios quedan documentados y pueden explicarse durante el coloquio.  
* El escenario admite mejoras propuestas por los grupos sin perder comparabilidad, interoperabilidad ni los resultados de aprendizaje de la materia.


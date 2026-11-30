# ADR 2: Estrategia de persistencia y acceso a datos con SQL puro sobre PostgreSQL

- **Estado:** Aceptado
- **Fecha:** 17 de octubre de 2026
- **Participantes:** Lucas Rabinovich, Ian Gabriel Hakanson, Joaquín Rubén Valdez

> **Nota de formato.** Este ADR existió primero como PDF. Se transcribió a Markdown el 30 de
> noviembre de 2026 para que fuera editable y revisable en el repositorio como los demás. El
> contenido es el del PDF; lo único agregado es la sección «Estado de la decisión al 30/11/2026»
> del final. El PDF queda como copia histórica.

## Contexto

El sistema requiere almacenar datos relacionales complejos (usuarios, entidades de negocio,
transacciones, estados y relaciones) garantizando consistencia, integridad referencial y un alto
rendimiento ante condiciones de concurrencia y tareas pesadas. La cátedra exige elegir un motor
relacional —se recomienda PostgreSQL— y definir formalmente la estrategia de acceso a datos entre
tres opciones: SQL directo, query builder u ORM, exigiendo que el grupo sea capaz de mostrar y
explicar con precisión el SQL exacto que se termina ejecutando.

## Opciones consideradas

### 1. ORM completo (por ejemplo Prisma o TypeORM)

- **Ventajas:** mapeo automático de tablas a objetos de dominio, migraciones integradas y
  abstracción total del lenguaje SQL mediante modelos orientados a objetos.
- **Desventajas:** introducen una capa «mágica» pesada que oculta las consultas SQL reales, lo que
  dificulta la optimización fina de rendimiento en operaciones concurrentes complejas; a menudo
  generan consultas ineficientes (problema N+1); y atan fuertemente la estructura de las entidades
  a la base de datos, chocando con los principios de una arquitectura hexagonal estricta.

### 2. Query builder tipado (por ejemplo Kysely o Knex.js)

- **Ventajas:** ofrece una interfaz fluida para construir consultas de forma programática,
  mantiene tipado estricto y permite visualizar el SQL generado.
- **Desventajas:** agrega una dependencia adicional de abstracción y una capa intermedia que,
  aunque menor que un ORM, sigue sin ofrecer el control absoluto y directo que se obtiene al
  escribir sentencias SQL nativas optimizadas.

### 3. SQL puro con cliente nativo (`pg`)

- **Ventajas:** control absoluto y total de cada sentencia SQL ejecutada, máximo rendimiento
  posible sin intermediarios, optimización precisa para escenarios de alta concurrencia —bloqueos
  de filas y transacciones explícitas— y total transparencia sobre qué comandos se envían a la
  base de datos.
- **Desventajas:** mayor esfuerzo manual para construir consultas dinámicas complejas, ausencia de
  tipado estricto automatizado —lo que exige disciplina en el mapeo de los resultados— y mayor
  responsabilidad del equipo en la correcta parametrización para prevenir inyecciones SQL.

## Decisión

Se decide adoptar **PostgreSQL** como motor de base de datos relacional junto con **SQL puro**,
mediante el cliente nativo `pg`, como estrategia de acceso a datos en la capa de infraestructura.

## Consecuencias

- **Lo que gana el sistema:** transparencia y control absoluto sobre las consultas ejecutadas, lo
  que permite optimizar al máximo las operaciones concurrentes y transaccionales complejas;
  ausencia de sobrecargas por abstracciones intermedias; y cumplimiento riguroso de la exigencia
  de poder mostrar y explicar el SQL exacto en la defensa.
- **Lo que pierde el sistema:** la abstracción de la capa de mapeo relacional-objeto, el control
  automatizado de la evolución del esquema mediante migraciones integradas en el mismo runtime del
  cliente, y la sincronización estática de tipos entre la base de datos y el código fuente.
- **Qué queda más difícil de ahora en adelante:** escribir y mantener manualmente el mapeo de las
  filas planas resultantes de las consultas hacia los modelos y entidades de dominio, y la
  construcción dinámica de cláusulas complejas en consultas condicionales extensas.

## Qué nos haría cambiar de decisión

Un crecimiento exponencial en la complejidad del esquema relacional y del dinamismo de las
consultas que vuelva insostenible el mantenimiento manual de las sentencias SQL puras,
justificando la adopción de una herramienta de mayor abstracción.

## Estado de la decisión al 30/11/2026

La decisión se sostuvo, y las dos consecuencias previstas se materializaron tal como estaban
anunciadas:

- No hay ORM ni query builder en el proyecto: la única dependencia de base de datos es `pg`, y
  todo el SQL está escrito a mano en `src/infra/db/`.
- El control de esquema se resolvió con migraciones propias (`src/infra/db/migraciones/`, 22
  archivos `.sql` numerados, aplicadas por `src/infra/db/migraciones.js`), que es exactamente «el
  control automatizado que se pierde», implementado a mano.
- El mapeo fila → entidad se escribe a mano en cada adaptador, con funciones `mapear*`.
- La responsabilidad sobre la parametrización se cubrió con una regla y con una prueba: ninguna
  consulta concatena valores, y `tests/integracion/identidad-pg.test.js` incluye un caso de
  inyección SQL que verifica que la consulta parametrizada no se altera.
- El control fino que motivó la decisión se usó de verdad: `SELECT ... FOR UPDATE`, índices
  únicos parciales y actualizaciones condicionales atómicas son lo que resuelve las carreras de
  asignación (ADR 4) y de capacidad en viajes compartidos (ADR 9).

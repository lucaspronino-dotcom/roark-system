# Desarrollo

## Docker con hot reload

Levantar el entorno dev completo:

```bash
docker compose -f docker-compose.dev.yml up -d --build
```

Servicios:

- `postgres`: PostgreSQL dev con base `db_roark_dev`, publicado en `localhost:5433`.
- `api`: Nest en watch mode, publicado en `localhost:3000`.
- `web`: Vite con hot reload, publicado en `localhost:5173` y proxyeado por Nginx como `http://dev.roark.uno`.

URLs utiles:

```text
http://dev.roark.uno
http://dev.roark.uno/api/health
http://localhost:5173
http://localhost:3000/health
```

El compose dev monta el repo como volumen. API y web usan volúmenes Docker
separados para `node_modules`, inicializados desde sus imágenes. Si cambia el
lockfile y el volumen de web ya existe, reconstruí la imagen y actualizá ese
volumen desde el lockfile antes de reiniciar el frontend:

```bash
docker compose -f docker-compose.dev.yml build web
docker compose -f docker-compose.dev.yml run --rm --no-deps --user root web npm ci -w @roark/web
docker compose -f docker-compose.dev.yml up -d --no-deps web
```

Nest guarda la compilación de Docker en un tmpfs propio. Así, una compilación
local con `npm run build:api` puede correr mientras el contenedor está en watch.

Vite guarda su caché de desarrollo en `/tmp/roark-vite-cache` dentro del contenedor,
donde puede escribir con el usuario configurado en Compose.

Vite limita el acceso directo a archivos al frontend, las dependencias y la
caché. El servidor de desarrollo rechaza pedidos `?raw` con HTTP 403 porque
la aplicación no usa esas importaciones y los pedidos de archivos inexistentes
pueden mostrar un error ENOENT en los navegadores conectados. Para comprobarlo,
ejecutá `node scripts/test-vite-dev.mjs` desde la raíz. La prueba levanta un
Vite temporal sin conectarse a PostgreSQL.

## DNS dev

Para usar `dev.roark.uno`, el DNS debe tener:

```text
A dev.roark.uno 200.58.96.246
```

El host esta permitido en Vite desde `apps/web/vite.config.js`.

## Variables locales sin Docker

Si corres API/Web directamente con npm, estos archivos definen el entorno local:

```text
apps/api/.env
apps/web/.env
```

Valores esperados:

```env
DATABASE_URL="postgresql://admin:roark@localhost:5433/db_roark_dev"
PORT=3000
```

```env
VITE_API_URL="http://localhost:3000"
```

Comandos sin Docker para la app:

```bash
npm run dev:api
npm run dev:host -w @roark/web
```

Para que esto funcione, el Postgres dev debe estar arriba. La forma mas simple es dejar corriendo solo la DB dev con Docker:

```bash
docker compose -f docker-compose.dev.yml up -d postgres
```

## Seed dev

Cargar datos demo:

```bash
docker compose -f docker-compose.dev.yml exec -T api npm run db:seed -w @roark/api
```

El seed es idempotente: usa `upsert`, por lo que se puede correr mas de una vez sin duplicar las entidades principales.

## Logs y reinicio

Los servicios `postgres`, `api` y `web` usan `restart: unless-stopped`: se
reinician automáticamente si fallan o se reinicia Docker/el servidor. Si se
detienen explícitamente, permanecen apagados hasta volver a iniciarlos.

```bash
docker compose -f docker-compose.dev.yml ps
docker compose -f docker-compose.dev.yml logs -f api web postgres
docker compose -f docker-compose.dev.yml restart api web
```

Apagar dev:

```bash
docker compose -f docker-compose.dev.yml down
```

Esto no apaga produccion porque el compose dev usa un nombre de proyecto separado: `roark-system-dev`.

## Ordenamiento del listado de contratos

Los seis encabezados permiten alternar ascendente/descendente; inicialmente se
ordena por carpeta ascendente. Cobros ordena por nombre de inquilino y Liquidación
por nombre de propietario. Estado ordena los alquileres por fecha de fin, con los
más próximos a vencer primero al seleccionar la columna. Los contratos
finalizados aparecen arriba con Estado ascendente y al fondo con Estado
descendente. Los contratos con estado «Vencido» cuya fecha de fin aún no pasó
quedan debajo de los alquileres vigentes. En móvil se usa el selector de columna y
dirección.
La búsqueda conserva el orden elegido. Los contratos con valores iguales se mantienen
separados, en el orden relativo recibido; las filas usan el ID del contrato como clave.

`apps/web/src/lib/contractSorting.js` concentra las claves admitidas y la comparación
local: carpetas con orden natural (2 antes que 10), fechas `día/mes/año`, texto español
sin diferencias por mayúsculas/acentos, y valores vacíos o fechas inválidas al final.
No modifica el arreglo de origen. Las pruebas están en `contractSorting.test.js`.

Para migrar a ordenamiento de backend, `ContractsTable` admite:

- `sort`: estado controlado `{ field, direction }` (o `null` para no ordenar).
- `onSortChange(nextSort)`: notifica los cambios al contenedor.
- `sortingMode="server"`: presenta los datos sin ordenarlos localmente.

El modo actual es `client`, con estado interno si no se proporciona `sort`.
En una implementación futura el contenedor deberá guardar el estado, consultar
`getContracts` al cambiarlo y pasar los resultados a la tabla. El servicio deberá
traducir las claves `folder`, `endDate`, `address`, `status`, `tenant`, `owner` y las
direcciones `asc`/`desc` a parámetros validados por la API. Hoy no se envían esos
parámetros ni existe ordenamiento nuevo en el backend. Los nombres de inquilino y
propietario requieren ordenar sus relaciones; las fechas deben usar el campo de
fecha real. Mantener la semántica de carpetas numéricas y valores vacíos, y usar un
desempate estable por ID si se incorpora paginación. En ese caso también habrá que
mover la búsqueda al servidor para filtrar el conjunto completo, no solo una página.

## Estado y filtros del listado de contratos

La etiqueta «Alquiler» se muestra en amarillo cuando quedan hasta dos meses
calendario y en rojo cuando queda un mes o menos, incluida la fecha de fin.
A partir del día siguiente al fin, aparece «Finalizado». Una rescisión anterior
al fin pactado muestra «Rescindido» desde el día de la baja, incluso cuando
luego pasa la fecha de fin original. Ambas causas dejan el gráfico vacío.

El panel lateral del listado ofrece «Mostrar contratos finalizados» y
«Mostrar contratos rescindidos». Ambas opciones están desactivadas por defecto.
Los finalizados siguen visibles hasta el mismo día del mes siguiente al
vencimiento inclusive, o hasta su último día si ese mes es más corto.
Por ejemplo, si vencen el 31 de enero siguen visibles hasta el último día
de febrero. Este plazo adicional no se aplica a los rescindidos.
Los registros marcados como vencidos sin una causa de cierre identificable
siguen accesibles con «Mostrar contratos finalizados». Mientras haya texto en el
buscador, se muestran todas las coincidencias sin filtrar por estado y se
conserva el orden elegido. Al borrar el texto o dejar solo espacios se vuelven
a aplicar los filtros seleccionados. «Restablecer» recupera la vista predeterminada. El panel admite
Escape, clic fuera y cierre por botón, con foco controlado por Radix Dialog.
La selección vive en la tabla y vuelve al valor inicial si esta se desmonta.

`apps/web/src/lib/contractFilters.test.js` comprueba la combinación con la búsqueda,
la restauración del listado y la conservación del orden y los datos originales.

## Períodos de alquiler

La ficha y la liquidación calculan los cortes según las cuotas y el intervalo
de ajuste. Con 24 cuotas y ajuste anual corresponden las cuotas 1 a 12 y 13 a 24.
Si sobran meses se agrega un último tramo parcial. Con ajuste cero hay un único
tramo. Al corregir cortes antiguos se conserva el importe asociado al inicio de
cada tramo. Abrir la ficha no modifica la base ni los recibos emitidos.

## Importes en pesos enteros

La liquidación redondea cada concepto y el pago al peso más cercano. Medio peso
se redondea hacia arriba en valor absoluto, también en descuentos. Los porcentajes
mantienen su precisión. La planilla, los nuevos recibos y sus PDF usan pesos
enteros. Los recibos históricos conservan los importes originales.

## Liquidador mensual

La pantalla principal abre la planilla desde «Liquidaciones». La vigencia se
evalúa para el mes indicado, hasta la fecha de fin o de rescisión. El filtro
oculta por defecto los contratos vencidos o rescindidos y permite mostrarlos
en los meses en que estuvieron vigentes. Los cambios se asocian al ID del
contrato. En teléfonos, los servicios se editan en tarjetas por contrato, con
desplazamiento vertical. En escritorio, la tabla crece con las filas y el
encabezado se mantiene visible al desplazar la página. Tab y Mayús+Tab recorren
los servicios configurados. Enter pasa al primer servicio de la siguiente fila
editable. Las celdas sin servicio se editan con clic. Se
pueden pegar bloques desde una planilla. Para evitar desplazar importes entre
contratos, el pegado de varias filas requiere quitar la búsqueda y mostrar todos los
contratos del período.

En un concepto regular nuevo, el período de aplicación empieza por defecto
el día 1 del mes en curso y termina en la fecha de fin del contrato. Ambas
fechas son editables y la fecha de fin se puede borrar. Los conceptos
existentes conservan su fecha guardada, incluso si no tienen fecha de fin.

Al crear un concepto regular, la categoría se detecta automáticamente por el
nombre. El selector solo aparece al editar el concepto y permite elegir la categoría,
incluida la opción «Sin categoría». Los conceptos combinados y los duplicados
requieren revisión. Los servicios nuevos creados en la planilla se cargan al
inquilino, sin efecto sobre el locador. Para los regulares, los efectos se pueden
configurar en «Conceptos».

Los números de agua, luz y gas pertenecen a la propiedad seleccionada por ID.
Cambiar de inquilino o iniciar otro contrato sobre esa propiedad conserva los
números. Varias propiedades pueden tener el mismo número y editarlo de forma
independiente. La ficha envía solo los números editados en `supplyNumbers` al
guardar el contrato. La API guarda ambos cambios en una misma transacción.
Para probarlo con dos inquilinos y un propietario existentes en desarrollo,
ejecutá `docker compose -f docker-compose.dev.yml exec -T api node scripts/test-property-supplies.cjs`.
La prueba revierte la transacción al terminar.

Al crear o editar un concepto regular de luz, agua o gas, la categoría
automática o manual habilita el número y el porcentaje de la ficha. El número
se guarda en la propiedad y el porcentaje en el contrato, en la misma operación
que el concepto. Cambiar de categoría solo guarda los datos de la elegida al
confirmar. Eliminar el concepto conserva los datos del suministro.

En Datos principales → Suministros, debajo de cada suministro de agua, luz y gas,
se puede configurar el porcentaje a cobrar entre 0 y 100 con hasta dos decimales.
Al guardar se confirman los cambios. Sin configuración se aplica el 100 %.
La planilla y la edición en la cuenta reciben el total de la factura. Para los
servicios identificados, la liquidación aplica `settings.supplyPercentages`
al total y redondea al peso más cercano antes de aplicar los efectos del concepto para
inquilino y locador. Los recibos emitidos conservan los importes originales.

Los ajustes de cada contrato guardan los importes de servicio por mes y concepto
en `settings.monthlyServices`. La planilla y el estado de cuenta usan la misma
regla de arrastre y las nuevas emisiones incluyen los valores de la cuenta.
Los recibos emitidos bloquean su período. El guardado confirma cada cambio y el
navegador conserva temporalmente los importes pendientes en la misma pestaña.
No se necesita migración de esquema.

Verificación adicional de persistencia y bloqueo con Prisma simulado:
`npm run build:api && node --test scripts/test-monthly-services.cjs`.

## Ajustes de alquiler en la ficha

Al seleccionar ICL o IPC, la ficha consulta `GET /contracts/rent-indices/:type`.
La API conserva la serie en memoria una hora. Requiere salida HTTPS al
[BCRA](https://api.bcra.gob.ar/estadisticas/v4.0/Monetarias/40) para ICL y al
[INDEC](https://www.indec.gob.ar/ftp/cuadros/economia/serie_ipc_divisiones.csv)
para IPC nacional nivel general. No se envían datos del contrato.

La ficha completa los tramos desde su día de inicio (hora argentina), aunque
el índice ya esté publicado antes de esa fecha. Si permanece abierta, revisa
la fecha cada minuto y al recuperar el foco, y consulta la serie al cambiar
de día y cada hora. Las correcciones manuales se conservan.

Cada tramo usa el alquiler de la última base manual multiplicado por el índice
de destino y dividido por el de origen, redondeado al peso. Para ICL se toma
el día de inicio de cada tramo (o el último día del mes si corresponde).
Para IPC se toman los niveles de dos meses antes de cada inicio. Por ejemplo,
de enero a abril se divide febrero por noviembre del año anterior.
Verificar el criterio pactado antes de guardar.

Los importes existentes sin metadatos de ajuste se respetan como manuales.
Los importes editados en la ficha se muestran en verde con la etiqueta «Manual».
«Volver a ICL» o «Volver a IPC» quita la corrección del tramo. Si falta un
índice no se proyecta. Se conservan cálculos guardados con la misma base,
fechas y serie. Al reabrir la ficha se consultan los índices nuevamente.
Solo guardar la ficha persiste los cambios en `settings.periods.rows`.
Los recibos históricos no se recalculan.

## Datos compartidos del propietario

La pestaña de propietarios de la ficha consulta el propietario por su ID.
Al guardar, la API actualiza los campos modificados junto con el contrato en
una transacción. DNI o CUIT usa `Person.dni` y la cuenta usa
`Owner.transferAliasOrCbu`. Las demás carpetas del mismo propietario leen
esos valores al abrirse. Los nombres iguales no vinculan registros distintos.

## Guardado de las pestañas de la ficha

«Guardar» en Propietarios o en Inquilino y garantes mantiene abierta la pestaña
y muestra la confirmación después de la respuesta de la API. Si es un contrato
nuevo o cambió la propiedad o el inquilino principal, se usa el guardado completo
de la ficha para establecer esas relaciones.

El DNI y la cuenta del propietario, los datos del inquilino principal y la
carpeta y dirección de la propiedad pertenecen a los registros compartidos.
Los demás inquilinos y garantes se conservan en `settings.tenantPanel`. La
descripción, participación y administración de la ficha se conservan en
`settings.ownerPanel`. Estos datos informativos no cambian los cálculos de
liquidación. Los cambios de cada pestaña se guardan en una transacción.

La prueba `docker compose -f docker-compose.dev.yml exec -T api node scripts/test-contract-panels.cjs`
crea registros temporales en desarrollo, verifica ambas pestañas y revierte
la transacción.

## Partida inmobiliaria

Se puede ingresar al crear una propiedad o editar haciendo clic en la partida
junto a Fecha de alta en Datos principales. El cambio se confirma con «Guardar
y salir» y se comparte entre los contratos de la misma propiedad.

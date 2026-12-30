# Rifa multi-proyecto — Instrucciones de implementación

Sistema para gestionar varias rifas a la vez desde **WebApps → Rifa**, con un link administrador único por proyecto (`#r/<hash>`).

## Arquitectura

| Pieza | Rol |
|-------|-----|
| Spreadsheet principal | Una hoja `Proyectos` (registro) + una hoja por rifa (`00`–`99`) |
| Apps Script (1 Web App) | Backend: CRUD de proyectos, números, config y banner |
| GitHub Pages | Hub `#rifa` (permiso `rifa`) + admin público `#r/<hash>` |

Código del backend listo para copiar: [`assets/gas-rifa-Código.js.txt`](../assets/gas-rifa-Código.js.txt).

## 1. Crear el Spreadsheet

1. En Google Drive, crea una hoja de cálculo nueva (puede estar vacía).
2. Copia el **ID** de la URL: `https://docs.google.com/spreadsheets/d/ESTE_ES_EL_ID/edit`
3. No hace falta crear la hoja `Proyectos` a mano: el script la crea al primer uso.

## 2. Desplegar Apps Script

1. Ve a [script.google.com](https://script.google.com) con la cuenta que tendrá el Spreadsheet.
2. **Nuevo proyecto** → borra el código por defecto.
3. Abre en el sitio el archivo `assets/gas-rifa-Código.js.txt`, copia **todo** y pégalo en `Código.js`.
4. Engranaje **Configuración del proyecto** → **Propiedades del script**:

| Propiedad | Valor |
|-----------|--------|
| `SPREADSHEET_ID` | ID del Spreadsheet del paso 1 |
| `MASTER_ADMIN_PIN` | Llave maestra que tú eliges (la misma del hub web) |

5. **Implementar** → **Nueva implementación** → tipo **Aplicación web**:
   - Ejecutar como: **Yo**
   - Quién tiene acceso: **Cualquiera**
6. Copia la URL que termina en `/exec`.

### Actualizar a la versión 2 (archivado automático)

1. Abre el proyecto de Apps Script existente y reemplaza **todo** `Código.js` con el contenido nuevo de `assets/gas-rifa-Código.js.txt`.
2. **Implementar → Administrar implementaciones →** lápiz (Editar) **→ Versión: «Nueva versión» → Implementar.** Así la URL `/exec` sigue siendo la misma y no hay que tocar `index.html`.
3. En el editor, elige la función `instalarArchivadoAutomatico` y pulsa **Ejecutar** una sola vez (acepta los permisos). Crea un activador diario (2 a.m.) que marca `activo = FALSE` en las rifas vencidas.
4. La columna `fecha_archivo` se agrega sola al final de la hoja `Proyectos` la primera vez que se lista o crea una rifa. Las rifas existentes quedan **sin fecha** (no se archivan solas) hasta que les pongas una desde el hub.

Aunque no instales el activador, una rifa vencida deja de abrir al instante: el script revisa la fecha en cada acceso. El activador solo mantiene la hoja al día.

## 3. Conectar el sitio

En [`index.html`](../index.html), dentro del bloque `<script>` de configuración:

```html
window.CPM_RIFA_GAS_URL = "https://script.google.com/macros/s/XXXX/exec";
```

Opcional (uploads de logo/iconos del banner):

```html
window.CPM_IMGBB_API_KEY = "TU_CLAVE_IMGBB";
```

Si no defines ImgBB, el front usa la clave por defecto del proyecto (igual que Ángeles).

Publica/despliega el sitio (GitHub Pages) para que los cambios de HTML/JS/CSS estén en línea.

## 4. Permisos de usuario

El hub `#rifa` exige sesión en Chino PC Master con **permiso Rifa** (`permisos.rifa`), configurable desde Admin de usuarios.

El enlace `#r/<hash>` es **público**: no requiere iniciar sesión; el hash es el secreto de acceso, tanto el de quien organiza como el de cada vendedor.

## 5. Uso del hub

1. Entra a **WebApps → Rifa**.
2. Escribe la **Llave Maestra** (= `MASTER_ADMIN_PIN`) y pulsa **Guardar**.
3. Pestaña **Lista → Activas**: proyectos vigentes, fecha en que se archivan (ícono de calendario para cambiarla), abrir/copiar el link, **archivar ahora** o eliminar.
4. Pestaña **Lista → Archivadas** (versión 2): rifas vencidas o archivadas a mano. **Reactivar** pide una nueva fecha de archivado o «sin fecha»; **Eliminar** borra la fila y la hoja de números.
5. **+ Nuevo**: crea la rifa (valida modalidad/fecha), elige el **archivado automático** (1 día, 1 semana o 1 mes después del sorteo, una fecha propia o sin fecha), genera la hoja `00`–`99` y el link `#r/…`, con botón para enviarlo por WhatsApp.
6. **Guía**: resumen de despliegue dentro de la app.

### Validación de fechas

| Modalidad | Fecha permitida |
|-----------|-----------------|
| Chances | Martes o viernes (sorteo 7:30 p.m.) |
| Lotería Nacional | Domingo (sorteo 7:30 p.m.) |
| RNG del App | Cualquier día |

## 6. Tipos de rifa, roles y permisos

| | Individual | Grupal |
|---|---|---|
| Enlaces | Uno, de quien organiza | Uno de quien organiza y uno por vendedor (hasta 50) |
| Columna `tipo` | vacía o `individual` | `grupal` |
| Paso de una a otra | Hub → botón «Grupal» (`super_convertir_grupal`). No se puede volver a individual | — |

Al convertirla en grupal se conservan las ventas, el enlace y el diseño. Lo vendido antes figura como «Venta anterior».

### Cantidad de números

| | 100 (de siempre) | 1 000 |
|---|---|---|
| Números | `00`–`99` | `000`–`999`, siempre texto de 3 cifras |
| Columna `cantidad_numeros` | vacía | `1000` |
| Se elige | En el hub, al crearla. No cambia después | Igual |
| Precio individual / grupal / pasar a grupal | ₡2 000 / ₡5 000 / ₡3 000 | ₡10 000 / ₡15 000 / ₡5 000 (`PRECIOS_RIFA` en `rifa.js`) |
| Cuadrícula | Los 100 | Grupos de 100, búsqueda en todos y «Al azar» |
| Imagen y mensaje | Todos los números | Cuántos quedan y barra de avance |
| Tabla editable | Sí | No: solo descarga en Excel |
| Con Chances o Lotería Nacional | El resultado no se anota en la app | Se anota en «Sorteo» |

Individual o grupal es aparte: ambas pueden ser de 1 000. La respuesta de las de 1 000 omite los números libres sin nada guardado.

### Ganador de una rifa de 1 000 con la lotería

- Número ganador = número de la lotería (2 cifras) + última cifra de la serie: 47 con serie 382 → 472.
- Desde el día del sorteo, quien organiza anota número y serie en «Sorteo». Antes de guardar ve quién gana.
- Gana ese número si está pagado y no ha ganado otro premio. Si no, se aplica `sin_ganador`, que se elige en el asistente y queda fija: `app` (vacío; la app sortea entre los pagados) o `nadie` (el premio queda sin ganador).
- Valen las reglas del sorteo en la app: participantes fijos desde el primer premio, un resultado por premio, no se repite y cierra las ventas.

### Qué puede hacer cada quien

| Acción | Hub (llave maestra) | Organiza | Vende |
|---|---|---|---|
| Crear, archivar, reactivar, eliminar, convertir en grupal | Sí | No | No |
| Cambiar modalidad y fecha del sorteo | Sí | Solo en el asistente | No |
| Vender un número libre | — | Sí | Sí |
| Ver nombre y teléfono de un comprador | — | Todos | Solo los de sus ventas |
| Cambiar o liberar una venta | — | Todas | Las propias, mientras el dinero no esté confirmado ni entregado |
| Confirmar que llegó un SINPE | — | Sí | No: solo avisa |
| Registrar o anular entregas de dinero | — | Sí | No: solo ve las suyas |
| Agregar, editar, desactivar vendedores | — | Sí | No |
| Editar datos, tabla de precios, forma de cobro y diseño de la imagen | — | Sí | No |
| Compartir imagen y mensaje | — | Con su WhatsApp y SINPE | Con los suyos |
| Hacer el sorteo en la app (modalidad `RNG`) | — | Sí | No |
| Ver el resultado del sorteo | — | Sí | Sí, con el nombre solo si vendió ese número |

Los permisos se revisan en el Apps Script (`soloOrganizador_`, `accesoPorHash_`, `vistaRifa_`). Al vendedor nunca le llegan datos de compradores ajenos, enlaces de otros vendedores ni, cuando cada vendedor cobra, el SINPE de quien organiza.

## 7. Estados

### Del número

| En pantalla | `estado` | `dinero` | Significado |
|---|---|---|---|
| Libre | `Disponible` | vacío | Se puede vender |
| Apartado | `Reservado` | vacío | Tiene comprador, falta el pago |
| Por confirmar | `Reservado` | `avisado` | El vendedor avisó del SINPE; quien organiza debe confirmar |
| Pagado | `Pagado` | `organizador` | El dinero lo tiene quien organiza |
| Pagado | `Pagado` | `vendedor` | Lo tiene el vendedor y debe entregarlo |
| Pagado | `Pagado` | vacío | Individual, o venta anterior: cuenta como de quien organiza |
| Vendido | `Vendido` | vacío | Solo lo ve un vendedor, en números de otra persona. No se guarda en la hoja |

Cada estado tiene un icono fijo, siempre con su palabra; los iconos se definen una vez en `rifa.html` (`rf-i-*`) y se pintan con `icono()`.

### Del dinero en las grupales (`cobro`)

- **Todo llega al SINPE de quien organiza** (`organizador` o vacío): el vendedor elige «Apartado», «Ya hizo el SINPE» (queda por confirmar) o «Me pagó en efectivo» (lo debe entregar).
- **Cada vendedor cobra** (`vendedor`): el vendedor elige «Apartado» o «Pagado» y luego entrega. Imagen, mensaje y recordatorios llevan el SINPE de quien vendió.
- Cambiar la forma no modifica las ventas ya hechas.
- Por entregar = cobrado − entregas no anuladas. Una entrega no se borra: se marca `anulada`.

### Del precio por varios números (`precios`)

- Opcional: hasta 2 filas además del precio de un número (p. ej. 2 por ₡1 800 y 3 por ₡2 500). Se guarda como `[{"cantidad":2,"total":1800}]`; la columna se crea con la primera tabla.
- Una compra son los números libres que se guardan juntos para el mismo comprador (nombre y teléfono). El Apps Script cobra la combinación de menor precio: 5 números = 3 + 2.
- El total se reparte en el `precio_venta` de cada número, de 5 en 5 si se puede. Comprar otro número después es una compra nueva, y cambiar la tabla no toca lo vendido. Al liberar un número, los otros conservan su parte.
- Si cambia el precio de un número y la tabla ya no calza (más cara que por separado, o más números por menos dinero), deja de aplicarse completa y la app lo avisa.
- El total se ve al vender, en la barra de selección y en «Listo»; la tabla sale en la imagen y en el mensaje. Sin tabla, nada cambia.

### Del vendedor

Activo o desactivado. Con el enlace desactivado ya no entra ni guarda; sus ventas y su dinero por entregar se conservan. «Enlace nuevo» invalida el anterior.

### Del guardado

- **Al día**: la pantalla consulta cambios con `novedades` y se actualiza sin cerrar ni borrar lo que se escribe.
- **Guardando…**: los botones quedan bloqueados; un doble toque envía una sola vez.
- **Intentar de nuevo**: no hubo respuesta. Se reenvía la misma operación (`op`), que no se duplica.
- **Choque**: otra persona vendió ese número. No se guarda nada, se conserva lo escrito y se ofrecen números libres.

### De la rifa

Sin configurar (abre el asistente) → vigente → completa (100 vendidos) → sorteada (solo `RNG`; ya no se venden números) → archivada (`activo` falso o `fecha_archivo` vencida: los enlaces dejan de abrir).

## 8. Pantallas del enlace `#r/<hash>`

- **Asistente de primera vez** — nombre, premios, precio y sorteo, SINPE y WhatsApp, diseño de la imagen y acceso directo. Aparece mientras `banner_json.setup.done` no sea `true` o falten datos. La fecha del sorteo es de hoy en adelante y a más tardar la `fecha_archivo`.
- **Rifa nueva desde el hub** — el hub pide la hoja, el tipo y el archivado. «Una semana después del sorteo» guarda la fecha marcadora `2099-12-31`, que se reemplaza por sorteo + 7 días al terminar el asistente. Premio, modalidad y fecha llevan valores de relleno que el cliente reemplaza.
- **Sorteo fijo** — modalidad y fecha solo se eligen en el asistente; después se cambian desde el hub.
- **Números** — resumen de ventas y dinero, franja de **siguiente paso** (una sola cosa: confirmar, cobrar, recibir o entregar, compartir), búsqueda, filtros y cuadrícula.
  - Tocar un número libre abre «Vender el N»: nombre, teléfono, nota y un botón por forma de pago, que guarda de una vez. «+ Otro número» agrega números a la misma venta.
  - Tocar un número vendido abre su ficha: cobrar, recordar o enviar comprobante, y «Cambiar datos» (estado, quién recibió el dinero, comprador, liberar, elegir varios).
  - Después de vender o cobrar aparece «Listo», con el comprobante por WhatsApp.
- **Compradores** — números por persona, lo que debe, cobro en un toque, recordatorio y comprobante; filtro por vendedor; «Ver todos los números en cuadrícula» (tabla y CSV). El vendedor ve además «Mi dinero».
- **Equipo** (organizador de grupal) — pagos por confirmar, totales, y cada vendedor con sus ventas, su cuenta, entregas, enlace y WhatsApp.
- **Compartir** — imagen 1080×1920 y mensaje, con botones rápidos. La imagen se muestra en una ventana y cada acción es un toque nuevo, como exige el iPhone.
  - Diseños terminados, paletas y edición por partes (título, premios, números, precio y fecha, contacto, fondo) al tocar la imagen.
  - Se guarda solo; «Deshacer» y «Volver al diseño original». «Opciones avanzadas» conserva el control detallado.
  - `estilo: "moderno"` indica un diseño nuevo. Sin ese campo se dibuja el diseño clásico, idéntico al de antes.
- **Ajustes** — datos de la rifa, precio por varios números, forma de cobro (grupal), acceso directo, enlace privado y asistente.
- **Sorteo** — con modalidad `RNG`, y en las rifas de 1 000 también con la lotería (se anota el resultado). Lo hace el Apps Script (`sortear`), no el teléfono.
  - Participan solo los números en `Pagado`. Apartados y pagos por confirmar no participan: la pantalla los avisa con un botón para cobrarlos o confirmarlos.
  - La lista queda fija desde el primer premio. De ella salen los que ya ganaron y los que dejaron de estar pagados.
  - Se guarda número, comprador, premio, hora y participantes. No se puede repetir desde la app. Para anularlo, el dueño del sistema escribe `TRUE` en `anulado` en la hoja; puede tardar hasta 2 minutos en verse.
  - Si la respuesta se pierde, «Intentar de nuevo» devuelve el mismo resultado. Si los pagados cambiaron mientras tanto, no sortea y pide revisar.
  - Después del sorteo no se venden números libres; cobrar, cambiar o liberar lo ya vendido sigue permitido.
  - Al llegar la fecha, el siguiente paso es «Haga el sorteo»; después, «Ya se sorteó: ganó el 47».
- **Avisos de avance** — al llegar a 25, 50, 75 y 100 vendidos, (en las de 1 000: 250, 500, 750 y 1 000) una vez por enlace y teléfono (`localStorage`, clave `cpm_rifa_hito_<hash>`). Esperan a que no haya nada abierto. Al llegar a 100 se ofrece la imagen «¡Vendida completa!».

**Acceso directo:** la página cambia su manifest por uno propio de la rifa (`start_url` = el enlace `#r/…`). En Android Chrome se ofrece el botón nativo; si no, y en iPhone, se muestran los pasos.

## 9. Modelo de datos

Las columnas nuevas siempre van al final y se crean solas. Se localizan por nombre, no por posición (salvo A–E de cada rifa).

- **`Proyectos`**: `project_id`, `sheet_name`, `nombre_display`, `hash_admin`, `created_at`, `cantidad_premios`, `premio_1`–`premio_3`, `modalidad`, `fecha_sorteo`, `whatsapp`, `sinpe`, `precio`, `banner_json`, `activo`, `fecha_archivo`, `tipo`, `cobro`, `cobro_desde`, `precios`, `cantidad_numeros`, `sin_ganador`.
- **Una hoja por rifa**: `numero`, `estado`, `nombre`, `telefono`, `contacto`, `precio_venta`, `vendido_en`, `pagado_en`, `op_id`, `vendedor`, `dinero`. Cada venta conserva su precio aunque luego cambie el de la rifa.
- **`Vendedores de rifas`**: `vendedor_id`, `project_id`, `nombre`, `whatsapp`, `hash`, `activo`, `creado_en`, `op_id`, `sinpe` (vacío = su WhatsApp).
- **`Entregas de rifas`**: `entrega_id`, `project_id`, `vendedor_id`, `monto`, `fecha`, `anulada`, `op_id`.
- **`Sorteos de rifas`**: `sorteo_id`, `project_id`, `premio`, `premio_texto`, `numero`, `nombre`, `telefono`, `fecha`, `cantidad`, `participantes`, `op_id`, `anulado`, `resultado` (`47-382`; vacío si fue sorteo en la app). `numero` vacío = sin ganador. Se crea con el primer sorteo.

`banner_json` guarda el diseño y además `theme`, `setup` (asistente terminado), `mensaje` (saludo, despedida y qué incluir), `estilo` y `original` (el diseño previo al editor nuevo).

## 10. Acciones API (POST JSON)

Las escrituras pasan por un candado (`conBloqueo_`) y se confirman al terminar.

| Acción | Acceso |
|---|---|
| `ping` | Libre |
| `super_list_projects`, `super_create_project`, `super_get_project`, `super_update_project`, `super_delete_project` (`hard: false` archiva), `super_reactivate_project`, `super_convertir_grupal` | `masterPin` |
| `resolve_by_hash` / `get_project_data`, `novedades` | Cualquier enlace vigente |
| `update_numbers` (`listaCambios` con `rev`, `op`, `dinero`) | Organiza o vende, con las reglas del punto 6 |
| `update_config`, `update_banner` | Organiza |
| `sortear` (`premio`, `participantes` que ve la pantalla, `op`; con lotería, además `numero` y `serie`) | Organiza, con `RNG` o en rifas de 1 000 |
| `vendedor_agregar`, `vendedor_cambiar`, `entrega_registrar`, `entrega_anular` | Organiza, solo en grupales |

Respuesta exitosa: `{ "status": "SUCCESS", "data": { … } }`. Errores con código: `CONFLICTO` (trae los números actuales), `PERMISO`, `MONTO`, `SORTEADA`, `YA_SORTEADO`, `PARTICIPANTES`, `SIN_PAGADOS`, `FECHA` (resultado antes del día del sorteo).

**Publicar:** primero el Apps Script (nueva versión sobre la misma implementación), que debe funcionar con la página anterior; después la página, subiendo las versiones de caché de `index.html`.

## 11. Lista de prueba

Con el emulador local, nunca contra el Apps Script real:

- [ ] Vender, cobrar y enviar comprobante: individual, organiza, y vende en las dos formas de cobro
- [ ] Doble toque, internet lento, respuesta perdida y «Intentar de nuevo» sin duplicar
- [ ] Dos personas venden el mismo número: gana una, la otra conserva lo escrito
- [ ] Un vendedor no ve compradores ajenos ni cambia lo confirmado o entregado
- [ ] Enlace desactivado, cambiado o inexistente muestra un mensaje claro
- [ ] Rifa anterior al cambio: mismas ventas y misma imagen
- [ ] Entrega total, parcial y anulada; ninguna se repite con doble toque
- [ ] Editor de la imagen: guardado, error y reintento, Deshacer, volver al original
- [ ] Sorteo: solo pagados, varios premios, doble toque, dos teléfonos a la vez, respuesta perdida, vendedor sin permiso
- [ ] Tabla de precios: 1, 2, 3 y 5 números, errores en Ajustes, varias personas en un guardado, cambio de tabla con la venta abierta, página anterior
- [ ] Rifa de 1 000: grupos, búsqueda, «Al azar», choque, respuesta perdida, imagen, descarga, vendedores, resultado de la lotería con las dos reglas, cambio de una de 1 000 a una de 100
- [ ] Avisos de avance una sola vez y sin tapar lo que está abierto
- [ ] Rifa nueva abre el asistente; al terminarlo no vuelve a aparecer
- [ ] Hub: llave incorrecta rechazada, archivar, reactivar y convertir en grupal

## Archivos

- `rifa.html`, `assets/rifa.js`, `assets/rifa-api.js`, `style.css` (hub y enlace), `assets/rifa-tablero.css` (diseño «Tablero»: solo apariencia, va después de `style.css`)
- `assets/gas-rifa-Código.js.txt` (Apps Script)
- `assets/app.js` (rutas `#r/`), `index.html` (`CPM_RIFA_GAS_URL` y versiones de caché)
- `rifas-digitales.html` e `imagenes/rifas/` (guía pública, con datos de demostración)

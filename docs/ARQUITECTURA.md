# Arquitectura

## Visión general

```
Navegador                         Intermediario                    Ceneka
─────────                         ─────────────                    ──────
public/index.html
  app.js  ── GET /api/ceneka ──▶  lib/ceneka.js  ── GET ──▶  /mp/apis/listarDonaciones.php
  core.js                         (validación, pausa,         (devuelve JSON)
  parser.js ◀── JSON saneado ──   clave, tope de tamaño,
  localStorage                     saneado de privados)
```

El navegador no puede leer la respuesta de `ceneka.net` desde otro origen (CORS), así que un intermediario pide los datos y se los devuelve a la página. El intermediario existe en dos formas que comparten el mismo código (`lib/ceneka.js`):

- `api/ceneka.js`: función serverless de Vercel.
- `servidor-local.js`: servidor Node sin dependencias, solo en `127.0.0.1`.

## La respuesta de Ceneka

El endpoint `listarDonaciones.php?u=<perfil>&p=<página>&limit=<n>` responde JSON cuando **no** se envía el parámetro `format` (con `format=html&type=card` devuelve el HTML de las tarjetas). Cada elemento:

| Campo | Ejemplo | Uso |
|---|---|---|
| `id` | `2022478` | Identificador único y estable de la donación. Es la clave de todo. |
| `valor` | `"160.80"` | Importe (coincide con el que muestra la página, redondeado). |
| `monto` | `"0.1"` | Se guarda sin interpretar (parece un equivalente en otra moneda). |
| `fecha` | `"Hace 14 horas"` | Antigüedad **relativa**: no hay un timestamp real. |
| `nombre` | `"Equinoxio"` | Remitente. |
| `mensaje` | `"..."` | Texto. |
| `privado` | `0` | Marca de privacidad. |

**Paginación de Ceneka:** el parámetro `p` cuenta desde 0. `p=0` es la primera página (lo más nuevo) y `p=1` ya saltea `limit` donaciones. Nuestro intermediario mantiene páginas desde 1 hacia afuera y traduce a `p-1` al consultar a Ceneka. Se descubrió con un perfil de mucho movimiento: con `p=1` y `limit=50` la lista empezaba 50 donaciones más abajo, de modo que la primera carga no veía las de hoy.

## Módulos

| Archivo | Responsabilidad |
|---|---|
| `lib/ceneka.js` | Valida parámetros, aplica la clave opcional, espera una pausa mínima, consulta un host fijo, lee la respuesta con tope de tamaño y devuelve solo los campos conocidos, ya saneados. |
| `lib/youtube-api.js` | Fuente «API oficial de YouTube»: busca el chat de un directo y lo lee con `pageToken`. Devuelve pagos en formato común y errores con código. Sin estado. |
| `lib/youtube-innertube.js` | Fuente «InnerTube» (respaldo, sin clave): lee el chat por la interfaz interna de YouTube; reconecta sola si el token vence. Sin estado. |
| `lib/youtube-fuente.js` | Selector: elige API o InnerTube, pasa al respaldo ante clave inválida, cuota o formato inesperado (con aviso) y reintenta la API más tarde. Define el cursor opaco. |
| `lib/youtube-manejador.js` | `/api/youtube`: valida `v` y el cursor, lee `YT_API_KEY` del entorno y devuelve `{ pagos, cursor, metodo, esperaMs, fin, aviso }`. Lo usan Vercel y el servidor local. |
| `public/parser.js` | `leerDonaciones` (JSON de Ceneka → nuestros campos, con privacidad), `validarBorradores` (revalida lo que devuelve el intermediario) y `dividirEnlaces`. |
| `public/core.js` | Lógica pura, sin DOM ni red: agregar por id (Ceneka y YouTube), orden entrelazado entre fuentes, filtros (incluida la fuente), antigüedad, retención, validación de datos importados. |
| `public/proveedor-ceneka.js` | La fuente "Ceneka": pide páginas al intermediario, decide cuántas hacen falta y devuelve lo nuevo y un aviso. No toca el DOM ni el almacenamiento. Es el modelo para las próximas fuentes. |
| `public/proveedor-youtube.js` | La fuente «YouTube» en el navegador: pide una lectura a `/api/youtube` pasando el cursor, revalida los pagos (incluidos los colores, que van a un estilo), descarta repetidos por id y entre métodos por hora+canal+tipo, tras un hueco largo une dos lecturas (historial y cursor viejo) y calcula la espera (30 s, o lo que pida YouTube; se duplica tras fallos, tope 5 min). No toca el DOM ni el almacenamiento. **Todavía no está cargado en `index.html`.** |
| `public/colores-youtube.js` | Colores de los pagos de YouTube: usa los colores reales que informa InnerTube; si no hay (API oficial), la tabla por **nivel** (`tier`, un escalón de precio local, no dólares); si no, el color del tipo o un gris. Los niveles 2, 4 y 5 están confirmados; 1, 3, 6 y 7 son provisionales y se marcan como tales. Todavía no está cargado en `index.html`. |
| `public/almacen.js` | Guardado local: estado por perfil, configuración, copia del dato dañado. Recibe el almacenamiento por parámetro. |
| `public/nodos.js` | Piezas visuales sin estado propio: arma la tarjeta de un mensaje (Ceneka o YouTube, con su etiqueta y colores), enlaces, botón de copiar. |
| `public/app.js` | Coordinación: estado actual, actualización (manual y automática), filtros, dibujo de la lista y eventos. |

Orden de carga en `index.html`: `parser`, `core`, `almacen`, `proveedor-ceneka`, `nodos`, `app`.

La lógica que más importa (`core.js`, `parser.js`, `almacen.js`, `proveedor-ceneka.js`, `lib/ceneka.js`) no toca el DOM, por eso se prueba directamente.

## Privacidad de los mensajes

El JSON incluye la marca `privado`. Un texto se considera público **solo** si Ceneka lo marca explícitamente con `0` (o `"0"` / `false`); con cualquier otro valor, o si el campo falta, el texto se descarta. Esto se aplica en tres lugares: en el intermediario (el texto privado nunca sale del servidor), en el navegador al recibir la respuesta y al importar datos. De una donación privada se conservan el importe y el remitente; la interfaz muestra "Mensaje privado: no se muestra". Los campos que no usamos (un correo, por ejemplo) tampoco salen del intermediario.

## Sincronización

1. **Identidad:** cada donación se identifica por su `id` de Ceneka. Ya no hace falta calcular huellas ni comparar secuencias, y dos donaciones idénticas con ids distintos se conservan las dos.
2. **Primera carga:** se baja desde la página 1 hasta cubrir las últimas 24 horas.
3. **Actualización:** se baja desde la página 1 y se recorre en orden hasta el primer mensaje ya guardado. Lo que está antes es nuevo. Normalmente alcanza un solo pedido.
4. **Desplazamiento de páginas:** si entra una donación mientras se descarga, las páginas se corren una posición y un mensaje aparece repetido en el borde; se descarta por id. No se pierde nada (los desplazamientos solo empujan mensajes hacia abajo). La donación nueva se trae en la siguiente actualización.
5. **Fallos:** cualquier error (red, clave, formato, Ceneka) deja el historial intacto.
6. **Tamaño de página:** se piden 50. Si la primera página llega más corta, las siguientes se piden con ese tamaño, de modo que un tope del servidor no produzca huecos.

## Datos y retención

- Se guardan en `localStorage` bajo `cenekaReader:v2:estado:<perfil>`, con un número de versión (2). Los datos de una versión anterior no se leen: se conserva una copia aparte y se empieza de cero avisando.
- Los mensajes se mantienen ordenados por id, de más reciente a más antiguo; el id también identifica el estado leído/no leído.
- Retención de 7 días. Como Ceneka solo informa la antigüedad de forma relativa, la fecha de cada mensaje es **aproximada**: hora de la consulta menos la antigüedad que informa.
- Si lo guardado no se puede leer, se conserva una copia en `...:corrupto` y se empieza de cero avisando.
- Se puede exportar e importar en JSON; lo importado se valida campo por campo.

## Presentación

- **Orden:** la lista guardada va siempre por id descendente; al dibujar se ordena según la preferencia (`viejos` por defecto, `nuevos`). Con el más viejo primero, los mensajes que llegan en una actualización se agregan al final, así que no desplazan lo que se está leyendo. Con el más nuevo primero se compensa el desplazamiento como antes.
- **Moneda:** el importe mostrado es el `valor` (pesos) o el `monto` (dólares). Es solo una vista: no cambia lo guardado. Si falta `monto` se muestra `US$ —` y no se inventa un cero.
- **Colores por monto:** el nivel (0 a 5) sale del `monto` en dólares con cortes fijos en 1, 5, 10, 25 y 50 (el límite inferior pertenece al nivel). No depende de la moneda mostrada, para que un color signifique siempre lo mismo. El color se aplica al encabezado y al borde del mensaje; el importe siempre está escrito, el color es un refuerzo.
- **Barra de herramientas:** ya no es `sticky`. Un botón flotante (abajo a la derecha) aparece solo cuando el botón "Cargar / actualizar" de arriba está fuera de pantalla; hace lo mismo y muestra la cantidad de mensajes sin leer.
- Las preferencias de tema, orden y moneda se guardan en la configuración local.

## Actualización automática

Cada 3 minutos, solo con la pestaña visible y sin superponerse con otra actualización. Se pausa sola tras 3 errores seguidos o ante una clave inválida. Al llegar mensajes nuevos, la lectura no se mueve: se mide un mensaje ancla antes y después de dibujar y se compensa la diferencia (si el usuario está arriba del todo, los nuevos se ven directamente).

## Intermediario de YouTube (prueba de viabilidad)

Es un experimento aparte, no forma parte de la interfaz todavía. `lib/youtube.js` y `api/youtube-prueba.js` responden con un **resumen**, sin autores, textos ni claves.

Flujo que se comprobó:
1. `GET https://www.youtube.com/watch?v=<id>`: de la página se extraen la clave interna (`INNERTUBE_API_KEY`), el contexto (`INNERTUBE_CONTEXT`) y los datos iniciales (`ytInitialData`). El token inicial del chat está en `liveChatRenderer`, dentro de `reloadContinuationData`. No se siguen redirecciones: si YouTube manda a una página de consentimiento, se informa.
2. `POST https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?key=<clave>` con `{ context, continuation }`. La respuesta trae las acciones del chat (`continuationContents.liveChatContinuation`).
3. Cada respuesta incluye el token de la consulta siguiente (`invalidationContinuationData`, con `timeoutMs`, que en las pruebas fue de 10000 ms).

Tipos de mensaje: `liveChatTextMessageRenderer` (común), `liveChatPaidMessageRenderer` (Super Chat), `liveChatPaidStickerRenderer` (Super Sticker). `liveChatTickerPaidMessageItemRenderer` es un elemento auxiliar que repite un pago y no se cuenta. Un mismo pago puede aparecer repetido en una respuesta: se identifica por su `id`, nunca por autor, texto e importe.

Medidas observadas: la página del video pesa ~1,4 MB (solo viaja entre YouTube y el servidor); la primera respuesta del chat pesa ~310-340 KB porque incluye el historial reciente.

Como en Ceneka, el intermediario no guarda nada: el navegador llevaría el token de continuación y se lo enviaría en cada consulta. Sigue siendo un proxy acotado: host fijo, identificador de video validado (11 caracteres), tiempo y tamaño máximos, clave de acceso opcional.

## Diseño previsto: fuentes independientes (no implementado)

- **Fuentes opcionales:** el lector puede usarse solo con Ceneka, solo con YouTube o con las dos. Cada fuente tiene su campo, su estado de sincronización y sus errores, que no afectan a la otra.
- **Formato común:** cada fuente convierte sus mensajes a un formato común antes de guardarlos (identificador con la fuente, tipo, remitente, texto, importe, fecha, leído, privado). La interfaz no sabe de dónde vienen.
- **Almacenamiento por fuente**, cada una con su retención, y una única lista que mezcla al dibujar. Los datos de la versión actual se migrarían prefijando `ceneka:` a los ids.
- **Proveedores:** un módulo por fuente (Ceneka: descarga hasta el primer id conocido; YouTube: consulta con token y descarta repetidos por id). El núcleo (mezclar, filtrar, ordenar) deja de conocer a Ceneka.
- **Importes sin conversión:** cada mensaje muestra su importe como lo trae su fuente. Los de Ceneka con su formato y el selector pesos/dólares; los de YouTube con su texto original y los colores que YouTube informa. El selector de moneda afecta solo a Ceneka.
- **Ritmos:** Ceneka cada 3 minutos; YouTube cada 30 segundos (nunca menos de lo que YouTube pida en `timeoutMs`), con espera creciente ante errores. Se mantiene la consulta con la pestaña en segundo plano y se actualiza de inmediato al volver a ella.
- **Directos:** al cargar un directo nuevo se parte de cero, salvo que se tilde conservar lo anterior. El token no se guarda: al recargar se vuelve a pedir la página y los repetidos se descartan por id.
- **Pendiente de medir:** cuánto tiempo sigue siendo válido un token, qué hace YouTube ante muchas consultas desde IP compartidas de Vercel y cuánto se espacian los temporizadores en segundo plano.

## Límites conocidos

- InnerTube no es una API pública: su estructura puede cambiar y las solicitudes pueden limitarse.

- Los cortes de color y el rótulo "US$" dependen de que `monto` sea realmente dólares (no está documentado por Ceneka).
- La pausa de 1 segundo entre pedidos es por instancia. En Vercel, instancias distintas no la comparten; para uso individual no es un problema.
- No hay fecha real: la ventana de 24 horas y la retención de 7 días dependen de etiquetas relativas que pierden precisión ("Hace 14 horas", "Hace 6 días").
- Si Ceneka cambia la forma del JSON, el intermediario responde con un error claro en lugar de mostrar el perfil vacío.
- Si entra una cantidad enorme de mensajes entre dos actualizaciones (más de 10 páginas de 50), la interfaz avisa que pueden faltar mensajes intermedios.
- Si Ceneka borrara una donación justo mientras se descargan varias páginas, podría saltearse una de otro lugar de la lista. Es un caso raro que no se trata.

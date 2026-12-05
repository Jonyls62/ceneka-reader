# Arquitectura

## Visión general

```
Navegador                         Intermediario (api/*)              Fuentes
─────────                         ─────────────────────              ───────
public/index.html
  app.js ── GET /api/ceneka ───▶  lib/ceneka.js           ──▶  ceneka.net (JSON público)
  core.js
  parser.js ◀── JSON saneado ──   (validación, pausa, clave,
  localStorage                     tope de tamaño, saneado)

  app.js ── GET /api/youtube ──▶  lib/youtube-manejador.js
            (con cursor)            └ lib/youtube-fuente.js  ──▶  API oficial de YouTube (con YT_API_KEY)
  proveedor-youtube.js ◀── pagos                              └─▶  InnerTube (respaldo, sin clave)
```

### Por qué esta arquitectura: sin servidor propio ni base de datos

La idea es que **cualquiera pueda bajar el proyecto y usarlo**, con lo mínimo posible y con todo a la vista. Por eso:

- **No hay un servidor "de verdad"** ni base de datos, ni cuentas, ni nada que mantener encendido. Lo único que no puede hacer una página sola es leer `ceneka.net` y YouTube (el navegador lo impide por CORS, y la clave de YouTube no debe llegar al navegador). Para eso hay un intermediario muy chico y sin estado: unas funciones que piden los datos, los validan y los devuelven.
- **Todo lo demás vive en el navegador:** los mensajes, los leídos, el cursor de YouTube y las preferencias, en `localStorage`. El intermediario no guarda nada: el navegador lleva el cursor y lo manda en cada consulta.
- **Las mismas funciones corren en dos lugares**: en un servidor Node local de unas pocas líneas (`servidor-local.js`, solo en `127.0.0.1`) y como funciones de Vercel (carpeta `api/`). El plan gratuito de Vercel no ofrece un servidor persistente ni base de datos, pero sí funciones con límites de duración y de uso; esos límites son los que se aprovechan para la demo en línea.
- **Un backend propio habría simplificado varias cosas** (guardar el historial completo, varios usuarios, tareas en segundo plano, un solo lector de YouTube para todos). Se descartó a propósito para que el proyecto siga siendo simple y transparente. Si en el futuro se quiere una aplicación completa, con cuentas y base de datos, esa es una etapa nueva: los módulos de lectura (`lib/`) y los proveedores del navegador ya están separados de la pantalla, así que se podrían reutilizar.

### Hace falta Node para usarlo en local

Sí. Abrir `index.html` con doble clic (`file://`) **no funciona**: la página no puede leer `ceneka.net` ni YouTube desde el navegador y no existiría `/api/...`. Hace falta algún servidor que sirva la página y las rutas `/api/`. Elegimos Node porque el proyecto ya está en JavaScript, el servidor local no tiene dependencias y es el mismo código que corre en Vercel. Quien no quiera instalar Node puede usar la versión en línea.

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
| `public/proveedor-youtube.js` | La fuente «YouTube» en el navegador: pide una lectura a `/api/youtube` pasando el cursor, revalida los pagos (incluidos los colores, que van a un estilo), descarta repetidos por id y entre métodos por hora+canal+tipo, tras un hueco largo une dos lecturas (historial y cursor viejo) y calcula la espera (30 s, o lo que pida YouTube; se duplica tras fallos, tope 5 min). No toca el DOM ni el almacenamiento. |
| `public/colores-youtube.js` | Colores de los pagos de YouTube: usa los colores reales que informa InnerTube; si no hay (API oficial), la tabla por **nivel** (`tier`, un escalón de precio local, no dólares); si no, el color del tipo o un gris. Los niveles 2, 4 y 5 están confirmados; 1, 3, 6 y 7 son provisionales y se marcan como tales. Los niveles 8 a 11 usan el rojo del 7. |
| `public/almacen.js` | Guardado local: estado por perfil, configuración, copia del dato dañado. Recibe el almacenamiento por parámetro. |
| `public/nodos.js` | Piezas visuales sin estado propio: arma la tarjeta de un mensaje (Ceneka o YouTube, con su etiqueta, icono y colores), enlaces, botón de copiar. |
| `public/app.js` | Coordinación: el estado de cada fuente, la actualización (manual y automática, cada fuente a su ritmo), filtros, dibujo de la lista mezclada y eventos. |

Orden de carga en `index.html`: `parser`, `core`, `colores-youtube`, `almacen`, `proveedor-ceneka`, `proveedor-youtube`, `nodos`, `app`.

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

- **Ceneka:** se guarda en `localStorage` bajo `cenekaReader:v2:estado:<perfil>`, con un número de versión (2).
- **YouTube:** un solo directo a la vez, bajo `cenekaReader:v1:youtube`: `{ version, video, cursor, ultimaLectura, ultimaActualizacion, mensajes }`. Retención de 2 días. Cambiar de link parte de cero salvo que se tilde «mantener lo anterior». Los datos de una versión anterior no se leen: se conserva una copia aparte y se empieza de cero avisando.
- Los mensajes se mantienen ordenados por id, de más reciente a más antiguo; el id también identifica el estado leído/no leído.
- Retención de Ceneka: 7 días. Como Ceneka solo informa la antigüedad de forma relativa, la fecha de cada mensaje es **aproximada**: hora de la consulta menos la antigüedad que informa.
- Si lo guardado no se puede leer, se conserva una copia en `...:corrupto` y se empieza de cero avisando.
- Se puede exportar e importar en JSON; lo importado se valida campo por campo.

## Presentación

- **Orden:** la lista guardada va siempre por id descendente; al dibujar se ordena según la preferencia (`viejos` por defecto, `nuevos`). Con el más viejo primero, los mensajes que llegan en una actualización se agregan al final, así que no desplazan lo que se está leyendo. Con el más nuevo primero se compensa el desplazamiento como antes.
- **Moneda:** el importe mostrado es el `valor` (pesos) o el `monto` (dólares). Es solo una vista: no cambia lo guardado. Si falta `monto` se muestra `US$ —` y no se inventa un cero.
- **Tarjetas:** cada mensaje es una tarjeta. El borde de color (el nivel del monto en Ceneka; el color de la cabecera en YouTube) marca los no leídos y desaparece al marcarlos. Ceneka colorea por monto en dólares con cortes fijos en 1, 5, 10, 25 y 50 (el límite inferior pertenece al nivel), sin depender de la moneda mostrada. YouTube usa sus propios colores y su importe tal cual, sin conversión. El importe siempre está escrito: el color es un refuerzo.
- **Barra de herramientas:** ya no es `sticky`. Un botón flotante (abajo a la derecha) aparece solo cuando el botón "Cargar / actualizar" de arriba está fuera de pantalla; hace lo mismo y muestra la cantidad de mensajes sin leer.
- Las preferencias de tema, orden y moneda se guardan en la configuración local.

## Actualización automática

Una sola casilla para las dos fuentes, cada una a su ritmo y sin superponerse consigo misma:

- **Ceneka:** cada 1 minuto. Se pausa sola tras 3 errores seguidos o ante una clave inválida.
- **YouTube:** cada ~30 s, o lo que pida YouTube si es más (tope 5 min); tras fallos se duplica la espera. Se pausa ante un error que no se arregla reintentando (por ejemplo, un directo sin chat) y se detiene cuando el directo termina. Un directo nuevo no se consulta solo hasta su primera lectura.

Las dos corren solo con la pestaña visible y retoman al volver a ella. Al llegar mensajes nuevos, la lectura no se mueve: se mide un mensaje ancla antes y después de dibujar y se compensa la diferencia (si el usuario está arriba del todo, los nuevos se ven directamente).

## Intermediario de YouTube

`GET /api/youtube?v=<id>[&c=<cursor>]` → `{ pagos, mensajes, cursor, metodo, esperaMs, fin, aviso }`. No guarda nada: el cursor es un texto opaco que viaja con el navegador.

- **Método favorito: API oficial** (`lib/youtube-api.js`), solo si existe `YT_API_KEY` en el entorno (la clave nunca llega al navegador). Busca el chat del directo y lo lee con `pageToken`. YouTube dicta el ritmo (`pollingIntervalMillis`) y responde 403 `rateLimitExceeded` a quien consulte más rápido.
- **Respaldo: InnerTube** (`lib/youtube-innertube.js`), sin clave: interfaz interna, no documentada, que puede cambiar o limitarse sin aviso. Se usa cuando no hay clave o cuando la API falla de una forma que no se arregla esperando (clave inválida, cuota agotada, formato inesperado); entonces la respuesta trae un `aviso` y se reintenta la API a los 15 min (cuota) o 60 min (otros). Nunca se usan los dos a la vez.
- **Selector** (`lib/youtube-fuente.js`): sin estado. El cursor lleva el método, el video y el token; los errores de red, servidor, límite o «sin chat» no cambian de método.
- **Límites del intermediario:** host fijo, id de video validado (11 caracteres), tiempos y tamaños máximos, clave de acceso opcional.
- **Lectura tras una pausa larga:** ni el cursor ni una lectura nueva traen todo lo ocurrido (medido); el proveedor une las dos. Aun así, los pagos baratos de la pausa pueden perderse y la pantalla lo avisa. En chats muy movidos (más de ~10 mensajes por segundo) la API también puede omitir pagos.
- **Páginas de prueba** (`/youtube-prueba.html`, `/api/youtube-prueba`, `lib/youtube.js`): quedaron de la prueba de viabilidad inicial y devuelven solo un resumen. No las usa la aplicación.

Tipos de mensaje: Super Chat, Super Sticker y membresías. Un mismo pago puede aparecer repetido en una respuesta: se identifica por su `id`, nunca por autor, texto e importe. Entre métodos (los ids de la API y de InnerTube no coinciden) se reconoce por hora (±1,5 s), canal y tipo.

## Límites conocidos

- InnerTube no es una API pública: su estructura puede cambiar y las solicitudes pueden limitarse.
- La API oficial tiene una cuota diaria compartida por toda la instalación (la clave es una sola).
- Los colores de los niveles 1, 3, 6 y 7 de YouTube son provisionales. El formato real de las membresías (y de los regalos de membresías) no está verificado.
- Exportar e importar cubren solo los datos de Ceneka.
- Los cortes de color y el rótulo "US$" dependen de que `monto` sea realmente dólares (no está documentado por Ceneka).
- La pausa de 1 segundo entre pedidos es por instancia. En Vercel, instancias distintas no la comparten; para uso individual no es un problema.
- No hay fecha real: la ventana de 24 horas y la retención de 7 días dependen de etiquetas relativas que pierden precisión ("Hace 14 horas", "Hace 6 días").
- Si Ceneka cambia la forma del JSON, el intermediario responde con un error claro en lugar de mostrar el perfil vacío.
- Si entra una cantidad enorme de mensajes entre dos actualizaciones (más de 10 páginas de 50), la interfaz avisa que pueden faltar mensajes intermedios.
- Si Ceneka borrara una donación justo mientras se descargan varias páginas, podría saltearse una de otro lugar de la lista. Es un caso raro que no se trata.

# Pruebas

```bash
npm install   # solo para los tests (jsdom); requiere Node 20.19 o superior
npm test
```

Todos los datos de prueba son inventados. Los tests no hacen pedidos reales a Ceneka: simulan el servidor.

## Qué cubren los tests automáticos

| Archivo | Qué comprueba |
|---|---|
| `tests/parser.test.js` | Conversión del JSON de Ceneka (escapes `ñ`, `\/`, emoji, saltos de línea), **privacidad** (solo es público lo marcado con 0), descarte de campos desconocidos, elementos inválidos, números inválidos, límites de largo, conversión a enlaces (puntuación final, esquemas peligrosos). |
| `tests/core.test.js` | Extracción del perfil desde una URL, antigüedad, formato de importes, **agregar por id** (orden, repetidos, donaciones idénticas con ids distintos, estado leído conservado), filtros, retención, validación de importaciones. |
| `tests/handler.test.js` | Validación de parámetros, clave, host fijo y **ausencia del parámetro `format`**, **saneado de privados y campos desconocidos**, errores de Ceneka y de red, respuesta que no es JSON, JSON de forma inesperada, lista vacía, **corte de lectura al superar el tamaño máximo**, `Content-Length`, texto multibyte en trozos. |
| `tests/almacen.test.js` | Guardado local: ida y vuelta, perfil sin distinguir mayúsculas, copia aparte de datos dañados o de otra versión, borrado, almacenamiento bloqueado o lleno (no lanza). |
| `tests/proveedor-ceneka.test.js` | La fuente Ceneka con una red falsa: páginas y tamaño, corte en el primer mensaje conocido, tope de 10 páginas y sus avisos, ventana de 24 h, desplazamiento de páginas (repetidos), clave de acceso, privados, progreso y errores (401 fatal, red caída, detalle del intermediario, formato). |
| `tests/app.test.js` | La interfaz completa en jsdom contra un servidor simulado (detalle abajo). |
| `tests/youtube-api.test.js` | Fuente de la **API oficial** con respuestas inventadas: pedidos (host fijo, clave, `maxResults`, `pageToken`), normalización de Super Chat, Super Sticker y membresías, pagos repetidos por id, datos incompletos o inválidos, **clasificación de errores** (clave, cuota, límite, fin del directo, sin chat, red, servidor, formato), y que la clave no aparezca en ningún resultado ni mensaje. |
| `tests/youtube-innertube.test.js` | Fuente **InnerTube** con páginas y respuestas inventadas: apertura (página, sin chat, sin configuración, redirección), lectura con clave interna y contexto, **token vencido** (consulta inmediata con el token nuevo, sin perder ni repetir pagos; sin cursor nuevo o que sigue vencido es error), fin sin cursor (no pierde lo último), normalización de Super Chat, Super Sticker y membresía con los **colores propios de YouTube**, errores HTTP, formato, tamaño, red y tiempo agotado, que no se filtren la clave interna ni el contexto y que se respete la pausa mínima. |
| `tests/youtube-fuente.test.js` | **Selector** y manejador de `/api/youtube` con clientes falsos: sin clave va por InnerTube; con clave, por la API reutilizando chat y cursor; nunca los dos a la vez; **clave inválida o cuota agotada** pasan a InnerTube con aviso y reintentan la API a la hora fijada (si anda, vuelve a la API); red, servidor, límite y «sin chat» **no** cambian de método; fin del directo; cursor viejo (reinicia una sola vez, sin bucles); cursor de otro video o inválido se ignora; estados HTTP por código de error; que ni la clave ni el mensaje de un error inesperado salgan en la respuesta. |
| `tests/proveedor-youtube.test.js` | Proveedor de YouTube del navegador con red falsa: pedido y cursor, orden cronológico, repetidos por id y **entre métodos por hora ±1,5 s + canal + tipo** (solo contra pagos de otra fuente: dos pagos reales de la misma persona en el mismo segundo no se pierden; datos guardados sin `fuente` no se emparejan), hueco largo (> 3 min) con **dos lecturas unidas** (historial + cursor viejo; si la segunda falla se sigue con la primera), fin del directo, aviso saneado, **validación** (ids, tipos, recortes, números, colores solo `#rrggbb`), errores (red, 401, sin chat fatal, límite y servidor reintentables, sin JSON) y la **espera** (30 s, lo que pida YouTube con tope, duplicación tras fallos, reinicio). |
| `tests/colores-youtube.test.js` | Tabla de colores de YouTube: 7 niveles válidos y con texto legible, niveles 2, 4 y 5 **exactos** (confirmados), los demás marcados provisionales, prioridad de los colores reales del pago, colores inválidos ignorados, nivel mayor a 7 → 7, nivel ausente o inválido → color del tipo, y que el resultado sea una copia. |
| `tests/core-youtube.test.js` | Mensajes de YouTube en la lista: conversión de un pago (id `yt:`, hora real, importe sin convertir), pagos inválidos, recortes, agregar sin repetir, que no choquen con ids de Ceneka, **orden** (exacto dentro de cada fuente aunque las horas aproximadas se contradigan, entrelazado, espejo entre «viejos» y «nuevos», independiente del orden guardado, desempate fijo), filtro por fuente, búsqueda por autor, texto y detalle, retención, `pagosConocidosYouTube` y **exportar/importar** una lista mezclada (rechaza ids que no corresponden y sanea colores y textos). |
| `tests/nodos-youtube.test.js` | Tarjetas con los scripts reales en jsdom: Super Chat, Sticker y membresía (etiqueta, importe tal cual aunque cambie la moneda, texto nunca como HTML, enlaces seguros), colores por nivel o reales, **un color malicioso no llega al estilo**, cuerpo oculto sin comentario, y que la tarjeta de Ceneka no cambie y solo lleve etiqueta si se pide. |
| `tests/youtube-estado.test.js` | El link o id del video (todas las formas del link, y que se rechacen dominios ajenos, ids de otra longitud, canales sin directo y `javascript:`), el estado propio de YouTube (cambio de directo con y sin «mantener», plazo de retención, validación de lo guardado, cursor y hora saneados) y su guardado local (dañado → copia aparte, almacenamiento bloqueado, claves separadas del estado de Ceneka). |
| `tests/youtube.test.js` | Prueba de viabilidad de YouTube con **respuestas falsas inventadas** (ninguna llega a YouTube): extracción de configuración y token (con llaves y comillas dentro de textos), resumen del chat (deduplicación de pagos por id, el ticker no cuenta, dos pagos con el mismo importe y distinto id cuentan los dos), validación del identificador de video, clave de acceso, redirecciones no seguidas, errores HTTP, respuestas que no son JSON, tope de tamaño, errores de red y tiempo agotado, y que **no se filtren** la clave interna, los tokens, autores ni textos. |

`npm test` corre solo `tests/*.test.js`. Los scripts de exploración de `youtubetest/` no son tests y hacen pedidos reales: no deben ejecutarse con `npm test`.

### Interfaz (`app.test.js`)
- Primera carga, páginas de 50, varias páginas sin pedidos de verificación.
- Actualización con novedades (un pedido), con muchas novedades (varias páginas), sin novedades, y con una donación idéntica a la última pero con otro id.
- Ids repetidos en una respuesta, y tope de página del servidor menor al pedido (sin huecos ni repetidos).
- **Una donación que entra durante la descarga**: no quedan repetidos, el contador no los cuenta y la siguiente actualización la trae.
- Ventana de 24 horas, **retención de 7 días**, estados de lectura (tras actualizar y tras recargar).
- **Mensajes privados**: el texto no se muestra ni se guarda.
- Búsqueda y filtros.
- **Actualización automática**: trae mensajes sola, se puede pausar, no arranca sin primera carga, se pausa tras 3 errores y ante una clave inválida.
- **Conservación de la posición de lectura** al llegar mensajes nuevos.
- **Orden**: por defecto el más viejo primero, se recuerda, la cola con "No leídos", y que los mensajes nuevos al final no mueven la lectura.
- **Moneda y colores**: pesos/dólares, `US$ —` sin dato, mismos colores en las dos monedas, preferencia guardada.
- **Botón flotante**: oculto al abrir, aparece solo cuando el botón de arriba sale de pantalla, actualiza y muestra los sin leer. La barra de herramientas ya no es `sticky`.
- Tema, datos guardados dañados, exportar e importar, errores de red/clave/Ceneka/formato, URL inválida, texto nunca interpretado como HTML.

### Comprobación de que los tests detectan fallas
Se rompieron a propósito, una por vez, también los cortes de color, el orden, la condición del botón flotante y la moneda mostrada (todas detectadas), además de el descarte de repetidos al descargar, el dedupe por id, la detención en el primer mensaje conocido y la privacidad: cada rotura hizo fallar los tests correspondientes. (La primera pasaba inadvertida hasta que se agregó la comprobación del contador de la primera carga.)

## Lo que los tests no cubren (se prueba a mano)

- **Respuesta real de Ceneka y bloqueo de IP:** desde Vercel funcionó en la prueba inicial; hay que repetirlo tras cada cambio importante.
- **Cambios en la API de Ceneka:** si cambia el formato del JSON, el intermediario avisa, pero hay que adaptar el código.
- **Mensajes privados reales:** los tests cubren la regla, pero conviene mirar a mano una donación con `"privado": 1` y comprobar que el lector no muestra el texto.
- **Diseño visual y responsive:** jsdom no calcula layout. Revisar en el navegador y en el celular.
- **Colores y contraste:** revisar a ojo los cinco niveles en tema oscuro y claro.
- **Compensación real del desplazamiento:** el test usa una maqueta de alturas; confirmar en el navegador con una lista larga.
- **Pestaña en segundo plano:** el comportamiento de los temporizadores depende del navegador.

## Pruebas manuales de YouTube

La prueba de viabilidad se ejecutó a mano contra un directo real, con la página `/youtube-prueba.html` (una página del video y una consulta al chat), el 30/11/2026:

| Entorno | Página | Chat | Acciones | Super Chats | Siguiente |
|---|---|---|---|---|---|
| Local (`npm start`) | HTTP 200, 1.403.460 bytes | HTTP 200, 338.068 bytes | 72 | 3 (ARS 100.00) | `invalidationContinuationData`, 10000 ms |
| Vercel (despliegue de la rama de prueba) | HTTP 200, 1.354.468 bytes | HTTP 200, 310.725 bytes | 61 | 4 (ARS 100.00) | `invalidationContinuationData`, 10000 ms |

En los dos casos se encontraron clave interna, contexto, datos iniciales, chat y token inicial.

Todavía **no probado**:
- Lectura continua de varios ciclos respetando `timeoutMs`, sin pérdidas ni repetidos.
- Detección de un Super Chat que llega mientras se consulta.
- Cuánto tiempo sigue siendo válido un token (esperas de 30, 60 y 120 s).
- Super Stickers y otras monedas.
- Comportamiento ante errores HTTP 400/429 reales y ante el fin del directo.
- Comportamiento con la pestaña en segundo plano.

## Lista de comprobación manual

1. `npm start`, abrir `http://localhost:3000`, cargar un perfil y ver los mensajes.
2. Marcar algunos como leídos, recargar la página y confirmar que se conservan.
3. Esperar una actualización automática (Ceneka: 1 minuto; YouTube: unos 30 s) con la pestaña visible.
4. Bajar por la lista y comprobar que, al llegar un mensaje nuevo, lo que se está leyendo no salta.
5. Exportar, borrar y volver a importar.
6. Repetir 1 y 2 en la URL de Vercel (con clave si está configurada).
7. Cambiar el orden y la moneda, y comprobar que los colores no cambian entre pesos y dólares.
8. Bajar en la lista hasta que la barra desaparezca: tiene que aparecer el botón flotante abajo a la derecha, y desaparecer al volver arriba.
9. Buscar una donación privada (en el JSON de Ceneka, `"privado":1`) y confirmar que aparece sin texto.

## Pantalla con YouTube (paso 6b)
`tests/app-youtube.test.js` (21 pruebas, jsdom con un intermediario falso): solo YouTube con link o id, cursor encadenado, link inválido, campos vacíos, las dos fuentes con etiquetas y filtro, fallo de una fuente, cambio de directo (con y sin «mantener»), fin del directo, automática (repetir, apagar, reencender, pausa por error fatal, reanudar tras un fin), errores pasajeros, avisos de respaldo y de recuperación, persistencia y estado de lectura, retención de 2 días, borrar YouTube, datos dañados, lecturas repetidas sin duplicar y cambio de directo con una lectura en curso. Se verificó con mutaciones sobre `app.js` (se rompió el código a propósito y las pruebas fallaron). Un mutante sobrevive: quitar `proveedorYT.reiniciar()` al cambiar de directo, porque hoy la primera lectura buena ya reinicia esos valores; se deja como defensa.

Lista manual: con un directo en vivo, cargar solo YouTube; después sumar el perfil de Ceneka y ver la lista mezclada; filtrar por fuente; cambiar el link con y sin «mantener»; dejar la automática un rato.

# Decisiones

Cada decisión con su motivo y lo que se descartó.

## Sin servidor propio ni base de datos (la decisión principal)
El objetivo es que cualquiera pueda bajar el proyecto y usarlo, con lo mínimo y con todo a la vista. Un backend propio (con base de datos, cuentas, tareas en segundo plano) habría resuelto varias cosas con menos esfuerzo: guardar el historial completo, que un solo lector de YouTube sirva a varios usuarios, o no depender del navegador abierto. Se descartó porque obliga a mantener algo encendido, a guardar datos de terceros y a explicar mucho más. Lo que sí hace falta es un intermediario chico y sin estado, porque el navegador no puede leer Ceneka ni YouTube por CORS y la clave de YouTube no puede viajar al navegador. Todo lo demás (mensajes, leídos, cursores, preferencias) se guarda en el navegador. Para la demo en línea se aprovechan las funciones del plan gratuito de Vercel, que no son un servidor persistente y tienen límites de uso y de duración. Más adelante se podría plantear una aplicación completa, con frontend y backend; los módulos de lectura y los proveedores ya están separados de la pantalla para poder reutilizarlos.

## Hace falta Node para el modo local
Abrir `index.html` directamente no funciona (no hay `/api/` y el navegador bloquea la lectura de las fuentes), así que el modo local necesita un servidor. Se eligió Node por ser JavaScript, sin dependencias para correr y con el mismo código que Vercel. Quien no quiera instalarlo usa la versión en línea.

## HTML, CSS y JavaScript nativo
Sin React, Vite, Express ni base de datos. El problema es chico (una lista, filtros, almacenamiento local) y cada dependencia es algo más para instalar, actualizar y explicar. El único paquete del proyecto es `jsdom`, solo para los tests.

## Un intermediario con dos modos y un mismo código
El navegador no puede leer `ceneka.net` por CORS, así que hace falta un servidor que pida los datos. Se ofrece como servidor Node local (para quien lo baja y lo corre) y como función de Vercel (para quien solo quiere abrir un enlace). Ambos usan `lib/ceneka.js`, de modo que se prueba una sola vez.
Descartados: un userscript o un bookmarklet (obligan a instalar una extensión o a usar la pestaña de Ceneka) y Playwright (pesado para un pedido HTTP simple).

## JSON en lugar de HTML
El proyecto empezó leyendo el HTML de las tarjetas (`format=html&type=card`). Al quitar el parámetro `format` el endpoint devuelve JSON, con un `id` único por donación. Se migró por completo:
- Desaparecieron la huella (remitente + importe + contenido), la unión por secuencia y la verificación de la primera página. Con un id estable, repetidos y desplazamientos se resuelven por conjunto.
- Se eliminó la dependencia de las clases CSS de Ceneka.
- El importe es un número, no un texto.
No se mantuvo un respaldo en HTML: obligaría a conservar dos motores de sincronización. El historial de git conserva esa versión por si hiciera falta.

## El intermediario es deliberadamente limitado
Host de destino fijo, nombre de perfil validado con una expresión regular, `limit` y `p` acotados, tope de 2 MB leído mientras llega, tiempo máximo de 8 s y pausa mínima de 1 s. Si existe `CENEKA_READER_KEY`, exige esa clave. Motivo: una función pública sin restricciones sería un proxy abierto. Además, solo se reenvían los campos conocidos: lo demás que mande Ceneka no sale del servidor.

## Privacidad: lo privado no se muestra ni se guarda
El JSON trae la marca `privado`. Se descarta el texto de todo mensaje que no esté marcado explícitamente como público (`0`), incluso si el campo falta o tiene un valor inesperado. Se aplica en el intermediario, en el navegador y al importar datos. Motivo: ante la duda, un mensaje que su autor pidió mantener privado no debe aparecer. Si el endpoint público entrega ese texto, es un problema de Ceneka que no se resuelve acá.

## La página 1 de nuestra API es la p=0 de Ceneka
Ceneka cuenta las páginas desde 0. Pedir `p=1` salta las primeras `limit` donaciones: con perfiles de poco movimiento no se notaba, y en uno de mucho movimiento la primera carga mostraba "sin mensajes". Se traduce en el intermediario (`p - 1`) para que el resto del código siga pensando en páginas desde 1. Alternativa descartada: cambiar la interfaz para pedir `p=0` (expone un detalle de Ceneka en todas partes).

## La fecha sigue siendo aproximada
Ceneka solo informa la antigüedad en forma relativa ("Hace 14 horas"). La fecha de cada mensaje se estima (hora de la consulta menos esa antigüedad) y solo se usa para mostrar un tiempo relativo, para la ventana de 24 horas de la primera carga y para la retención. El orden y la identidad no dependen de ella: se usa el id.

## localStorage con retención de 7 días
Alcanza para el volumen de un perfil individual y no requiere instalar nada. Con Vercel no hay dónde guardar en el servidor, de todos modos. Se descartan los mensajes con más de 7 días. El historial completo no se guarda: no es el objetivo y aumentaría la carga sobre Ceneka.
Descartado: IndexedDB (más código para un volumen que no lo justifica).

## Primera carga de 24 horas, actualización automática cada 1 minuto
La primera vez no se recorre todo el historial. Después, la actualización automática solo corre con la pestaña visible, no se superpone y se pausa sola tras errores repetidos. Se puede desactivar. Normalmente cuesta un único pedido. Motivo: respetar al sitio y no consultarlo sin que nadie esté mirando.

## Conservar el texto original
El texto se inserta siempre con `textContent` y se muestra con `white-space: pre-wrap`, así que los saltos de línea y los espacios se conservan. Solo se convierten en enlaces las URL http y https, con `rel="noopener noreferrer"`.

## Orden: el más viejo primero por defecto
El uso previsto es leer en cola (primero en llegar, primero en leerse). Con ese orden los mensajes nuevos van al final y no mueven lo que se lee. Se puede cambiar a más nuevos primero y la elección se recuerda. Se ordena por id, que crece con el tiempo: no depende de la fecha aproximada.

## Colores por monto fijos en dólares, independientes de la moneda mostrada
Una donación grande lo es en pesos o en dólares, así que el color sale siempre de un único valor (`monto`) y no cambia al alternar la vista. Cortes: 1, 5, 10, 25 y 50 dólares. Se descartó que los cortes fueran configurables: más interfaz para un beneficio chico. Se descartó usar el color como única señal: el importe siempre está escrito.

## Barra de herramientas que se va con el scroll
La barra fija ocupaba espacio mientras se leía. Ahora se desplaza con la página y un botón flotante de actualizar (con la cantidad de sin leer) reemplaza al de arriba cuando éste no se ve.

## Se quitó el filtro de importe mínimo
No resultó útil. Se eliminó junto con su lógica y sus pruebas; los colores cumplen la función de destacar lo importante.

## Node 24 fijado en package.json
Vercel avisaba que `">=18"` se actualizaría solo con cada versión mayor nueva. Se fija `24.x` (LTS) para que el entorno no cambie sin avisar.

## YouTube: InnerTube con código propio, no la API oficial
La API oficial exige una clave de Google Cloud, tiene cuota diaria y no se pudo confirmar que alcance para leer el chat de un canal ajeno. InnerTube (la interfaz que usa la web de YouTube) no requiere clave propia ni sesión para leer un chat público, pero **no es oficial ni está documentada**: puede cambiar o limitar. Se eligió probarla con código propio, sin dependencias de terceros (solo `fetch` de Node), usando otros proyectos únicamente como referencia. Antes de publicar algo basado en esto conviene revisar los términos de uso de YouTube.

## Primero una prueba de viabilidad, en una rama aparte
Se verificó con una página mínima que devuelve solo un resumen (sin autores ni textos) antes de tocar la aplicación. La rama de prueba se despliega por separado en Vercel y no modifica el enlace de producción. Resultado: funciona en local y en Vercel.

## Extraer lo común a `lib/comun.js`
Ceneka y YouTube comparten respuesta JSON, validación, clave de acceso, pausa entre pedidos, lectura con tope de tamaño y el adaptador a Vercel. Cada fuente tiene su propio contador de pausa porque son servidores distintos. Se evitó copiar código: los tests de Ceneka siguen cubriendo lo compartido.

## Fuentes independientes y opcionales (OR)
Se puede usar solo Ceneka, solo YouTube o las dos. Un fallo o un límite en una fuente no debe afectar a la otra: cada una guarda sus mensajes y su estado por separado, y la lista única se arma al dibujar.

## Sin cálculos entre fuentes
No se convierten monedas ni se estima una cotización. Cada mensaje muestra el importe como lo trae su fuente y se colorea con el criterio de su fuente (Ceneka por dólares; YouTube con los colores que él informa). El selector pesos/dólares afecta solo a los mensajes de Ceneka. Motivo: evitar números inventados o engañosos.

## YouTube se consulta cada 30 segundos, como mínimo lo que pida YouTube
En las pruebas YouTube pidió esperar 10 s entre consultas. 30 s es un margen cómodo para leer Super Chats, no pierde pagos (cada consulta trae todo lo ocurrido desde la anterior) y reduce la chance de que YouTube limite. Ante errores, la espera crece; tras varios seguidos se frena y se avisa. Se mantiene la consulta en segundo plano (el directo se mira en otra pestaña) y se actualiza al volver.

## El intermediario de YouTube no guarda estado
Una función de Vercel no es un proceso permanente. El navegador lleva el token de continuación y lo envía en cada consulta, igual que con Ceneka. Contrapartida: lo que ocurre con la pestaña cerrada no se registra, y al recargar se vuelve a pedir la página de YouTube.

## Un directo nuevo parte de cero
Como el directo es en vivo, al cargar uno nuevo se empieza sin lo anterior, salvo que el usuario tilde conservarlo.

## Primera reorganización: proveedor, almacén y nodos (sin cambiar el comportamiento)
`app.js` pasó de 647 a unas 430 líneas al separar lo que no depende del resto: la lógica de Ceneka (`proveedor-ceneka.js`), el guardado local (`almacen.js`) y la construcción de nodos (`nodos.js`). Los 101 tests existentes pasaron sin cambios, salvo la lista de scripts que cargan, y se agregaron tests propios para el proveedor y el almacén (con roturas intencionales para comprobar que detectan fallas).
Se dejó **sin separar** el dibujo de la lista y la compensación de la posición de lectura: dependen del formato de mensaje, que va a cambiar cuando se sume YouTube a la lista única. Separarlos ahora sería hacerlo dos veces.
El proveedor devuelve `{ nuevos, aviso, peticiones }` y lanza `ErrorProveedor` (con `fatal` y `pedirClave`); la interfaz no conoce páginas, tope ni claves de Ceneka. Las fuentes de YouTube seguirán la misma forma.

## La API oficial como método favorito de YouTube, InnerTube como respaldo
En las pruebas (1/12/2026) la API oficial con solo una clave leyó un directo y entregó todo el historial del chat (~3 h) en la primera consulta; InnerTube solo ~5 minutos y su token vence si pasan más de ~4-5 minutos sin consultar. Por eso la API es el método principal. Se decidió documentar el límite de cuota (10.000 unidades diarias por defecto; ~600 por hora consultando cada 30 s) en lugar de alternar entre métodos para ahorrarla.
Cada fuente informa los errores con un código (`lib/youtube-errores.js`): clave, cuota, límite, fin, sin_chat, red, servidor, formato, token u otro. Con esos códigos el selector decide qué hacer. Un error de clave no se arregla pasando a InnerTube, pero se sigue funcionando con él **y se avisa** al usuario.
La clave de la API vive solo en el servidor (variable de entorno `YT_API_KEY` en local, panel de Vercel en línea). Las funciones públicas exigen la clave de acceso del lector.

## InnerTube: reconectar de inmediato cuando el token vence
Con el chat consultado cada 30 s el token se renueva solo. Si pasan ~5 minutos sin consultar, YouTube responde con `reloadContinuationData` y 0 mensajes. Medido: consultar de inmediato con el token nuevo recupera unos 5 minutos de historial (en la prueba cubrió un hueco de 300 s con 23 s de solapamiento). Por eso la fuente reconecta sola y avisa (`vencido`). Un hueco mayor a ~5 minutos no se puede recuperar con InnerTube; la API oficial sí trae el historial largo.
La fuente InnerTube no guarda estado: del cursor solo viaja el token. La clave interna y el contexto de la página se recuerdan 30 minutos como optimización.

## El selector de fuente de YouTube y el cursor opaco
`lib/youtube-fuente.js` elige entre la API y InnerTube; **nunca usa las dos a la vez**. Sin clave, InnerTube. Con clave, la API; si falla por **clave inválida, cuota agotada o respuesta inesperada**, pasa a InnerTube y devuelve un `aviso` (la interfaz debe mostrarlo). Los errores de **red, servidor o límite** no cambian de método: se arreglan reintentando (con espera creciente, del lado del navegador). «Sin chat» tampoco: otro método no lo arregla.
Mientras está de respaldo, la API se vuelve a probar sola: a los 15 minutos si fue la cuota, a la hora si fue la clave u otro error. Al volver a la API se empieza sin cursor, así que trae el historial; los pagos repetidos se descartan afuera por hora (±1,5 s) y canal.
El cursor que viaja entre navegador y servidor es un texto opaco (JSON en base64url) que dice con qué método se lee y lleva el chat y el token. El servidor lo valida todo (video, largo, caracteres, motivos conocidos) y uno inválido se ignora: la lectura empieza de nuevo. Un cursor viejo que da error se reinicia **una sola vez**.
Endpoint: `GET /api/youtube?v=VIDEO_ID[&c=CURSOR]` → `{ pagos, mensajes, cursor, metodo, esperaMs, fin, aviso }`. Si el directo terminó, `fin: true` y `cursor: null`.

## Proveedor de YouTube del navegador: hueco, repetidos y espera
Si pasan más de 3 minutos sin leer (pestaña dormida), se hacen **dos lecturas y se unen**: una sin cursor (el historial, que incluye los Super Chats todavía fijados) y otra con el cursor viejo (lo reciente). Lo repetido se descarta por id. Se decidió así por una medición con la API (3/12/2026, pausas de 5 y 15 minutos, un directo movido): **ninguna de las dos lecturas trae todo**. El cursor omitió 2 de 3 y 5 de 6 pagos que el historial sí tenía, y el historial omitió 1 que el cursor sí tenía. Es decir, el cursor de la API no garantiza entregar todo lo ocurrido desde que se guardó: después de una pausa trajo ~335 mensajes sin importar si pasaron 5 o 15 minutos (parece una ventana de mensajes recientes, no confirmado). La unión es mejor que cualquiera de las dos, pero **los pagos baratos ocurridos durante una pausa larga pueden perderse**; la interfaz debe avisarlo cuando `recuperado` sea verdadero. La segunda lectura es un complemento: si falla (cursor vencido, límite de consultas) se sigue con la primera y no cuenta como fallo.
Cada pago guarda la `fuente` con la que se leyó. Un mismo pago leído por el otro método se reconoce por hora (±1,5 s), canal y tipo, pero **solo contra pagos de otra fuente**: dentro de un mismo método el id basta, y así dos pagos genuinos de la misma persona en el mismo segundo (se vio en datos reales) no se confunden.
Espera entre lecturas: 30 s, o lo que pida YouTube si es más (tope 5 min). Tras fallos seguidos se duplica (60 s, 2, 4 min, tope 5) y un éxito la reinicia. «Sin chat» y la clave de acceso inválida son fatales; los demás errores se reintentan. Los colores que llegan del servidor solo se aceptan con la forma `#rrggbb` porque terminan en un estilo de la página.

## Una sola lista con las dos fuentes
Los mensajes de Ceneka y de YouTube conviven en `estado.mensajes`. Los de Ceneka no llevan `origen` (se asume `ceneka`), así que lo ya guardado sigue valiendo; los de YouTube llevan `origen: 'youtube'`, un id `yt:` + el id del pago (no puede chocar con los ids numéricos de Ceneka), `ytId`, el tipo, el importe **tal cual lo informó YouTube**, el nivel, los colores y con qué método se leyó (`fuente`, que necesita el proveedor para emparejar pagos entre métodos).
**Orden:** dentro de cada fuente es exacto (Ceneka por id, YouTube por la hora real); entre fuentes se entrelazan las dos listas ya ordenadas comparando la hora, y la de Ceneka es aproximada («Hace 5 minutos»). Por eso el entrelazado nunca desordena a una fuente consigo misma, y el orden entre fuentes es aproximado (pocos minutos en lo reciente, hasta una hora en lo viejo). Con la misma hora, «más antiguo primero» pone antes a Ceneka y «más reciente primero» a YouTube (un orden es el espejo del otro). El desempate entre pagos de YouTube con la misma hora usa el id, no el orden guardado, para que reordenar no los voltee.
**Tarjetas:** la misma estructura. YouTube lleva una etiqueta («YouTube · Super Chat», «Super Sticker», «Membresía») y sus colores propios (los reales de InnerTube, o la tabla por nivel); el selector pesos/dólares no la toca. La etiqueta «Ceneka» solo aparece si la lista mezcla las dos fuentes. Las membresías muestran su detalle en lugar del importe. Un Super Chat sin comentario no muestra cuerpo.
**Filtros:** estado, texto (autor, texto y detalle de la membresía) y «solo enlaces» valen para ambas; se agregó el filtro por fuente (`origen`: todos, ceneka, youtube).

## El estado de YouTube se guarda aparte del de Ceneka
Cada fuente tiene su propio estado guardado. El de Ceneka sigue por perfil y dura 7 días. El de YouTube es uno solo (`cenekaReader:v1:youtube`), describe «el directo actual» y dura **2 días** (`RETENCION_YOUTUBE_DIAS`), porque solo importa mientras el directo está en marcha. Guarda el video, el cursor, la hora de la última lectura y los pagos. Al cambiar de link empieza de cero (sin cursor ni pagos) salvo que se tilde «mantener lo anterior»; con el mismo link no toca nada. Si lo guardado está dañado se conserva una copia aparte (`:corrupto`) y se empieza vacío avisando, igual que con Ceneka.
La lista que se ve se arma juntando los mensajes de los dos estados; el filtro por fuente solo mira el `origen`.
El campo de YouTube acepta el link completo (`watch?v=`, `youtu.be/`, `/live/`, `/shorts/`, `/embed/`) o solo el id de 11 caracteres, igual que el de Ceneka acepta URL o nombre. Solo se reconocen los dominios `youtube.com` (y subdominios) y `youtu.be`, para no tomar un id de un link ajeno.

## YouTube dicta cada cuánto se puede consultar (3/12/2026)
En un directo muy movido la API informa `pollingIntervalMillis` de unos **31 s** (en uno tranquilo, 5 s) y **rechaza con 403 `rateLimitExceeded`** las consultas que llegan antes: se vio con consultas cada 5 s (casi todas rechazadas, sin perder nada porque el cursor se conserva). Las consultas cada 30 s que fallaban de vez en cuando eran 1 s más rápidas de lo que pedía. Por eso la espera es `max(30 s, lo que pida YouTube)`: la regla ya estaba en el proveedor y los datos la confirman. Cada lectura en ese chat trae ~290 a 300 mensajes y una lectura tras una pausa de 5 o 15 minutos trajo ~335 (parece un tope de mensajes por lectura): **en un chat de más de ~10 mensajes por segundo la API puede dejar pasar mensajes, también pagos, aunque se consulte a tiempo**, y YouTube no permite consultar más seguido. Es un límite de la API, no del proveedor; se documenta en vez de resolverlo.

## Tema oscuro por defecto
Con opción de tema claro o automático según el sistema.

## Los tests usan datos inventados
Ni los tests ni la documentación contienen mensajes reales de donantes.

## Pantalla con las dos fuentes (paso 6b)
- **Una sola casilla de actualización automática** para las dos fuentes, pero cada una con su ritmo: Ceneka cada 1 minuto (antes 3, para que los horarios de las dos fuentes se mezclen menos) y YouTube cada ~30 s o lo que pida YouTube si es más (ver «YouTube dicta cada cuánto…»). Las dos solo corren con la pestaña visible.
- **Un solo formulario, dos campos opcionales** (perfil de Ceneka y link o id del directo). Se puede usar uno, otro o los dos. Un link inválido se rechaza sin hacer pedidos; con los dos campos vacíos se pide cualquiera de los dos. Si un campo es válido y el otro no, solo se rechaza cuando el inválido tiene texto *y* hay otro campo escrito (para conservar el mensaje de siempre cuando solo se usa Ceneka).
- **Las fuentes son independientes:** si una falla, la otra se muestra igual. Cada una tiene su línea de estado (`#estado`, `#estado-yt`), su aviso y su «última lectura». Un error fatal de YouTube (por ejemplo, directo sin chat) pausa solo la automática de YouTube; un error pasajero no borra nada.
- **Cambio de directo con una lectura en curso:** esa lectura se descarta (no mezcla pagos de otro directo) y se vuelve a leer con el directo nuevo.
- **El directo nuevo no cuenta como «ya leído»** (`ultimaActualizacion: null`): la automática de YouTube espera a la primera lectura manual.
- **Retención:** Ceneka 7 días, YouTube 2 días; «Borrar datos de YouTube» vacía solo lo de YouTube. Exportar e importar siguen cubriendo solo Ceneka (pendiente).

## Tarjetas con borde de color solo en las no leídas (paso 6c)
- **Borde:** cada mensaje es una tarjeta con borde de 2 px del color del monto (Ceneka) o de la cabecera del pago (YouTube). Al marcarla como leída el borde se vuelve transparente (sigue ocupando lugar, así nada salta) y la tarjeta se atenúa. El estado también está en el texto del botón y en `aria-pressed`: el color no es la única señal.
- **Cabecera:** YouTube lleva icono (`public/youtube.svg`, aportado por el dueño del proyecto, decorativo con `alt=""`), la etiqueta «YouTube · tipo», el importe en una píldora con el color del cuerpo del pago, el autor y la hora. Ceneka lleva la etiqueta «Ceneka» (solo si la lista mezcla las dos fuentes), el importe en una píldora del color de su nivel, el remitente y la hora aproximada. En YouTube el texto del mensaje va ahora sobre el fondo normal (antes iba sobre el color del cuerpo).
- **Tabla de colores por nivel:** una tabla externa de desarrolladores (no oficial) coincide con la nuestra en el orden de los niveles y en los colores confirmados (2 celeste, 4 amarillo, 5 naranja; los niveles 8 a 11 también se muestran en rojo, como hace `NIVEL_MAX`). Difiere en el nivel 3, que ella da como verde `#0f9d58` y nosotros como verde azulado `#00bfa5/#1de9b6`. Se mantiene el nuestro hasta ver un pago real de ese nivel con los colores que informa InnerTube. Sus importes en dólares no sirven: el nivel viene de la API y depende de la moneda local.

## Aplicación no comercial y avisos
Es un proyecto personal, sin fines de lucro y no afiliado a Ceneka ni a YouTube. El README pide a quien lo use que lea los términos de Ceneka y de YouTube (y de la API de YouTube si usa su clave) antes de usarlo o publicarlo, y deja claro que cada uno es responsable de su uso, de su clave y de los datos que guarde. No se afirma nada sobre lo que esos términos permiten: no se resumieron en el proyecto. La revisión de los términos quedó como una lectura a cargo de quien publique su propia instalación.

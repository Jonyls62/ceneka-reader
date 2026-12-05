# Ceneka Reader

Lector cómodo de los mensajes **públicos** de un perfil de Ceneka y, opcionalmente, de los mensajes destacados (Super Chats, Super Stickers y membresías) de un directo de YouTube, en una sola lista. Proyecto personal, no comercial y no oficial: no está afiliado a Ceneka ni a YouTube.

## Qué hace

- Lista continua con cada mensaje completo (importe, antigüedad, remitente y texto), sin acordeones. Se conservan los saltos de línea.
- Orden elegible: **más viejos primero** (por defecto, como una cola: primero en llegar, primero en leerse) o más nuevos primero. Combinado con el filtro "No leídos" te muestra siempre lo próximo por leer.
- **Dos fuentes, independientes y opcionales:** se puede usar solo Ceneka, solo YouTube o las dos. Con las dos, una lista única mezclada por hora, con cada tarjeta marcada con su origen y un filtro por fuente. Cada fuente muestra su importe tal cual lo informa, con sus colores y sin conversión de moneda.
- Los enlaces son clicables (solo http/https) y tienen un botón para copiarlos.
- Marcar mensajes como leídos o no leídos, uno por uno o todos los visibles.
- Los mensajes que su autor marcó como privados se muestran sin texto (solo importe y remitente).
- Importes de Ceneka en pesos o en dólares, a elección. Los de Ceneka se destacan con color según el monto en dólares (desde US$ 1, 5, 10, 25 y 50), igual en las dos vistas; los de YouTube usan los colores de su nivel.
- Búsqueda por remitente y contenido (sin distinguir mayúsculas ni acentos), filtro por estado y solo con enlaces.
- Primera carga de las últimas 24 horas y actualización automática (Ceneka cada 1 minuto, YouTube cada ~30 s; una sola casilla para desactivarla). Al llegar mensajes nuevos, lo que estás leyendo no se mueve.
- Los datos y estados de lectura se guardan en el navegador: 7 días los de Ceneka y 2 días los de YouTube. Los de Ceneka se pueden exportar e importar como JSON.
- Cada tarjeta lleva un borde de color mientras no está leída; al marcarla, el borde desaparece.
- La barra de búsqueda y filtros no queda fija: se va con el desplazamiento. Cuando el botón de actualizar de arriba sale de pantalla aparece uno flotante abajo a la derecha, con la cantidad de mensajes sin leer.
- Tema oscuro (por defecto), claro o automático. Diseño responsive.

## Probarlo en línea

Versión desplegada en Vercel: [ceneka-reader.vercel.app](https://ceneka-reader.vercel.app/). No requiere instalar nada. Si el servidor tiene una clave configurada, se ingresa en "Ajustes y datos".

## Cómo está pensado (sin servidor propio)

La idea es que cualquiera pueda bajarlo y usarlo, de la forma más simple y transparente posible. Por eso **no tiene backend propio**: ni servidor encendido, ni base de datos, ni cuentas. Los mensajes, lo leído y las preferencias se guardan en tu navegador.

Lo único que una página no puede hacer sola es leer `ceneka.net` y YouTube (el navegador lo bloquea por CORS, y la clave de YouTube no debe llegar al navegador). Para eso hay un intermediario chico y sin estado: unas funciones que piden los datos, los validan y los devuelven. El mismo código corre en dos lugares:

- **En tu computadora**, con un servidor Node de pocas líneas (Modo 1).
- **En Vercel**, como funciones (Modo 2). La demo en línea aprovecha los límites del plan gratuito de Vercel, que no ofrece un servidor persistente ni base de datos.

Un backend propio habría simplificado varias cosas (guardar todo el historial, varios usuarios, tareas en segundo plano), pero se descartó a propósito. Más adelante se podría plantear una aplicación completa, con frontend y backend. El detalle está en [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md) y [`docs/DECISIONES.md`](docs/DECISIONES.md).

## Modo 1: local con Node

> **Necesitás tener Node.js instalado.** Sin Node no se puede usar el modo local: abrir `index.html` con doble clic no funciona, porque la página no puede leer Ceneka ni YouTube por sí sola y necesita el servidor local. Se descarga gratis de la página oficial: **[nodejs.org](https://nodejs.org)** (versión 24 LTS, con la que se probó). Para comprobar si ya lo tenés, abrí una terminal y ejecutá `node -v`. Si no querés instalar Node, usá la [versión en línea](https://ceneka-reader.vercel.app/).

1. Instalar [Node.js](https://nodejs.org), si todavía no lo tenés.
2. Descargar el proyecto (en GitHub: Code → Download ZIP) y descomprimirlo.
3. Abrir una terminal dentro de la carpeta y ejecutar `npm install`. Solo hace falta para correr los tests; para usar la app se puede omitir.
4. Opcional, para YouTube con la API oficial: copiar `.env.example` como `.env` y completar `YT_API_KEY` (ver más abajo). Sin clave, YouTube se lee por el método alternativo.
5. Ejecutar `npm start` para iniciar el servidor. Lee el archivo `.env` si existe.
6. Abrir http://localhost:3000, pegar la URL del perfil de Ceneka y/o el link de un directo de YouTube, y tocar **Cargar / actualizar**.

El servidor escucha solo en `127.0.0.1`: no es accesible desde otros equipos de la red. Para detenerlo, `Ctrl + C` en la terminal.

## Modo 2: Vercel (sin instalar nada para quien lo use)

1. Subí el proyecto a un repositorio de GitHub.
2. En Vercel, importá el repositorio. El `vercel.json` ya indica que no hay framework y que la salida es `public`, y `package.json` fija Node 24 (`"24.x"`).
3. Opcional: definí `YT_API_KEY` (ver más abajo) para leer YouTube con la API oficial.
4. Recomendado: definí la variable de entorno `CENEKA_READER_KEY` con una clave. Si existe, la función exige esa clave en el encabezado `x-reader-key`; se ingresa en "Ajustes y datos".
5. Si querés que el enlace sea público (sin pedir inicio de sesión en Vercel), desactivá "Vercel Authentication" en Settings → Deployment Protection y protegé la función con `CENEKA_READER_KEY`. Si preferís que solo entres vos, dejá la protección activa.

## YouTube: Super Chats, Super Stickers y membresías

En el campo de YouTube se pega el link completo del directo o solo su id de 11 caracteres. Solo se leen los mensajes destacados (no el chat común).

- **Método favorito: API oficial de YouTube.** Necesita una clave de la API de YouTube Data v3, que se lee **solo de la variable de entorno `YT_API_KEY`** (en `.env` en local, y en las variables de entorno de Vercel en línea). Nunca se escribe en el código ni llega al navegador. En Google Cloud conviene restringirla a «YouTube Data API v3». La API tiene una cuota diaria.
- **Respaldo: InnerTube**, la interfaz interna de YouTube. No requiere clave, pero **no es una API oficial ni está documentada**: puede cambiar o limitar solicitudes sin aviso, y ve menos historial. Se usa si no hay clave o si la API falla (clave inválida, cuota agotada), con un aviso en pantalla. Nunca se usan los dos a la vez.
- YouTube indica cada cuánto se puede consultar (unos 30 s en un chat movido); el lector respeta ese ritmo.
- **Límites conocidos:** si la pestaña estuvo dormida mucho tiempo, o si el chat es muy movido, pueden faltar pagos de bajo monto (la pantalla lo avisa cuando pasa lo primero). Los colores de algunos niveles son provisionales y el formato de las membresías no está del todo verificado.

## Avisos y términos de uso

- Este es un proyecto **personal, sin fines de lucro y no comercial**. No está afiliado, respaldado ni patrocinado por Ceneka ni por YouTube/Google; los nombres pertenecen a sus dueños.
- **Antes de usarlo o publicar tu propia instalación, leé los términos y condiciones de Ceneka y los de YouTube** (los [términos de servicio de YouTube](https://www.youtube.com/t/terms) y, si usás una clave, los [términos de los servicios de la API de YouTube](https://developers.google.com/youtube/terms/api-services-terms-of-service)). Cada persona es responsable de su uso, de su propia clave de API y de los datos que guarde.
- Este proyecto no resume ni interpreta esos términos: no se afirma que un uso determinado esté permitido.

## Uso responsable

- Solo se leen mensajes públicos (el texto de los privados se descarta en el servidor), desde un host fijo, con pausa mínima de 1 segundo entre pedidos, máximo 10 páginas de 50 mensajes por descarga y lectura con tope de 2 MB.
- La actualización habitual de Ceneka cuesta un único pedido. La automática solo corre con la pestaña visible, no se superpone y se pausa sola tras errores repetidos.
- La actualización de YouTube respeta el ritmo que indica YouTube.
- No subas a repositorios públicos mensajes ni datos reales de donantes. Los tests usan datos inventados.

## Documentación

- [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md): módulos, sincronización y límites conocidos.
- [`docs/DECISIONES.md`](docs/DECISIONES.md): qué se decidió y por qué.
- [`docs/PRUEBAS.md`](docs/PRUEBAS.md): qué cubren los tests y qué se prueba a mano.

## Tests

```bash
npm install
npm test
```

## Estructura

- `lib/comun.js`: piezas compartidas por los intermediarios (respuesta JSON, validación de números, clave de acceso, pausa entre pedidos, lectura con tope de tamaño y adaptador a Vercel).
- `lib/ceneka.js`: validación y pedido a Ceneka.
- `lib/youtube-manejador.js`, `youtube-fuente.js`, `youtube-api.js`, `youtube-innertube.js`, `youtube-errores.js`: el intermediario de YouTube (selector entre API oficial e InnerTube, cursor opaco y errores).
- `lib/youtube.js`, `api/youtube-prueba.js`, `public/youtube-prueba.html`: restos de la prueba de viabilidad inicial; no los usa la aplicación.
- `api/ceneka.js`, `api/youtube.js`: funciones de Vercel.
- `servidor-local.js`: servidor local.
- `public/index.html`, `style.css`, `app.js`, `nodos.js`: la interfaz.
- `public/proveedor-ceneka.js`, `proveedor-youtube.js`: las dos fuentes en el navegador. `colores-youtube.js`: colores por nivel. `almacen.js`: guardado local.
- `public/core.js`: lógica pura (agregar por id, filtros, retención, validación de importaciones).
- `public/parser.js`: convierte el JSON de Ceneka a nuestros campos (con la regla de privacidad) y el texto en enlaces.
- `public/prueba.html`, `public/youtube-prueba.html`: páginas de prueba de las funciones intermediarias.
- `tests/`: tests del parser, de la lógica, del manejador y de la interfaz completa (con datos inventados).

## Ideas pendientes

- Exportar e importar también los datos de YouTube.
- Una aplicación completa con frontend y backend (cuentas, historial, un solo lector para varios usuarios), si el proyecto crece.
- Un archivo para iniciar el servidor local con doble clic (por ejemplo `iniciar.bat` en Windows y `iniciar.command` en macOS), sin usar comandos.
- Otras mejoras de lectura: "marcar leídos hasta acá", ir al primer no leído, contador en el título de la pestaña, atajos de teclado, tamaño de letra y total de lo visible.

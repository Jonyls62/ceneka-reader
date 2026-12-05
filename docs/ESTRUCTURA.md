# Estructura del proyecto y pruebas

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

## Tests

```bash
npm install
npm test
```

Qué cubren los tests: [`PRUEBAS.md`](PRUEBAS.md).

## Ideas pendientes

- Exportar e importar también los datos de YouTube.
- Una aplicación completa con frontend y backend (cuentas, historial, un solo lector para varios usuarios), si el proyecto crece.
- Un archivo para iniciar el servidor local con doble clic (por ejemplo `iniciar.bat` en Windows y `iniciar.command` en macOS), sin usar comandos.
- Otras mejoras de lectura: "marcar leídos hasta acá", ir al primer no leído, contador en el título de la pestaña, atajos de teclado, tamaño de letra y total de lo visible.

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
| `tests/app.test.js` | La interfaz completa en jsdom contra un servidor simulado (detalle abajo). |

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

## Lista de comprobación manual

1. `npm start`, abrir `http://localhost:3000`, cargar un perfil y ver los mensajes.
2. Marcar algunos como leídos, recargar la página y confirmar que se conservan.
3. Esperar una actualización automática (3 minutos) con la pestaña visible.
4. Bajar por la lista y comprobar que, al llegar un mensaje nuevo, lo que se está leyendo no salta.
5. Exportar, borrar y volver a importar.
6. Repetir 1 y 2 en la URL de Vercel (con clave si está configurada).
7. Cambiar el orden y la moneda, y comprobar que los colores no cambian entre pesos y dólares.
8. Bajar en la lista hasta que la barra desaparezca: tiene que aparecer el botón flotante abajo a la derecha, y desaparecer al volver arriba.
9. Buscar una donación privada (en el JSON de Ceneka, `"privado":1`) y confirmar que aparece sin texto.

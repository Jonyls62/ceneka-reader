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

## Módulos

| Archivo | Responsabilidad |
|---|---|
| `lib/ceneka.js` | Valida parámetros, aplica la clave opcional, espera una pausa mínima, consulta un host fijo, lee la respuesta con tope de tamaño y devuelve solo los campos conocidos, ya saneados. |
| `public/parser.js` | `leerDonaciones` (JSON de Ceneka → nuestros campos, con privacidad), `validarBorradores` (revalida lo que devuelve el intermediario) y `dividirEnlaces`. |
| `public/core.js` | Lógica pura, sin DOM ni red: agregar por id, filtros, antigüedad, retención, validación de datos. |
| `public/app.js` | Interfaz: sincronización, actualización automática, almacenamiento, dibujo y eventos. |

La lógica que más importa (`core.js`, `parser.js`, `lib/ceneka.js`) no toca el DOM, por eso se prueba directamente.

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

## Límites conocidos

- Los cortes de color y el rótulo "US$" dependen de que `monto` sea realmente dólares (no está documentado por Ceneka).
- La pausa de 1 segundo entre pedidos es por instancia. En Vercel, instancias distintas no la comparten; para uso individual no es un problema.
- No hay fecha real: la ventana de 24 horas y la retención de 7 días dependen de etiquetas relativas que pierden precisión ("Hace 14 horas", "Hace 6 días").
- Si Ceneka cambia la forma del JSON, el intermediario responde con un error claro en lugar de mostrar el perfil vacío.
- Si entra una cantidad enorme de mensajes entre dos actualizaciones (más de 10 páginas de 50), la interfaz avisa que pueden faltar mensajes intermedios.
- Si Ceneka borrara una donación justo mientras se descargan varias páginas, podría saltearse una de otro lugar de la lista. Es un caso raro que no se trata.

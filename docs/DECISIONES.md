# Decisiones

Cada decisión con su motivo y lo que se descartó.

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

## La fecha sigue siendo aproximada
Ceneka solo informa la antigüedad en forma relativa ("Hace 14 horas"). La fecha de cada mensaje se estima (hora de la consulta menos esa antigüedad) y solo se usa para mostrar un tiempo relativo, para la ventana de 24 horas de la primera carga y para la retención. El orden y la identidad no dependen de ella: se usa el id.

## localStorage con retención de 7 días
Alcanza para el volumen de un perfil individual y no requiere instalar nada. Con Vercel no hay dónde guardar en el servidor, de todos modos. Se descartan los mensajes con más de 7 días. El historial completo no se guarda: no es el objetivo y aumentaría la carga sobre Ceneka.
Descartado: IndexedDB (más código para un volumen que no lo justifica).

## Primera carga de 24 horas, actualización automática cada 3 minutos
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

## Tema oscuro por defecto
Con opción de tema claro o automático según el sistema.

## Los tests usan datos inventados
Ni los tests ni la documentación contienen mensajes reales de donantes.

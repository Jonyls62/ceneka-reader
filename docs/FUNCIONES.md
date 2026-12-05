# Funciones

Todo lo que hace el lector, en detalle.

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

## Uso responsable

- Solo se leen mensajes públicos (el texto de los privados se descarta en el servidor), desde un host fijo, con pausa mínima de 1 segundo entre pedidos, máximo 10 páginas de 50 mensajes por descarga y lectura con tope de 2 MB.
- La actualización habitual de Ceneka cuesta un único pedido. La automática solo corre con la pestaña visible, no se superpone y se pausa sola tras errores repetidos.
- La actualización de YouTube respeta el ritmo que indica YouTube.
- No subas a repositorios públicos mensajes ni datos reales de donantes. Los tests usan datos inventados.

# Ceneka Reader

Lector cómodo de los mensajes **públicos** de un perfil de Ceneka. Proyecto personal y no oficial: no está afiliado a Ceneka.

## Qué hace

- Lista continua, del más reciente al más antiguo, con cada mensaje completo (importe, antigüedad, remitente y texto), sin acordeones. Se conservan los saltos de línea.
- Los enlaces son clicables (solo http/https) y tienen un botón para copiarlos.
- Marcar mensajes como leídos o no leídos, uno por uno o todos los visibles.
- Los mensajes que su autor marcó como privados se muestran sin texto (solo importe y remitente).
- Búsqueda por remitente y contenido (sin distinguir mayúsculas ni acentos), filtro por estado, solo con enlaces e importe mínimo.
- Primera carga de las últimas 24 horas y actualización automática cada 3 minutos (se puede desactivar). Al llegar mensajes nuevos, lo que estás leyendo no se mueve.
- Los datos y estados de lectura se guardan en el navegador durante 7 días. Se pueden exportar e importar como JSON.
- Tema oscuro (por defecto), claro o automático. Diseño responsive.

## Por qué hace falta un intermediario

El navegador no permite que una página lea la respuesta de `ceneka.net` desde otro origen (CORS). Los servidores no tienen esa restricción, así que una pequeña función hace el pedido y le devuelve a la página los datos (JSON) ya saneados. El código de esa función es el mismo en los dos modos de uso.

## Modo 1: local con Node (20.19 o superior)

```bash
npm start
```

Abrí http://localhost:3000. El servidor escucha solo en `127.0.0.1`.
No necesita `npm install` para funcionar; las dependencias son solo para los tests.

## Modo 2: Vercel (sin instalar nada para quien lo use)

1. Subí el proyecto a un repositorio de GitHub.
2. En Vercel, importá el repositorio. El `vercel.json` ya indica que no hay framework y que la salida es `public`.
3. Recomendado: definí la variable de entorno `CENEKA_READER_KEY` con una clave. Si existe, la función exige esa clave en el encabezado `x-reader-key`; se ingresa en "Ajustes y datos".
4. Recomendado: activá la protección de despliegues de Vercel, para que la función no quede abierta a cualquiera.

## Uso responsable

- Solo se leen mensajes públicos (el texto de los privados se descarta en el servidor), desde un host fijo, con pausa mínima de 1 segundo entre pedidos, máximo 10 páginas de 50 mensajes por descarga y lectura con tope de 2 MB.
- La actualización habitual cuesta un único pedido. La automática solo corre con la pestaña visible, no se superpone y se pausa sola tras errores repetidos.
- Revisá los términos y condiciones de Ceneka antes de usarlo.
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

- `lib/ceneka.js`: validación, pausa, clave opcional y pedido a Ceneka (lógica compartida).
- `api/ceneka.js`: función de Vercel.
- `servidor-local.js`: servidor local.
- `public/index.html`, `style.css`, `app.js`: la interfaz.
- `public/core.js`: lógica pura (agregar por id, filtros, retención, validación de importaciones).
- `public/parser.js`: convierte el JSON de Ceneka a nuestros campos (con la regla de privacidad) y el texto en enlaces.
- `public/prueba.html`: página de prueba de la función intermediaria.
- `tests/`: tests del parser, de la lógica, del manejador y de la interfaz completa (con datos inventados).

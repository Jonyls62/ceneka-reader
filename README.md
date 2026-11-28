# Ceneka Reader

Lector cómodo de los mensajes **públicos** de un perfil de Ceneka. Proyecto personal y no oficial: no está afiliado a Ceneka.

Estado actual: **prueba de la función intermediaria** (una página mínima que pide una página de mensajes y la muestra parseada). La interfaz completa (lectura/no lectura, búsqueda, filtros, deduplicación) viene después.

## Por qué hace falta un intermediario

El navegador no permite que una página lea la respuesta de `ceneka.net` desde otro origen (CORS). Los servidores no tienen esa restricción, así que una pequeña función hace el pedido y le devuelve el HTML a la página. El código de esa función es el mismo en los dos modos de uso.

## Modo 1: local con Node (18 o superior)

```bash
npm start
```

Abrí http://localhost:3000. El servidor escucha solo en `127.0.0.1`.
No necesita `npm install` para funcionar; las dependencias son solo para los tests.

## Modo 2: Vercel (sin instalar nada para quien lo use)

1. Subí el proyecto a un repositorio de GitHub.
2. En Vercel, importá el repositorio (Framework: *Other*).
3. Recomendado: definí la variable de entorno `CENEKA_READER_KEY` con una clave. Si existe, la función exige esa clave en el encabezado `x-reader-key`; la página de prueba tiene un campo para ingresarla.
4. Recomendado: activá la protección de despliegues de Vercel, para que la función no quede abierta a cualquiera.

## Uso responsable

- Pausa mínima de 1 segundo entre pedidos a Ceneka, host fijo, `limit` máximo 50 y página máxima 200.
- Se consulta únicamente cuando lo pedís (no hay actualización automática).
- Revisá los términos y condiciones de Ceneka antes de usarlo.
- No subas a repositorios públicos mensajes ni datos reales de donantes. Los tests usan datos inventados.

## Tests

```bash
npm install
npm test
```

## Estructura

- `lib/ceneka.js`: validación, pausa, clave opcional y pedido a Ceneka (lógica compartida).
- `api/ceneka.js`: función de Vercel.
- `servidor-local.js`: servidor local.
- `public/`: página y parser (`parser.js`).
- `tests/`: tests del parser y del manejador.

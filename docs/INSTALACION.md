# Instalación y uso

Hay dos formas de usarlo: en tu computadora con Node.js, o desplegado en Vercel. Los detalles de cómo se leen las dos fuentes están en [`ARQUITECTURA.md`](ARQUITECTURA.md).

## Modo 1: local con Node

> **Necesitás tener Node.js instalado.** Sin Node no se puede usar el modo local: abrir `index.html` con doble clic no funciona, porque la página no puede leer Ceneka ni YouTube por sí sola y necesita el servidor local. Se descarga gratis de la página oficial: **[nodejs.org](https://nodejs.org)** (versión 24 LTS, con la que se probó). Para comprobar si ya lo tenés, abrí una terminal y ejecutá `node -v`. Si no querés instalar Node, usá la [versión en línea](https://ceneka-reader.vercel.app/).

1. Instalar [Node.js](https://nodejs.org), si todavía no lo tenés.
2. Descargar el proyecto (en GitHub: Code → Download ZIP) y descomprimirlo.
3. Abrir una terminal dentro de la carpeta y ejecutar `npm install`. Solo hace falta para correr los tests; para usar la app se puede omitir.
4. Opcional, para YouTube con la API oficial: copiar `.env.example` como `.env` y completar `YT_API_KEY` (ver más abajo). Sin clave, YouTube se lee por el método alternativo.
5. Ejecutar `npm start` para iniciar el servidor. Lee el archivo `.env` si existe.
6. Abrir http://localhost:3000, pegar la URL del perfil de Ceneka y/o el link de un directo de YouTube, y tocar **Cargar / actualizar**.

El servidor escucha solo en `127.0.0.1`: no es accesible desde otros equipos de la red. Para detenerlo, `Ctrl + C` en la terminal.

## Modo 2: Vercel (tu propia instancia, sin instalar nada para quien la use)

1. En GitHub, hacé un **Fork** del repositorio (botón Fork) para tener tu propia copia.
2. En Vercel, importá tu fork. El `vercel.json` ya indica que no hay framework y que la salida es `public`, y `package.json` fija Node 24 (`"24.x"`).
3. Opcional: definí `YT_API_KEY` (ver más abajo) para leer YouTube con la API oficial.
4. Recomendado: definí `CENEKA_READER_KEY` con una clave. Si existe, la función exige esa clave en el encabezado `x-reader-key`; se ingresa en "Ajustes y datos".
5. Si querés que el enlace sea público (sin pedir inicio de sesión en Vercel), desactivá "Vercel Authentication" en Settings → Deployment Protection y protegé la función con `CENEKA_READER_KEY`. Si preferís que solo entres vos, dejá la protección activa.

Tu instalación tiene su propio enlace, variables y clave de YouTube, independientes de la demo original.

## Variables de entorno

| Variable | Para qué | Dónde se define |
|---|---|---|
| `YT_API_KEY` | Clave de la API de YouTube Data v3. Opcional: sin ella, YouTube se lee por el método alternativo. | `.env` en local (copiá `.env.example`) y variables de entorno de Vercel. |
| `CENEKA_READER_KEY` | Clave de acceso del lector. Opcional pero recomendada en línea: se ingresa en «Ajustes y datos». | Igual. |

Nunca se escriben en el código ni llegan al navegador. Más sobre YouTube en [`YOUTUBE.md`](YOUTUBE.md).

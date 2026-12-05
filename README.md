# Ceneka Reader

Lector de mensajes **públicos** de un perfil de Ceneka y, opcionalmente, de mensajes destacados de YouTube (Super Chats, Super Stickers y membresías). Ambas fuentes se muestran en una sola lista, con su origen identificado.

Proyecto personal, no comercial y no oficial. No está afiliado a Ceneka ni a YouTube.

## Qué ofrece

- Lectura de mensajes de Ceneka y YouTube en una lista unificada.
- Marcar mensajes como leídos y filtrar por estado, origen y contenido.
- Búsqueda, ordenamiento y actualización automática.
- Tema oscuro, claro o automático y diseño adaptable a distintos dispositivos.
- Almacenamiento local de mensajes, preferencias y estados de lectura.

[Ver todas las funciones](docs/FUNCIONES.md).

## Probar en línea

**[ceneka-reader.vercel.app](https://ceneka-reader.vercel.app/)**

No requiere instalación. Si la instancia tiene una clave de acceso configurada, se ingresa desde «Ajustes y datos».

## Crear tu propia versión

Si querés tener tu propia instancia de Ceneka Reader, podés hacer un **Fork** del repositorio y desplegarlo en tu propia cuenta de Vercel.

1. Hacé clic en **Fork** en GitHub para crear una copia del proyecto en tu cuenta.
2. Importá ese repositorio desde [Vercel](https://vercel.com/).
3. Configurá las variables de entorno necesarias para tu instalación.
4. Desplegá el proyecto.

Tu instalación tendrá su propio enlace, configuración y variables de entorno, independientemente de la demo original.

Consultá [Instalación](docs/INSTALACION.md) para ver los detalles de configuración y despliegue.

## Usar en tu computadora

**Necesitás tener [Node.js](https://nodejs.org/) instalado** (versión 24 LTS). Sin Node no funciona en local: abrir `index.html` con doble clic no sirve, porque la página necesita el servidor que se inicia en el paso 3.

1. Descargar el proyecto desde GitHub (Code → Download ZIP) y descomprimirlo.
2. Abrir una terminal dentro de la carpeta del proyecto.
3. Ejecutar `npm start`.
4. Abrir [http://localhost:3000](http://localhost:3000).
5. Pegar la URL del perfil de Ceneka y/o el enlace de un directo de YouTube y seleccionar **Cargar / actualizar**.

Para detener el servidor, ejecutar `Ctrl + C` en la terminal.

La configuración de YouTube (clave de la API, opcional) está en [Instalación](docs/INSTALACION.md).

## Avisos

- Proyecto personal, sin fines de lucro y no comercial. No está afiliado, respaldado ni patrocinado por Ceneka ni por YouTube/Google.
- Antes de utilizarlo o publicar una instalación propia, consultá los términos y condiciones publicados en [ceneka.net](https://ceneka.net/) y los [términos de YouTube](https://www.youtube.com/t/terms). Si utilizás una clave de API, también debés respetar los [términos de los servicios de YouTube API](https://developers.google.com/youtube/terms/api-services-terms-of-service).
- Cada usuario es responsable de su uso, de su propia clave de API y de los datos que almacena.
- No publiques mensajes ni datos reales de donantes en repositorios públicos.

## Documentación

| Documento | Contenido |
|---|---|
| [Funciones](docs/FUNCIONES.md) | Funcionalidades y uso responsable. |
| [Instalación](docs/INSTALACION.md) | Instalación local, Vercel y variables de entorno. |
| [YouTube](docs/YOUTUBE.md) | API oficial, InnerTube y limitaciones. |
| [Arquitectura](docs/ARQUITECTURA.md) | Funcionamiento, módulos y estructura general. |
| [Decisiones](docs/DECISIONES.md) | Decisiones técnicas y sus motivos. |
| [Pruebas](docs/PRUEBAS.md) | Tests automatizados y pruebas manuales. |
| [Estructura](docs/ESTRUCTURA.md) | Organización de archivos y carpetas. |

## Tests

Para ejecutar las pruebas automatizadas:

```bash
npm install
npm test
```

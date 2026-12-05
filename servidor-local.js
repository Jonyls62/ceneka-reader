'use strict';
// Servidor local sin dependencias (Node 18 o superior).
// Sirve la carpeta public/ y expone /api/ceneka igual que en Vercel.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const ceneka = require('./lib/ceneka');
const youtube = require('./lib/youtube');
const youtubeLector = require('./lib/youtube-manejador');

// Rutas de la API: las mismas que en Vercel (carpeta api/).
const RUTAS_API = {
  '/api/ceneka': ceneka.manejar,
  '/api/youtube': youtubeLector.manejar,
  '/api/youtube-prueba': youtube.manejarPrueba,
};

const PUBLIC = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT) || 3000;
const HOST = '127.0.0.1'; // solo accesible desde esta computadora
const HOSTS_PERMITIDOS = new Set(['localhost', '127.0.0.1']);

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function responder(res, status, headers, body) {
  res.writeHead(status, headers);
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  // Evita ataques de "DNS rebinding": solo se acepta localhost.
  const host = String(req.headers.host || '').split(':')[0];
  if (!HOSTS_PERMITIDOS.has(host)) return responder(res, 403, {}, 'Host no permitido');

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return responder(res, 405, { Allow: 'GET, HEAD' }, '');
  }

  const url = new URL(req.url, 'http://localhost');

  const manejador = RUTAS_API[url.pathname];
  if (manejador) {
    const r = await manejador({
      query: Object.fromEntries(url.searchParams),
      headers: req.headers,
    });
    return responder(res, r.status, r.headers, r.body);
  }

  let relativa;
  try {
    relativa = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
  } catch {
    return responder(res, 400, {}, 'Ruta inválida');
  }
  const archivo = path.join(PUBLIC, path.normalize(relativa));
  if (!archivo.startsWith(PUBLIC + path.sep)) return responder(res, 403, {}, 'Prohibido');

  fs.readFile(archivo, (err, datos) => {
    if (err) return responder(res, 404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'No encontrado');
    responder(
      res,
      200,
      {
        'Content-Type': TIPOS[path.extname(archivo)] || 'application/octet-stream',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
      req.method === 'HEAD' ? '' : datos
    );
  });
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error('El puerto ' + PORT + ' está ocupado. Probá con: PORT=3001 npm start');
  } else {
    console.error(e);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log('Ceneka Reader en http://localhost:' + PORT);
});

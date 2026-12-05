'use strict';
// Función serverless de Vercel (solo prueba de viabilidad): GET /api/youtube-prueba?v=VIDEO_ID&chat=1
const { manejarPrueba } = require('../lib/youtube');
const { adaptarAVercel } = require('../lib/comun');

module.exports = adaptarAVercel(manejarPrueba);

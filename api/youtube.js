'use strict';
// Función serverless de Vercel: GET /api/youtube?v=VIDEO_ID&c=CURSOR
const { manejar } = require('../lib/youtube-manejador');
const { adaptarAVercel } = require('../lib/comun');

module.exports = adaptarAVercel(manejar);

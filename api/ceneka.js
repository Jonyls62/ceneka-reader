'use strict';
// Función serverless de Vercel: GET /api/ceneka?u=perfil&p=1&limit=4
const { manejar } = require('../lib/ceneka');
const { adaptarAVercel } = require('../lib/comun');

module.exports = adaptarAVercel(manejar);

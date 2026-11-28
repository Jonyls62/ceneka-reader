'use strict';
// Función serverless de Vercel: GET /api/ceneka?u=perfil&p=1&limit=4
const { manejar } = require('../lib/ceneka');

module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    res.statusCode = 405;
    res.setHeader('Allow', 'GET');
    res.end();
    return;
  }
  const r = await manejar({ query: req.query || {}, headers: req.headers });
  res.statusCode = r.status;
  for (const [k, v] of Object.entries(r.headers)) res.setHeader(k, v);
  res.end(r.body);
};

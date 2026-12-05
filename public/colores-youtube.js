(function (raiz) {
  'use strict';
  // Colores de los mensajes destacados de YouTube. InnerTube informa los colores reales de
  // cada pago; la API oficial solo informa el nivel (`tier`), así que para esos pagos se usa
  // esta tabla. El nivel es un escalón de precio LOCAL (en pesos argentinos, 100 es el
  // nivel 4 y 1000 el 7), no una cantidad de dólares. Se prueba en tests/colores-youtube.test.js.
  //
  // `confirmado`: el nivel se comparó con los colores reales que informó InnerTube (2, 4 y 5).
  // Los demás son provisionales: se corrigen cuando se vea un pago de ese nivel.
  const TABLA = {
    1: { cabecera: '#1565c0', textoCabecera: '#ffffff', cuerpo: '#1e88e5', textoCuerpo: '#ffffff', confirmado: false },
    2: { cabecera: '#00b8d4', textoCabecera: '#000000', cuerpo: '#00e5ff', textoCuerpo: '#000000', confirmado: true },
    3: { cabecera: '#00bfa5', textoCabecera: '#000000', cuerpo: '#1de9b6', textoCuerpo: '#000000', confirmado: false },
    4: { cabecera: '#ffb300', textoCabecera: '#000000', cuerpo: '#ffca28', textoCuerpo: '#000000', confirmado: true },
    5: { cabecera: '#e65100', textoCabecera: '#ffffff', cuerpo: '#f57c00', textoCuerpo: '#ffffff', confirmado: true },
    6: { cabecera: '#c2185b', textoCabecera: '#ffffff', cuerpo: '#e91e63', textoCuerpo: '#ffffff', confirmado: false },
    7: { cabecera: '#d00000', textoCabecera: '#ffffff', cuerpo: '#e62117', textoCuerpo: '#ffffff', confirmado: false },
  };
  const NIVEL_MAX = 7;

  // Sin importe ni nivel (membresías) o con un nivel que no se entiende.
  const POR_TIPO = {
    membresia: { cabecera: '#0f9d58', textoCabecera: '#ffffff', cuerpo: '#0f9d58', textoCuerpo: '#ffffff', confirmado: false },
  };
  const NEUTRO = { cabecera: '#455a64', textoCabecera: '#ffffff', cuerpo: '#607d8b', textoCuerpo: '#ffffff', confirmado: false };

  const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
  const CAMPOS = ['cabecera', 'textoCabecera', 'cuerpo', 'textoCuerpo'];

  // Devuelve { cabecera, textoCabecera, cuerpo, textoCuerpo, provisional } para un pago.
  // Prioridad: los colores reales del pago (InnerTube) > la tabla por nivel > el color del
  // tipo > un gris neutro. Siempre devuelve una copia: nadie puede alterar la tabla.
  function coloresDePago(pago) {
    const p = pago && typeof pago === 'object' ? pago : {};
    const c = p.colores;
    if (c && typeof c === 'object' && CAMPOS.every((k) => typeof c[k] === 'string' && COLOR_RE.test(c[k]))) {
      return { cabecera: c.cabecera, textoCabecera: c.textoCabecera, cuerpo: c.cuerpo, textoCuerpo: c.textoCuerpo, provisional: false };
    }
    let base = null;
    if (Number.isInteger(p.tier) && p.tier >= 1) base = TABLA[Math.min(p.tier, NIVEL_MAX)];
    if (!base) base = POR_TIPO[p.tipo] || NEUTRO;
    return {
      cabecera: base.cabecera, textoCabecera: base.textoCabecera, cuerpo: base.cuerpo, textoCuerpo: base.textoCuerpo,
      provisional: !base.confirmado,
    };
  }

  const api = { TABLA, NIVEL_MAX, coloresDePago };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.CenekaColoresYouTube = api;
})(typeof self !== 'undefined' ? self : this);

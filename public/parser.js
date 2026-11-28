(function (raiz) {
  'use strict';

  const limpiar = (s) => (s || '').replace(/[\s ]+/g, ' ').trim();

  // Convierte el HTML que devuelve Ceneka en una lista de mensajes.
  // ParserDOM es opcional: en el navegador se usa el DOMParser nativo;
  // en los tests se le pasa el de jsdom.
  function parsearMensajes(html, ParserDOM) {
    const Ctor = ParserDOM || (typeof DOMParser !== 'undefined' ? DOMParser : null);
    if (!Ctor) throw new Error('DOMParser no disponible');
    const doc = new Ctor().parseFromString(html, 'text/html');
    return Array.from(doc.querySelectorAll('div.border-b'))
      .map((bloque) => {
        const texto = (sel) => {
          const el = bloque.querySelector(sel);
          return el ? limpiar(el.textContent) : '';
        };
        return {
          importe: texto('.text-xl'),
          antiguedad: texto('.text-xs'),
          remitente: texto('.font-semibold'),
          contenido: texto('.bg-gray-50'),
        };
      })
      .filter((m) => m.importe || m.remitente || m.contenido);
  }

  const URL_RE = /https?:\/\/[^\s<>"']+/g;

  // Divide un texto en partes {tipo:'texto'|'enlace', valor}. Solo http(s).
  function dividirEnlaces(texto) {
    const partes = [];
    let ultimo = 0;
    for (const m of texto.matchAll(URL_RE)) {
      let url = m[0];
      let cola = '';
      const final = url.match(/[.,;:!?)\]]+$/);
      if (final) {
        cola = final[0];
        url = url.slice(0, -cola.length);
      }
      if (/^https?:\/\/$/.test(url)) continue; // quedó vacío: se deja como texto
      if (m.index > ultimo) partes.push({ tipo: 'texto', valor: texto.slice(ultimo, m.index) });
      partes.push({ tipo: 'enlace', valor: url });
      if (cola) partes.push({ tipo: 'texto', valor: cola });
      ultimo = m.index + m[0].length;
    }
    if (ultimo < texto.length) partes.push({ tipo: 'texto', valor: texto.slice(ultimo) });
    return partes;
  }

  const api = { parsearMensajes, dividirEnlaces, limpiar };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.CenekaParser = api;
})(typeof self !== 'undefined' ? self : this);

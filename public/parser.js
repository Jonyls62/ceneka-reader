(function (raiz) {
  'use strict';

  const MAX_NOMBRE = 200;
  const MAX_MENSAJE = 5000;
  const MAX_FECHA = 60;

  const texto = (v, max) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, max);
  const numero = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const idValido = (v) => {
    const n = Number(v);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  };

  // Privacidad: un mensaje solo se considera público si Ceneka lo marca de forma
  // explícita con 0 (o "0" / false). Ante cualquier otro valor, o si el campo
  // falta, el texto se descarta.
  const esPublico = (v) => v === 0 || v === '0' || v === false;

  // Convierte la respuesta JSON de Ceneka en donaciones con nuestros nombres de
  // campo. Descarta los campos que no usamos, ignora los elementos inválidos y
  // devuelve null si la respuesta no es una lista.
  function leerDonaciones(datos) {
    if (!Array.isArray(datos)) return null;
    const lista = [];
    for (const d of datos) {
      if (!d || typeof d !== 'object') continue;
      const id = idValido(d.id);
      if (id === null) continue;
      const privado = !esPublico(d.privado);
      lista.push({
        id,
        importeNum: Math.max(0, numero(d.valor) ?? 0),
        monto: numero(d.monto),
        antiguedad: texto(d.fecha, MAX_FECHA),
        remitente: texto(d.nombre, MAX_NOMBRE),
        contenido: privado ? '' : texto(d.mensaje, MAX_MENSAJE),
        privado,
      });
    }
    return lista;
  }

  // Vuelve a validar lo que devuelve el intermediario (que ya usa los nombres
  // de campo propios). Es una defensa extra: el navegador no confía en nadie.
  function validarBorradores(datos) {
    if (!Array.isArray(datos)) return null;
    const lista = [];
    for (const d of datos) {
      if (!d || typeof d !== 'object') continue;
      const id = idValido(d.id);
      if (id === null) continue;
      const privado = d.privado !== false;
      lista.push({
        id,
        importeNum: Math.max(0, numero(d.importeNum) ?? 0),
        monto: numero(d.monto),
        antiguedad: texto(d.antiguedad, MAX_FECHA),
        remitente: texto(d.remitente, MAX_NOMBRE),
        contenido: privado ? '' : texto(d.contenido, MAX_MENSAJE),
        privado,
      });
    }
    return lista;
  }

  const URL_RE = /https?:\/\/[^\s<>"']+/g;

  // Divide un texto en partes {tipo:'texto'|'enlace', valor}. Solo http(s).
  function dividirEnlaces(textoPlano) {
    const partes = [];
    let ultimo = 0;
    for (const m of textoPlano.matchAll(URL_RE)) {
      let url = m[0];
      let cola = '';
      const final = url.match(/[.,;:!?)\]]+$/);
      if (final) {
        cola = final[0];
        url = url.slice(0, -cola.length);
      }
      if (/^https?:\/\/$/.test(url)) continue; // quedó vacío: se deja como texto
      if (m.index > ultimo) partes.push({ tipo: 'texto', valor: textoPlano.slice(ultimo, m.index) });
      partes.push({ tipo: 'enlace', valor: url });
      if (cola) partes.push({ tipo: 'texto', valor: cola });
      ultimo = m.index + m[0].length;
    }
    if (ultimo < textoPlano.length) partes.push({ tipo: 'texto', valor: textoPlano.slice(ultimo) });
    return partes;
  }

  const api = { leerDonaciones, validarBorradores, dividirEnlaces, esPublico };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.CenekaParser = api;
})(typeof self !== 'undefined' ? self : this);

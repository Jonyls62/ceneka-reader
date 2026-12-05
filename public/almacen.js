(function (raiz) {
  'use strict';
  // Guardado local (localStorage), sin tocar el DOM. Se prueba en tests/almacen.test.js.
  const esNode = typeof module !== 'undefined' && module.exports;
  const C = esNode ? require('./core.js') : raiz.CenekaCore;

  const CLAVE_CONFIG = 'cenekaReader:v1:config';
  const claveEstado = (perfil) => 'cenekaReader:v2:estado:' + perfil.toLowerCase();
  const CLAVE_YOUTUBE = 'cenekaReader:v1:youtube'; // un solo directo a la vez

  // `obtener` devuelve el almacenamiento (por ejemplo () => localStorage). Se llama en cada
  // operación porque el navegador puede bloquear incluso el acceso al objeto.
  function crearAlmacen(obtener) {
    function leerJSON(clave) {
      try {
        const texto = obtener().getItem(clave);
        return texto ? JSON.parse(texto) : null;
      } catch {
        return null;
      }
    }

    function guardarJSON(clave, valor) {
      try {
        obtener().setItem(clave, JSON.stringify(valor));
        return true;
      } catch {
        return false;
      }
    }

    // Si lo guardado no se puede leer, se conserva una copia aparte y se empieza de cero.
    // Devuelve { estado, danado }.
    function cargarEstado(perfil) {
      const clave = claveEstado(perfil);
      let crudo = null;
      try { crudo = obtener().getItem(clave); } catch { /* sin acceso */ }
      if (!crudo) return { estado: C.crearEstadoVacio(perfil), danado: false };
      let obj = null;
      try { obj = JSON.parse(crudo); } catch { /* inválido */ }
      const r = C.validarImportacion(obj);
      if (r.ok) return { estado: r.estado, danado: false };
      try { obtener().setItem(clave + ':corrupto', crudo); } catch { /* sin espacio */ }
      return { estado: C.crearEstadoVacio(perfil), danado: true };
    }

    function guardarEstado(estado) {
      return guardarJSON(claveEstado(estado.perfil), estado);
    }

    function borrarEstado(perfil) {
      try { obtener().removeItem(claveEstado(perfil)); } catch { /* ignorar */ }
    }

    // Igual que cargarEstado, pero para el estado de YouTube (no depende de ningún perfil).
    function cargarEstadoYouTube() {
      let crudo = null;
      try { crudo = obtener().getItem(CLAVE_YOUTUBE); } catch { /* sin acceso */ }
      if (!crudo) return { estado: C.crearEstadoYouTube(), danado: false };
      let obj = null;
      try { obj = JSON.parse(crudo); } catch { /* inválido */ }
      const r = C.validarEstadoYouTube(obj);
      if (r.ok) return { estado: r.estado, danado: false };
      try { obtener().setItem(CLAVE_YOUTUBE + ':corrupto', crudo); } catch { /* sin espacio */ }
      return { estado: C.crearEstadoYouTube(), danado: true };
    }

    const guardarEstadoYouTube = (estado) => guardarJSON(CLAVE_YOUTUBE, estado);

    function borrarEstadoYouTube() {
      try { obtener().removeItem(CLAVE_YOUTUBE); } catch { /* ignorar */ }
    }

    return {
      cargarEstadoYouTube,
      guardarEstadoYouTube,
      borrarEstadoYouTube,
      leerJSON,
      guardarJSON,
      cargarEstado,
      guardarEstado,
      borrarEstado,
      leerConfig: () => leerJSON(CLAVE_CONFIG),
      guardarConfig: (cfg) => guardarJSON(CLAVE_CONFIG, cfg),
    };
  }

  const api = { CLAVE_CONFIG, CLAVE_YOUTUBE, claveEstado, crearAlmacen };
  if (esNode) module.exports = api;
  else raiz.CenekaAlmacen = api;
})(typeof self !== 'undefined' ? self : this);

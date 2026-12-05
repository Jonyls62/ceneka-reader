(function (raiz) {
  'use strict';
  // Fuente de datos "Ceneka": pide páginas al intermediario (/api/ceneka) y decide cuántas
  // hacen falta. No toca el DOM ni el almacenamiento: recibe lo ya guardado y devuelve lo
  // nuevo. Se prueba en tests/proveedor-ceneka.test.js.
  const esNode = typeof module !== 'undefined' && module.exports;
  const C = esNode ? require('./core.js') : raiz.CenekaCore;
  const P = esNode ? require('./parser.js') : raiz.CenekaParser;

  const LIMITE = 50;             // mensajes por página pedida (verificado contra Ceneka)
  const PAGINAS_MAX = 10;        // tope de páginas por descarga
  const VENTANA_INICIAL_H = 24;  // horas a recuperar en la primera carga

  class ErrorProveedor extends Error {
    constructor(mensaje, { fatal = false, pedirClave = false } = {}) {
      super(mensaje);
      this.fatal = fatal;           // un error fatal pausa la actualización automática
      this.pedirClave = pedirClave; // la interfaz debe mostrar el campo de la clave
    }
  }

  // obtenerClave: devuelve la clave de acceso del intermediario ('' si no hay).
  // pedir: función de red; por defecto el fetch del navegador (se pasa otra en las pruebas).
  function crearProveedor({ obtenerClave = () => '', pedir } = {}) {
    const red = pedir || ((...args) => fetch(...args));

    async function pedirPagina(perfil, pagina, limite) {
      const headers = {};
      const clave = obtenerClave();
      if (clave) headers['x-reader-key'] = clave;
      const params = new URLSearchParams({ u: perfil, p: String(pagina), limit: String(limite) });
      let r;
      try {
        r = await red('/api/ceneka?' + params, { headers, cache: 'no-store' });
      } catch {
        throw new ErrorProveedor('No se pudo contactar al servidor del lector. ¿Está en marcha?');
      }
      if (r.status === 401) {
        throw new ErrorProveedor('Clave inválida o ausente. Ingresala en "Ajustes y datos".', { fatal: true, pedirClave: true });
      }
      if (!r.ok) {
        let detalle = '';
        try {
          const j = await r.json();
          detalle = (j.error || '') + (j.estadoCeneka ? ' (Ceneka respondió ' + j.estadoCeneka + ')' : '');
        } catch { /* sin detalle */ }
        throw new ErrorProveedor(detalle || 'Error HTTP ' + r.status);
      }
      let datos;
      try {
        datos = await r.json();
      } catch {
        throw new ErrorProveedor('La respuesta del servidor no es JSON válido.');
      }
      const lista = P.validarBorradores(datos);
      if (lista === null) throw new ErrorProveedor('La respuesta del servidor no tiene el formato esperado.');
      return lista;
    }

    // Baja páginas desde la 1 hasta encontrar el primer mensaje ya conocido (o hasta cubrir
    // las últimas 24 h en la primera carga). Cada donación tiene un id único: si una donación
    // nueva desplaza las páginas mientras se descarga, lo repetido se descarta por id y no
    // se pierde nada.
    async function descargar(perfil, conocidos, alProgreso) {
      const nuevos = [];
      const vistos = new Set();
      let limite = LIMITE;
      let encontroConocido = false;
      let tope = false;
      let peticiones = 0;

      for (let pagina = 1; pagina <= PAGINAS_MAX; pagina++) {
        if (alProgreso) alProgreso(pagina);
        peticiones++;
        const lote = await pedirPagina(perfil, pagina, limite);
        if (lote.length === 0) break;
        // Una primera página corta es el final del historial o un tope del servidor:
        // en ambos casos las páginas siguientes se piden con ese mismo tamaño.
        if (pagina === 1 && lote.length < limite) limite = lote.length;
        for (const d of lote) {
          if (conocidos.has(d.id)) {
            encontroConocido = true;
            break;
          }
          if (!vistos.has(d.id)) {
            vistos.add(d.id);
            nuevos.push(d);
          }
        }
        if (encontroConocido) break;
        if (conocidos.size === 0 && lote.some((d) => !C.dentroDeVentana(d, VENTANA_INICIAL_H))) break;
        if (pagina === PAGINAS_MAX) tope = true;
      }
      return { nuevos, encontroConocido, tope, peticiones };
    }

    // conocidos: Set de ids ya guardados. esPrimera: todavía no hay mensajes guardados.
    // Devuelve { nuevos, aviso, peticiones }. `aviso` es un texto (puede ser '') que avisa
    // de una posible falta de mensajes.
    async function sincronizar({ perfil, conocidos, esPrimera, alProgreso }) {
      const res = await descargar(perfil, conocidos, alProgreso);
      let nuevos = res.nuevos;
      let aviso = '';
      if (esPrimera) {
        nuevos = nuevos.filter((d) => C.dentroDeVentana(d, VENTANA_INICIAL_H));
        if (res.tope) {
          aviso = ' Se alcanzó el tope de ' + PAGINAS_MAX + ' páginas (' + (PAGINAS_MAX * LIMITE) +
            ' mensajes) sin llegar a las ' + VENTANA_INICIAL_H + ' h: pueden faltar los más antiguos.';
        }
      } else if (!res.encontroConocido && nuevos.length) {
        aviso = res.tope
          ? ' Se alcanzó el tope de ' + PAGINAS_MAX + ' páginas sin encontrar ningún mensaje ya guardado: pueden faltar mensajes intermedios.'
          : ' No se encontró ningún mensaje ya guardado: pueden faltar mensajes intermedios.';
      }
      return { nuevos, aviso, peticiones: res.peticiones };
    }

    return { sincronizar };
  }

  const api = { LIMITE, PAGINAS_MAX, VENTANA_INICIAL_H, ErrorProveedor, crearProveedor };
  if (esNode) module.exports = api;
  else raiz.CenekaProveedor = api;
})(typeof self !== 'undefined' ? self : this);

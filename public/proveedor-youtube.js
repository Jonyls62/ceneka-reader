(function (raiz) {
  'use strict';
  // Fuente de datos "YouTube": pide lecturas al intermediario (/api/youtube), que elige entre
  // la API oficial e InnerTube. No toca el DOM ni el almacenamiento: recibe el cursor y lo ya
  // guardado, y devuelve lo nuevo, el cursor siguiente y cuánto esperar. Sigue la forma de
  // proveedor-ceneka.js. Se prueba en tests/proveedor-youtube.test.js.
  const esNode = typeof module !== 'undefined' && module.exports;
  const { ErrorProveedor } = esNode ? require('./proveedor-ceneka.js') : raiz.CenekaProveedor;

  const ESPERA_BASE_MS = 30 * 1000;        // consulta normal: cada ~30 s
  const ESPERA_MAX_MS = 5 * 60 * 1000;     // tope de la espera tras fallos o pedida por YouTube
  const UMBRAL_HUECO_MS = 3 * 60 * 1000;   // pasado este tiempo sin leer, se pide historial de nuevo
  const TOLERANCIA_MS = 1500;              // mismo pago visto por los dos métodos: misma hora ±1,5 s
  const TIMEOUT_MS = 25 * 1000;

  const VIDEO_RE = /^[A-Za-z0-9_-]{11}$/;
  const TIPOS = new Set(['superchat', 'supersticker', 'membresia']);
  const METODOS = new Set(['api', 'innertube']);
  const AVISOS = new Set(['clave', 'cuota', 'otro']);
  const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
  const MAX = { id: 200, autor: 100, texto: 600, importe: 40, moneda: 8, detalle: 200, aviso: 300 };

  class ErrorProveedorYouTube extends ErrorProveedor {
    constructor(mensaje, { codigo = 'otro', fatal = false, pedirClave = false } = {}) {
      super(mensaje, { fatal, pedirClave });
      this.codigo = codigo; // red, limite, servidor, formato, token, cuota, sin_chat, otro
    }
  }

  const cadena = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

  // Un color solo se acepta con la forma #rrggbb: va a parar a un estilo de la página.
  function validarColores(c) {
    if (!c || typeof c !== 'object') return null;
    const { cabecera, textoCabecera, cuerpo, textoCuerpo } = c;
    return [cabecera, textoCabecera, cuerpo, textoCuerpo].every((x) => typeof x === 'string' && COLOR_RE.test(x))
      ? { cabecera, textoCabecera, cuerpo, textoCuerpo }
      : null;
  }

  // Revalida los pagos que devuelve el intermediario (que se guardan y se dibujan) y les
  // anota la `fuente` (método con el que se leyeron). Descarta los inválidos. Devuelve una
  // lista; null si no es una lista.
  function validarPagos(lista, fuente) {
    if (!Array.isArray(lista)) return null;
    const salida = [];
    for (const p of lista) {
      if (!p || typeof p !== 'object') continue;
      if (typeof p.id !== 'string' || !p.id || p.id.length > MAX.id) continue;
      if (!TIPOS.has(p.tipo) || !Number.isFinite(p.ts) || p.ts <= 0) continue;
      salida.push({
        id: p.id,
        tipo: p.tipo,
        ts: p.ts,
        autor: cadena(p.autor, MAX.autor),
        autorId: cadena(p.autorId, MAX.id),
        texto: cadena(p.texto, MAX.texto),
        importeTexto: cadena(p.importeTexto, MAX.importe),
        moneda: cadena(p.moneda, MAX.moneda),
        importeMicros: Number.isFinite(p.importeMicros) && p.importeMicros >= 0 ? p.importeMicros : null,
        tier: Number.isInteger(p.tier) && p.tier >= 0 && p.tier <= 100 ? p.tier : null,
        colores: validarColores(p.colores),
        detalle: cadena(p.detalle, MAX.detalle),
        fuente,
      });
    }
    return salida;
  }

  // Los ids de la API y de InnerTube no coinciden, así que un mismo pago leído por métodos
  // distintos se reconoce por hora (±1,5 s), canal y tipo. Solo se compara contra pagos
  // guardados con OTRA fuente: dentro de un mismo método el id basta, y así dos pagos
  // genuinos de la misma persona en el mismo segundo no se confunden.
  function crearIndice(conocidos) {
    const ids = new Set();
    const porCanal = new Map();
    for (const p of conocidos) {
      ids.add(p.id);
      if (p.autorId && p.fuente) {
        const k = p.autorId + '|' + p.tipo;
        if (!porCanal.has(k)) porCanal.set(k, []);
        porCanal.get(k).push(p);
      }
    }
    return function esRepetido(p) {
      if (ids.has(p.id)) return true;
      if (!p.autorId) return false;
      const lista = porCanal.get(p.autorId + '|' + p.tipo) || [];
      return lista.some((q) => q.fuente !== p.fuente && Math.abs(q.ts - p.ts) <= TOLERANCIA_MS);
    };
  }

  function validarAviso(a) {
    if (!a || typeof a !== 'object') return null;
    return { codigo: AVISOS.has(a.codigo) ? a.codigo : 'otro', mensaje: cadena(a.mensaje, MAX.aviso) };
  }

  // obtenerClave: clave de acceso del intermediario ('' si no hay). pedir: función de red.
  // ahora: reloj (se cambia en las pruebas).
  function crearProveedorYouTube({ obtenerClave = () => '', pedir, ahora = () => Date.now() } = {}) {
    const red = pedir || ((...args) => fetch(...args));
    let fallos = 0;       // fallos seguidos (para espaciar los reintentos)
    let pedidaMs = 0;     // lo que pidió esperar YouTube en la última lectura buena
    let terminado = false;

    async function pedirLectura(videoId, cursor) {
      const headers = {};
      const clave = obtenerClave();
      if (clave) headers['x-reader-key'] = clave;
      const params = new URLSearchParams({ v: videoId });
      if (cursor) params.set('c', cursor);
      const opciones = { headers, cache: 'no-store' };
      if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') opciones.signal = AbortSignal.timeout(TIMEOUT_MS);
      let r;
      try {
        r = await red('/api/youtube?' + params, opciones);
      } catch {
        throw new ErrorProveedorYouTube('No se pudo contactar al servidor del lector. ¿Está en marcha?', { codigo: 'red' });
      }
      if (r.status === 401) {
        throw new ErrorProveedorYouTube('Clave inválida o ausente. Ingresala en "Ajustes y datos".', { codigo: 'otro', fatal: true, pedirClave: true });
      }
      if (!r.ok) {
        let cuerpo = {};
        try { cuerpo = await r.json(); } catch { /* sin detalle */ }
        const codigo = cuerpo && typeof cuerpo.codigo === 'string' ? cuerpo.codigo : 'otro';
        const mensaje = cadena(cuerpo && cuerpo.error, MAX.aviso) || 'Error HTTP ' + r.status;
        // Un video que no existe o sin chat no se arregla reintentando.
        throw new ErrorProveedorYouTube(mensaje, { codigo, fatal: codigo === 'sin_chat' });
      }
      let datos;
      try { datos = await r.json(); } catch { datos = null; }
      if (!datos || typeof datos !== 'object' || !METODOS.has(datos.metodo) || typeof datos.fin !== 'boolean' ||
          !(datos.cursor === null || typeof datos.cursor === 'string')) {
        throw new ErrorProveedorYouTube('La respuesta del servidor no tiene el formato esperado.', { codigo: 'formato' });
      }
      const pagos = validarPagos(datos.pagos, datos.metodo);
      if (pagos === null) throw new ErrorProveedorYouTube('La respuesta del servidor no tiene el formato esperado.', { codigo: 'formato' });
      return { pagos, datos };
    }

    // videoId: id del directo. cursor: el devuelto en la lectura anterior (o null).
    // conocidos: pagos ya guardados (con su `fuente`). ultimaLectura: ms de la lectura anterior.
    // Devuelve { nuevos, cursor, metodo, aviso, fin, recuperado, peticiones, leidoEn }:
    //   nuevos       pagos no vistos, en orden cronológico
    //   cursor       a guardar y pasar en la próxima (null si el directo terminó)
    //   aviso        null o { codigo, mensaje } (p. ej. la API falló y se usa el respaldo)
    //   recuperado   hubo un hueco largo y se hizo una lectura de recuperación (ver abajo)
    // Ante un error lanza ErrorProveedorYouTube y cuenta un fallo (ver proximaEsperaMs).
    //
    // Tras un hueco largo (pestaña dormida) se leen las dos cosas y se unen: sin cursor
    // (el historial, que incluye los Super Chats todavía fijados) y con el cursor viejo (lo
    // reciente). Medido con la API tras pausas de 5 y 15 minutos: ninguna de las dos trae todo
    // (el cursor omitió 2 de 3 y 5 de 6 pagos que el historial sí tenía; el historial omitió 1
    // que el cursor sí tenía). Aun así, los pagos baratos de la pausa pueden perderse.
    async function sincronizar({ videoId, cursor = null, conocidos = [], ultimaLectura = 0 }) {
      if (!VIDEO_RE.test(videoId || '')) {
        throw new ErrorProveedorYouTube('El enlace o id del video no es válido.', { codigo: 'sin_chat', fatal: true });
      }
      const t = ahora();
      const viejo = typeof cursor === 'string' && cursor ? cursor : null;
      const hueco = !!(viejo && ultimaLectura && t - ultimaLectura > UMBRAL_HUECO_MS);

      let lectura;
      try {
        lectura = await pedirLectura(videoId, hueco ? null : viejo);
      } catch (e) {
        fallos++;
        throw e;
      }
      let segunda = null;
      if (hueco) {
        // Es un complemento: si falla (cursor vencido, límite de consultas) se sigue con la primera.
        try { segunda = await pedirLectura(videoId, viejo); } catch { segunda = null; }
      }
      fallos = 0;
      const ultima = segunda || lectura; // la más reciente: de ahí salen el cursor y la espera
      const datos = ultima.datos;
      const esRepetido = crearIndice(conocidos);
      const vistos = new Set();
      const nuevos = [];
      for (const p of segunda ? lectura.pagos.concat(segunda.pagos) : lectura.pagos) {
        if (vistos.has(p.id) || esRepetido(p)) continue;
        vistos.add(p.id);
        nuevos.push(p);
      }
      nuevos.sort((a, b) => a.ts - b.ts);
      pedidaMs = Number.isFinite(datos.esperaMs) && datos.esperaMs > 0 ? Math.min(datos.esperaMs, ESPERA_MAX_MS) : 0;
      terminado = datos.fin;
      return {
        nuevos,
        cursor: datos.fin ? null : datos.cursor,
        metodo: datos.metodo,
        aviso: validarAviso(datos.aviso),
        fin: datos.fin,
        recuperado: hueco,
        peticiones: segunda ? 2 : 1,
        leidoEn: t,
      };
    }

    // Cuánto esperar antes de la próxima lectura (ms), o null si el directo terminó.
    // Normal: 30 s, o lo que pida YouTube si es más. Tras fallos seguidos se duplica
    // (60 s, 2 min, 4 min) hasta un tope de 5 min; un éxito lo reinicia.
    function proximaEsperaMs() {
      if (terminado) return null;
      const base = Math.max(ESPERA_BASE_MS, pedidaMs);
      if (!fallos) return base;
      return Math.min(Math.max(base, ESPERA_BASE_MS * 2 ** fallos), ESPERA_MAX_MS);
    }

    // Olvida el estado de espera (al cambiar de directo).
    function reiniciar() {
      fallos = 0;
      pedidaMs = 0;
      terminado = false;
    }

    return { sincronizar, proximaEsperaMs, reiniciar };
  }

  const api = {
    ESPERA_BASE_MS, ESPERA_MAX_MS, UMBRAL_HUECO_MS, TOLERANCIA_MS,
    ErrorProveedorYouTube, validarPagos, crearProveedorYouTube,
  };
  if (esNode) module.exports = api;
  else raiz.CenekaProveedorYouTube = api;
})(typeof self !== 'undefined' ? self : this);

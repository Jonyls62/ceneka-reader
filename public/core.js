(function (raiz) {
  'use strict';
  // Lógica pura (sin DOM ni red): se usa desde app.js y se prueba en tests/core.test.js.

  const PERFIL_RE = /^[A-Za-z0-9_.-]{1,50}$/;
  const VERSION = 2; // versión del formato de datos guardados
  const HORA_MS = 3600 * 1000;
  const UNIDADES_MS = {
    segundo: 1000,
    minuto: 60 * 1000,
    hora: HORA_MS,
    dia: 24 * HORA_MS,
    semana: 7 * 24 * HORA_MS,
    mes: 30 * 24 * HORA_MS,
    ano: 365 * 24 * HORA_MS,
  };
  const MAX_MENSAJES_IMPORTADOS = 50000;
  const MAX_TEXTO = 5000;

  function sinAcentos(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }

  // Acepta "https://ceneka.net/Perfil", "ceneka.net/Perfil" o solo "Perfil".
  function extraerPerfil(texto) {
    const t = String(texto || '').trim();
    if (!t) return null;
    if (PERFIL_RE.test(t) && !t.toLowerCase().endsWith('ceneka.net')) return t;
    try {
      const u = new URL(/^https?:\/\//i.test(t) ? t : 'https://' + t);
      const host = u.hostname.toLowerCase();
      if (host !== 'ceneka.net' && !host.endsWith('.ceneka.net')) return null;
      const segmento = u.pathname.split('/').filter(Boolean)[0];
      return segmento && PERFIL_RE.test(segmento) ? segmento : null;
    } catch {
      return null;
    }
  }

  // "Hace 5 minutos" -> milisegundos. Devuelve null si no se reconoce.
  // Ceneka solo informa la antigüedad de forma relativa y cada vez menos precisa.
  function parsearAntiguedad(texto) {
    const t = sinAcentos(texto);
    if (/ahora|instante|momento/.test(t)) return 0;
    const m = t.match(/\b(\d+|un|una)\s*(segundo|minuto|hora|dia|semana|mes|ano)/);
    if (!m) return null;
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : 1;
    return n * UNIDADES_MS[m[2]];
  }

  // 160.8 -> "$ 161"; 2000 -> "$ 2.000"
  function formatearImporte(n) {
    const entero = Math.round(Number(n) || 0);
    return '$ ' + String(entero).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  // 0.1 -> "US$ 0,10"; 1250 -> "US$ 1.250,00"
  function formatearDolares(n) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return 'US$ —'; // sin dato: no se inventa 0
    const v = n;
    const [ent, dec] = Math.abs(v).toFixed(2).split('.');
    return (v < 0 ? '-' : '') + 'US$ ' + ent.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + dec;
  }

  // Importe a mostrar según la moneda elegida: 'ars' (valor) o 'usd' (monto).
  function textoImporte(m, moneda) {
    return moneda === 'usd' ? formatearDolares(m.monto) : formatearImporte(m.importeNum);
  }

  // Nivel de color de una donación (0 = sin color, 1..5 = de menor a mayor).
  // Se calcula siempre sobre el monto en dólares, sin importar la moneda que se muestre,
  // para que un mismo color signifique siempre lo mismo.
  const UMBRALES_USD = [1, 5, 10, 25, 50];
  function nivelMonto(monto) {
    const v = Number(monto);
    if (!Number.isFinite(v)) return 0;
    return UMBRALES_USD.filter((u) => v >= u).length;
  }

  // ---------- Mensajes de YouTube ----------
  // Conviven con los de Ceneka en la misma lista. Los de Ceneka no llevan `origen` (se
  // asume 'ceneka'), así que lo ya guardado sigue valiendo. El id de un mensaje de YouTube
  // es 'yt:' + el id del pago, para no chocar nunca con los ids numéricos de Ceneka.
  const TIPOS_YT = new Set(['superchat', 'supersticker', 'membresia']);
  const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

  const origenDe = (m) => (m && m.origen === 'youtube' ? 'youtube' : 'ceneka');

  function coloresValidos(c) {
    if (!c || typeof c !== 'object') return null;
    const { cabecera, textoCabecera, cuerpo, textoCuerpo } = c;
    return [cabecera, textoCabecera, cuerpo, textoCuerpo].every((x) => typeof x === 'string' && COLOR_RE.test(x))
      ? { cabecera, textoCabecera, cuerpo, textoCuerpo }
      : null;
  }

  // Normaliza un mensaje de YouTube (recién creado o leído de lo guardado). Null si es inválido.
  function normalizarMensajeYouTube(m) {
    if (!m || typeof m !== 'object') return null;
    if (typeof m.ytId !== 'string' || !m.ytId || m.ytId.length > 200) return null;
    if (!TIPOS_YT.has(m.tipo) || !Number.isFinite(m.aproxMs) || m.aproxMs <= 0) return null;
    const txt = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
    return {
      id: 'yt:' + m.ytId,
      ytId: m.ytId,
      origen: 'youtube',
      tipo: m.tipo,
      remitente: txt(m.remitente, 200),
      autorId: txt(m.autorId, 200),
      contenido: txt(m.contenido, MAX_TEXTO),
      importeTexto: txt(m.importeTexto, 40),
      moneda: txt(m.moneda, 8),
      tier: Number.isInteger(m.tier) && m.tier >= 0 && m.tier <= 100 ? m.tier : null,
      colores: coloresValidos(m.colores),
      detalle: txt(m.detalle, 200),
      fuente: m.fuente === 'api' || m.fuente === 'innertube' ? m.fuente : '', // con qué método se leyó
      antiguedad: '',
      aproxMs: m.aproxMs, // la hora real del pago
      vistoMs: Number.isFinite(m.vistoMs) ? m.vistoMs : m.aproxMs,
      leido: m.leido === true,
      privado: false,
    };
  }

  // Un pago del proveedor de YouTube -> mensaje de la lista (null si es inválido).
  function crearMensajeYouTube(pago, ahoraMs) {
    if (!pago || typeof pago !== 'object') return null;
    return normalizarMensajeYouTube({
      ytId: pago.id, tipo: pago.tipo, remitente: pago.autor, autorId: pago.autorId, contenido: pago.texto,
      importeTexto: pago.importeTexto, moneda: pago.moneda, tier: pago.tier, colores: pago.colores,
      detalle: pago.detalle, fuente: pago.fuente, aproxMs: pago.ts, vistoMs: ahoraMs, leido: false,
    });
  }

  // Agrega pagos de YouTube nuevos (ignora los ya guardados, por id). El emparejamiento entre
  // métodos (API / InnerTube) lo hace el proveedor, que recibe `pagosConocidosYouTube`.
  function agregarNuevosYouTube(estado, pagos, ahoraMs) {
    const conocidos = idsConocidos(estado);
    const nuevos = [];
    for (const p of pagos) {
      const m = crearMensajeYouTube(p, ahoraMs);
      if (!m || conocidos.has(m.id)) continue;
      conocidos.add(m.id);
      nuevos.push(m);
    }
    return nuevos.length ? { ...estado, mensajes: ordenar(nuevos.concat(estado.mensajes), 'nuevos') } : estado;
  }

  // Lo guardado de YouTube, con la forma que espera el proveedor (id del pago, hora, canal...).
  function pagosConocidosYouTube(estado) {
    return estado.mensajes
      .filter((m) => origenDe(m) === 'youtube')
      .map((m) => ({ id: m.ytId, ts: m.aproxMs, autorId: m.autorId, tipo: m.tipo, fuente: m.fuente }));
  }

  // ---------- Estado de YouTube ----------
  // Se guarda aparte del de Ceneka: describe "el directo actual" (un solo video a la vez) y
  // dura poco, porque solo importa mientras el directo está en marcha.
  const VERSION_YOUTUBE = 1;
  const RETENCION_YOUTUBE_DIAS = 2;
  const VIDEO_RE = /^[A-Za-z0-9_-]{11}$/;
  const MAX_CURSOR = 8000;

  // Acepta el link del directo o solo el id de 11 caracteres:
  //   https://www.youtube.com/watch?v=ID   youtu.be/ID   youtube.com/live/ID   /shorts/ID   /embed/ID
  // Devuelve el id, o null si no es de YouTube o no trae un id válido.
  function extraerVideoId(texto) {
    const t = String(texto || '').trim();
    if (!t) return null;
    if (VIDEO_RE.test(t)) return t;
    let u;
    try {
      u = new URL(/^https?:\/\//i.test(t) ? t : 'https://' + t);
    } catch {
      return null;
    }
    const host = u.hostname.toLowerCase();
    let id = null;
    if (host === 'youtu.be') {
      id = u.pathname.split('/').filter(Boolean)[0];
    } else if (host === 'youtube.com' || host.endsWith('.youtube.com')) {
      const partes = u.pathname.split('/').filter(Boolean);
      if (partes[0] === 'watch') id = u.searchParams.get('v');
      else if (['live', 'shorts', 'embed', 'v'].includes(partes[0])) id = partes[1];
    }
    return id && VIDEO_RE.test(id) ? id : null;
  }

  function crearEstadoYouTube(video = '') {
    return { version: VERSION_YOUTUBE, video, cursor: null, ultimaLectura: 0, ultimaActualizacion: null, mensajes: [] };
  }

  // Cambia el directo que se sigue. Con el mismo video no toca nada. Con otro, empieza de cero
  // (sin cursor) y descarta los pagos del anterior, salvo que `conservar` sea verdadero.
  function cambiarVideo(estado, video, conservar) {
    if (estado.video === video) return estado;
    return { ...estado, video, cursor: null, ultimaLectura: 0, ultimaActualizacion: null, mensajes: conservar ? estado.mensajes : [] };
  }

  // Valida lo guardado (o importado) del estado de YouTube.
  function validarEstadoYouTube(obj) {
    if (!obj || typeof obj !== 'object' || obj.version !== VERSION_YOUTUBE) {
      return { ok: false, error: 'Datos de YouTube no reconocidos (versión de formato).' };
    }
    if (typeof obj.video !== 'string' || (obj.video !== '' && !VIDEO_RE.test(obj.video))) {
      return { ok: false, error: 'Los datos de YouTube no tienen un video válido.' };
    }
    if (!Array.isArray(obj.mensajes) || obj.mensajes.length > MAX_MENSAJES_IMPORTADOS) {
      return { ok: false, error: 'Lista de mensajes de YouTube inválida o demasiado grande.' };
    }
    const vistos = new Set();
    const mensajes = [];
    for (const m of obj.mensajes) {
      const y = normalizarMensajeYouTube(m);
      if (!y || !m || m.id !== y.id) return { ok: false, error: 'Hay mensajes de YouTube con formato inválido.' };
      if (vistos.has(y.id)) continue;
      vistos.add(y.id);
      mensajes.push(y);
    }
    return {
      ok: true,
      estado: {
        version: VERSION_YOUTUBE,
        video: obj.video,
        cursor: typeof obj.cursor === 'string' && obj.cursor && obj.cursor.length <= MAX_CURSOR ? obj.cursor : null,
        ultimaLectura: Number.isFinite(obj.ultimaLectura) && obj.ultimaLectura > 0 ? obj.ultimaLectura : 0,
        ultimaActualizacion: Number.isFinite(obj.ultimaActualizacion) ? obj.ultimaActualizacion : null,
        mensajes: ordenar(mensajes, 'nuevos'),
      },
    };
  }

  function crearEstadoVacio(perfil) {
    return { version: VERSION, perfil, ultimaActualizacion: null, mensajes: [] };
  }

  function idsConocidos(estado) {
    return new Set(estado.mensajes.map((m) => m.id));
  }

  function crearMensaje(d, ahoraMs) {
    const edad = parsearAntiguedad(d.antiguedad);
    return {
      id: d.id, // identificador de Ceneka: único y estable
      importe: formatearImporte(d.importeNum),
      importeNum: d.importeNum,
      monto: d.monto,
      remitente: d.remitente,
      contenido: d.privado ? '' : d.contenido,
      antiguedad: d.antiguedad,
      aproxMs: edad === null ? ahoraMs : ahoraMs - edad, // fecha aproximada
      vistoMs: ahoraMs,
      leido: false,
      privado: !!d.privado,
    };
  }

  // Agrega donaciones nuevas (ignora las que ya están) y deja la lista
  // ordenada de la más reciente a la más antigua por id.
  function agregarNuevos(estado, donaciones, ahoraMs) {
    const conocidos = idsConocidos(estado);
    const nuevos = [];
    for (const d of donaciones) {
      if (conocidos.has(d.id)) continue;
      conocidos.add(d.id);
      nuevos.push(crearMensaje(d, ahoraMs));
    }
    const mensajes = ordenar(nuevos.concat(estado.mensajes), 'nuevos');
    return { ...estado, ultimaActualizacion: ahoraMs, mensajes };
  }

  function dentroDeVentana(m, horas) {
    const edad = parsearAntiguedad(m.antiguedad);
    return edad === null || edad <= horas * HORA_MS;
  }

  // f: { estado: 'todos'|'nuevos'|'leidos', texto, soloEnlaces }
  function filtrar(mensajes, f = {}) {
    const palabras = sinAcentos(f.texto).split(/\s+/).filter(Boolean);
    return mensajes.filter((m) => {
      if (f.estado === 'nuevos' && m.leido) return false;
      if (f.estado === 'leidos' && !m.leido) return false;
      if ((f.origen === 'ceneka' || f.origen === 'youtube') && origenDe(m) !== f.origen) return false;
      if (f.soloEnlaces && !/https?:\/\/\S/i.test(m.contenido)) return false;
      if (palabras.length) {
        const pajar = sinAcentos(m.remitente + ' ' + m.contenido + ' ' + (m.detalle || ''));
        if (!palabras.every((p) => pajar.includes(p))) return false;
      }
      return true;
    });
  }

  // orden: 'viejos' (el más antiguo primero) o 'nuevos' (el más reciente primero).
  // Dentro de cada fuente el orden es exacto: Ceneka por id (crece con el tiempo) y YouTube
  // por la hora real del pago. Entre fuentes solo se puede comparar la hora, y la de Ceneka es
  // aproximada ("Hace 5 minutos"), así que las dos listas ya ordenadas se entrelazan: la
  // aproximación decide cuál va primero, pero nunca desordena a una fuente consigo misma.
  // Con la misma hora, en orden 'viejos' va primero Ceneka y en 'nuevos' YouTube (es un espejo).
  function ordenar(mensajes, orden) {
    const desc = orden === 'nuevos';
    const ce = [];
    const yt = [];
    for (const m of mensajes) (origenDe(m) === 'youtube' ? yt : ce).push(m);
    ce.sort((a, b) => (desc ? b.id - a.id : a.id - b.id));
    yt.sort((a, b) => {
      const d = desc ? b.aproxMs - a.aproxMs : a.aproxMs - b.aproxMs;
      return d || (a.id < b.id ? -1 : 1) * (desc ? -1 : 1); // desempate fijo: no depende del orden guardado
    });
    if (!yt.length) return ce;
    if (!ce.length) return yt;
    const salida = [];
    let i = 0;
    let j = 0;
    while (i < ce.length && j < yt.length) {
      const c = ce[i].aproxMs;
      const y = yt[j].aproxMs;
      salida.push((desc ? c > y : c <= y) ? ce[i++] : yt[j++]);
    }
    return salida.concat(ce.slice(i), yt.slice(j));
  }

  // Retención: descarta los mensajes con más de `dias` días (fecha aproximada).
  function purgarAntiguos(estado, ahoraMs, dias = 7) {
    const limite = ahoraMs - dias * 24 * HORA_MS;
    const mensajes = estado.mensajes.filter((m) => m.aproxMs >= limite);
    const borrados = estado.mensajes.length - mensajes.length;
    return borrados ? { estado: { ...estado, mensajes }, borrados } : { estado, borrados: 0 };
  }

  function formatearRelativo(deltaMs) {
    const s = Math.max(0, Math.round(deltaMs / 1000));
    if (s < 45) return 'hace instantes';
    const min = Math.round(s / 60);
    if (min < 60) return 'hace ' + min + ' min';
    const h = Math.round(min / 60);
    if (h < 24) return 'hace ' + h + ' h';
    const d = Math.round(h / 24);
    return 'hace ' + d + (d === 1 ? ' día' : ' días');
  }

  // Valida y normaliza datos importados o leídos de localStorage.
  function validarImportacion(obj) {
    if (!obj || typeof obj !== 'object' || obj.version !== VERSION) {
      return { ok: false, error: 'Archivo no reconocido (versión de formato).' };
    }
    if (typeof obj.perfil !== 'string' || !PERFIL_RE.test(obj.perfil)) {
      return { ok: false, error: 'El archivo no tiene un perfil válido.' };
    }
    if (!Array.isArray(obj.mensajes) || obj.mensajes.length > MAX_MENSAJES_IMPORTADOS) {
      return { ok: false, error: 'Lista de mensajes inválida o demasiado grande.' };
    }
    const vistos = new Set();
    const mensajes = [];
    for (const m of obj.mensajes) {
      if (m && typeof m === 'object' && m.origen === 'youtube') {
        const y = normalizarMensajeYouTube(m);
        if (!y || m.id !== y.id) return { ok: false, error: 'Hay mensajes con formato inválido.' };
        if (vistos.has(y.id)) continue;
        vistos.add(y.id);
        mensajes.push(y);
        continue;
      }
      const valido =
        m &&
        Number.isSafeInteger(m.id) &&
        m.id > 0 &&
        typeof m.remitente === 'string' &&
        typeof m.contenido === 'string' &&
        m.contenido.length <= MAX_TEXTO &&
        m.remitente.length <= 200;
      if (!valido) return { ok: false, error: 'Hay mensajes con formato inválido.' };
      if (vistos.has(m.id)) continue;
      vistos.add(m.id);
      const privado = m.privado !== false; // privado salvo que diga lo contrario
      const importeNum = Number.isFinite(m.importeNum) && m.importeNum >= 0 ? m.importeNum : 0;
      mensajes.push({
        id: m.id,
        importe: formatearImporte(importeNum),
        importeNum,
        monto: Number.isFinite(m.monto) ? m.monto : null,
        remitente: m.remitente,
        contenido: privado ? '' : m.contenido,
        antiguedad: typeof m.antiguedad === 'string' ? m.antiguedad.slice(0, 60) : '',
        aproxMs: Number.isFinite(m.aproxMs) ? m.aproxMs : 0,
        vistoMs: Number.isFinite(m.vistoMs) ? m.vistoMs : 0,
        leido: m.leido === true,
        privado,
      });
    }
    const ordenados = ordenar(mensajes, 'nuevos');
    return {
      ok: true,
      estado: {
        version: VERSION,
        perfil: obj.perfil,
        ultimaActualizacion: Number.isFinite(obj.ultimaActualizacion) ? obj.ultimaActualizacion : null,
        mensajes: ordenados,
      },
    };
  }

  const api = {
    PERFIL_RE,
    VERSION,
    sinAcentos,
    extraerPerfil,
    parsearAntiguedad,
    formatearImporte,
    formatearDolares,
    textoImporte,
    UMBRALES_USD,
    nivelMonto,
    ordenar,
    VERSION_YOUTUBE,
    RETENCION_YOUTUBE_DIAS,
    extraerVideoId,
    crearEstadoYouTube,
    cambiarVideo,
    validarEstadoYouTube,
    origenDe,
    crearMensajeYouTube,
    agregarNuevosYouTube,
    pagosConocidosYouTube,
    crearEstadoVacio,
    idsConocidos,
    agregarNuevos,
    dentroDeVentana,
    filtrar,
    purgarAntiguos,
    formatearRelativo,
    validarImportacion,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.CenekaCore = api;
})(typeof self !== 'undefined' ? self : this);

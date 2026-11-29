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
    const mensajes = nuevos.concat(estado.mensajes).sort((a, b) => b.id - a.id);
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
      if (f.soloEnlaces && !/https?:\/\/\S/i.test(m.contenido)) return false;
      if (palabras.length) {
        const pajar = sinAcentos(m.remitente + ' ' + m.contenido);
        if (!palabras.every((p) => pajar.includes(p))) return false;
      }
      return true;
    });
  }

  // orden: 'viejos' (el más antiguo primero) o 'nuevos' (el más reciente primero).
  // El id de Ceneka crece con el tiempo, así que ordenar por id es ordenar por llegada.
  function ordenar(mensajes, orden) {
    return mensajes.slice().sort((a, b) => (orden === 'nuevos' ? b.id - a.id : a.id - b.id));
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
    mensajes.sort((a, b) => b.id - a.id);
    return {
      ok: true,
      estado: {
        version: VERSION,
        perfil: obj.perfil,
        ultimaActualizacion: Number.isFinite(obj.ultimaActualizacion) ? obj.ultimaActualizacion : null,
        mensajes,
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

(function (raiz) {
  'use strict';
  // Piezas visuales sin estado propio: construyen nodos del DOM a partir de un mensaje.
  // Se cubren desde tests/app.test.js (necesitan un DOM).
  const C = raiz.CenekaCore;
  const P = raiz.CenekaParser;
  const Y = raiz.CenekaColoresYouTube; // colores de los pagos de YouTube (puede faltar: sin color propio)

  const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);
  const fecha = (ms) => new Date(ms).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });

  // El texto se inserta siempre con nodos de texto (nunca como HTML). Solo las URL
  // http y https se convierten en enlaces.
  function pintarTexto(contenedor, texto) {
    for (const parte of P.dividirEnlaces(texto)) {
      if (parte.tipo === 'enlace') {
        const a = document.createElement('a');
        a.href = parte.valor;
        a.textContent = parte.valor;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        const copiar = document.createElement('button');
        copiar.type = 'button';
        copiar.className = 'btn-copiar';
        copiar.dataset.copiar = parte.valor;
        copiar.textContent = 'Copiar';
        copiar.setAttribute('aria-label', 'Copiar enlace');
        contenedor.append(a, copiar);
      } else {
        contenedor.append(document.createTextNode(parte.valor));
      }
    }
  }

  function textoBotonLeido(boton, leido) {
    boton.textContent = leido ? 'Marcar como no leído' : 'Marcar como leído';
    boton.setAttribute('aria-pressed', String(leido));
  }

  const TIPOS_YT = { superchat: 'Super Chat', supersticker: 'Super Sticker', membresia: 'Membresía' };

  // Etiqueta de dónde viene el mensaje ("Ceneka", "YouTube · Super Chat").
  function crearEtiqueta(texto) {
    const e = document.createElement('span');
    e.className = 'origen';
    e.textContent = texto;
    return e;
  }

  // Tarjeta de un pago de YouTube: el importe tal cual lo informó YouTube (sin convertir) y sus
  // propios colores. Los colores van como variables de estilo y siempre vienen ya validados
  // (#rrggbb): los reales del pago, o los de la tabla por nivel.
  function crearNodoYouTube(m) {
    const art = document.createElement('article');
    art.className = 'msg ' + (m.leido ? 'leido' : 'no-leido');
    art.dataset.id = String(m.id);
    art.dataset.origen = 'youtube';
    art.dataset.tipo = m.tipo;
    if (Y) {
      const c = Y.coloresDePago(m);
      art.style.setProperty('--yt-cuerpo', c.cuerpo);
      art.style.setProperty('--yt-cuerpo-fg', c.textoCuerpo);
      if (c.provisional) art.dataset.provisional = '1';
    }

    const cab = document.createElement('div');
    cab.className = 'msg-cab';
    const importe = document.createElement('span');
    importe.className = 'importe';
    importe.textContent = m.tipo === 'membresia' ? m.detalle || 'Nuevo miembro' : m.importeTexto || '—';
    const remitente = document.createElement('span');
    remitente.className = 'remitente';
    remitente.textContent = m.remitente || 'Sin nombre';
    const tiempo = document.createElement('time');
    tiempo.className = 'antig';
    tiempo.dataset.ms = String(m.aproxMs);
    tiempo.dateTime = new Date(m.aproxMs).toISOString();
    tiempo.title = fecha(m.aproxMs); // la hora de YouTube es exacta
    tiempo.textContent = C.formatearRelativo(Date.now() - m.aproxMs);
    // Icono propio de YouTube (public/youtube.svg); es decorativo, el texto de la etiqueta dice lo mismo.
    const icono = document.createElement('img');
    icono.className = 'yt-icono';
    icono.src = 'youtube.webp';
    icono.alt = '';
    icono.width = 26;
    icono.height = 26;
    cab.append(icono, crearEtiqueta('YouTube · ' + (TIPOS_YT[m.tipo] || 'Mensaje')), importe, remitente, tiempo);

    const cuerpo = document.createElement('div');
    cuerpo.className = 'texto';
    if (m.contenido) pintarTexto(cuerpo, m.contenido);
    else { cuerpo.hidden = true; art.dataset.sinTexto = '1'; } // un Super Chat puede venir sin comentario

    const pie = document.createElement('div');
    pie.className = 'msg-pie';
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'btn-leido';
    boton.dataset.accion = 'leido';
    textoBotonLeido(boton, m.leido);
    pie.append(boton);

    art.append(cab, cuerpo, pie);
    return art;
  }

  // moneda: 'ars' o 'usd' (solo cambia el importe que se muestra, no el color; no afecta a YouTube).
  // etiquetas: poner la etiqueta "Ceneka" (se usa cuando la lista mezcla las dos fuentes).
  function crearNodo(m, moneda, etiquetas = false) {
    if (C.origenDe(m) === 'youtube') return crearNodoYouTube(m);
    const art = document.createElement('article');
    art.className = 'msg ' + (m.leido ? 'leido' : 'no-leido');
    art.dataset.id = String(m.id);
    const nivel = C.nivelMonto(m.monto);
    if (nivel) art.dataset.nivel = String(nivel);

    const cab = document.createElement('div');
    cab.className = 'msg-cab';
    const importe = document.createElement('span');
    importe.className = 'importe';
    importe.textContent = C.textoImporte(m, moneda);
    const remitente = document.createElement('span');
    remitente.className = 'remitente';
    remitente.textContent = m.remitente;
    const tiempo = document.createElement('time');
    tiempo.className = 'antig';
    tiempo.dataset.ms = String(m.aproxMs);
    tiempo.dateTime = new Date(m.aproxMs).toISOString();
    tiempo.title = 'Aproximado: ' + fecha(m.aproxMs);
    tiempo.textContent = C.formatearRelativo(Date.now() - m.aproxMs);
    if (etiquetas) cab.append(crearEtiqueta('Ceneka'));
    cab.append(importe, remitente, tiempo);

    const cuerpo = document.createElement('div');
    cuerpo.className = 'texto';
    if (m.privado) {
      const aviso = document.createElement('em');
      aviso.textContent = 'Mensaje privado: no se muestra.';
      cuerpo.append(aviso);
    } else {
      pintarTexto(cuerpo, m.contenido);
    }

    const pie = document.createElement('div');
    pie.className = 'msg-pie';
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'btn-leido';
    boton.dataset.accion = 'leido';
    textoBotonLeido(boton, m.leido);
    pie.append(boton);

    art.append(cab, cuerpo, pie);
    return art;
  }

  async function copiarTexto(texto, boton) {
    let ok = false;
    try {
      await navigator.clipboard.writeText(texto);
      ok = true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = texto;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
    }
    boton.textContent = ok ? 'Copiado' : 'No se pudo';
    setTimeout(() => { boton.textContent = 'Copiar'; }, 1200);
  }

  raiz.CenekaNodos = { plural, fecha, pintarTexto, textoBotonLeido, crearNodo, copiarTexto };
})(typeof self !== 'undefined' ? self : this);

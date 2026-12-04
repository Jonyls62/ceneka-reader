(function () {
  'use strict';

  const C = CenekaCore;
  const { plural, fecha, textoBotonLeido, crearNodo, copiarTexto } = CenekaNodos;
  const { VENTANA_INICIAL_H, ErrorProveedor } = CenekaProveedor;

  const RETENCION_DIAS = 7;      // los mensajes más viejos se descartan
  const LOTE_RENDER = 100;       // mensajes que se dibujan por vez al desplazarse
  const FALLOS_AUTO_MAX = 3;     // errores seguidos antes de pausar la actualización automática
  const AUTO_MS = Number(window.CENEKA_AUTO_MS) > 0 ? Number(window.CENEKA_AUTO_MS) : 3 * 60 * 1000;
  const ESPERA_MIN_MS = Math.min(1000, AUTO_MS);

  const $ = (id) => document.getElementById(id);
  const almacen = CenekaAlmacen.crearAlmacen(() => localStorage);
  const proveedor = CenekaProveedor.crearProveedor({ obtenerClave: () => $('clave').value });

  let estado = null;        // datos del perfil actual
  let ocupado = false;
  let visibles = [];        // resultado del filtro actual
  let renderizados = 0;
  let temporizadorGuardado = null;
  let observador = null;
  let temporizadorAuto = null;
  let ultimoIntento = 0;    // cuándo terminó el último intento de actualizar
  let fallosAuto = 0;

  // ---------- Almacenamiento ----------
  function guardarEstado() {
    clearTimeout(temporizadorGuardado);
    temporizadorGuardado = null;
    if (!estado) return true;
    const ok = almacen.guardarEstado(estado);
    $('aviso-almacenamiento').hidden = ok;
    return ok;
  }
  function guardarPronto() {
    clearTimeout(temporizadorGuardado);
    temporizadorGuardado = setTimeout(guardarEstado, 250);
  }
  function cargarEstado(perfil) {
    const r = almacen.cargarEstado(perfil);
    if (r.danado) $('aviso-datos').hidden = false;
    return r.estado;
  }
  function extraerPerfilActual() {
    return C.extraerPerfil($('perfil').value);
  }
  function guardarConfig() {
    almacen.guardarConfig({
      perfil: estado ? estado.perfil : extraerPerfilActual(),
      clave: $('clave').value,
      auto: $('chk-auto').checked,
      tema: $('tema').value,
      orden: $('f-orden').value,
      moneda: $('f-moneda').value,
    });
  }
  function aplicarTema() {
    document.documentElement.dataset.tema = $('tema').value;
  }

  // ---------- Mensajes de estado ----------
  function mostrarEstado(texto, tipo) {
    const el = $('estado');
    el.textContent = texto || '';
    el.className = tipo || '';
  }

  // ---------- Actualización ----------
  async function actualizar(perfil, { auto = false } = {}) {
    if (ocupado) return false;
    ocupado = true;
    $('btn-actualizar').disabled = true;
    $('btn-flotante').disabled = true;
    mostrarEstado(auto ? 'Actualización automática…' : 'Conectando…');
    let ok = false;
    try {
      const esPrimera = estado.mensajes.length === 0;
      const res = await proveedor.sincronizar({
        perfil,
        conocidos: C.idsConocidos(estado),
        esPrimera,
        alProgreso: (pagina) => mostrarEstado('Descargando página ' + pagina + '…'),
      });
      const nuevos = res.nuevos;
      const aviso = res.aviso;

      const ahora = Date.now();
      let purgados = 0;
      conservandoPosicion(() => {
        estado = C.agregarNuevos(estado, nuevos, ahora);
        const p = C.purgarAntiguos(estado, ahora, RETENCION_DIAS);
        estado = p.estado;
        purgados = p.borrados;
        guardarEstado();
        guardarConfig();
      }, nuevos.length);

      let resumen;
      if (esPrimera) {
        resumen = nuevos.length
          ? 'Primera carga: ' + plural(nuevos.length, 'mensaje', 'mensajes') + ' de las últimas ' + VENTANA_INICIAL_H + ' h'
          : 'El perfil no tiene mensajes en las últimas ' + VENTANA_INICIAL_H + ' h';
      } else {
        resumen = nuevos.length
          ? plural(nuevos.length, 'mensaje nuevo', 'mensajes nuevos')
          : 'Sin mensajes nuevos';
      }
      resumen += ' (' + plural(res.peticiones, 'petición', 'peticiones') + ').' + aviso;
      if (purgados) resumen += ' Se descartaron ' + plural(purgados, 'mensaje', 'mensajes') + ' con más de ' + RETENCION_DIAS + ' días.';
      mostrarEstado(resumen, aviso ? 'aviso' : 'ok');
      fallosAuto = 0;
      ok = true;
    } catch (e) {
      const conocido = e instanceof ErrorProveedor;
      if (conocido && e.pedirClave) $('ajustes').open = true;
      let texto = (conocido ? e.message : 'Error inesperado: ' + e.message) + ' No se modificó nada.';
      if (auto) {
        fallosAuto++;
        if ((conocido && e.fatal) || fallosAuto >= FALLOS_AUTO_MAX) {
          $('chk-auto').checked = false;
          guardarConfig();
          texto += ' Se pausó la actualización automática.';
        }
      }
      mostrarEstado(texto, 'error');
    } finally {
      ocupado = false;
      $('btn-actualizar').disabled = false;
      $('btn-flotante').disabled = false;
      ultimoIntento = Date.now();
      programarAuto();
    }
    return ok;
  }

  // ---------- Actualización automática ----------
  function autoActivo() {
    return $('chk-auto').checked && !!estado && !!estado.ultimaActualizacion;
  }
  function programarAuto() {
    clearTimeout(temporizadorAuto);
    temporizadorAuto = null;
    actualizarContadores();
    if (!autoActivo()) return;
    const falta = Math.max(ESPERA_MIN_MS, ultimoIntento + AUTO_MS - Date.now());
    temporizadorAuto = setTimeout(tickAuto, falta);
  }
  async function tickAuto() {
    temporizadorAuto = null;
    if (!autoActivo()) return;
    if (document.hidden) return; // se retoma al volver a la pestaña
    await actualizar(estado.perfil, { auto: true });
  }

  // ---------- Dibujo ----------
  function leerFiltros() {
    return {
      estado: $('f-estado').value,
      texto: $('buscar').value,
      soloEnlaces: $('f-enlaces').checked,
    };
  }

  function dibujarLote() {
    const fin = Math.min(visibles.length, renderizados + LOTE_RENDER);
    const fragmento = document.createDocumentFragment();
    for (let i = renderizados; i < fin; i++) fragmento.appendChild(crearNodo(visibles[i], $('f-moneda').value));
    $('lista').appendChild(fragmento);
    renderizados = fin;
  }

  function actualizarContadores() {
    const total = estado ? estado.mensajes.length : 0;
    const sinLeer = estado ? estado.mensajes.filter((m) => !m.leido).length : 0;
    $('flotante-cuenta').textContent = sinLeer ? '· ' + sinLeer + ' sin leer' : '';
    $('contadores').textContent = total
      ? plural(total, 'mensaje', 'mensajes') + ' · ' + sinLeer + ' sin leer · mostrando ' + visibles.length
      : '';
    $('ultima').textContent =
      estado && estado.ultimaActualizacion
        ? 'Última actualización: ' + C.formatearRelativo(Date.now() - estado.ultimaActualizacion) +
          ' (' + fecha(estado.ultimaActualizacion) + ') · Automática: ' +
          (autoActivo() ? 'cada ' + Math.round(AUTO_MS / 60000) + ' min' : 'pausada')
        : '';
  }

  // `minimo`: cantidad de mensajes que deben quedar dibujados (para no perder
  // el lugar de lectura cuando el usuario ya había bajado mucho).
  function render(minimo = 0) {
    visibles = estado ? C.ordenar(C.filtrar(estado.mensajes, leerFiltros()), $('f-orden').value) : [];
    renderizados = 0;
    $('lista').replaceChildren();
    $('vacio').hidden = !!(estado && estado.mensajes.length);
    dibujarLote();
    while (renderizados < Math.min(minimo, visibles.length)) dibujarLote();
    actualizarContadores();
    // Sin IntersectionObserver se dibuja todo de una vez.
    if (!('IntersectionObserver' in window)) {
      while (renderizados < visibles.length) dibujarLote();
    }
  }

  // Aplica un cambio que agrega mensajes arriba y mantiene en pantalla lo que
  // el usuario estaba leyendo. Si está al principio de la página, no se mueve
  // nada: los mensajes nuevos se ven enseguida.
  function conservandoPosicion(cambiar, agregados) {
    const lista = $('lista');
    let idAncla = null;
    let topAntes = 0;
    if ((window.scrollY || 0) > 80) {
      // Con la barra de herramientas ya fuera de pantalla, la línea de lectura es el borde superior.
      const linea = Math.max(0, $('barra-herramientas').getBoundingClientRect().bottom);
      for (const art of lista.children) {
        const r = art.getBoundingClientRect();
        if (r.bottom > linea) {
          idAncla = art.dataset.id;
          topAntes = r.top;
          break;
        }
      }
    }
    // Con el más nuevo arriba, los mensajes nuevos se dibujan primero y empujan al resto.
    const minimo = renderizados + ($('f-orden').value === 'nuevos' ? agregados : 0);
    cambiar();
    render(minimo);
    if (idAncla) {
      const ancla = lista.querySelector('[data-id="' + idAncla + '"]');
      if (ancla) {
        const delta = ancla.getBoundingClientRect().top - topAntes;
        if (delta) window.scrollBy(0, delta);
      }
    }
  }

  function activarDesplazamientoInfinito() {
    if (!('IntersectionObserver' in window)) return;
    observador = new IntersectionObserver((entradas) => {
      if (entradas.some((e) => e.isIntersecting) && renderizados < visibles.length) dibujarLote();
    }, { rootMargin: '600px' });
    observador.observe($('centinela'));
  }

  // ---------- Acciones sobre mensajes ----------
  function alternarLeido(id, articulo, boton) {
    const m = estado.mensajes.find((x) => String(x.id) === String(id));
    if (!m) return;
    m.leido = !m.leido;
    articulo.classList.toggle('leido', m.leido);
    articulo.classList.toggle('no-leido', !m.leido);
    textoBotonLeido(boton, m.leido);
    actualizarContadores();
    guardarPronto();
  }

  function marcarVisiblesLeidos() {
    if (!visibles.length) return;
    for (const m of visibles) m.leido = true;
    guardarEstado();
    render(renderizados);
  }

  // ---------- Exportar, importar, borrar ----------
  function exportar() {
    if (!estado) return;
    const blob = new Blob([JSON.stringify(estado)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ceneka-reader-' + estado.perfil + '-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function importar(archivo) {
    if (!archivo) return;
    if (archivo.size > 20 * 1024 * 1024) {
      mostrarEstado('El archivo es demasiado grande.', 'error');
      return;
    }
    let datos;
    try {
      datos = JSON.parse(await archivo.text());
    } catch {
      mostrarEstado('El archivo no es un JSON válido.', 'error');
      return;
    }
    const r = C.validarImportacion(datos);
    if (!r.ok) {
      mostrarEstado(r.error, 'error');
      return;
    }
    if (!confirm('Esto reemplaza los datos guardados del perfil "' + r.estado.perfil + '" en este navegador. ¿Continuar?')) return;
    estado = C.purgarAntiguos(r.estado, Date.now(), RETENCION_DIAS).estado;
    $('perfil').value = estado.perfil;
    ultimoIntento = estado.ultimaActualizacion || 0;
    guardarEstado();
    guardarConfig();
    render();
    programarAuto();
    mostrarEstado('Datos importados: ' + plural(estado.mensajes.length, 'mensaje', 'mensajes') + '.', 'ok');
  }

  function borrar() {
    if (!estado) return;
    if (!confirm('¿Borrar todos los mensajes y estados de lectura de "' + estado.perfil + '" en este navegador?')) return;
    almacen.borrarEstado(estado.perfil);
    estado = C.crearEstadoVacio(estado.perfil);
    render();
    programarAuto();
    mostrarEstado('Datos borrados.', 'ok');
  }

  // ---------- Inicio ----------
  function refrescarTiempos() {
    for (const t of document.querySelectorAll('time[data-ms]')) {
      t.textContent = C.formatearRelativo(Date.now() - Number(t.dataset.ms));
    }
    actualizarContadores();
  }

  function iniciar() {
    const cfg = almacen.leerConfig();
    if (cfg && typeof cfg === 'object') {
      if (typeof cfg.clave === 'string') $('clave').value = cfg.clave;
      if (typeof cfg.auto === 'boolean') $('chk-auto').checked = cfg.auto;
      if (cfg.tema === 'claro' || cfg.tema === 'auto' || cfg.tema === 'oscuro') $('tema').value = cfg.tema;
      if (cfg.orden === 'viejos' || cfg.orden === 'nuevos') $('f-orden').value = cfg.orden;
      if (cfg.moneda === 'ars' || cfg.moneda === 'usd') $('f-moneda').value = cfg.moneda;
      if (typeof cfg.perfil === 'string' && C.PERFIL_RE.test(cfg.perfil)) {
        $('perfil').value = cfg.perfil;
        estado = cargarEstado(cfg.perfil);
        const p = C.purgarAntiguos(estado, Date.now(), RETENCION_DIAS);
        if (p.borrados) {
          estado = p.estado;
          guardarEstado();
        }
        ultimoIntento = estado.ultimaActualizacion || 0;
      }
    }
    aplicarTema();
    activarDesplazamientoInfinito();
    render();
    programarAuto();

    function pedirActualizacion() {
      const perfil = extraerPerfilActual();
      if (!perfil) {
        mostrarEstado('Ingresá la URL de un perfil de Ceneka (por ejemplo https://ceneka.net/NombreDelPerfil).', 'error');
        return;
      }
      if (!estado || estado.perfil.toLowerCase() !== perfil.toLowerCase()) {
        guardarEstado();
        estado = cargarEstado(perfil);
        render();
      }
      actualizar(perfil);
    }
    $('form-perfil').addEventListener('submit', (e) => {
      e.preventDefault();
      pedirActualizacion();
    });
    $('btn-flotante').addEventListener('click', pedirActualizacion);

    // El botón flotante solo aparece cuando el de arriba ya salió de pantalla.
    let pendienteScroll = false;
    function revisarBotonFlotante() {
      pendienteScroll = false;
      $('btn-flotante').hidden = !($('btn-actualizar').getBoundingClientRect().bottom < 0);
    }
    window.addEventListener('scroll', () => {
      if (pendienteScroll) return;
      pendienteScroll = true;
      requestAnimationFrame(revisarBotonFlotante);
    }, { passive: true });
    window.addEventListener('resize', revisarBotonFlotante);
    revisarBotonFlotante();

    let espera = null;
    $('buscar').addEventListener('input', () => {
      clearTimeout(espera);
      espera = setTimeout(() => render(), 150);
    });
    for (const id of ['f-estado', 'f-enlaces']) {
      $(id).addEventListener('input', () => render());
    }
    // Orden y moneda son preferencias: se recuerdan. Se mantiene hasta donde se había bajado.
    for (const id of ['f-orden', 'f-moneda']) {
      $(id).addEventListener('input', () => {
        guardarConfig();
        render();
      });
    }
    $('btn-marcar-visibles').addEventListener('click', marcarVisiblesLeidos);

    $('lista').addEventListener('click', (e) => {
      const boton = e.target.closest('button');
      if (!boton) return;
      if (boton.dataset.accion === 'leido') {
        const articulo = boton.closest('article');
        alternarLeido(articulo.dataset.id, articulo, boton);
      } else if (boton.dataset.copiar) {
        copiarTexto(boton.dataset.copiar, boton);
      }
    });

    $('clave').addEventListener('change', guardarConfig);
    $('chk-auto').addEventListener('change', () => {
      fallosAuto = 0;
      guardarConfig();
      programarAuto();
    });
    $('tema').addEventListener('change', () => {
      aplicarTema();
      guardarConfig();
    });
    $('btn-exportar').addEventListener('click', exportar);
    $('archivo-importar').addEventListener('change', (e) => {
      importar(e.target.files[0]);
      e.target.value = '';
    });
    $('btn-borrar').addEventListener('click', borrar);

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !ocupado) programarAuto();
    });
    window.addEventListener('pagehide', guardarEstado);
    setInterval(refrescarTiempos, 30000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();

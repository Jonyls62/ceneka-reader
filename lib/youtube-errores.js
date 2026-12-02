'use strict';
// Error común de las fuentes de YouTube (API oficial e InnerTube). El `codigo` es lo que
// permite decidir qué hacer: reintentar, cambiar de método, avisar o dejar de consultar.
//
//   clave     la clave de la API es inválida, está mal restringida o la API no está habilitada
//   cuota     se agotó la cuota diaria de la API
//   limite    demasiados pedidos seguidos (se supera solo esperando)
//   fin       el directo terminó (no tiene sentido seguir consultando)
//   sin_chat  el video no existe, no es un directo o tiene el chat desactivado
//   red       no se pudo contactar a YouTube o se agotó el tiempo
//   servidor  YouTube respondió un error 5xx
//   formato   la respuesta no tiene la forma esperada (YouTube cambió algo o no es JSON)
//   token     el cursor de lectura ya no vale: hay que empezar de nuevo sin él
//   otro      cualquier otro error
const CODIGOS = ['clave', 'cuota', 'limite', 'fin', 'sin_chat', 'red', 'servidor', 'formato', 'token', 'otro'];

class ErrorYouTube extends Error {
  constructor(codigo, mensaje, { http = null, razon = '' } = {}) {
    super(mensaje);
    this.name = 'ErrorYouTube';
    this.codigo = CODIGOS.includes(codigo) ? codigo : 'otro';
    this.http = http;     // código HTTP, si lo hubo
    this.razon = razon;   // motivo que informó YouTube, si lo hubo (solo texto corto)
  }
}

module.exports = { ErrorYouTube, CODIGOS };

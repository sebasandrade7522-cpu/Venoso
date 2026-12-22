import { WebSocketServer } from 'ws';

/**
 * Repite las fotos que toma el celular de la casa a quien esté mirando.
 * La cámara solo trabaja mientras haya alguien conectado.
 */
export function crearCamara({ latido = 20000 } = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });
  const viendo = new Set();
  let camara = null;

  const aviso = (ws, datos) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(datos));
  const avisarCamara = () => camara && aviso(camara, { espectadores: viendo.size });
  const avisarViendo = () => { for (const v of viendo) aviso(v, { camara: Boolean(camara) }); };

  // Cada quien recibe una foto nueva solo cuando ya mostró la anterior: con mala señal
  // se ven menos fotos, pero siempre la más reciente.
  const entregar = (v) => {
    if (!v.libre || !v.pendiente) return;
    v.send(v.pendiente);
    v.pendiente = null;
    v.libre = false;
  };

  const vigilar = (ws) => {
    ws.vivo = true;
    ws.on('pong', () => { ws.vivo = true; });
    ws.on('error', () => ws.terminate());
  };

  const temporizador = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.vivo) { ws.terminate(); continue; }
      ws.vivo = false;
      ws.ping();
    }
  }, latido);
  temporizador.unref();

  return {
    conectar(papel, req, socket, cabeza) {
      wss.handleUpgrade(req, socket, cabeza, (ws) => {
        vigilar(ws);
        if (papel === 'camara') {
          camara?.close(4000, 'reemplazada');
          camara = ws;
          ws.on('message', (foto, binario) => {
            if (!binario || ws !== camara) return;
            for (const v of viendo) { v.pendiente = foto; entregar(v); }
          });
          ws.on('close', () => {
            if (camara !== ws) return;
            camara = null;
            avisarViendo();
          });
          avisarCamara();
          avisarViendo();
        } else {
          ws.libre = true;
          viendo.add(ws);
          ws.on('message', () => { ws.libre = true; entregar(ws); });
          ws.on('close', () => { viendo.delete(ws); avisarCamara(); });
          aviso(ws, { camara: Boolean(camara) });
          avisarCamara();
        }
      });
    },
    cerrar() {
      clearInterval(temporizador);
      for (const ws of wss.clients) ws.terminate();
    },
  };
}

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { crearCamara } from './camara.js';
import { ErrorTV } from './tv.js';
import { esIPPrivada, esMAC } from './red.js';

const PUBLICO = fileURLToPath(new URL('../public/', import.meta.url));
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json',
};
const TECLAS = new Set([
  'UP', 'DOWN', 'LEFT', 'RIGHT', 'ENTER', 'RETURN', 'HOME', 'EXIT', 'MENU', 'SOURCE', 'GUIDE', 'INFO', 'CH_LIST',
  'VOLUP', 'VOLDOWN', 'MUTE', 'CHUP', 'CHDOWN', 'PLAY', 'PAUSE', 'STOP', 'FF', 'REWIND',
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9',
].map((t) => `KEY_${t}`));

const malo = (m) => new ErrorTV(m, 400);

function validarAcceso(a) {
  const nombre = String(a?.nombre ?? '').trim();
  const valor = String(a?.valor ?? '').trim();
  if (!nombre || nombre.length > 40) throw malo('Escribe un nombre de máximo 40 letras.');
  if (a.tipo === 'app') {
    if (!/^[\w.-]{1,80}$/.test(valor)) throw malo('Ese ID de aplicación no es válido.');
  } else if (a.tipo === 'canal') {
    if (!/^\d{1,4}(-\d{1,3})?$/.test(valor)) throw malo('Escribe el canal así: 10 o 10-1.');
  } else if (a.tipo === 'teclas') {
    const lista = valor.toUpperCase().split(/[\s,]+/).map((t) => (t.startsWith('KEY_') ? t : `KEY_${t}`));
    const mala = lista.find((t) => !TECLAS.has(t));
    if (mala || lista.length > 40) throw malo(mala ? `No conozco la tecla ${mala.slice(4)}.` : 'Son demasiadas teclas.');
    return { nombre, tipo: 'teclas', valor: lista.join(' ') };
  } else throw malo('Tipo de acceso desconocido.');
  return { nombre, tipo: a.tipo, valor };
}

export function crearApp({ config, tv, camara = crearCamara() }) {
  const { datos } = config;

  // ---------- Sesión con PIN ----------
  const galleta = () => crypto.createHmac('sha256', datos.secreto).update(datos.pin).digest('hex');
  const iguales = (a, b) => {
    const h = (x) => crypto.createHash('sha256').update(String(x)).digest();
    return crypto.timingSafeEqual(h(a), h(b));
  };
  const autorizado = (req) => {
    const m = /(?:^|;\s*)sesion=([0-9a-f]+)/.exec(req.headers.cookie ?? '');
    return Boolean(m) && iguales(m[1], galleta());
  };
  // Evita que otra página abierta en el navegador le dé órdenes al televisor.
  const mismoOrigen = (req) => {
    const { origin, host } = req.headers;
    if (!origin) return true;
    try { return new URL(origin).host === host; } catch { return false; }
  };
  const intentos = { fallos: 0, hasta: 0 };

  function entrar(pin, res) {
    if (Date.now() < intentos.hasta) throw new ErrorTV('Demasiados intentos. Espera un minuto.', 429);
    if (!iguales(pin ?? '', datos.pin)) {
      if (++intentos.fallos >= 5) { intentos.fallos = 0; intentos.hasta = Date.now() + 60000; }
      throw new ErrorTV('Ese PIN no es correcto.', 401);
    }
    intentos.fallos = 0;
    res.setHeader('Set-Cookie', `sesion=${galleta()}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`);
  }

  // ---------- Órdenes ----------
  const resumen = () => ({
    tv: datos.tv && { ip: datos.tv.ip, mac: datos.tv.mac, nombre: datos.tv.nombre, modelo: datos.tv.modelo },
    accesos: datos.accesos,
  });

  const rutas = {
    'GET /api/config': () => resumen(),
    'GET /api/estado': () => tv.estado(),
    'POST /api/encender': () => tv.encender(),
    'POST /api/apagar': () => tv.apagar(),
    'POST /api/tecla': ({ tecla }) => {
      if (!TECLAS.has(tecla)) throw malo('Tecla desconocida.');
      return tv.teclas([tecla]);
    },
    'POST /api/canal': ({ numero }) => tv.canal(validarAcceso({ nombre: 'x', tipo: 'canal', valor: numero }).valor),
    'POST /api/texto': ({ texto }) => {
      if (typeof texto !== 'string' || !texto || texto.length > 200) throw malo('Escribe un texto de máximo 200 letras.');
      return tv.texto(texto);
    },
    'POST /api/abrir': ({ id }) => {
      const acceso = datos.accesos.find((a) => a.id === id);
      if (!acceso) throw new ErrorTV('Ese acceso ya no existe.', 404);
      return tv.abrirAcceso(acceso);
    },
    'GET /api/apps': () => tv.apps(),
    'POST /api/buscar': () => tv.buscar(),
    'POST /api/emparejar': async ({ ip }) => { await tv.emparejar(String(ip ?? '')); return resumen(); },
    'POST /api/mac': ({ mac }) => {
      if (!datos.tv) throw malo('Primero empareja el televisor.');
      if (!esMAC(mac ?? '')) throw malo('Escribe la MAC así: A1:B2:C3:D4:E5:F6.');
      datos.tv.mac = mac.toLowerCase();
      config.guardar();
      return resumen();
    },
    'POST /api/accesos': (cuerpo) => {
      const nuevo = validarAcceso(cuerpo);
      if (datos.accesos.length >= 30) throw malo('Ya hay demasiados accesos. Borra alguno.');
      if (!datos.accesos.some((a) => a.tipo === nuevo.tipo && a.valor === nuevo.valor)) {
        datos.accesos.push({ id: crypto.randomUUID(), ...nuevo });
        config.guardar();
      }
      return resumen();
    },
    'POST /api/accesos/borrar': ({ id }) => {
      datos.accesos = datos.accesos.filter((a) => a.id !== id);
      config.guardar();
      return resumen();
    },
  };

  async function leerJSON(req) {
    if (!/^application\/json/.test(req.headers['content-type'] ?? '')) throw malo('Se esperaba JSON.');
    let texto = '';
    for await (const parte of req) {
      texto += parte;
      if (texto.length > 10000) throw new ErrorTV('Mensaje demasiado grande.', 413);
    }
    try {
      const j = JSON.parse(texto);
      if (j && typeof j === 'object') return j;
    } catch { /* cae al error */ }
    throw malo('JSON inválido.');
  }

  function archivo(ruta, res) {
    const nombre = { '/': 'index.html', '/camara': 'camara.html' }[ruta] ?? ruta.slice(1);
    // Solo nombres simples: no hay forma de salir de la carpeta pública.
    if (!/^[\w-]+\.\w+$/.test(nombre) || !fs.existsSync(path.join(PUBLICO, nombre))) {
      res.writeHead(404).end('No existe');
      return;
    }
    res.writeHead(200, {
      'Content-Type': TIPOS[path.extname(nombre)] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' blob:; media-src 'self' blob:; connect-src 'self' ws: wss:; frame-ancestors 'none'",
    });
    fs.createReadStream(path.join(PUBLICO, nombre)).pipe(res);
  }

  const servidor = http.createServer(async (req, res) => {
    const responder = (codigo, cuerpo) => {
      res.writeHead(codigo, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(cuerpo ?? { ok: true }));
    };
    try {
      const { pathname } = new URL(req.url, 'http://x');
      if (!pathname.startsWith('/api/')) {
        if (req.method !== 'GET') throw new ErrorTV('No permitido.', 405);
        return archivo(pathname, res);
      }
      if (!mismoOrigen(req)) throw new ErrorTV('Origen no permitido.', 403);
      const cuerpo = req.method === 'POST' ? await leerJSON(req) : {};
      if (req.method === 'POST' && pathname === '/api/entrar') {
        entrar(cuerpo.pin, res);
        return responder(200);
      }
      if (!autorizado(req)) throw new ErrorTV('Escribe el PIN.', 401);
      const ruta = Object.hasOwn(rutas, `${req.method} ${pathname}`) && rutas[`${req.method} ${pathname}`];
      if (!ruta) throw new ErrorTV('No existe.', 404);
      return responder(200, await ruta(cuerpo));
    } catch (e) {
      if (!(e instanceof ErrorTV)) console.error(e);
      responder(e instanceof ErrorTV ? e.codigo : 500, { error: e instanceof ErrorTV ? e.message : 'Algo falló en el puente.' });
    }
  });

  servidor.on('upgrade', (req, socket, cabeza) => {
    const papel = { '/ws/camara': 'camara', '/ws/ver': 'ver' }[req.url];
    if (!papel || !autorizado(req) || !mismoOrigen(req)) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      return;
    }
    camara.conectar(papel, req, socket, cabeza);
  });
  servidor.on('close', () => camara.cerrar());
  return servidor;
}

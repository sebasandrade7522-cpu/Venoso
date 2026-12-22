import { $, callar, mensaje, pedir, pedirPIN, urlWS } from './comun.js';

let config = { tv: null, accesos: [] };
let energia = null;
let ocupado = false;

// ---------- Ayudas ----------

const crear = (etiqueta, texto, alTocar) => {
  const e = document.createElement(etiqueta);
  e.textContent = texto;
  if (alTocar) e.onclick = alTocar;
  return e;
};

/** Órdenes largas: bloquea el botón, cuenta qué está pasando y muestra el error si lo hay. */
async function hacer(boton, espera, accion) {
  if (boton.disabled) return;
  boton.disabled = true;
  if (espera) mensaje(espera, 0);
  try {
    await accion();
    if (espera) callar();
    return true;
  } catch (e) {
    if (e.codigo === 401) location.reload();
    mensaje(e.message, 8000);
  } finally {
    boton.disabled = false;
  }
}

// ---------- Estado del televisor ----------

function pintarEstado(texto) {
  $('estado').textContent = texto;
  const encendido = energia === 'encendido';
  $('energia').textContent = encendido ? 'Apagar' : 'Encender';
  $('energia').classList.toggle('encendido', encendido);
}

async function consultar() {
  if (document.hidden || ocupado || !config.tv) return;
  try {
    const e = await pedir('estado');
    if (ocupado) return;
    energia = e.energia;
    pintarEstado(energia !== 'encendido' ? 'Apagado' : e.enPantalla ? `Encendido, en ${e.enPantalla}` : 'Encendido');
  } catch (e) {
    if (e.codigo === 401) return location.reload();
    pintarEstado('Sin conexión con la casa');
  }
}

async function conEspera(boton, texto, accion) {
  ocupado = true;
  await hacer(boton, texto, accion);
  ocupado = false;
  await consultar();
}

$('energia').onclick = () => {
  if (energia === 'encendido') {
    if (!confirm('¿Apagar el televisor?')) return;
    conEspera($('energia'), 'Apagando…', () => pedir('apagar', {}));
  } else {
    conEspera($('energia'), 'Encendiendo. Puede tardar medio minuto…', () => pedir('encender', {}));
  }
};

// ---------- Teclas ----------

for (const b of document.querySelectorAll('[data-tecla]')) {
  b.onclick = async () => {
    seguirViendo();
    navigator.vibrate?.(15);
    try {
      await pedir('tecla', { tecla: b.dataset.tecla });
    } catch (e) {
      mensaje(e.message);
    }
  };
}

$('formCanal').onsubmit = (e) => {
  e.preventDefault();
  seguirViendo();
  hacer(e.submitter, null, () => pedir('canal', { numero: $('canal').value.trim() }));
};
$('formTexto').onsubmit = (e) => {
  e.preventDefault();
  seguirViendo();
  hacer(e.submitter, null, () => pedir('texto', { texto: $('texto').value.trim() }));
};

// ---------- Accesos y ajustes ----------

function pintarConfig(nueva) {
  config = nueva;
  $('accesos').replaceChildren(...config.accesos.map((a) => {
    const b = crear('button', a.nombre, () => {
      seguirViendo();
      conEspera(b, `Poniendo ${a.nombre}…`, () => pedir('abrir', { id: a.id }));
    });
    return b;
  }));
  $('misAccesos').replaceChildren(...config.accesos.map((a) => {
    const fila = crear('div', '');
    const quitar = crear('button', 'Quitar', () => hacer(quitar, null, async () => pintarConfig(await pedir('accesos/borrar', { id: a.id }))));
    quitar.setAttribute('aria-label', `Quitar ${a.nombre}`);
    fila.append(crear('span', a.nombre), quitar);
    return fila;
  }));
  $('tvActual').textContent = config.tv
    ? `${config.tv.nombre} ${config.tv.modelo} (${config.tv.ip})`
    : 'Aún no hay televisor. Enciéndelo con su control y toca Buscar.';
  $('mac').value = config.tv?.mac ?? '';
  if (!config.tv) pintarEstado('Falta emparejar el televisor en Ajustes');
}

const agregar = async (acceso) => pintarConfig(await pedir('accesos', acceso));

async function emparejar(boton, ip) {
  const listo = await hacer(boton, 'Mira el televisor y elige «Permitir» con su control…', async () => {
    pintarConfig(await pedir('emparejar', { ip }));
  });
  if (!listo) return;
  $('hallados').replaceChildren();
  mensaje('Televisor emparejado.');
  consultar();
  // Si el TV entrega su lista de apps, se agregan solas las de los canales colombianos.
  try {
    for (const a of await pedir('apps')) {
      if (/\brcn\b|caracol|ditu/i.test(a.nombre)) await agregar({ nombre: a.nombre, tipo: 'app', valor: a.id });
    }
  } catch { /* se pueden agregar a mano */ }
}

$('buscarTV').onclick = (e) => hacer(e.currentTarget, 'Buscando en el WiFi de la casa…', async () => {
  const lista = await pedir('buscar', {});
  if (!lista.length) throw new Error('No apareció ningún Samsung. Debe estar encendido y en el mismo WiFi que el celular viejo.');
  $('hallados').replaceChildren(...lista.map((t) => {
    const b = crear('button', `${t.nombre} ${t.modelo} (${t.ip})`, () => emparejar(b, t.ip));
    return b;
  }));
});

$('verApps').onclick = (e) => hacer(e.currentTarget, 'Pidiendo la lista al televisor…', async () => {
  const apps = await pedir('apps');
  $('apps').replaceChildren(...apps.map((a) => {
    const b = crear('button', a.nombre, () => hacer(b, null, async () => {
      await agregar({ nombre: a.nombre.slice(0, 40), tipo: 'app', valor: a.id });
      mensaje(`${a.nombre} quedó en los accesos.`);
    }));
    return b;
  }));
});

$('formIP').onsubmit = (e) => { e.preventDefault(); emparejar(e.submitter, $('ip').value.trim()); };
$('formMAC').onsubmit = (e) => {
  e.preventDefault();
  hacer(e.submitter, null, async () => {
    pintarConfig(await pedir('mac', { mac: $('mac').value.trim() }));
    mensaje('MAC guardada.');
  });
};
$('formAcceso').onsubmit = (e) => {
  e.preventDefault();
  const f = e.currentTarget;
  hacer(e.submitter, null, async () => { await agregar(Object.fromEntries(new FormData(f))); f.reset(); });
};
$('abrirAjustes').onclick = () => $('ajustes').showModal();
$('cerrarAjustes').onclick = () => $('ajustes').close();

// ---------- Vista de la pantalla ----------

const PAUSA_VISTA = 3 * 60 * 1000; // sin tocar nada, se detiene para no gastar datos
let visor = null;
let temporizadorVista;
let reintento;
let urlFoto;

function avisoFoto(texto) {
  $('avisoFoto').hidden = !texto;
  if (texto) $('avisoFoto').textContent = texto;
}

function cerrarVista(texto) {
  clearTimeout(reintento);
  clearTimeout(temporizadorVista);
  const ws = visor;
  visor = null;
  ws?.close();
  if (texto) avisoFoto(texto);
}

function abrirVista() {
  if (visor || document.hidden) return;
  clearTimeout(reintento);
  const ws = new WebSocket(urlWS('/ws/ver'));
  visor = ws;
  ws.binaryType = 'blob';
  avisoFoto('Conectando con la cámara…');
  ws.onmessage = async ({ data }) => {
    if (typeof data === 'string') {
      avisoFoto(JSON.parse(data).camara ? 'Abriendo la cámara…' : 'La cámara de la casa no está conectada');
      return;
    }
    const anterior = urlFoto;
    urlFoto = URL.createObjectURL(data);
    $('foto').src = urlFoto;
    try { await $('foto').decode(); } catch { /* foto dañada: se espera la siguiente */ }
    if (anterior) URL.revokeObjectURL(anterior);
    if (ws !== visor) return;
    $('foto').hidden = false;
    avisoFoto('');
    if (ws.readyState === WebSocket.OPEN) ws.send('ok');
  };
  ws.onclose = () => {
    if (ws !== visor) return;
    visor = null;
    avisoFoto('Se perdió la imagen. Reconectando…');
    reintento = setTimeout(abrirVista, 3000);
  };
  programarPausa();
}

function programarPausa() {
  clearTimeout(temporizadorVista);
  temporizadorVista = setTimeout(() => cerrarVista('Imagen en pausa para ahorrar datos. Toca para seguir viendo.'), PAUSA_VISTA);
}
function seguirViendo() {
  if (visor) programarPausa(); else abrirVista();
}

$('avisoFoto').onclick = seguirViendo;
document.addEventListener('visibilitychange', () => {
  if ($('control').hidden) return;
  if (document.hidden) cerrarVista();
  else { abrirVista(); consultar(); }
});

// ---------- Inicio ----------

async function iniciar() {
  try {
    pintarConfig(await pedir('config'));
  } catch (e) {
    if (e.codigo === 401) { await pedirPIN(); return iniciar(); }
    mensaje(e.message, 0);
    setTimeout(iniciar, 4000);
    return;
  }
  callar();
  $('control').hidden = false;
  if (!config.tv) $('ajustes').showModal();
  abrirVista();
  consultar();
  setInterval(consultar, 6000);
}
iniciar();

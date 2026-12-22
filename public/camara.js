import { $, pedir, pedirPIN, urlWS } from './comun.js';

const ANCHO = 960;
const CADA = 500; // dos fotos por segundo: suficiente para usar los menús, liviano para 4G

let ws = null;
let espectadores = 0;
let probando = false;
let flujo = null;
let abriendo = false;
const lienzo = document.createElement('canvas');

function estado(texto, viendo = false) {
  $('estadoCamara').textContent = texto;
  $('estadoCamara').classList.toggle('viendo', viendo);
}

/** Enciende o apaga la cámara según haya alguien mirando. */
async function ajustar() {
  const necesaria = espectadores > 0 || probando;
  if (necesaria && !flujo && !abriendo) {
    abriendo = true;
    try {
      flujo = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      flujo.getVideoTracks()[0].onended = () => { flujo = null; setTimeout(ajustar, 2000); };
      $('video').srcObject = flujo;
      await $('video').play();
    } catch (e) {
      flujo?.getTracks().forEach((p) => p.stop());
      flujo = null;
      estado(e.name === 'NotAllowedError'
        ? 'Falta dar permiso de cámara a esta página.'
        : 'No se pudo abrir la cámara. ¿La está usando otra app?');
      setTimeout(ajustar, 5000);
      return;
    } finally {
      abriendo = false;
    }
    return ajustar(); // pudo cambiar mientras abría
  }
  if (!necesaria && flujo) {
    flujo.getTracks().forEach((p) => p.stop());
    flujo = null;
    $('video').srcObject = null;
  }
  $('video').hidden = !(probando && flujo);
  if (ws?.readyState !== WebSocket.OPEN) estado('Sin conexión con el puente. Reintentando…');
  else if (espectadores) estado('Tu familia está viendo el televisor', true);
  else estado('Lista. Nadie está mirando.');
}

let enviando = false;
setInterval(() => {
  const v = $('video');
  if (!espectadores || !flujo || enviando || !v.videoWidth || ws?.readyState !== WebSocket.OPEN) return;
  enviando = true;
  lienzo.width = Math.min(ANCHO, v.videoWidth);
  lienzo.height = Math.round((lienzo.width * v.videoHeight) / v.videoWidth);
  lienzo.getContext('2d').drawImage(v, 0, 0, lienzo.width, lienzo.height);
  lienzo.toBlob((foto) => {
    enviando = false;
    if (foto && ws?.readyState === WebSocket.OPEN) ws.send(foto);
  }, 'image/jpeg', 0.6);
}, CADA);

function conectar() {
  ws = new WebSocket(urlWS('/ws/camara'));
  ws.onopen = ajustar;
  ws.onmessage = ({ data }) => { espectadores = JSON.parse(data).espectadores; ajustar(); };
  ws.onclose = (e) => {
    espectadores = 0;
    ajustar();
    if (e.code === 4000) estado('La cámara se abrió en otra pestaña. Cierra esta.');
    else setTimeout(conectar, 3000);
  };
}

$('probar').onclick = () => {
  probando = !probando;
  $('probar').textContent = probando ? 'Ocultar imagen' : 'Ver para acomodar la cámara';
  ajustar();
};

// Sin esto Android apagaría la pantalla y con ella la cámara.
const mantenerDespierto = () => navigator.wakeLock?.request('screen').catch(() => {});
document.addEventListener('visibilitychange', () => { if (!document.hidden) mantenerDespierto(); });

async function iniciar() {
  try {
    await pedir('config');
  } catch (e) {
    if (e.codigo !== 401) { setTimeout(iniciar, 3000); return; }
    await pedirPIN();
  }
  $('camara').hidden = false;
  if (!window.isSecureContext) {
    estado(`Abre esta página en el celular viejo como http://localhost:${location.port}/camara`);
    return;
  }
  mantenerDespierto();
  conectar();
}
iniciar();

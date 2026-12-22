import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { abrirConfig } from '../src/config.js';
import { TV } from '../src/tv.js';
import { crearApp } from '../src/app.js';
import { paqueteMagico } from '../src/red.js';
import { crearTVFalso } from './tv-falso.js';

async function montar(t, opciones) {
  const falso = await crearTVFalso(opciones);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-'));
  const config = abrirConfig(dir);
  const tv = new TV(config, { puertoRest: falso.puertoRest, puertoWs: falso.puertoWs, pausaTecla: 5, pausaArranque: 5 });
  const servidor = crearApp({ config, tv });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const host = `127.0.0.1:${servidor.address().port}`;
  t.after(() => { tv.desconectar(); servidor.close(); servidor.closeAllConnections(); falso.cerrar(); fs.rmSync(dir, { recursive: true }); });

  let cookie = '';
  const pedir = async (ruta, cuerpo, extra = {}) => {
    const r = await fetch(`http://${host}/api/${ruta}`, {
      method: cuerpo ? 'POST' : 'GET',
      headers: { cookie, ...(cuerpo && { 'Content-Type': 'application/json' }), ...extra },
      body: cuerpo && JSON.stringify(cuerpo),
    });
    return { codigo: r.status, datos: await r.json(), galleta: r.headers.get('set-cookie') };
  };
  const entrar = async () => { cookie = (await pedir('entrar', { pin: config.datos.pin })).galleta.split(';')[0]; };
  return { falso, config, dir, host, pedir, entrar, cookie: () => cookie };
}

const listo = async (m) => { await m.entrar(); assert.equal((await m.pedir('emparejar', { ip: '127.0.0.1' })).codigo, 200); };

test('sin PIN no se puede hacer nada, y se bloquea tras cinco intentos', async (t) => {
  const m = await montar(t);
  assert.equal((await m.pedir('config')).codigo, 401);
  assert.equal((await m.pedir('encender', {})).codigo, 401);
  for (let i = 0; i < 5; i++) assert.equal((await m.pedir('entrar', { pin: 'nada' })).codigo, 401);
  assert.equal((await m.pedir('entrar', { pin: m.config.datos.pin })).codigo, 429);
});

test('rechaza órdenes que vienen de otra página', async (t) => {
  const m = await montar(t);
  await m.entrar();
  assert.equal((await m.pedir('apagar', {}, { origin: 'http://malo.example' })).codigo, 403);
});

test('no sirve archivos fuera de la carpeta pública', async (t) => {
  const m = await montar(t);
  for (const r of ['/..%2fpackage.json', '/../datos/config.json', '/%2e%2e/package.json']) {
    assert.equal((await fetch(`http://${m.host}${r}`)).status, 404);
  }
  assert.equal((await fetch(`http://${m.host}/`)).status, 200);
});

test('empareja, guarda el token en disco, no lo muestra y lo reutiliza', async (t) => {
  const m = await montar(t);
  await listo(m);
  assert.equal(JSON.parse(fs.readFileSync(path.join(m.dir, 'config.json'))).tv.token, '12345678');
  assert.ok(!JSON.stringify((await m.pedir('config')).datos).includes('12345678'));
  await m.pedir('apagar', {});
  await m.pedir('encender', {});
  assert.equal(m.falso.tokens.at(-1), '12345678');
});

test('si rechazan el aviso en el TV, conserva la configuración anterior', async (t) => {
  const m = await montar(t, { permitir: false });
  await m.entrar();
  assert.equal((await m.pedir('emparejar', { ip: '127.0.0.1' })).codigo, 403);
  assert.equal((await m.pedir('config')).datos.tv, null);
});

test('no acepta direcciones de internet', async (t) => {
  const m = await montar(t);
  await m.entrar();
  assert.equal((await m.pedir('emparejar', { ip: '8.8.8.8' })).codigo, 400);
});

test('encender y apagar nunca dejan el TV al revés', async (t) => {
  const m = await montar(t);
  await listo(m);
  await m.pedir('encender', {}); // ya estaba encendido
  assert.deepEqual(m.falso.teclas, []);
  await Promise.all([m.pedir('apagar', {}), m.pedir('apagar', {})]); // doble toque
  assert.equal(m.falso.energia, 'standby');
  await m.pedir('apagar', {});
  assert.equal(m.falso.energia, 'standby');
  await Promise.all([m.pedir('encender', {}), m.pedir('encender', {})]);
  assert.equal(m.falso.energia, 'on');
  assert.equal(m.falso.teclas.filter((x) => x === 'KEY_POWER').length, 2);
});

test('un toque en Netflix con el TV apagado lo enciende y abre la app con el ID de su modelo', async (t) => {
  const m = await montar(t, { energia: 'standby' });
  await listo(m);
  assert.equal((await m.pedir('abrir', { id: 'netflix' })).codigo, 200);
  assert.equal(m.falso.energia, 'on');
  assert.equal(m.falso.abierta, '11101200001');
  assert.deepEqual((await m.pedir('estado')).datos, { energia: 'encendido', enPantalla: 'Netflix' });
});

test('lista las apps del TV y abre RCN', async (t) => {
  const m = await montar(t);
  await listo(m);
  const { datos: apps } = await m.pedir('apps');
  assert.deepEqual(apps.map((a) => a.nombre), ['Canal RCN', 'Caracol TV', 'Netflix']);
  const { datos } = await m.pedir('accesos', { nombre: 'RCN', tipo: 'app', valor: apps[0].id });
  await m.pedir('abrir', { id: datos.accesos.at(-1).id });
  assert.equal(m.falso.abierta, '9999.rcn');
});

test('canal con guion, texto con tildes y validación de teclas', async (t) => {
  const m = await montar(t);
  await listo(m);
  await m.pedir('canal', { numero: '10-1' });
  assert.deepEqual(m.falso.teclas, ['KEY_1', 'KEY_0', 'KEY_PLUS100', 'KEY_1', 'KEY_ENTER']);
  await m.pedir('texto', { texto: 'El niño' });
  assert.deepEqual(m.falso.textos, ['El niño']);
  assert.equal((await m.pedir('tecla', { tecla: 'KEY_FACTORY' })).codigo, 400);
});

test('informa cuando el televisor no tiene red', async (t) => {
  const m = await montar(t);
  await listo(m);
  m.falso.conRed = false;
  assert.equal((await m.pedir('estado')).datos.energia, 'sin-respuesta');
});

test('la cámara sabe si alguien mira y la foto llega solo a quien tiene sesión', async (t) => {
  const m = await montar(t);
  await m.entrar();
  const abrir = (ruta, headers) => new Promise((ok, mal) => {
    const ws = new WebSocket(`ws://${m.host}${ruta}`, { headers });
    ws.recibido = [];
    ws.on('message', (d, bin) => ws.recibido.push(bin ? d.toString() : JSON.parse(d)));
    ws.on('open', () => ok(ws)).on('error', mal);
  });
  const pausa = () => new Promise((r) => setTimeout(r, 60));
  await assert.rejects(abrir('/ws/ver', {}));
  const sesion = { cookie: m.cookie() };
  await assert.rejects(abrir('/ws/ver', { ...sesion, origin: 'http://malo.example' }));

  const camara = await abrir('/ws/camara', sesion);
  const visor = await abrir('/ws/ver', sesion);
  await pausa();
  assert.deepEqual(camara.recibido.at(-1), { espectadores: 1 });
  for (const f of ['foto1', 'foto2', 'foto3']) camara.send(Buffer.from(f));
  await pausa();
  assert.deepEqual(visor.recibido.filter((x) => typeof x === 'string'), ['foto1']);
  visor.send('ok'); // ya la mostró: recibe la más nueva, sin atrasos
  await pausa();
  assert.equal(visor.recibido.at(-1), 'foto3');
  visor.close();
  await pausa();
  assert.deepEqual(camara.recibido.at(-1), { espectadores: 0 });
  camara.close();
});

test('paquete de encendido por red', () => {
  const p = paqueteMagico('aa:bb:cc:dd:ee:ff');
  assert.equal(p.length, 102);
  assert.equal(p.subarray(0, 12).toString('hex'), 'ffffffffffffaabbccddeeff');
});

import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { WebSocketServer } from 'ws';

/** Imita la API local de un Samsung con Tizen: REST en un puerto y control por WSS en otro. */
export async function crearTVFalso({ energia = 'on', permitir = true, conLista = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-'));
  const [key, cert] = [path.join(dir, 'k.pem'), path.join(dir, 'c.pem')];
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=SmartViewSDK',
    '-keyout', key, '-out', cert], { stdio: 'ignore' });

  const tv = { energia, permitir, conLista, abierta: null, teclas: [], textos: [], tokens: [], conRed: true };
  const instaladas = { 11101200001: 'Netflix', '9999.rcn': 'Canal RCN', '8888.car': 'Caracol TV' };

  const rest = http.createServer((req, res) => {
    if (!tv.conRed) return req.socket.destroy();
    const json = (c, o) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url === '/api/v2/') {
      return json(200, { device: { name: '[TV] Prueba', modelName: 'UN65TU7000', wifiMac: 'aa:bb:cc:dd:ee:ff', PowerState: tv.energia } });
    }
    const id = req.url.split('/').pop();
    if (!instaladas[id]) return json(404, { code: 404, message: 'Not Found Error' });
    if (req.method === 'POST') { tv.abierta = id; return json(200, { ok: true }); }
    json(200, { id, name: instaladas[id], visible: tv.abierta === id });
  });

  const seguro = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) });
  const wss = new WebSocketServer({ server: seguro });
  wss.on('connection', (ws, req) => {
    const token = new URL(req.url, 'http://x').searchParams.get('token');
    tv.tokens.push(token);
    if (token !== '12345678' && !tv.permitir) return ws.send(JSON.stringify({ event: 'ms.channel.unauthorized' }));
    ws.send(JSON.stringify({ event: 'ms.channel.connect', data: { token: token ? undefined : '12345678' } }));
    ws.on('message', (crudo) => {
      const { method, params: p } = JSON.parse(crudo);
      if (p.TypeOfRemote === 'SendRemoteKey') {
        tv.teclas.push(p.DataOfCmd);
        if (p.DataOfCmd === 'KEY_POWER') tv.energia = tv.energia === 'on' ? 'standby' : 'on';
      } else if (p.TypeOfRemote === 'SendInputString') {
        tv.textos.push(Buffer.from(p.Cmd, 'base64').toString());
      } else if (method === 'ms.channel.emit' && p.event === 'ed.installedApp.get' && tv.conLista) {
        ws.send(JSON.stringify({ event: p.event, data: { data: Object.entries(instaladas).map(([appId, name]) => ({ appId, name, app_type: 2 })) } }));
      }
    });
  });

  const escuchar = (s) => new Promise((r) => s.listen(0, '0.0.0.0', () => r(s.address().port)));
  tv.puertoRest = await escuchar(rest);
  tv.puertoWs = await escuchar(seguro);
  tv.cerrar = () => {
    for (const c of wss.clients) c.terminate();
    rest.closeAllConnections(); rest.close(); seguro.closeAllConnections(); seguro.close();
    fs.rmSync(dir, { recursive: true });
  };
  return tv;
}

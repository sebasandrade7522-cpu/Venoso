import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { abrirConfig } from './config.js';
import { TV } from './tv.js';
import { crearApp } from './app.js';
import { miIP } from './red.js';

const PUERTO = Number(process.env.PUERTO ?? 4000);
const carpeta = process.env.VENOSO_DATOS ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'datos');

const config = abrirConfig(carpeta);
const servidor = crearApp({ config, tv: new TV(config) });

servidor.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`El puerto ${PUERTO} está ocupado: el puente ya está funcionando.`);
    process.exit(98); // iniciar.sh entiende este código y no reintenta
  }
  throw e;
});

servidor.listen(PUERTO, '0.0.0.0', async () => {
  const ip = await miIP().catch(() => 'IP-DE-ESTE-CELULAR');
  console.log(`
  Puente del televisor funcionando

  PIN:                     ${config.datos.pin}
  Cámara (este celular):   http://localhost:${PUERTO}/camara
  Control (mismo WiFi):    http://${ip}:${PUERTO}
  Control (desde afuera):  http://IP-DE-TAILSCALE:${PUERTO}
`);
});

import dgram from 'node:dgram';

export const esIPPrivada = (ip) =>
  /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) &&
  ip.split('.').every((n) => Number(n) <= 255) &&
  /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.)/.test(ip);

export const esMAC = (mac) => /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(mac);

/**
 * IP de este equipo en el WiFi. Se pregunta al sistema qué interfaz usaría para salir
 * a internet (no se envía nada), porque os.networkInterfaces() falla en Termux.
 */
export function miIP() {
  return new Promise((ok, mal) => {
    const s = dgram.createSocket('udp4');
    const cerrar = (fn, v) => { s.close(); fn(v); };
    s.once('error', (e) => cerrar(mal, e));
    s.connect(53, '8.8.8.8', () => cerrar(ok, s.address().address));
  });
}

export function paqueteMagico(mac) {
  const m = Buffer.from(mac.replace(/:/g, ''), 'hex');
  return Buffer.concat([Buffer.alloc(6, 0xff), ...Array(16).fill(m)]);
}

/** Wake-on-LAN. Se envía a varias direcciones porque no todos los routers dejan pasar todas. */
export function despertar(mac, ip) {
  const paquete = paqueteMagico(mac);
  const destinos = ['255.255.255.255', ip.replace(/\d+$/, '255'), ip];
  return new Promise((ok) => {
    const s = dgram.createSocket('udp4');
    s.once('error', () => { s.close(); ok(); });
    s.bind(0, () => {
      s.setBroadcast(true);
      let faltan = destinos.length * 3;
      const listo = () => { if (--faltan === 0) { s.close(); ok(); } };
      for (let i = 0; i < 3; i++) for (const d of destinos) s.send(paquete, 9, d, listo);
    });
  });
}

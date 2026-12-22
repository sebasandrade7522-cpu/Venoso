import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const INICIAL = () => ({
  pin: String(crypto.randomInt(0, 1_000_000)).padStart(6, '0'),
  secreto: crypto.randomBytes(32).toString('hex'),
  tv: null, // { ip, mac, nombre, modelo, token }
  accesos: [
    { id: 'netflix', nombre: 'Netflix', tipo: 'app', valor: '3201907018807' },
  ],
});

/** Configuración en un JSON local. Contiene el PIN y el token del TV: nunca va al repositorio. */
export function abrirConfig(carpeta) {
  const archivo = path.join(carpeta, 'config.json');
  fs.mkdirSync(carpeta, { recursive: true, mode: 0o700 });

  let datos;
  if (fs.existsSync(archivo)) {
    datos = JSON.parse(fs.readFileSync(archivo, 'utf8'));
  } else {
    datos = INICIAL();
  }

  const guardar = () => {
    // Escribir y renombrar evita un archivo a medias si se va la luz.
    const temporal = `${archivo}.tmp`;
    fs.writeFileSync(temporal, JSON.stringify(datos, null, 2), { mode: 0o600 });
    fs.renameSync(temporal, archivo);
  };
  guardar();
  return { datos, guardar };
}

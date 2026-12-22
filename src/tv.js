import WebSocket from 'ws';
import { despertar, esIPPrivada, miIP } from './red.js';

const NOMBRE = Buffer.from('TV Abuelo').toString('base64');
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

/** Netflix usa un ID u otro según el año del televisor. */
const EQUIVALENTES = {
  '3201907018807': ['11101200001'],
  '11101200001': ['3201907018807'],
};

export class ErrorTV extends Error {
  constructor(mensaje, codigo = 502) {
    super(mensaje);
    this.codigo = codigo;
  }
}

export class TV {
  #ws = null;
  #conectando = null;
  #cola = Promise.resolve();
  #inactividad = null;
  #energia = null;
  #tiposApp = new Map();

  constructor(config, { puertoRest = 8001, puertoWs = 8002, pausaTecla = 250, pausaArranque = 4000 } = {}) {
    this.config = config;
    this.opciones = { puertoRest, puertoWs, pausaTecla, pausaArranque };
  }

  get datos() {
    const tv = this.config.datos.tv;
    if (!tv) throw new ErrorTV('Primero hay que buscar el televisor en Ajustes.', 409);
    return tv;
  }

  // ---------- API REST del televisor ----------

  async #rest(ip, ruta = '', { metodo = 'GET', limite = 2000 } = {}) {
    return fetch(`http://${ip}:${this.opciones.puertoRest}/api/v2/${ruta}`, {
      method: metodo,
      signal: AbortSignal.timeout(limite),
    });
  }

  async #info(ip, limite) {
    try {
      const r = await this.#rest(ip, '', { limite });
      const j = await r.json();
      return j?.device ?? null;
    } catch {
      return null;
    }
  }

  /** 'encendido' | 'apagado' (en espera) | 'sin-respuesta' (apagado del todo o sin WiFi) */
  async energia() {
    const d = await this.#info(this.datos.ip);
    if (!d) return 'sin-respuesta';
    return (d.PowerState ?? 'on') === 'on' ? 'encendido' : 'apagado';
  }

  async estado() {
    const energia = await this.energia();
    let enPantalla = null;
    if (energia === 'encendido') {
      const apps = this.config.datos.accesos.filter((a) => a.tipo === 'app');
      const visibles = await Promise.all(apps.map((a) => this.#appVisible(a.valor)));
      enPantalla = apps[visibles.indexOf(true)]?.nombre ?? null;
    }
    return { energia, enPantalla };
  }

  async #appVisible(id) {
    for (const appId of [id, ...(EQUIVALENTES[id] ?? [])]) {
      try {
        const r = await this.#rest(this.datos.ip, `applications/${appId}`);
        if (r.ok && (await r.json()).visible === true) return true;
      } catch { /* este modelo no lo informa */ }
    }
    return false;
  }

  // ---------- Búsqueda y emparejamiento ----------

  async buscar() {
    const base = (await miIP()).replace(/\d+$/, '');
    const ips = Array.from({ length: 254 }, (_, i) => base + (i + 1));
    const hallados = [];
    const trabajar = async () => {
      for (let ip; (ip = ips.shift()); ) {
        const d = await this.#info(ip, 1500);
        if (d) hallados.push({ ip, mac: d.wifiMac ?? '', nombre: d.name ?? 'Televisor', modelo: d.modelName ?? '' });
      }
    };
    await Promise.all(Array.from({ length: 48 }, trabajar));
    return hallados;
  }

  async emparejar(ip) {
    if (!esIPPrivada(ip)) throw new ErrorTV('Esa dirección IP no es de una red de casa.', 400);
    const d = await this.#info(ip, 4000);
    if (!d) throw new ErrorTV('No hay un televisor Samsung respondiendo en esa dirección. ¿Está encendido?');
    this.desconectar();
    const previo = this.config.datos.tv;
    this.config.datos.tv = {
      ip,
      mac: d.wifiMac || '',
      nombre: d.name ?? 'Televisor',
      modelo: d.modelName ?? '',
      token: null,
    };
    try {
      await this.#conectar();
    } catch (e) {
      this.config.datos.tv = previo;
      throw e;
    }
    this.config.guardar();
  }

  /** Si el router le cambió la IP al televisor, lo encuentra por su MAC. */
  async #reubicar() {
    const { mac, ip } = this.datos;
    if (!mac) return false;
    const mismo = (await this.buscar()).find((t) => t.mac.toLowerCase() === mac.toLowerCase());
    if (!mismo || mismo.ip === ip) return false;
    this.desconectar();
    this.datos.ip = mismo.ip;
    this.config.guardar();
    return true;
  }

  // ---------- Canal de control remoto (WebSocket) ----------

  desconectar() {
    clearTimeout(this.#inactividad);
    this.#ws?.terminate();
    this.#ws = null;
  }

  #conectar() {
    if (this.#ws?.readyState === WebSocket.OPEN) return Promise.resolve(this.#ws);
    this.#conectando ??= this.#abrir().finally(() => { this.#conectando = null; });
    return this.#conectando;
  }

  #abrir() {
    const tv = this.datos;
    const url = `wss://${tv.ip}:${this.opciones.puertoWs}/api/v2/channels/samsung.remote.control` +
      `?name=${encodeURIComponent(NOMBRE)}${tv.token ? `&token=${encodeURIComponent(tv.token)}` : ''}`;
    return new Promise((ok, mal) => {
      // El televisor usa un certificado propio, imposible de validar; por eso esta excepción,
      // que aplica solo a esta conexión dentro de la red de la casa.
      const ws = new WebSocket(url, { rejectUnauthorized: false });
      const fallar = (m, codigo) => { clearTimeout(limite); ws.terminate(); mal(new ErrorTV(m, codigo)); };
      // Sin token el TV muestra un aviso y hay que dar tiempo para aceptarlo.
      const limite = setTimeout(
        () => fallar(tv.token
          ? 'El televisor no respondió.'
          : 'Nadie aceptó el aviso en el televisor. Elige «Permitir» con su control e intenta de nuevo.', 504),
        tv.token ? 6000 : 40000,
      );
      ws.on('error', () => fallar('No se pudo conectar con el televisor. Puede estar apagado o sin WiFi.'));
      ws.on('close', () => {
        clearTimeout(limite);
        if (this.#ws === ws) this.#ws = null;
        mal(new ErrorTV('El televisor cerró la conexión.'));
      });
      ws.on('message', (crudo) => {
        let m;
        try { m = JSON.parse(crudo); } catch { return; }
        if (m.event === 'ms.channel.unauthorized') {
          fallar('El televisor rechazó la conexión. Vuelve a emparejarlo en Ajustes.', 403);
        } else if (m.event === 'ms.channel.timeOut') {
          fallar('Se acabó el tiempo para aceptar el aviso en el televisor.', 504);
        } else if (m.event === 'ms.channel.connect') {
          clearTimeout(limite);
          if (m.data?.token && String(m.data.token) !== tv.token) {
            tv.token = String(m.data.token);
            this.config.guardar();
          }
          this.#ws = ws;
          ok(ws);
        }
      });
    });
  }

  /** Envía mensajes en orden, uno tras otro, reutilizando la conexión unos segundos. */
  #enviar(mensajes, pausa = this.opciones.pausaTecla) {
    const tarea = async () => {
      const ws = await this.#conectar();
      for (const m of mensajes) {
        await new Promise((ok, mal) => ws.send(JSON.stringify(m), (e) =>
          e ? mal(new ErrorTV('Se perdió la conexión con el televisor.')) : ok()));
        await espera(pausa);
      }
      clearTimeout(this.#inactividad);
      this.#inactividad = setTimeout(() => this.desconectar(), 20000);
      this.#inactividad.unref();
    };
    const resultado = this.#cola.then(tarea);
    this.#cola = resultado.catch(() => {});
    return resultado;
  }

  teclas(lista) {
    return this.#enviar(lista.map((t) => ({
      method: 'ms.remote.control',
      params: { Cmd: 'Click', DataOfCmd: t, Option: 'false', TypeOfRemote: 'SendRemoteKey' },
    })));
  }

  canal(numero) {
    const teclas = [...numero].map((c) => (/\d/.test(c) ? `KEY_${c}` : 'KEY_PLUS100')); // el guion de 10-1
    return this.teclas([...teclas, 'KEY_ENTER']);
  }

  texto(t) {
    return this.#enviar([
      { method: 'ms.channel.emit', params: { event: 'custom.remote.textReceived', to: 'broadcast' } },
      {
        method: 'ms.remote.control',
        params: { Cmd: Buffer.from(t).toString('base64'), DataOfCmd: 'base64', TypeOfRemote: 'SendInputString' },
      },
    ]);
  }

  // ---------- Encendido ----------

  encender() { return this.#cambiarEnergia('encender', () => this.#encender()); }
  apagar() { return this.#cambiarEnergia('apagar', () => this.#apagar()); }

  /** KEY_POWER alterna: dos órdenes cruzadas dejarían el TV al revés. Solo corre una a la vez. */
  async #cambiarEnergia(tipo, accion) {
    if (this.#energia?.tipo === tipo) return this.#energia.promesa;
    if (this.#energia) throw new ErrorTV('Espera un momento: el televisor aún está cambiando de estado.', 409);
    const promesa = accion().finally(() => { this.#energia = null; });
    this.#energia = { tipo, promesa };
    return promesa;
  }

  async #esperarEnergia(quiere, ms) {
    const fin = Date.now() + ms;
    for (;;) {
      if (((await this.energia()) === 'encendido') === quiere) return true;
      if (Date.now() >= fin) return false;
      await espera(500);
    }
  }

  async #encender() {
    if ((await this.energia()) === 'encendido') return;
    const intentar = async () => {
      const { mac, ip } = this.datos;
      if (mac) await despertar(mac, ip);
      if (await this.#esperarEnergia(true, 5000)) return true;
      // Sigue en espera pero con red: ahora sí se usa la tecla, y una sola vez.
      if ((await this.energia()) === 'apagado') await this.teclas(['KEY_POWER']);
      else if (mac) await despertar(mac, ip);
      return this.#esperarEnergia(true, 15000);
    };
    this.desconectar();
    let listo = await intentar();
    if (!listo && (await this.#reubicar())) listo = (await this.energia()) === 'encendido' || (await intentar());
    if (!listo) {
      throw new ErrorTV('El televisor no encendió. Revisa que tenga corriente, WiFi y activada la opción «Encender con móvil».', 504);
    }
    await espera(this.opciones.pausaArranque); // el menú tarda unos segundos en aceptar órdenes
  }

  async #apagar() {
    if ((await this.energia()) !== 'encendido') return;
    await this.teclas(['KEY_POWER']);
    const listo = await this.#esperarEnergia(false, 10000);
    this.desconectar();
    if (!listo) throw new ErrorTV('Envié la orden de apagar, pero el televisor sigue encendido.', 504);
  }

  // ---------- Aplicaciones ----------

  async apps() {
    await this.#conectar();
    const ws = this.#ws;
    if (!ws) throw new ErrorTV('El televisor cerró la conexión.');
    let limite, escuchar;
    const respuesta = new Promise((ok, mal) => {
      limite = setTimeout(() => mal(new ErrorTV(
        'Este televisor no entrega su lista de aplicaciones. Puedes agregar la app con su ID o con una secuencia de teclas.', 504)), 8000);
      escuchar = (crudo) => {
        let m;
        try { m = JSON.parse(crudo); } catch { return; }
        if (m.event === 'ed.installedApp.get') ok(m.data?.data ?? []);
      };
      ws.on('message', escuchar);
    });
    try {
      const [lista] = await Promise.all([
        respuesta,
        this.#enviar([{ method: 'ms.channel.emit', params: { event: 'ed.installedApp.get', to: 'host' } }]),
      ]);
      for (const a of lista) this.#tiposApp.set(a.appId, a.app_type);
      return lista
        .map((a) => ({ id: a.appId, nombre: a.name }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    } finally {
      clearTimeout(limite);
      ws.off('message', escuchar);
    }
  }

  async abrirApp(id) {
    let noInstalada = false;
    for (const appId of [id, ...(EQUIVALENTES[id] ?? [])]) {
      try {
        const r = await this.#rest(this.datos.ip, `applications/${appId}`, { metodo: 'POST', limite: 6000 });
        if (r.ok) return;
        noInstalada ||= r.status === 404;
      } catch { /* se intenta por el otro camino */ }
    }
    if (noInstalada) throw new ErrorTV('El televisor dice que esa aplicación no está instalada.', 404);
    await this.#enviar([{
      method: 'ms.channel.emit',
      params: {
        event: 'ed.apps.launch',
        to: 'host',
        data: { appId: id, action_type: this.#tiposApp.get(id) === 4 ? 'NATIVE_LAUNCH' : 'DEEP_LINK', metaTag: '' },
      },
    }]);
  }

  /** Un solo toque: enciende el televisor si hace falta y luego abre lo pedido. */
  async abrirAcceso(acceso) {
    await this.encender();
    if (acceso.tipo === 'app') return this.abrirApp(acceso.valor);
    if (acceso.tipo === 'canal') return this.canal(acceso.valor);
    return this.teclas(acceso.valor.split(' '));
  }
}

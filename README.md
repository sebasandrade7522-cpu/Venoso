# TV del abuelo

Control remoto a distancia para un televisor Samsung (Tizen): encender, apagar, abrir Netflix, RCN o Caracol,
cambiar de canal y **ver lo que hay en la pantalla**.

```
Tu celular ──(Tailscale, cifrado)──> Celular viejo en la casa ──(WiFi)──> Televisor Samsung
                                       └─ su cámara apunta al televisor
```

Samsung no permite sacar la imagen del televisor, y Netflix bloquea las capturas. Por eso la pantalla se ve con la
cámara del celular viejo. La cámara solo se enciende mientras alguien está mirando, y el celular viejo lo avisa.

## Instalación (una sola vez, en la casa)

### 1. Televisor

Con el control del televisor, según el modelo los nombres pueden variar un poco:

- **Configuración > General > Red > Configuración avanzada > Encender con móvil**: activar.
- **Configuración > General > Administrador de dispositivos externos > Administrador de conexión de dispositivos >
  Notificación de acceso**: «Solo la primera vez».

### 2. Celular viejo

1. Conéctalo al cargador y al mismo WiFi del televisor.
2. Instala **Termux** y **Termux:Boot** desde [F-Droid](https://f-droid.org) (los dos de F-Droid, no de Play Store).
   Abre Termux:Boot una vez.
3. En Ajustes de Android, quita la optimización de batería a Termux, Termux:Boot, Tailscale y Chrome.
4. En Termux:

   ```
   pkg update -y && pkg install -y git
   git clone -b claude/jolly-ramanujan-547u51 https://github.com/sebasandrade7522-cpu/venoso.git tv-abuelo
   cd tv-abuelo && bash instalar.sh
   bash iniciar.sh
   ```

   Aparece un **PIN de 6 números**. Guárdalo.
5. En Chrome, en ese mismo celular, abre `http://localhost:4000/camara`, escribe el PIN y permite la cámara.
   Acomoda el celular horizontal frente al televisor y deja esa página abierta.

### 3. Conexión desde afuera

1. Instala **Tailscale** en los dos celulares y entra con la misma cuenta.
2. En el celular viejo, activa en Android **VPN siempre activa** para Tailscale.
3. En la consola de Tailscale, desactiva el vencimiento de la clave (*Disable key expiry*) del celular viejo.
   Si no, un día dejará de conectar.
4. Copia la dirección `100.x.y.z` del celular viejo.

No abras puertos en el router: Tailscale no lo necesita y dejarías el control expuesto a internet.

### 4. Tu celular

1. Con Tailscale activo, abre `http://100.x.y.z:4000` y escribe el PIN.
2. Con el televisor encendido, toca **Buscar televisor**, elígelo y acepta **Permitir** en la pantalla del televisor.
3. En el menú del navegador elige **Agregar a la pantalla de inicio**.

Antes de irte, apaga el WiFi de tu celular y prueba con datos móviles: apagar, encender y abrir Netflix.

## Cosas que conviene saber

- **Netflix**: el botón abre la app; el perfil y la película se eligen con las flechas, mirando la imagen.
  «Escribir en el TV» solo sirve cuando está abierto el teclado del propio televisor; algunas apps usan otro.
- **RCN y Caracol**: deben estar instaladas en el televisor y con la sesión iniciada. Al emparejar se agregan solas si
  el televisor entrega su lista. Si no, usa «Secuencia de teclas» en Ajustes.
- **Canales por número**: funcionan con la antena o el cable conectados directo al televisor y viendo TV en vivo. Con un
  decodificador, el que cambia de canal es el decodificador, y esta app no lo controla.
- **Si se va la luz**: el puente vuelve a arrancar solo, pero hay que abrir otra vez la página de la cámara.
- **Red por cable**: si el televisor no usa WiFi, escribe en Ajustes la MAC de su conexión por cable.

## Mantenimiento

| Para | En Termux, dentro de `tv-abuelo` |
| --- | --- |
| Ver el PIN | `grep '"pin"' datos/config.json` |
| Actualizar | `git pull && npm install --omit=dev && pkill -f src/server.js` (vuelve a arrancar solo) |
| Ver errores | `tail -50 datos/registro.txt` |
| Correr las pruebas | `npm test` (usa un televisor simulado; necesita `openssl`) |

La carpeta `datos/` guarda el PIN y el permiso del televisor. No la compartas ni la subas al repositorio.

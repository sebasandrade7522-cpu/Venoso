export const $ = (id) => document.getElementById(id);

export async function pedir(ruta, cuerpo) {
  let r;
  try {
    r = await fetch(`/api/${ruta}`, cuerpo && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
    });
  } catch {
    throw new Error('No hay conexión con el celular de la casa. Revisa que Tailscale esté activo en los dos.');
  }
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(datos.error ?? 'Algo falló.'), { codigo: r.status });
  return datos;
}

let ocultar;
export function mensaje(texto, ms = 5000) {
  const m = $('mensaje');
  // Dentro de un <dialog> abierto, lo que está fuera queda tapado.
  (document.querySelector('dialog[open]') ?? document.body).append(m);
  m.textContent = texto;
  m.hidden = false;
  clearTimeout(ocultar);
  if (ms) ocultar = setTimeout(() => { m.hidden = true; }, ms);
}
export const callar = () => { clearTimeout(ocultar); $('mensaje').hidden = true; };

/** Pide el PIN y se resuelve cuando es correcto. */
export function pedirPIN() {
  const f = $('entrada');
  f.hidden = false;
  return new Promise((ok) => {
    f.onsubmit = async (e) => {
      e.preventDefault();
      try {
        await pedir('entrar', { pin: $('pin').value.trim() });
        f.hidden = true;
        callar();
        ok();
      } catch (error) {
        $('pin').value = '';
        mensaje(error.message);
      }
    };
  });
}

export const urlWS = (ruta) => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${ruta}`;

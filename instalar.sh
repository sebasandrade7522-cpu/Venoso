#!/usr/bin/env bash
# Instala el puente en el celular viejo. Se corre dentro de Termux.
set -euo pipefail
cd "$(dirname "$0")"

if [ -z "${TERMUX_VERSION:-}" ]; then
  echo "Este instalador es para Termux (Android). En un computador: npm install && npm start"
  exit 1
fi

pkg install -y nodejs-lts
npm install --omit=dev
chmod +x iniciar.sh

# Termux:Boot ejecuta lo que haya en esta carpeta cuando el celular se reinicia.
mkdir -p ~/.termux/boot
printf '#!/data/data/com.termux/files/usr/bin/bash\nexec bash "%s/iniciar.sh" >> "%s/datos/registro.txt" 2>&1\n' "$PWD" "$PWD" \
  > ~/.termux/boot/tv-abuelo
chmod +x ~/.termux/boot/tv-abuelo
mkdir -p datos

echo
echo "Instalado. Para iniciarlo ahora:  bash iniciar.sh"

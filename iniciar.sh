#!/usr/bin/env bash
# Mantiene el puente funcionando: si se cae, lo vuelve a levantar.
cd "$(dirname "$0")" || exit 1
command -v termux-wake-lock >/dev/null && termux-wake-lock
while true; do
  node src/server.js
  [ $? -eq 98 ] && exit 0
  sleep 3
done

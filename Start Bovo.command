#!/bin/zsh
set -e
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if [[ ! -d node_modules ]]; then npm ci; fi
if [[ ! -f dist/Stringwork.html ]]; then npm run build; fi
host=$(node --input-type=module -e '
import { networkInterfaces } from "node:os"
const selected = Object.entries(networkInterfaces())
  .filter(([name]) => /^en\d+$/.test(name))
  .flatMap(([, nets]) => nets)
  .find(n => n.family === "IPv4" && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address))
console.log(selected?.address ?? "127.0.0.1")')
if [[ -x .local/venv/bin/python ]]; then
  python=(.local/venv/bin/python)
else
  python=(uv run --with pedalboard --with mido --with numpy python)
fi
exec "${python[@]}" server/studio-bridge.py --player --host "$host" --port 4177 --open-player

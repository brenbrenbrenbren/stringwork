import { once } from 'node:events';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { playerServer } from '../scripts/ipad.mjs';

const server = playerServer().listen(0, '127.0.0.1');
try {
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const copy = await fetch(base);
  assert.equal(copy.status, 200);
  assert.ok(Buffer.from(await copy.arrayBuffer()).equals(readFileSync('dist/Stringwork.html')));
  for (const path of ['/.git/config', '/.local/', '/package.json', '/audio/manifest.json']) {
    assert.equal((await fetch(base + path)).status, 404);
  }
  assert.equal((await fetch(base, {method: 'POST'})).status, 405);
  console.log('ok   The iPad launcher serves only the portable player');
} finally {
  server.close();
}

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { pathToFileURL } from 'node:url';
import qr from 'qrcode-terminal';

// Only the built single-file player is shared. No file paths, uploads, practice
// history, tabs entered by the player, or plugin requests are served here.
export function playerServer() {
  const app = readFileSync(new URL('../dist/Stringwork.html', import.meta.url));
  return createServer((request, response) => {
    const path = request.url.split('?')[0];
    if (path !== '/' && path !== '/Stringwork.html') return response.writeHead(404).end();
    if (!['GET', 'HEAD'].includes(request.method)) return response.writeHead(405).end();
    response.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Content-Length': app.length,
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
    });
    response.end(request.method === 'GET' ? app : undefined);
  });
}

function launch() {
  const address = Object.entries(networkInterfaces())
    .filter(([name]) => /^en\d+$/.test(name))
    .flatMap(([, adapters]) => adapters)
    .find(net => net.family === 'IPv4' && !net.internal)?.address;
  if (!address) throw new Error('Connect the Mac and iPad to the same Wi-Fi and try again.');
  let name = address;
  try {
    const hostname = execFileSync('/usr/sbin/scutil', ['--get', 'LocalHostName'], {encoding:'utf8'}).trim();
    if (/^[A-Za-z0-9-]+$/.test(hostname)) name = hostname + '.local';
  } catch { /* use the numeric address */ }
  const port = 4176;
  const url = 'http://' + name + ':' + port + '/';
  const server = playerServer();
  server.on('error', error => {
    console.error(error.code === 'EADDRINUSE' ? 'Port 4176 is in use. Check for another open Stringwork window.' : error.message);
    process.exitCode = 1;
  });
  server.listen(port, address, () => {
    console.log('\nStringwork   /   Scan with your iPad camera on the same Wi-Fi.\n');
    qr.generate(url, {small:true}, art => console.log('\x1b[97;40m' + art + '\x1b[0m'));
    console.log(url);
    if (name !== address) console.log('Alternate address   http://' + address + ':' + port + '/');
    console.log('Keep using the same address to see your saved lines.\nPress Control-C to stop sharing the player.');
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) launch();

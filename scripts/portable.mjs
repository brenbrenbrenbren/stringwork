// Ship an offline, double-clickable copy without a local server or service worker.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const read = (path, encoding = 'utf8') => readFileSync(join('dist', path), encoding);
let html = read('index.html');
// Use exactly the published guitar notes, even if the local audio folders
// contain private auditions or additional instruments.
const files = [];
for (const bank of ['picked', 'fingerstyle']) {
  for (let s = 0; s < 6; s++) {
    for (let f = 0; f < 18; f++) files.push(`${bank}/${s}-${f}.mp3`);
  }
}
for (let n = 40; n <= 81; n++) {
  for (const layer of ['mf', 'p']) {
    for (const variant of [1, 2]) files.push(`electric/${n}-${layer}-${variant}.mp3`);
  }
}
files.push('connected-room.wav','playing.mp3');
const audio = Object.fromEntries(files.map(f => ['audio/' + f, read('audio/' + f, 'base64')]));
const script = read(html.match(/<script [^>]*src="(.+?\.js)"/)[1]).replace(/\/\/# sourceMappingURL=.*$/m, '');
const css = read(html.match(/href="(.*?\.css)"/)[1])
  .replace(/url\((?:\.\/)?([^()]+?\.(woff2?))\)/g, (_, filename, ext) =>
    'url(data:font/' + ext + ';base64,' + read('assets/' + filename, 'base64') + ')');
html = html.replace('</head>', () => '<script type="text/plain" id="third-party-notices">\n' +
    read('NOTICES.txt').replace(/<\/script/gi, '<\\/script') + '\n</script>\n</head>')
  .replace(/<link rel="manifest".*?>/, '')
  .replace(/<link rel="stylesheet".*?>/, () => '<style>' + css + '</style>')
  .replace(/<script [^>]*src=.*?<\/script>/, '')
  .replace('</body>', () => '<script>window.stringworkAudio=' + JSON.stringify(audio) + '</script>\n' +
    '<script type="module">' + script.replace(/<\/script/gi, '<\\/script') + '</script>\n</body>');
writeFileSync('dist/Stringwork.html', html);
console.log('Offline copy ready in dist/Stringwork.html');

// The HTTPS app uses the same redistributable voices as the portable copy.
// Fingerprint banks separately so a UI-only update reuses all saved sounds.
const offlineGroup = (name, paths) => {
  const files = paths.sort().map(path => [path, createHash('sha256')
    .update(readFileSync(join('dist', path))).digest('base64')]);
  const version = createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 20);
  return { name, version, files };
};
const player = ['index.html', 'manifest.webmanifest', 'NOTICES.txt', ...readdirSync('dist/assets')
  .filter(f => /\.(?:woff2?|css|js)$/.test(f)).map(f => 'assets/' + f)];
const manifest = [offlineGroup('player', player), offlineGroup('guitars', Object.keys(audio).filter(p=>p!=='audio/playing.mp3')),
  offlineGroup('touch', ['audio/playing.mp3'])];
writeFileSync('dist/sw.js', 'const offlineFiles = ' + JSON.stringify(manifest) + ';\n' +
  readFileSync(new URL('offline-worker.js', import.meta.url), 'utf8'));

// Ship an offline, double-clickable copy without a local server or service worker.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (path, encoding = 'utf8') => readFileSync(join('dist', path), encoding);
let html = read('index.html');
const files = readdirSync('dist/audio', {recursive: true}).filter(f => /^(picked|fingerstyle|electric)\/[^/]+\.mp3$/.test(f));
files.push('connected-room.wav');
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

const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const files = [...read('sw.js').split('const FILES = [')[1].split('];')[0].matchAll(/'([^']+)'/g)].map((m) => m[1]);

test('the offline list holds every file the app uses', () => {
  const need = new Set(['config.js', 'manifest.webmanifest']);
  for (const d of ['js', 'css', 'icons']) for (const f of fs.readdirSync(path.join(root, d))) need.add(d + '/' + f);
  for (const m of read('index.html').matchAll(/(?:src|href)="([^":]+)"/g)) need.add(m[1]);
  for (const m of read('css/app.css').matchAll(/url\(\.\.\/([^)]+)\)/g)) need.add(m[1]);
  for (const m of read('js/sync.js').matchAll(/loadScript\('([^']+)'\)/g)) need.add(m[1]);
  assert.deepEqual([...need].filter((f) => !files.includes(f)), []);
});
test('every listed file exists', () => {
  assert.deepEqual(files.filter((f) => !fs.existsSync(path.join(root, f))), []);
  for (const i of JSON.parse(read('manifest.webmanifest')).icons) assert.ok(files.includes(i.src));
});

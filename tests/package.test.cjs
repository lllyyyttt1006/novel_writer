const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const pkg = JSON.parse(read('bundle/package.json'));

test('patch and client refer to the same bundle', () => {
  assert.ok(read('bundle/'+pkg.dsh.bundle.patch).includes(`name: '${pkg.name}'`));
  const client = read('bundle/'+pkg.exports['./client']);
  assert.ok(client.includes(`id: '${pkg.name}'`));
  for (const file of ['entry','ai','reader','editor']) {
    const source = read(`src/${file}.js`);
    for (const part of source.split('// MODULES')) assert.ok(client.includes(part),`rebuild ${file}`);
  }
});
test('loadable Host exports with current source', () => {
  const host = require('../bundle/index.js');
  assert.equal(typeof host.apply,'function');
  assert.equal(read('bundle/index.js'),read('src/host.js'));
});
test('localized metadata and icon are available', () => {
  for (const lang of ['zh','en']) {
    const {meta}=JSON.parse(read('bundle/'+pkg.exports['./locale/*.json'].replace('*',lang)));
    assert.ok(meta.title && meta.description);
  }
  const icon = read('bundle/'+pkg.exports['./icon']);
  assert.match(icon,/<svg /);
  assert.ok(Buffer.byteLength(icon)<256*1024);
});

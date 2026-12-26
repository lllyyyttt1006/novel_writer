const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const source = fs.readFileSync(require.resolve('../src/history.js'), 'utf8');
const makeHistory = require('node:vm').runInNewContext(source + '\nmakeHistory');

test('storage unavailable rejects instead of reporting a save', async () => {
  await assert.rejects(makeHistory(null).put({ scope: 'a', data: {} }), /open/);
});

async function exercise() {
  function check(ok, msg) { if (!ok) throw Error(msg); }
  const h = makeHistory(indexedDB);
  const input = { scope: 'a', data: { text: '稿' }, reason: '切换' };
  const writes = [h.put(input), h.put(input)];
  input.data.text = '改';
  check(String(await Promise.all(writes)) === 'true,false', 'concurrent duplicate');
  const [first] = await h.list('a');
  check(first.data.text === '稿' && first.time > 0 && first.reason === '切换', 'snapshot');
  await h.rename(first.id, '保留');
  await h.put({ ...input, scope: 'b' });
  for (let i = 0; i < 52; i++) await h.put({ ...input, data: { text: String(i) } });
  const rows = await h.list('a');
  check(rows.length === 51 && rows[0].data.text === '51' && rows[49].data.text === '2', 'cap/order');
  check(rows[50].manual && rows[50].label === '保留', 'named version');
  check(await h.put({ ...input, scope: 'b', manual: true }), 'manual duplicate');
  check((await h.all()).length === 53, 'all scopes');
  await h.remove(first.id);
  check((await h.list('a')).length === 50, 'remove');
  const book = { ...first, scope: 'book', time: 123, data: { chapters: [input.data] }, manual: true };
  await h.importRows([book]);
  const [saved] = await makeHistory(indexedDB).list('book');
  check(saved.id !== book.id && saved.time === 123 && saved.data.chapters.length === 1, 'import');
  let failed = false;
  try { await h.importRows([book, { ...book, time: 124, data: () => {} }]); } catch { failed = true; }
  check(failed && (await h.list('book')).length === 1, 'batch rollback');
  const root = document.body.appendChild(document.createElement('div'));
  const dispose = mountEditor(root, async () => {});
  const editor = root.querySelector('#text'), dialog = root.querySelector('dialog');
  const edit = value => { editor.value = value; editor.dispatchEvent(new Event('input')); };
  const click = text => {
    const btn = Array.from(root.querySelectorAll('button')).find(el => el.textContent === text);
    check(btn, 'missing '+text); btn.click();
  };
  const wait = async fn => {
    for(let i=0;i<150;i++) { if(fn()) return; await new Promise(r=>setTimeout(r,15)); }
    throw Error('timeout: '+dialog.textContent);
  };
  edit('修改前');
  editor.dispatchEvent(new KeyboardEvent('keydown',{ctrlKey:true,key:'s',bubbles:true}));
  click('保存'); await wait(()=>!dialog.open);
  edit('修改后'); click('历史版本'); await wait(()=>dialog.querySelector('select'));
  click('恢复此版本'); await Promise.resolve(); click('确认恢复'); await wait(()=>!dialog.open);
  check(editor.value==='修改前','restore chapter');
  click('历史版本'); click('整书'); click('整书快照'); click('保存'); await wait(()=>!dialog.open);
  edit('另一个结局'); click('历史版本'); click('整书'); await wait(()=>dialog.querySelector('select'));
  click('恢复此版本'); await Promise.resolve(); click('确认恢复'); await wait(()=>!dialog.open);
  check(editor.value==='修改前','restore book');
  check((await h.all()).some(r=>r.data.chapters?.[0]?.text==='另一个结局'),'backup before restore');
  edit('旧稿'.repeat(120)); edit('新稿');
  check((await h.all()).some(r=>r.data.text==='旧稿'.repeat(120)),'large replacement');
  dispose();
  check((await h.all()).some(r=>r.data.text==='新稿'),'leave checkpoint');
}

const browser = [process.env.CHROME_BIN, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome']
  .find(file => file && fs.existsSync(file));
test('native IndexedDB history transactions', { skip: !browser && 'set CHROME_BIN to Chromium' }, async t => {
  const profile = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'modu-test-'));
  const server = require('node:http').createServer();
  t.after(() => { server.close(); server.closeAllConnections(); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const outcome = new Promise(resolve => server.on('request', (req, res) => {
    if (req.url === '/result') {
      let text = '';
      req.on('data', chunk => { text += chunk; });
      req.on('end', () => { res.end(); resolve(text); });
    } else {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      const modules = ['reader','historyPanel','versions','editor'].map(n=>fs.readFileSync(require.resolve('../src/'+n+'.js'),'utf8')).join('\n');
      res.end(`<body><script>${source}\n${modules}\n(${exercise})().then(()=>'ok', e=>e.stack).then(body=>fetch('/result',{method:'POST',body}))</script>`);
    }
  }));
  const child = spawn(browser, ['--headless', '--disable-gpu', '--no-first-run', `--user-data-dir=${profile}`,
    `http://127.0.0.1:${server.address().port}/`], { stdio: 'ignore' });
  const exited = new Promise(resolve => child.once('close', resolve));
  let timer;
  try {
    const timeout = new Promise(resolve => { timer = setTimeout(() => resolve('timeout'), 20000); });
    assert.equal(await Promise.race([outcome, timeout, exited]), 'ok');
  } finally {
    clearTimeout(timer);
    child.kill();
    await exited;
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 6 });
  }
});

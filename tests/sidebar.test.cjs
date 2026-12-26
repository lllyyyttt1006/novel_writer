const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = name => fs.readFileSync(`${__dirname}/../src/${name}.js`, 'utf8');

test('launcher opens registered sidebar tab without a modal', () => {
  let plugin, page, opened;
  const entries = new Map();
  const react = {createElement: (_, props) => props};
  vm.runInNewContext(source('entry'), {window:{__ModuleLoader__:{load(m){plugin=m.factory(()=>react)}}}});
  plugin.apply({effect:f=>f(), sidebarRightTabs:{register:p=>page=p}, sidebarRight:{openTab:k=>opened=k},
    slots:{inject:(_,f)=>f(), register:(s,c)=>entries.set(s.name,{s,c})}});
  entries.get('conversation.composer.dock').c().onClick();
  assert.equal(opened, page.kind);
  assert.equal(entries.get('sidebar.right.pane.tab').s.key,page.id);
});

test('draft insertion guards existing text and never submits', async () => {
  const makeAsk = vm.runInNewContext(source('ai')+';makeAsk');
  const occupied = {current:true};
  const span = {};
  const calls = [];
  const actions = {captureInsertion:()=>span, insertText:(...args)=>calls.push(args)};
  const ask = makeAsk(actions, occupied);
  await assert.rejects(ask('正文'), /草稿/);
  occupied.current=false;
  await ask('正文');
  assert.deepEqual(calls,[['正文',span]]);
  actions.insertText=()=>false;
  await assert.rejects(ask('核对'), /无法编辑/);
});

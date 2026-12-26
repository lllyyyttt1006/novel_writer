const test = require('node:test')
const assert = require('node:assert/strict')
const source = require('node:fs').readFileSync(require.resolve('../src/historyPanel.js'), 'utf8')
const openHistory = require('node:vm').runInNewContext(source + '\nopenHistory')

function setup() {
  const calls = []
  const current = () => ({ name: '序', text: '新稿\n尾声' })
  const book = () => ({ name: '江', chapters: [current()], notes: [], style: '古典' })
  function element(tag, parent, text = '') {
    const node = { tag, parent, textContent: text, children: [], style: {}, selectedIndex: 0,
      get isConnected() { return !parent || parent.isConnected && parent.children.includes(this) },
      replaceChildren() { this.children = []; this.textContent = '' },
      setAttribute() {}, addEventListener(event, fn) { this[event] = fn }, focus() {}, select() {},
      querySelector() { return this.children.find(c => c.style.color) }
    }
    parent?.children.push(node)
    return node
  }
  const dialog = element('dialog')
  const all = (node = dialog) => [node, ...node.children.flatMap(all)]
  const click = text => {
    const btn = all().find(c => c.tag === 'button' && c.textContent === text)
    assert.ok(btn, text); return btn.click()
  }
  const record = { id: 7, scope: 'c', time: 100, data: { name: '序', text: '<img>\n尾声' } }
  const deps = { dialog, element, book, current, scope: whole => whole ? 'b' : 'c',
    panel() { dialog.open = true; dialog.replaceChildren() },
    action(parent, label, click) { return Object.assign(element('button', parent, label), { click }) },
    field() { return element('input', dialog) }, toast() {}, manual: whole => calls.push(whole),
    store: { list: async key => key === 'c' ? [record] : [{ ...record, scope: key, data: book() }],
      rename: (...args) => calls.push(args), remove: id => calls.push(id) },
    restore: (...args) => calls.push(args) }
  return { deps, calls, click, record, all, text: () => all().map(n => n.textContent).join(' ') }
}

test('safe preview, colored changes and confirmed scoped restore', async () => {
  const { deps, click, calls, text, all, record } = setup()
  await openHistory(deps)
  assert.match(text(), /<img>/)
  await click('对比当前稿')
  for (const [line, tone] of [['− <img>', 'error'], ['+ 新稿', 'success']]) {
    assert.ok(all().find(n => n.textContent === line).style.color.includes(tone))
  }
  await click('返回预览'); await click('恢复此版本')
  assert.deepEqual(calls, [])
  await click('确认恢复')
  assert.deepEqual(calls, [[record, false]])
})

test('late chapter result cannot replace book panel; restore failure remains visible', async () => {
  const { deps, click, calls, text } = setup()
  let reject
  const list = deps.store.list
  deps.store.list = key => key === 'c' ? new Promise((_, fail) => { reject = fail }) : list(key)
  deps.restore = async (_, whole) => { calls.push(whole); throw Error('保存失败') }
  const pending = openHistory(deps)
  await click('整书'); reject(Error('过期')); await pending
  assert.match(text(), /古典/); assert.doesNotMatch(text(), /过期/)
  await click('整书快照'); await click('恢复此版本'); await click('确认恢复')
  assert.deepEqual(calls, [true, true]); assert.match(text(), /保存失败/)
})

test('retry, name, cancel deletion and confirm deletion', async () => {
  const { deps, click, calls, all, text } = setup()
  const list = deps.store.list
  deps.store.list = async () => { throw Error('离线') }
  await openHistory(deps); assert.match(text(), /离线/)
  deps.store.list = list
  await click('重试'); await click('手动保存'); await click('命名')
  all().find(n => n.tag === 'input').value = ' 初版 '
  await click('确认命名'); await click('删除'); await click('取消')
  assert.deepEqual(calls, [false, [7, '初版']])
  await click('删除'); await click('确认删除'); assert.equal(calls.at(-1), 7)
})

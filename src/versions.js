function bindVersions(ctx) {
  const {window,node,dialog,panel,element,field,action,toast,library,book,current,save,draw,download,validBook,writable,clean} = ctx
  const uuid = () => window.crypto.randomUUID()
  const clone = data => JSON.parse(JSON.stringify(data))
  let db
  try { db = window.indexedDB } catch {}
  const store = makeHistory(db)
  const footer = node.querySelector('footer')
  const status = element('small', footer, '', 'danger')
  status.setAttribute('role','alert')
  const failed = () => { status.textContent = '历史保存失败，请导出书库备份' }
  const identify = () => {
    book().historyId ||= uuid()
    if (!current().historyId) current().historyId = uuid()
  }
  const key = (b,c) => c ? `${b.historyId}:${c.historyId}` : b.historyId
  const scope = whole => key(book(), whole ? null : current())
  let last = current(), owner = book(), dirty = false, name = last.name, text = last.text
  function write(b,c,reason,manual = false,label = '') {
    return store.put({scope:key(b,c), data:clone(c || b), reason, manual, label})
  }
  function flush(reason) {
    if (!dirty || !writable() || !clean()) return
    const target = last
    dirty = false
    write(owner,target,reason).catch(() => { if (last === target) dirty = true; failed() })
  }
  function track() {
    if (!writable()) return
    if (last !== current() || owner !== book()) {
      flush('切换前保存')
      owner = book(); last = current(); dirty = false
    } else if (last.name !== name || last.text !== text) dirty = true
    identify(); name = last.name; text = last.text
  }
  function beforeEdit(next) {
    const c = current(), old = c.text
    if (!writable() || !old || old === next) return
    let i = 0, j = 0
    while (i < old.length && old[i] === next[i]) i++
    while (j < old.length-i && j < next.length-i && old[old.length-1-j] === next[next.length-1-j]) j++
    if (old.length-i-j >= 100 || !next || (old.length >= 10 && old.length-i-j >= old.length/2)) {
      identify(); write(book(),c,'替换前备份').catch(failed)
    }
  }
  function ensure(whole = false) {
    if (whole) for (const c of book().chapters) c.historyId ||= uuid()
    if (!writable() || !save()) throw Error('请先解决书库保存问题')
  }
  function manual(whole = false) {
    panel(whole ? '创建整书快照' : '保存章节版本')
    const input = field('备注（可选）','')
    const row = element('div',dialog,'','row')
    action(row,'取消',() => dialog.close())
    const ok = action(row,'保存',async () => {
      ok.disabled = true
      try {
        ensure(whole)
        await write(book(),whole ? null : current(),whole ? '整书快照' : '手动保存',true,input.value.trim())
        if (ok.isConnected) { dialog.close(); toast('版本已保存'); status.textContent = '' }
      } catch { ok.disabled = false; element('p',row,'版本未保存，请检查本地存储。') }
    },'primary')
    input.focus()
  }
  async function restore(record,whole) {
    ensure(whole)
    const b = book(), c = current(), snapshot = JSON.stringify(b), anchor = dialog.firstChild
    const data = clone(record.data)
    if (record.scope !== scope(whole) || (whole ? !validBook(data) || data.historyId !== b.historyId :
      data.historyId !== c.historyId || typeof data.text !== 'string' || typeof data.name !== 'string')) throw Error('版本不匹配')
    await write(b,whole ? null : c,'恢复前备份',true)
    if (!writable() || !dialog.open || anchor !== dialog.firstChild || b !== book() || c !== current() || JSON.stringify(b) !== snapshot) throw Error('稿件或窗口已变化，已取消恢复')
    if (whole) library.books[library.index] = data
    else { c.name = data.name; c.text = data.text }
    if (!save()) {
      library.books[library.index] = JSON.parse(snapshot); track(); draw()
      throw Error('恢复未保存，已撤回更改')
    }
    dialog.close(); draw(); toast('已恢复，原稿保留在历史版本中')
  }
  action(footer,'历史版本',() => {
    try { ensure(); openHistory({...ctx,store,scope,restore,manual}) } catch (err) { toast(err.message) }
  })
  node.addEventListener('keydown',e => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault(); e.stopPropagation(); if (!dialog.open) manual(false)
    }
  })
  async function exportAll() {
    try {
      const copy = clone(library), ids = new Set(copy.books.map(b => b.historyId))
      copy.history = (await store.all()).filter(r => ids.has(r.scope.split(':')[0]))
      download('墨渡完整书库.json',JSON.stringify(copy),'application/json')
    } catch { toast('完整备份失败，请先导出普通书库') }
  }
  function remap(books,history) {
    const ids = new Map()
    for (const b of books) {
      const old = b.historyId
      b.historyId = uuid()
      if (old) ids.set(old,b.historyId)
    }
    return history.map(({scope,data,time,reason,label,manual}) => {
      const [id,c,extra] = scope.split(':')
      if (!ids.has(id) || extra !== undefined || !Number.isFinite(time) || typeof reason !== 'string' || typeof label !== 'string' || typeof manual !== 'boolean') throw Error()
      if (c) {
        if (data.historyId !== c || typeof data.name !== 'string' || typeof data.text !== 'string') throw Error()
      } else {
        if (!validBook(data) || data.historyId !== id) throw Error()
        data.historyId = ids.get(id)
      }
      return {scope:ids.get(id)+(c ? ':'+c : ''),data,time,reason,label,manual}
    })
  }
  const timer = window.setInterval(() => flush('自动保存'),300000)
  return {track,beforeEdit,exportAll,remap,importRows:rows => store.importRows(rows),dispose() {
    window.clearInterval(timer); flush('离开前保存')
  }}
}

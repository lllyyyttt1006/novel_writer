function openHistory({ dialog, panel, element, action, field, book, current, store, scope, restore, manual, toast }, whole = false) {
  const row = parent => element('div', parent, '', 'row wrap')
  const title = record => [new Date(record.time).toLocaleString(), record.manual ? '手动' : '自动', record.label || record.reason].filter(Boolean).join(' · ')
  const chapterText = chapter => [chapter.volume, chapter.name].filter(Boolean).join(' · ') + '\n' + chapter.text
  function manuscript(data) {
    if (!whole) return chapterText(data)
    const names = new Map(data.chapters.filter(c => c.noteId).map(c => [c.noteId, c.name]))
    return [`《${data.name}》`, ...data.chapters.map(chapterText), '文风\n' + data.style, '资料库', ...data.notes.map(n => {
      const range = n.chapterId ? names.get(n.chapterId) || '章节已删除' : '全书'
      return `${n.category || '其他'} · ${range} · ${n.include ? '引用' : '不引用'}\n${chapterText(n)}`
    })].join('\n\n')
  }

  // Align unchanged paragraphs in order without a quadratic matrix for long books.
  function compare(parent, before, after) {
    if (before === after) return element('p', parent, '内容与当前稿一致。', 'quiet')
    const old = before.split('\n'), next = after.split('\n'), positions = new Map()
    for (let i = next.length - 1; i >= 0; i--) {
      if (!positions.has(next[i])) positions.set(next[i], [])
      positions.get(next[i]).push(i)
    }
    const blocks = []
    function add(type, line) {
      if (blocks.at(-1)?.type !== type) blocks.push({ type, lines: [] })
      blocks.at(-1).lines.push(type + ' ' + line)
    }
    let cursor = 0
    for (const line of old) {
      const matches = positions.get(line)
      while (matches?.length && matches.at(-1) < cursor) matches.pop()
      if (!matches?.length) { add('−', line); continue }
      const index = matches.pop()
      while (cursor < index) add('+', next[cursor++])
      add(' ', line); cursor++
    }
    while (cursor < next.length) add('+', next[cursor++])
    for (const { type, lines } of blocks) {
      const block = element('div', parent, lines.join('\n'))
      if (type === ' ') continue
      block.style.color = type === '+' ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-state-error-primary)'
      block.style.background = 'color-mix(in srgb,currentColor 9%,transparent)'
    }
    const change = parent.querySelector('div[style]')
    if (change) parent.scrollTop = change.offsetTop - 40
  }

  async function show(selected) {
    panel('版本历史')
    const tabs = row(dialog)
    const live = () => dialog.open && tabs.isConnected
    const error = element('div', dialog)
    error.setAttribute('role', 'alert')
    error.style.color = 'var(--dsw-alias-state-error-primary)'
    let busy = false, key
    function button(parent, text, fn, cls) {
      const control = action(parent, text, async () => {
        if (busy || !live() || !control.isConnected) return
        busy = true
        error.textContent = ''
        try { await fn() }
        catch (e) { if (live()) error.textContent = e.message || String(e) }
        finally { busy = false }
      }, cls)
      return control
    }
    for (const [label, value] of [['本章', false], ['整书', true]]) {
      button(tabs, label, () => { whole = value; return show() }, whole === value ? 'active' : '').setAttribute('aria-pressed', String(whole === value))
    }
    element('span', tabs, '', 'fill')
    button(tabs, whole ? '整书快照' : '手动保存', () => manual(whole), 'primary')
    button(tabs, '关闭', () => dialog.close())
    const status = element('p', dialog, '正在读取版本…', 'quiet')
    try {
      key = scope(whole)
      const records = await store.list(key)
      if (!live()) return
      if (key !== scope(whole)) throw Error('作品或章节已切换，请重新打开历史。')
      const active = whole ? book() : current()
      status.textContent = `${active.name} · ${records.length ? records.length + ' 个版本' : '暂无历史版本'}`
      if (!records.length) return
      const select = element('select', dialog)
      select.setAttribute('aria-label', '选择历史版本')
      for (const record of records) element('option', select, title(record)).selected = record.id === selected
      const area = element('div', dialog)
      let diff = false
      function preview() {
        if (busy || !live()) return
        area.replaceChildren()
        const record = records[select.selectedIndex]
        const actions = row(area)
        const toggle = button(actions, '', () => { diff = !diff; render() }, 'active')
        button(actions, '命名', () => confirmAction('命名'))
        button(actions, '删除', () => confirmAction('删除'), 'danger')
        button(actions, '恢复此版本', () => confirmAction('恢复'), 'primary')
        const hint = element('p', area, '', 'quiet')
        const paper = element('div', area)
        paper.style.cssText = 'position:relative;max-height:38vh;overflow:auto;white-space:pre-wrap;padding:12px;background:var(--dsw-alias-bg-layer-1);font:16px/1.9 SimSun,serif'
        const text = manuscript(record.data)
        function render() {
          toggle.textContent = diff ? '返回预览' : '对比当前稿'
          paper.replaceChildren()
          paper.scrollTop = 0
          hint.textContent = diff ? '− 历史稿中删去的内容　+ 当前稿中新增的内容' : '历史稿预览 · 只读'
          if (diff) compare(paper, text, manuscript(active))
          else paper.textContent = text
        }
        render()
        function confirmAction(kind) {
          select.disabled = true
          area.replaceChildren()
          element('p', area, title(record))
          const input = kind === '命名' ? field('版本名称', record.label || '') : null
          if (input) { input.focus(); input.select() }
          else element('p', area, kind === '删除' ? '永久删除这个版本？删除后无法找回。' :
            `将先保存当前稿，再覆盖${whole ? '整本作品（包括目录、正文、文风和资料）' : '当前章节'}。确认恢复？`)
          const controls = row(dialog)
          button(controls, '取消', () => show(record.id))
          button(controls, '确认' + kind, async () => {
            if (scope(whole) !== key || record.scope !== key) throw Error('版本范围已改变，请重新打开历史。')
            if (kind === '恢复') return restore(record, whole)
            if (input) {
              if (!input.value.trim()) throw Error('请输入版本名称。')
              await store.rename(record.id, input.value.trim())
            } else await store.remove(record.id)
            if (live()) { toast('已' + kind); return show(record.id) }
          }, kind === '删除' ? 'danger' : 'primary')
        }
      }
      select.addEventListener('change', preview)
      preview()
    } catch (e) {
      if (!live()) return
      status.textContent = '读取版本失败：' + (e.message || String(e))
      button(dialog, '重试', () => show(selected))
    }
  }
  return show()
}

// UTF-16 offsets match textarea.selectionStart, including supplementary characters.
function readerSegments(text, from = 0, to = text.length) {
  const ranges = []
  let start = from, end = from
  function emit() {
    const part = text.slice(start, end)
    if (part.trim()) ranges.push({ start: start + part.length - part.trimStart().length, end: start + part.trimEnd().length })
    start = end
  }
  while (end < to) {
    const c = text[end++]
    if (/[。！？!?…\n]/u.test(c) || (c === '.' && /\s/.test(text[end]))) {
      while (end < to && /[。！？!?…”’」』"）]/.test(text[end])) end++
      emit()
    } else if (end - start >= 140 && !/[\uD800-\uDBFF]/.test(c)) emit()
  }
  emit()
  return ranges
}

function readerVoiceAllowed(voice, online) {
  return voice?.localService === true || (online === true && voice?.localService === false)
}

function readerVoices(synth, online = false) {
  return (synth?.getVoices() || []).filter(v => readerVoiceAllowed(v, online))
    .sort((a, b) => Number(/^zh/i.test(b.lang)) - Number(/^zh/i.test(a.lang)))
}

// Cancellation may fire onend or onerror asynchronously; only the current utterance can advance.
function readerTransport(synth, Utterance) {
  let active = null
  function cancel() {
    if (!active) return
    active = null
    synth.cancel()
  }
  function play(text, voice, rate, volume, done, fail, online = false, onWord) {
    cancel()
    if (!readerVoiceAllowed(voice, online) || !Utterance || !synth) return fail('音色不可用，请刷新音色或改用本地语音')
    if (synth.speaking || synth.pending || synth.paused) return fail('朗读服务忙，请先结束其他朗读')
    try {
      const u = new Utterance(text)
      u.voice = voice
      u.lang = voice.lang
      u.rate = rate
      u.volume = volume
      active = u
      u.onboundary = e => { if (active === u && e.name === 'word') onWord?.(e.charIndex) }
      u.onend = () => { if (active === u) { active = null; done() } }
      u.onerror = e => { if (active === u) { active = null; fail('朗读失败：' + e.error) } }
      synth.speak(u)
    } catch {
      active = null
      fail('无法启动朗读，请更换本地音色')
    }
  }
  return {play, cancel}
}

// Keep the speaking sentence in the viewport, without scrolling the chat panel.
function readerScrollPosition(scroll, height, top, bottom) {
  const margin = height * 0.12
  if (top >= margin && bottom <= height - margin) return scroll
  const space = Math.max(0, height - (bottom - top))
  return Math.max(0, scroll + top - Math.min(space / 2, height * 0.32))
}

// A textarea cannot style arbitrary text ranges. During playback render the
// same text as selectable spans without changing the author's edit selection.
function readerPage(editor, follow) {
  const doc = editor.ownerDocument, win = doc.defaultView
  const page = doc.createElement('div')
  page.className = 'reading-page'
  page.tabIndex = 0
  page.setAttribute('aria-label', '朗读正文 · 停止朗读后可编辑')
  let marks = [], active = null, frame, word = 0
  function sync() {
    if (!active || !follow.checked) return
    const viewport = page.getBoundingClientRect()
    let rect = active.getBoundingClientRect()
    if (rect.height > viewport.height && word > 0 && word < active.textContent.length) {
      const range = doc.createRange()
      range.setStart(active.firstChild, word)
      range.setEnd(active.firstChild, word + 1)
      rect = range.getBoundingClientRect()
    }
    page.scrollTop = readerScrollPosition(page.scrollTop, viewport.height, rect.top - viewport.top, rect.bottom - viewport.top)
  }
  function schedule() {
    win.cancelAnimationFrame(frame)
    frame = win.requestAnimationFrame(sync)
  }
  const resize = win.ResizeObserver && new win.ResizeObserver(schedule)
  function font() {
    page.style.font = win.getComputedStyle(editor).font
    page.style.letterSpacing = win.getComputedStyle(editor).letterSpacing
    schedule()
  }
  const style = new win.MutationObserver(font)
  function open(text, ranges) {
    const fragment = doc.createDocumentFragment()
    let offset = 0
    marks = ranges.map(({start, end}) => {
      const mark = doc.createElement('span')
      mark.textContent = text.slice(start, end)
      fragment.append(text.slice(offset, start), mark)
      offset = end
      return mark
    })
    fragment.append(text.slice(offset))
    page.replaceChildren(fragment)
    const scroll = editor.scrollTop
    font()
    editor.after(page)
    editor.hidden = true
    page.scrollTop = scroll
    resize?.observe(page)
    style.observe(editor, {attributes:true, attributeFilter:['style']})
  }
  function show(index) {
    active?.removeAttribute('aria-current')
    active = marks[index]; word = 0
    active.setAttribute('aria-current','true')
    schedule()
  }
  function close() {
    if (!page.parentNode) return
    win.cancelAnimationFrame(frame)
    resize?.disconnect(); style.disconnect()
    const scroll = page.scrollTop
    page.remove(); page.replaceChildren(); marks = []; active = null
    editor.hidden = false
    editor.scrollTop = scroll
  }
  follow.onchange = schedule
  return {open, show, close, boundary(pos) { word = pos; schedule() }}
}

function mountReader(node, {editor, book, current, go, toast}) {
  const doc = node.ownerDocument, win = doc.defaultView
  const synth = win.speechSynthesis
  const audio = readerTransport(synth, win.SpeechSynthesisUtterance)
  const launch = doc.createElement('button')
  launch.textContent = '朗读'
  launch.className = 'pill'
  launch.setAttribute('aria-expanded', 'false')
  const tools = node.querySelector('.tools')
  tools.insertBefore(launch, tools.querySelector('#polish'))
  const bar = doc.createElement('div')
  bar.className = 'reader'; bar.hidden = true
  bar.innerHTML = `<style>
    .reading-page{flex:1;min-height:0;width:100%;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;padding:6px 4px 120px 0;scrollbar-width:thin;overscroll-behavior:contain}
    .reading-page [aria-current]{color:var(--dsw-alias-label-primary);background:color-mix(in srgb,var(--ink) 22%,var(--paper));border-radius:3px;box-shadow:inset 0 -2px var(--ink);box-decoration-break:clone}
    .reader{flex:none;background:var(--paper);border-top:1px solid var(--border);padding:8px 16px;font-size:13px;max-height:min(36vh,40%);overflow:auto}
    .reader .row{gap:5px 9px}.reader button,.reader select{padding:5px 8px}.reader label{display:flex;align-items:center;gap:4px;white-space:nowrap}
    .reader input{accent-color:var(--ink);width:auto;padding:0}.reader input[type=range]{width:82px}.reader #readVoice{max-width:200px}
    .reader #readLine{color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.reader progress{width:100%;height:4px;accent-color:var(--ink);display:block;margin:5px 0}
    .reader details{margin-top:5px}.reader summary{color:var(--ink);cursor:pointer;overflow-wrap:anywhere}.reader #readConsent{background:var(--dsw-alias-bg-layer-1);padding:8px;margin-block:6px}.reader #readHint{margin:5px 0}
    @container(max-width:720px){.reader{padding:6px}.reader .row{gap:3px}.reader button,.reader select{padding:4px 6px}}
  </style>
  <div class="row"><b id="readState" role="status"></b><span id="readLine" class="fill"></span><button id="readClose" aria-label="关闭朗读">关闭</button></div>
  <progress id="readProgress" value="0" max="1" aria-label="朗读进度"></progress>
  <div class="row wrap"><select id="readScope" aria-label="朗读范围"><option value="resume">上次位置</option><option value="whole">整章</option><option value="cursor">从光标</option><option value="selection">仅选段</option></select>
  <button id="readPrev">上章</button><button id="readBack">上句</button><button class="primary" id="readToggle">开始朗读</button><button id="readForward">下句</button><button id="readNext">下章</button><button id="readStop">停止</button>
  <label><input type="checkbox" checked id="readFollow">跟随</label></div>
  <details><summary id="readSettings">音色与设置</summary>
  <div class="row wrap"><select id="readVoice" aria-label="朗读音色"></select><button id="readTest">试听</button><button id="readRefresh">刷新音色</button>
  <button id="readNetwork" aria-expanded="false">更多联网音色</button></div>
  <div id="readConsent" hidden>选用联网音色时，浏览器会将朗读文字交给外部语音服务，可能包括后续章节。请勿发送私密稿件。仅使用浏览器提供的音色，无需密钥；可用性、费用政策取决于浏览器服务商。<div class="row wrap"><button class="primary" id="readAllow">本次允许联网</button><button id="readDecline">仅本地</button></div></div>
  <p id="readHint" class="quiet"></p>
  <div class="row wrap">
  <label>速度<select id="readRate">${[0.7,0.85,1,1.2,1.5,2].map(n=>`<option ${n===1?'selected':''} value="${n}">${n}×</option>`).join('')}</select></label>
  <label>音量<input id="readVolume" type="range" min="0" max="1" step="0.05" value="1"></label>
  <label><input type="checkbox" id="readAuto">自动下章</label>
  <select id="readTimer" aria-label="定时停止"><option value="0">不定时</option><option value="5">5 分钟</option><option value="15">15 分钟</option><option value="30">30 分钟</option><option value="60">60 分钟</option></select></div></details>`
  node.append(bar)
  const $ = id => bar.querySelector('#read' + id)
  const page = readerPage(editor, $('Follow'))
  let online = false, testing = false, voices = []
  function selectedVoice() { return voices[$('Voice').selectedIndex] }
  let ranges = [], index = 0, paused = false, source, snapshot, scope, timer, deadline = 0, alive = true
  const key = 'novel-writer:modu:reader:v1'
  function identity() { return JSON.stringify([book().name, book().index, current().name, editor.value.length]) }
  function offset() {
    try {
      const saved = JSON.parse(win.localStorage.getItem(key))
      if (saved?.id === identity() && Number.isInteger(saved.pos) && saved.pos >= 0 && saved.pos < editor.value.length) return saved.pos
    } catch { /* Position is optional; blocked storage must not prevent playback. */ }
    return 0
  }
  function remember(pos) {
    if (scope === 'selection') return
    try { win.localStorage.setItem(key, JSON.stringify({id:identity(),pos})) } catch { /* best effort */ }
  }
  function render() {
    const running = ranges.length > 0
    const voice = selectedVoice()
    const mode = voice?.localService === false ? '联网' : '本地'
    $('Settings').textContent = `音色与设置 · ${voice ? mode + ' · ' + voice.name : '选择或刷新音色'}`
    $('Test').textContent = testing ? '停止试听' : '试听'
    $('Test').disabled = !voice || (running && !paused)
    $('Toggle').textContent = !running ? '开始朗读' : paused ? '继续' : '暂停'
    $('Toggle').disabled = !voice && (!running || paused)
    $('Scope').disabled = running
    $('Stop').disabled = !running && !testing
    $('Back').disabled = !running || !index
    $('Forward').disabled = !running || index >= ranges.length-1
    $('Prev').disabled = !book().index
    $('Next').disabled = book().index >= book().chapters.length-1
    $('State').textContent = testing ? '试听中' : running ? `${paused?'已暂停':mode+'朗读'} · ${index+1}/${ranges.length}` : mode+'朗读'
    $('Progress').max = ranges.length || 1
    $('Progress').value = running ? index+1 : 0
    $('Line').textContent = running ? snapshot.slice(ranges[index].start, ranges[index].end) : voice ? '停止后可编辑正文' : '请展开音色与设置'
  }
  function refresh() {
    const menu = $('Voice'), old = menu.value
    menu.replaceChildren()
    voices = win.SpeechSynthesisUtterance ? readerVoices(synth, online) : []
    const remote = voices.filter(v=>!v.localService).length
    for (const v of voices) {
      const id = JSON.stringify([v.localService, v.voiceURI, v.name, v.lang])
      menu.add(new win.Option(`${v.localService?'本地':'联网'} · ${v.name} · ${v.lang}`, id))
    }
    if (!voices.length) menu.add(new win.Option('暂无音色',''))
    if (old && Array.from(menu.options).some(opt=>opt.value===old)) menu.value = old
    else if (old && (ranges.length || testing)) { stop(); toast('原音色已不可用，请重新选择') }
    $('Network').textContent = online ? '关闭联网音色' : '更多联网音色'
    $('Hint').textContent = `本地 ${voices.length - remote} 种` + (online ? ` · 联网 ${remote} 种` : ' · 未开启联网') +
      (online && !remote ? '。当前浏览器未提供联网音色，可尝试在支持在线语音的浏览器中打开 DSH。' : !voices.length ? '。请安装系统语音包或刷新音色。' : '。暂停后可试听。')
    render()
  }
  function clearTimer() { win.clearTimeout(timer); deadline = 0 }
  function stop() {
    audio.cancel(); clearTimer(); testing = false; page.close()
    ranges = []; index = 0; paused = false; source = snapshot = undefined
    if (alive && !bar.hidden) render()
  }
  function fail(reason) { stop(); toast(reason) }
  function schedule(end) {
    clearTimer()
    const minutes = Number($('Timer').value)
    if (!minutes) return
    deadline = end || Date.now() + minutes * 60000
    timer = win.setTimeout(()=>fail('已按定时设置停止朗读'),Math.max(0,deadline-Date.now()))
  }
  function speak() {
    if (!alive || !ranges.length) return
    if (source !== current() || editor.value !== snapshot) return fail('章节已变化，朗读已停止')
    if (deadline && Date.now() >= deadline) return fail('已按定时设置停止朗读')
    const {start,end} = ranges[index]
    render(); remember(start)
    page.show(index)
    if (paused) return
    const voice = selectedVoice()
    audio.play(snapshot.slice(start,end), voice, Number($('Rate').value), Number($('Volume').value), () => {
      if (source !== current() || editor.value !== snapshot) return stop()
      if (index + 1 < ranges.length) { index++; speak(); return }
      remember(0)
      if (scope !== 'selection' && $('Auto').checked && !$('Next').disabled) change(1)
      else { stop(); toast('朗读完成') }
    }, fail, online, page.boundary)
  }
  function begin(which, expires) {
    stop(); source = current(); snapshot = editor.value; scope = which
    const start = which === 'resume' ? offset() : which === 'whole' ? 0 : editor.selectionStart
    const end = which === 'selection' ? editor.selectionEnd : snapshot.length
    ranges = readerSegments(snapshot,start,end)
    if (!ranges.length) return fail(which === 'selection' ? '请先在正文中选中文字' : '没有可朗读的文字')
    page.open(snapshot, ranges)
    schedule(expires); speak()
  }
  function change(delta) {
    const target = book().index + delta, resume = ranges.length && !paused, expires = deadline
    if (!book().chapters[target]) return
    stop(); go(target); render()
    if (resume && book().index === target) begin('whole',expires)
  }
  function consent(show) {
    $('Consent').hidden = !show
    $('Network').setAttribute('aria-expanded', String(show))
  }
  function close() { stop(); online = false; consent(false); bar.hidden = true; launch.setAttribute('aria-expanded','false') }
  launch.onclick = () => {
    if (!bar.hidden) return close()
    bar.hidden = false; launch.setAttribute('aria-expanded','true'); refresh()
    $('Scope').value = editor.selectionStart !== editor.selectionEnd ? 'selection' : 'resume'
  }
  $('Toggle').onclick = () => {
    testing = false
    if (!ranges.length) return begin($('Scope').value)
    paused = !paused
    if (paused) { audio.cancel(); render() } else speak()
  }
  $('Back').onclick = () => { if (index>0) { index--; speak() } }
  $('Forward').onclick = () => { if (index+1<ranges.length) { index++; speak() } }
  $('Prev').onclick = () => change(-1)
  $('Next').onclick = () => change(1)
  $('Refresh').onclick = refresh
  $('Network').onclick = () => {
    if (online) { stop(); online = false; refresh() }
    else consent($('Consent').hidden)
  }
  $('Allow').onclick = () => { online = true; consent(false); refresh() }
  $('Decline').onclick = () => consent(false)
  $('Test').onclick = () => {
    if (testing) { audio.cancel(); testing = false; render(); return }
    testing = true; render()
    function finish() { testing = false; render() }
    audio.play('远处的灯塔亮了起来，海风里藏着一封信。', selectedVoice(), Number($('Rate').value), Number($('Volume').value), finish, error => { finish(); toast(error) }, online)
  }
  $('Timer').onchange = () => { if (ranges.length) schedule() }
  $('Stop').onclick = stop
  $('Close').onclick = close
  for (const id of ['Voice','Rate','Volume']) $(id).onchange = () => {
    if (testing) { testing = false; audio.cancel() }
    if (ranges.length && !paused) speak()
    else render()
  }
  synth?.addEventListener('voiceschanged',refresh)
  editor.addEventListener('input',stop)
  return {stop,dispose(){
    alive = false; stop(); synth?.removeEventListener('voiceschanged',refresh)
    editor.removeEventListener('input',stop); launch.remove(); bar.remove()
  }}
}

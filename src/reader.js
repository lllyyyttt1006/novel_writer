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

function readerVoices(synth) {
  return (synth?.getVoices() || []).filter(v => v.localService === true)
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
  function play(text, voice, rate, volume, done, fail) {
    cancel()
    if (voice?.localService !== true || !Utterance) return fail('没有可用的本地语音')
    if (synth.speaking || synth.pending || synth.paused) return fail('朗读服务忙，请先结束其他朗读')
    try {
      const u = new Utterance(text)
      u.voice = voice
      u.lang = voice.lang
      u.rate = rate
      u.volume = volume
      active = u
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

function mountReader(node, {editor, book, current, go, toast}) {
  const doc = node.ownerDocument, win = doc.defaultView
  const synth = win.speechSynthesis
  const audio = readerTransport(synth, win.SpeechSynthesisUtterance)
  const launch = doc.createElement('button')
  launch.textContent = '朗读'
  launch.className = 'pill'
  launch.setAttribute('aria-expanded', 'false')
  node.querySelector('.tools').insertBefore(launch, node.querySelector('#polish'))
  const bar = doc.createElement('div')
  bar.className = 'reader'; bar.hidden = true
  bar.innerHTML = `<style>
    .reader{flex:none;background:var(--paper);border-top:1px solid var(--border);padding:8px 16px;font-size:13px;max-height:36vh;overflow:auto}
    .reader .row{gap:5px 9px}.reader button,.reader select{padding:5px 8px}.reader label{display:flex;align-items:center;gap:4px;white-space:nowrap}
    .reader input{accent-color:var(--ink);width:auto;padding:0}.reader input[type=range]{width:82px}.reader #readVoice{max-width:200px}
    .reader #readLine{color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.reader progress{width:100%;height:4px;accent-color:var(--ink);display:block;margin:5px 0}
    @container(max-width:720px){.reader{padding:6px}.reader .row{gap:3px}}
  </style>
  <div class="row"><b id="readState" role="status"></b><span id="readLine" class="fill"></span><button id="readClose" aria-label="关闭朗读">关闭</button></div>
  <progress id="readProgress" value="0" max="1" aria-label="朗读进度"></progress>
  <div class="row wrap"><select id="readScope" aria-label="朗读范围"><option value="resume">上次位置</option><option value="whole">整章</option><option value="cursor">从光标</option><option value="selection">仅选段</option></select>
  <button id="readPrev">上章</button><button id="readBack">上句</button><button class="primary" id="readToggle">开始朗读</button><button id="readForward">下句</button><button id="readNext">下章</button><button id="readStop">停止</button>
  <select id="readVoice" aria-label="本地音色"></select><button id="readRefresh" title="重新加载本地音色">刷新音色</button>
  <label>速度<select id="readRate">${[0.7,0.85,1,1.2,1.5,2].map(n=>`<option ${n===1?'selected':''} value="${n}">${n}×</option>`).join('')}</select></label>
  <label>音量<input id="readVolume" type="range" min="0" max="1" step="0.05" value="1"></label>
  <label><input type="checkbox" id="readAuto">自动下章</label><label><input type="checkbox" checked id="readFollow">跟随</label>
  <select id="readTimer" aria-label="定时停止"><option value="0">不定时</option><option value="5">5 分钟</option><option value="15">15 分钟</option><option value="30">30 分钟</option><option value="60">60 分钟</option></select></div>`
  node.append(bar)
  const $ = id => bar.querySelector('#read' + id)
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
    $('Toggle').textContent = !running ? '开始朗读' : paused ? '继续' : '暂停'
    $('Toggle').disabled = !$('Voice').value && (!running || paused)
    $('Scope').disabled = running
    $('Stop').disabled = !running
    $('Back').disabled = !running || !index
    $('Forward').disabled = !running || index >= ranges.length-1
    $('Prev').disabled = !book().index
    $('Next').disabled = book().index >= book().chapters.length-1
    $('State').textContent = running ? `${paused?'已暂停':'朗读中'} · ${index+1}/${ranges.length}` : '本地朗读'
    $('Progress').max = ranges.length || 1
    $('Progress').value = running ? index+1 : 0
    $('Line').textContent = running ? snapshot.slice(ranges[index].start, ranges[index].end) : $('Voice').value ? '仅使用本机音色 · 上次位置默认从章首开始' : '未发现本地音色，请安装系统语音包或刷新音色'
  }
  function refresh() {
    const menu = $('Voice'), old = menu.value
    menu.replaceChildren()
    const voices = win.SpeechSynthesisUtterance ? readerVoices(synth) : []
    for (const v of voices) menu.add(new win.Option(v.name + ' · ' + v.lang, v.voiceURI || v.name))
    if (!voices.length) menu.add(new win.Option('无本地音色',''))
    if (voices.some(v => (v.voiceURI || v.name) === old)) menu.value = old
    render()
  }
  function clearTimer() { win.clearTimeout(timer); deadline = 0 }
  function stop() {
    audio.cancel(); clearTimer()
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
    if ($('Follow').checked) {
      // Keep the original selection intact for editing and AI actions. Show the highlighted sentence in the player.
      editor.scrollTop = Math.max(0, editor.scrollHeight * start / snapshot.length - editor.clientHeight * 0.35)
    }
    if (paused) return
    const voice = readerVoices(synth).find(v => (v.voiceURI || v.name) === $('Voice').value)
    audio.play(snapshot.slice(start,end), voice, Number($('Rate').value), Number($('Volume').value), () => {
      if (source !== current() || editor.value !== snapshot) return stop()
      if (index + 1 < ranges.length) { index++; speak(); return }
      remember(0)
      if (scope !== 'selection' && $('Auto').checked && !$('Next').disabled) change(1)
      else { stop(); toast('朗读完成') }
    }, fail)
  }
  function begin(which, expires) {
    stop(); source = current(); snapshot = editor.value; scope = which
    const start = which === 'resume' ? offset() : which === 'whole' ? 0 : editor.selectionStart
    const end = which === 'selection' ? editor.selectionEnd : snapshot.length
    ranges = readerSegments(snapshot,start,end)
    if (!ranges.length) return fail(which === 'selection' ? '请先在正文中选中文字' : '没有可朗读的文字')
    schedule(expires); speak()
  }
  function change(delta) {
    const target = book().index + delta, resume = ranges.length && !paused, expires = deadline
    if (!book().chapters[target]) return
    stop(); go(target); render()
    if (resume && book().index === target) begin('whole',expires)
  }
  function close() { stop(); bar.hidden = true; launch.setAttribute('aria-expanded','false') }
  launch.onclick = () => {
    if (!bar.hidden) return close()
    bar.hidden = false; launch.setAttribute('aria-expanded','true'); refresh()
    $('Scope').value = editor.selectionStart !== editor.selectionEnd ? 'selection' : 'resume'
  }
  $('Toggle').onclick = () => {
    if (!ranges.length) return begin($('Scope').value)
    paused = !paused
    if (paused) { audio.cancel(); render() } else speak()
  }
  $('Back').onclick = () => { if (index>0) { index--; speak() } }
  $('Forward').onclick = () => { if (index+1<ranges.length) { index++; speak() } }
  $('Prev').onclick = () => change(-1)
  $('Next').onclick = () => change(1)
  $('Refresh').onclick = refresh
  $('Timer').onchange = () => { if (ranges.length) schedule() }
  $('Stop').onclick = stop
  $('Close').onclick = close
  for (const id of ['Voice','Rate','Volume']) $(id).onchange = () => { if (ranges.length && !paused) speak() }
  synth?.addEventListener('voiceschanged',refresh)
  editor.addEventListener('input',stop)
  return {stop,dispose(){
    alive = false; stop(); synth?.removeEventListener('voiceschanged',refresh)
    editor.removeEventListener('input',stop); launch.remove(); bar.remove()
  }}
}

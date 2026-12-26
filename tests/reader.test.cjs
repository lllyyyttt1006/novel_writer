const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const { readerSegments, readerVoices, readerTransport, readerScrollPosition } = vm.runInNewContext(fs.readFileSync(require.resolve('../src/reader.js'), 'utf8')+'\n({readerSegments,readerVoices,readerTransport,readerScrollPosition})')

test('Chinese and English punctuation, selection bounds and decimal points',()=>{
  const text = '甲 “去哪儿？！”\n\n去码头。\nAt 3.2. Yes! 乙'
  const slices = Array.from(readerSegments(text,2,text.length-1),s=>text.slice(s.start,s.end))
  assert.deepEqual(slices,['“去哪儿？！”','去码头。','At 3.2.','Yes!'])
  assert.equal(readerSegments('  \n\n').length,0)
})
test('long unpunctuated passages retain supplementary characters',()=>{
  const text='雨'.repeat(139)+'🌧'+'风'.repeat(142)
  const slices=Array.from(readerSegments(text),s=>text.slice(s.start,s.end))
  assert.equal(slices.join(''),text);assert.equal(slices.length,3);assert.ok(slices[0].endsWith('🌧'))
})
test('voices may load later; strictly local voices only, Chinese first',()=>{
  let list=[]; const synth={getVoices:()=>list}
  assert.equal(readerVoices(synth).length,0)
  list=[{lang:'zh',localService:false},{lang:'zh'},{lang:'en',localService:true},{lang:'zh-CN',localService:true}]
  assert.deepEqual(readerVoices(synth).map(v=>v.lang),['zh-CN','en'])
})
test('explicit local voice, rate and volume; canceled callbacks cannot advance',()=>{
  const queue=[],errors=[];let ended=0
  const synth={speak:u=>queue.push(u),cancel:()=>queue.at(-1).onerror({error:'canceled'})}
  const audio=readerTransport(synth,class {constructor(text){this.text=text}})
  const voice={lang:'zh-CN',localService:true}
  const play=v=>audio.play('渡口',v,1.2,0.5,()=>ended++,msg=>errors.push(msg))
  play({localService:false});assert.equal(queue.length,0);assert.equal(errors.length,1)
  play(voice);play(voice);assert.equal(queue[0].voice,voice);assert.equal(queue[0].rate,1.2);assert.equal(queue[0].volume,0.5)
  queue[0].onend();assert.equal(ended,0);queue[1].onend();assert.equal(ended,1);assert.equal(errors.length,1)
  play(voice);audio.cancel();queue[2].onend();assert.equal(ended,1)
})
test('online voices require explicit consent, unknown origins stay excluded',()=>{
  const local = {lang:'zh-CN',localService:true}, online = {lang:'zh-HK',localService:false}, missing = {lang:'zh'}
  const spoken=[], errors=[]
  const synth = {getVoices:()=>[local,online,missing],speak:u=>spoken.push(u),cancel(){}}
  const api = readerTransport(synth,class {})
  const play=(v,consent)=>api.play('朗读',v,1,1,()=>{},err=>errors.push(err),consent)
  assert.deepEqual(readerVoices(synth,true),[local,online])
  assert.deepEqual(readerVoices(synth,'true'),[local])
  play(online,false);play(missing,true);play(online,'true')
  assert.equal(spoken.length,0);assert.equal(errors.length,3)
  play(online,true); assert.equal(spoken[0].voice,online)
  play(online,false);assert.equal(spoken.length,1)
})
test('word progress from a canceled utterance cannot move the new highlight',()=>{
  const spoken=[], positions=[]
  const api = readerTransport({speak:u=>spoken.push(u),cancel(){}},class {})
  const play=()=>api.play('新的朗读内容',{localService:true},1,1,()=>{},assert.fail,false,pos=>positions.push(pos))
  play();play()
  spoken[0].onboundary({name:'word',charIndex:1})
  spoken[1].onboundary({name:'word',charIndex:2})
  spoken[1].onend()
  spoken[1].onboundary({name:'word',charIndex:3})
  assert.deepEqual(positions,[2])
})
test('scroll uses visible line boxes rather than text length or upstream whitespace',()=>{
  assert.equal(readerScrollPosition(340,200,40,130),340)
  assert.equal(readerScrollPosition(340,200,380,400),656)
  assert.equal(readerScrollPosition(340,200,-100,-70),176)
  assert.equal(readerScrollPosition(0,200,0,30),0)
  assert.equal(readerScrollPosition(220,200,70,360),290)
  assert.equal(readerScrollPosition(220,200,100,270),305)
})

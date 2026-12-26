const {test} = require('node:test')
const assert = require('node:assert/strict')
const src = require('node:fs').readFileSync(require.resolve('../src/editor.js'),'utf8')
const extract = (from, until) => {
  const start = src.indexOf(from), end = src.indexOf(until, start)
  assert.ok(start >= 0 && end > start)
  return src.slice(start,end)
}
const {decodeNovel,parseNovel,exportNovel,validBook,fresh,suggestType} = require('node:vm').runInNewContext([
  extract('const chapter =','let library ='),
  extract('function decodeNovel(',"click('files'"),
  '({decodeNovel,parseNovel,exportNovel,validBook,fresh,suggestType})'
].join('\n'),{TextDecoder})

test('suggest edit-friendly categories for imported notes',()=>{
  assert.deepEqual(['故事大纲','第八章细纲','人物设定','世界观资料','线索','未分类'].map(suggestType), ['全书大纲','章节细纲','人物设定','世界观','伏笔','其他'])
})
test('UTF-8 BOM, CRLF and GBK-compatible Chinese byte sequences',()=>{
  assert.equal(decodeNovel(Buffer.from('\ufeff书名\r\n正文')).text,'书名\n正文')
  const bytes = Buffer.from('d6d0cec4','hex')
  assert.equal(decodeNovel(bytes).text,'中文')
  assert.equal(decodeNovel(bytes,'gb18030').text,'中文')
  assert.throws(()=>decodeNovel(bytes,'utf-8'))
  assert.throws(()=>decodeNovel(Buffer.from([0xff])))
})
test('parse TXT volumes, consecutive chapter titles and a preface',()=>{
  const b=parseNovel('《雾港》\n序言\n第一卷 雾\n第一章 甲\n第二章 乙\n　　正文\n第二卷 潮\n第3回\n尾声','旧稿')
  assert.equal(b.name,'雾港')
  assert.equal(b.chapters.length,4)
  assert.equal(b.chapters[0].text,'序言')
  assert.equal(b.chapters[1].text,'')
  assert.equal(b.chapters[2].volume,'第一卷 雾')
  assert.equal(b.chapters[2].text,'　　正文')
  assert.equal(b.chapters[3].volume,'第二卷 潮')
  assert.ok(validBook({...fresh(b.name),chapters:b.chapters}))
})
test('MD and TXT preserve chapter body, title and volume with numbered headings',()=>{
  const b=parseNovel('# 长夜\n## 第一卷\n### 第1章 雾\n甲\n\n乙\n### 第2章 海\n潮','新书')
  assert.equal(b.name,'长夜'); assert.equal(b.chapters.length,2)
  for (const md of [true,false]) assert.deepEqual(parseNovel(exportNovel(b,md),'fallback'),b)
})
test('arbitrary Markdown headings, fenced code and unstructured text',()=>{
  const b=parseNovel('## 前言\n```\n## 示例\n```\n## 尾声\n晚安','笔记')
  assert.equal(b.name,'笔记'); assert.equal(b.chapters.length,2)
  assert.equal(b.chapters[0].text,'```\n## 示例\n```')
  assert.deepEqual(parseNovel(exportNovel(b,true),'fallback'),b)
  assert.equal(parseNovel(exportNovel(b,false),'fallback').chapters.length,2)
  assert.equal(parseNovel('只有一段','随笔').chapters[0].text,'只有一段')
})

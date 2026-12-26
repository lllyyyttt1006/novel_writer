const test = require('node:test');
const assert = require('node:assert/strict');
const source = require('node:fs').readFileSync(require.resolve('../src/editor.js'),'utf8');
// Exercise the shipped data helpers independently of the browser renderer.
function fragment(from,to){
  const a=source.indexOf(from), b=source.indexOf(to,a);
  assert.ok(a>=0 && b>a);
  return source.slice(a,b);
}
const model = require('node:vm').runInNewContext(fragment('const chapter =','let library =')+'\n({fresh,chapter,validBook})');
test('two chapters and reference flags survive JSON round trip',()=>{
  const b=model.fresh('渡口');
  b.chapters[0].text='序言';
  b.chapters.push(model.chapter('雨夜','一\r\n二')); b.index=1;
  b.notes.push({name:'人物',text:'沈砚',include:false});
  const saved=JSON.parse(JSON.stringify(b));
  assert.ok(model.validBook(saved));
  assert.deepEqual(saved.chapters.map(c=>c.text),['序言','一\n二']);
  assert.equal(saved.notes[0].include,false);
  assert.ok(!model.validBook({...saved,index:4}));
  assert.ok(!model.validBook({...saved,notes:[{name:'坏数据'}]}));
});
function compose(b){
  return require('node:vm').runInNewContext([
    fragment('const chapter =','let library ='),
    fragment('const instructions =',"for (const [id, kind]"), 'task'
  ].join('\n'),{book:()=>b,current:()=>b.chapters[b.index],editor:{selectionStart:1,selectionEnd:2}});
}
test('polish includes selection, generate ignores it; excluded notes stay private',()=>{
  const b=model.fresh('渡口'); b.chapters[0].text='甲乙丙';
  b.notes=[{name:'人物',text:'沈砚',include:true},{name:'隐藏',text:'秘密',include:false}];
  const task=compose(b);
  const prompt=task('润色'); assert.match(prompt,/"目标选段": "乙"/);assert.match(prompt,/沈砚/);assert.doesNotMatch(prompt,/秘密/);
  assert.doesNotMatch(task('生成本章'), /目标选段|秘密/);
});
test('plot checks only include global and chapter-linked notes after backup and rename',()=>{
  const b=model.fresh('雾港');
  b.chapters=[{name:'第一章',text:'归航',noteId:'a'},{name:'第二章',text:'渡船',noteId:'b'}];
  b.notes=[{name:'主线',text:'寻亲',include:true,category:'全书大纲'},
    {name:'甲',text:'初遇',include:true,category:'章节细纲',chapterId:'a'},
    {name:'乙',text:'回家',include:true,category:'章节细纲',chapterId:'b'}];
  const copy=JSON.parse(JSON.stringify(b)); assert.ok(model.validBook(copy));
  copy.chapters[0].name='更名';const task=compose(copy);
  assert.match(task('核对剧情'),/全书大纲[\s\S]*章节细纲[\s\S]*初遇/);
  assert.doesNotMatch(task('核对剧情'),/回家/);
  copy.chapters.shift();assert.doesNotMatch(task('核对剧情'),/初遇/);
  assert.match(task('核对剧情'),/回家/);
  copy.notes=[];assert.throws(()=>task('核对剧情'),/勾选/);
});

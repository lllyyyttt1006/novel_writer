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
test('selection and reference boundaries for polish and continuation',()=>{
  const b=model.fresh('渡口'); b.chapters[0].text='甲乙丙';
  b.notes=[{name:'人物',text:'沈砚',include:true},{name:'隐藏',text:'秘密',include:false}];
  const inputs={mode:{value:'润色'},query:{value:'缩写'}};
  const task=require('node:vm').runInNewContext(fragment('const instructions =',"click('preview'")+'\ntask',{
    book:()=>b,current:()=>b.chapters[0],editor:{selectionStart:1,selectionEnd:2},$:key=>inputs[key]
  });
  const r=task();assert.equal(r.base.slice(r.start,r.end),'乙');assert.match(r.prompt,/沈砚/);assert.doesNotMatch(r.prompt,/秘密/);
  inputs.mode.value='续写';const c=task();assert.equal(c.start,3);assert.equal(c.end,3);
});

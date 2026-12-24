const assert = require('node:assert/strict');
const test = require('node:test');
const plugin = require('../bundle/index.js');
function invoke(events, route = {model:'example'}, rawInput='测试改稿') {
  let command;
  plugin.apply({commands:{register(c){command=c}},llm:{async *stream(input){
    assert.equal(input.messages[0].content[0].text, rawInput);
    assert.equal(input.sessionId,'test');
    yield* events;
  }}});
  assert.equal(command.name,'novel-write');
  assert.equal(command.recordInput,false);
  return command.handler({agent:{id:'test',model:{current:()=>route}},signal:new AbortController().signal,rawInput});
}
test('finalized text replaces partial deltas; reasoning is not manuscript text',async()=>{
  const result = await invoke([
    {type:'text-delta',index:1,text:'墨'},
    {type:'block-end',index:0,block:{type:'thinking',text:'hidden'}},
    {type:'block-end',index:1,block:{type:'text',text:'墨渡'}},
    {type:'finish',reason:{kind:'stop'}}]);
  assert.deepEqual(result,{kind:'success',text:'墨渡'});
});
for(const kind of ['max-tokens','aborted','error',null])test(`reject partial draft: ${kind}`,async()=>{
  const events=[{type:'text-delta',index:0,text:'不完整'}];
  if(kind)events.push({type:'finish',reason:{kind}});
  assert.equal((await invoke(events)).kind,'error');
});
test('missing model and empty request produce actionable failures',async()=>{
  assert.match((await invoke([],null)).text,/选择模型/);
  assert.match((await invoke([],undefined,' ')).text,/输入/);
});

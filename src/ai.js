function makeAsk(ctx, props) {
  const sessionId = props.sessionId;
  return async function ask(prompt) {
    if (!sessionId) throw new Error('请先打开一个 DSH 会话。');
    if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('请输入创作要求。');
    const reply = await ctx.remote.commands.execute(sessionId, '/novel-write ' + prompt, []);
    if (!reply.ok) throw new Error('调用写作服务失败：' + reply.error.code);
    const result = reply.value?.result;
    if (!result) throw new Error('墨渡写作命令未加载，请检查插件是否已启用。');
    if (result.kind !== 'success') throw new Error(result.text || '写作请求失败。');
    if (!result.text?.trim()) throw new Error('模型没有返回正文。');
    return result.text;
  };
}

'use strict';

exports.inject = ['commands', 'llm'];
exports.apply = function apply(ctx) {
  ctx.commands.register({
    name: 'novel-write',
    description: '墨渡：使用当前会话模型生成小说候选文本',
    input: { hint: '创作要求与参考资料' },
    recordInput: false,
    async handler({ agent, rawInput, signal }) {
      const fail = text => ({ kind: 'error', text });
      const prompt = rawInput.trim();
      if (!prompt) return fail('请输入创作要求。');
      const route = agent.model.current();
      if (!route) return fail('请先在当前 DSH 会话中选择模型。');
      const blocks = new Map();
      let finish;
      try {
        const chunks = ctx.llm.stream({
          ...route,
          sessionId: agent.id,
          signal,
          messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
        });
        for await (const chunk of chunks) {
          if (chunk.type === 'text-delta') {
            blocks.set(chunk.index, (blocks.get(chunk.index) || '') + chunk.text);
          } else if (chunk.type === 'block-end' && chunk.block.type === 'text') {
            // Full blocks replace deltas at the same index, never duplicate them.
            blocks.set(chunk.index, chunk.block.text);
          } else if (chunk.type === 'finish') {
            finish = chunk.reason.kind;
          }
        }
      } catch {
        return fail(signal.aborted ? '写作请求已取消。' : '模型连接失败，请检查 DSH 模型配置与网络。');
      }
      if (signal.aborted || finish === 'aborted') return fail('写作请求已取消。');
      if (finish === 'max-tokens') return fail('回复超出模型输出限制，请分段生成。');
      if (finish !== 'stop') return fail('模型未正常完成，请检查模型配置或缩短输入后重试。');
      const text = [...blocks.entries()].sort(([a], [b]) => a - b).map(([, value]) => value).join('');
      if (!text.trim()) return fail('模型没有返回正文。');
      return { kind: 'success', text };
    },
  });
};

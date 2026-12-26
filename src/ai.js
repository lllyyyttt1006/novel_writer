function makeAsk(actions, occupied) {
  return async function ask(prompt) {
    if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('请输入创作要求。');
    if (occupied.current) throw new Error('对话框已有草稿，请先发送或清空，再带入资料。');
    if (!actions?.insertText(prompt, actions.captureInsertion())) {
      throw new Error('对话框暂时无法编辑，请稍后重试。');
    }
  };
}

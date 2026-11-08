// 只保留本次旅程，不落盘；裁剪时不拆散 user / assistant 消息对。
function createConversation() {
  let sessionId, history, scene;
  function clear() {
    sessionId = `mini-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    history = [];
    scene = {};
  }
  clear();
  return {
    clear,
    snapshot() {
      return { sessionId, ...scene, history: history.map((message) => ({ ...message })) };
    },
    record(input, reply, scenery) {
      const user = input.trim().slice(0, 500),
        assistant = reply.trim().slice(0, 2000);
      if (!user || !assistant) return;
      if (scenery) scene = { visual: scenery.visual, audio: scenery.audio };
      history.push(
        { role: "user", content: user, status: "complete" },
        { role: "assistant", content: assistant, status: "complete" },
      );
      while (
        history.length > 16 ||
        history.reduce((sum, message) => sum + message.content.length, 0) > 8000
      )
        history.splice(0, 2);
    },
  };
}
module.exports = { createConversation, conversation: createConversation() };

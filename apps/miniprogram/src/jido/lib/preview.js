const { EMOTION_VISUAL } = require("./content");
function previewResponse(turn) {
  return {
    visual: EMOTION_VISUAL[turn.emotion] || turn.visual || "lamp-light",
    segments: [
      { text: "听见了。此刻的感受，不必急着解释，也不用独自撑着。", phase: "empathy" },
      { text: "致虚极，守静笃。", phase: "quote", source: "《道德经》第十六章" },
      {
        text: "这句话不是催你立刻平静。只是邀请你，暂时给自己留一点空隙。不必在这一刻解决所有事情。",
        phase: "interpretation",
      },
    ],
  };
}
module.exports = { previewResponse };

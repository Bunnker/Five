const { loadTypography } = require("./typography");
const { createVoiceInput } = require("./voice-input");
// 功能模块自持状态，宿主无需改 App 或借出 globalData 字段。
const state = { turn: null, continueSay: false };
let initialized = false,
  voiceInput;
function initialize(platform) {
  if (!initialized) {
    initialized = true;
    loadTypography(platform);
  }
}
function getVoiceInput(platform) {
  if (!voiceInput) voiceInput = createVoiceInput(platform);
  return voiceInput;
}
module.exports = { state, initialize, getVoiceInput };

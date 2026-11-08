const SCENES = ["water-flow", "rain", "singing-bowl", "wind", "morning-birds", "moonlight"];
const VISUAL_AUDIO = {
  creek: "water-flow",
  "rain-leaf": "rain",
  "lamp-light": "wind",
  "ink-mountain": "singing-bowl",
  "mist-path": "wind",
  "forest-dawn": "morning-birds",
  moonlight: "moonlight",
};
function createSoundscape(platform, callbacks) {
  const audio = platform.createInnerAudioContext();
  audio.autoplay = false;
  audio.loop = true;
  audio.volume = 0.16;
  let disposed = false,
    enabled = false,
    scene;
  audio.onPlay(() => {
    if (!disposed && !enabled) audio.pause();
  });
  audio.onError(() => {
    if (!disposed) {
      enabled = false;
      audio.pause();
      callbacks.error("环境声暂时没有接上，可以继续安静地练习。");
    }
  });
  return {
    start(id) {
      if (disposed) return;
      if (!SCENES.includes(id)) {
        enabled = false;
        audio.pause();
        callbacks.error("这段环境声还未准备好。");
        return;
      }
      if (id !== scene) {
        scene = id;
        audio.src = `/jido/assets/audio/${id}.m4a`;
      }
      enabled = true;
      audio.play();
    },
    duck(speaking) {
      if (!disposed) audio.volume = speaking ? 0.045 : 0.16;
    },
    pause() {
      enabled = false;
      if (!disposed) audio.pause();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      enabled = false;
      audio.stop();
      audio.destroy();
    },
  };
}
module.exports = { createSoundscape, VISUAL_AUDIO, SCENES };

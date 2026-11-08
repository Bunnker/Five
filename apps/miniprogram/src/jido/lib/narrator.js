/** 一个页面一个播放器；只有实际 onPlay 才通知文字换段。 */
function createNarrator(platform, baseUrl, callbacks, options = {}) {
  const audio = platform.createInnerAudioContext(),
    fs = platform.getFileSystemManager();
  audio.autoplay = false;
  audio.volume = 0.8;
  const prefix = `${platform.env.USER_DATA_PATH}/jido-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const queue = [],
    files = new Set(),
    tasks = new Set();
  let current = null,
    ended = false,
    disposed = false,
    stopped = false,
    paused = !!options.paused,
    sequence = 0,
    completed = false,
    timer,
    lastPlaybackTime = 0;
  function notifyPlaying(value) {
    if (callbacks.playing) callbacks.playing(value);
  }
  function remove(path) {
    files.delete(path);
    fs.unlink({ filePath: path, fail: () => console.warn("[jido-tts] 临时音频未能删除") });
  }
  function watch(playback) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (disposed || stopped || paused) return;
      if (playback) fail();
      else if (callbacks.waiting) callbacks.waiting();
    }, 8000);
  }
  function fail() {
    if (disposed || stopped) return;
    stopped = true;
    clearTimeout(timer);
    audio.stop();
    notifyPlaying(false);
    tasks.forEach((task) => task.abort());
    tasks.clear();
    files.forEach(remove);
    callbacks.error("朗读暂时没接上，可以继续看文字。");
  }
  function advance() {
    if (disposed || stopped || paused || current) return;
    const next = queue[0];
    if (!next) {
      clearTimeout(timer);
      if (ended && !completed) {
        completed = true;
        callbacks.complete();
      }
      return;
    }
    if (next.failed) {
      fail();
      return;
    }
    if (options.manual && !next.released) return;
    if (!next.path) {
      watch(false);
      return;
    }
    current = queue.shift();
    lastPlaybackTime = 0;
    audio.src = current.path;
    watch(true);
    audio.play();
    prepare();
  }
  function prepare() {
    queue.slice(0, current ? 1 : 2).forEach((item) => {
      if (disposed || stopped || item.requested) return;
      item.requested = true;
      // 预取失败记在对应句子上，不能掐断当前仍在播放的完整句。
      const unavailable = () => {
        if (!disposed && !stopped) {
          item.failed = true;
          advance();
        }
      };
      const task = platform.request({
        url: `${baseUrl.replace(/\/$/, "")}/api/v1/tts/synth`,
        method: "POST",
        data: { text: item.text },
        responseType: "arraybuffer",
        timeout: 25000,
        header: { "content-type": "application/json" },
        success(res) {
          if (disposed || stopped) return;
          if (res.statusCode !== 200 || !res.data || !res.data.byteLength) {
            unavailable();
            return;
          }
          const mime = String(
            (res.header || {})["Content-Type"] || (res.header || {})["content-type"] || "",
          );
          if (!/audio\/(mpeg|mp3|wav|x-wav|wave)/i.test(mime)) {
            unavailable();
            return;
          }
          const path = `${prefix}-${sequence++}.${/mpeg|mp3/i.test(mime) ? "mp3" : "wav"}`;
          fs.writeFile({
            filePath: path,
            data: res.data,
            success() {
              if (disposed || stopped) {
                remove(path);
                return;
              }
              files.add(path);
              item.path = path;
              advance();
            },
            fail: unavailable,
          });
        },
        fail: unavailable,
        complete() {
          tasks.delete(task);
        },
      });
      tasks.add(task);
    });
  }
  audio.onPlay(() => {
    if (disposed) return;
    if (stopped) {
      audio.stop();
      return;
    }
    if (paused) {
      audio.pause();
      return;
    }
    // 起播后仍检查播放进度，避免没有 onEnded/onError 的静默卡顿永久占住队列。
    lastPlaybackTime = audio.currentTime || 0;
    watch(true);
    if (current) {
      notifyPlaying(true);
      callbacks.started(current);
    }
  });
  audio.onEnded(() => {
    if (disposed || stopped || !current) return;
    clearTimeout(timer);
    const segment = current;
    current = null;
    remove(segment.path);
    notifyPlaying(false);
    if (callbacks.segmentEnded) callbacks.segmentEnded(segment);
    prepare();
    advance();
  });
  audio.onError(fail);
  if (audio.onWaiting)
    audio.onWaiting(() => {
      if (!paused) watch(true);
    });
  if (audio.onTimeUpdate)
    audio.onTimeUpdate(() => {
      if (!paused && current && audio.currentTime > lastPlaybackTime) {
        lastPlaybackTime = audio.currentTime;
        watch(true);
      }
    });
  return {
    append(segment) {
      if (!disposed && !stopped) {
        completed = false;
        queue.push({ ...segment });
        prepare();
        advance();
      }
    },
    end() {
      ended = true;
      advance();
    },
    playNext() {
      if (queue[0]) queue[0].released = true;
      paused = false;
      advance();
    },
    pause() {
      paused = true;
      clearTimeout(timer);
      if (!disposed) audio.pause();
      notifyPlaying(false);
    },
    resume() {
      paused = false;
      if (!disposed && !stopped) {
        if (current) {
          watch(true);
          audio.play();
        } else advance();
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(timer);
      tasks.forEach((task) => task.abort());
      tasks.clear();
      audio.stop();
      audio.destroy();
      notifyPlaying(false);
      files.forEach(remove);
    },
  };
}
module.exports = { createNarrator };

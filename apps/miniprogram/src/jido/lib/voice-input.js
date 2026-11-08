const { isServiceUrl } = require("./service-url");

/** RecorderManager 没有 off 监听接口：App 生命周期只创建一次，事件交给当前租约。 */
function createVoiceInput(platform) {
  const recorder = platform.getRecorderManager(),
    fs = platform.getFileSystemManager();
  let active = null;
  function publish(s, state) {
    if (active === s && !s.done) s.callbacks.state(state);
  }
  function remove(path) {
    if (path)
      fs.unlink({ filePath: path, fail: () => console.warn("[jido-asr] 临时录音未能删除") });
  }
  function finish(s, error) {
    if (active !== s || s.done) return;
    s.done = true;
    clearTimeout(s.timer);
    if (s.socket) s.socket.close();
    if (s.requested && !s.stopped) recorder.stop();
    else active = null;
    s.queue.length = 0;
    s.callbacks.state("idle");
    if (error) s.callbacks.error(error);
  }
  function deadline(s, ms, message) {
    clearTimeout(s.timer);
    s.timer = setTimeout(() => finish(s, message), ms);
  }
  function pump(s) {
    if (active !== s || s.done || s.sending) return;
    const frame = s.queue.shift();
    if (!frame && (!s.sealed || s.stopSent)) return;
    const data = frame || "stop";
    if (!frame) s.stopSent = true;
    s.sending = true;
    s.socket.send({
      data,
      success() {
        if (active !== s || s.done) return;
        s.sending = false;
        if (frame) s.queuedBytes -= frame.byteLength;
        pump(s);
      },
      fail() {
        finish(s, "语音连接中断了，已识别的文字还在，可以继续打字。");
      },
    });
  }
  function enqueue(s, buffer) {
    if (s.done || !buffer.byteLength) return;
    if (buffer.byteLength % 2 || s.queuedBytes + buffer.byteLength > 128000) {
      finish(s, "语音传输没有跟上，请稍后重试或继续打字。");
      return;
    }
    s.bytes += buffer.byteLength;
    s.queuedBytes += buffer.byteLength;
    s.queue.push(buffer);
    pump(s);
  }
  recorder.onStart(() => {
    const s = active;
    if (!s) return;
    if (s.done || s.stopRequested) {
      recorder.stop();
      return;
    }
    publish(s, "recording");
  });
  recorder.onFrameRecorded(({ frameBuffer }) => {
    const s = active;
    if (s && !s.sealed && !s.stopped) enqueue(s, frameBuffer);
  });
  recorder.onStop(({ tempFilePath }) => {
    const s = active;
    // RecorderManager 为宿主共享实例，空闲时的文件不属于当前模块。
    if (!s) return;
    s.stopped = true;
    if (s.done) {
      remove(tempFilePath);
      active = null;
      return;
    }
    publish(s, "finishing");
    deadline(s, 10000, "语音整理超时了，已识别的文字还在，可以继续打字。");
    // 停止时以完整 PCM 文件补齐不足 frameSize 的尾部，不能用延时猜测末帧到达。
    fs.readFile({
      filePath: tempFilePath,
      success({ data }) {
        remove(tempFilePath);
        if (active !== s || s.done) return;
        if (!(data instanceof ArrayBuffer) || data.byteLength < s.bytes) {
          finish(s, "录音没有完整保存，请继续打字或重试。");
          return;
        }
        enqueue(s, data.slice(s.bytes));
        s.sealed = true;
        pump(s);
      },
      fail() {
        remove(tempFilePath);
        finish(s, "录音没有完整保存，请继续打字或重试。");
      },
    });
  });
  recorder.onError(() => {
    const s = active;
    if (s) {
      s.stopped = true;
      if (s.done) active = null;
      else finish(s, "没有录到声音，请检查麦克风授权，或继续打字。");
    }
  });
  recorder.onInterruptionBegin(() => {
    if (active) finish(active, "录音被中断了，已识别的文字还在。准备好后可以再说。");
  });
  return {
    start(baseUrl, callbacks) {
      if (active) {
        callbacks.error("上一段录音正在结束，请稍后再试。");
        return;
      }
      if (!isServiceUrl(platform, baseUrl)) {
        callbacks.error("语音服务尚未配置，可以先用文字说。");
        return;
      }
      const s = {
        callbacks,
        queue: [],
        bytes: 0,
        queuedBytes: 0,
        final: "",
        partial: "",
        done: false,
      };
      active = s;
      publish(s, "preparing");
      deadline(s, 15000, "语音没有准备好，可以先用文字说。");
      function connect() {
        if (active !== s || s.done) return;
        const socket = platform.connectSocket({
          url: `${baseUrl.replace(/^http/, "ws").replace(/\/$/, "")}/api/v1/asr/stream`,
          fail() {
            finish(s, "语音连接没有接上，可以先用文字说。");
          },
        });
        s.socket = socket;
        socket.onOpen(() => {
          if (active === s && !s.done) deadline(s, 6000, "语音连接没有接上，可以先用文字说。");
        });
        socket.onMessage(({ data }) => {
          if (active !== s || s.done) return;
          let event;
          try {
            event = JSON.parse(data);
          } catch {
            finish(s, "语音回应没有读完整，可以继续打字。");
            return;
          }
          if (event.type === "ready" && !s.requested) {
            s.requested = true;
            deadline(s, 65000, "录音已结束，请检查文字或再试一次。");
            recorder.start({
              duration: 60000,
              sampleRate: 16000,
              numberOfChannels: 1,
              format: "PCM",
              frameSize: 4,
            });
          }
          if (
            (event.type === "partial" || event.type === "final") &&
            typeof event.text === "string"
          ) {
            if (event.type === "final") {
              s.final += event.text;
              s.partial = "";
            } else s.partial = event.text;
            callbacks.text((s.final + s.partial).slice(0, 500));
          }
          if (event.type === "error") finish(s, "语音识别暂时没有接上，可以继续打字。");
          if (event.type === "complete")
            finish(
              s,
              (s.final + s.partial).trim() ? "" : "没有听清这一句，可以再说一次，或用文字写下来。",
            );
        });
        socket.onClose(() => {
          if (active === s && !s.done)
            finish(s, "语音连接中断了，已识别的文字还在，可以继续打字。");
        });
        socket.onError(() => finish(s, "语音连接没有接上，可以先用文字说。"));
      }
      function authorize() {
        if (active !== s || s.done) return;
        platform.authorize({
          scope: "scope.record",
          success: connect,
          fail() {
            finish(s, "尚未获得麦克风授权，可以先用文字说。");
          },
        });
      }
      if (typeof platform.requirePrivacyAuthorize === "function")
        platform.requirePrivacyAuthorize({
          success: authorize,
          fail() {
            finish(s, "尚未获得录音授权，可以先用文字说。");
          },
        });
      else authorize();
    },
    stop() {
      const s = active;
      if (!s || s.done || s.stopRequested) return;
      if (!s.requested) {
        finish(s);
        return;
      }
      s.stopRequested = true;
      publish(s, "finishing");
      deadline(s, 10000, "语音整理超时了，已识别的文字还在，可以继续打字。");
      recorder.stop();
    },
    cancel() {
      if (active) finish(active);
    },
  };
}
module.exports = { createVoiceInput };

const { isServiceUrl } = require("./service-url");

function createDecoder(onEvent) {
  let pending = [],
    text = "";
  function consume() {
    let match;
    while ((match = /\r?\n\r?\n/.exec(text))) {
      const block = text.slice(0, match.index);
      text = text.slice(match.index + match[0].length);
      let event = "message";
      const data = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
      }
      if (data.length) onEvent(event, JSON.parse(data.join("\n")));
    }
  }
  return {
    push(buffer) {
      const bytes = pending.concat(Array.from(new Uint8Array(buffer)));
      let i = 0;
      for (; i < bytes.length;) {
        const first = bytes[i];
        const size =
          first < 128
            ? 1
            : first >= 194 && first <= 223
              ? 2
              : first <= 239 && first >= 224
                ? 3
                : first >= 240 && first <= 244
                  ? 4
                  : 0;
        if (!size) throw new Error("无效的 UTF-8 响应");
        if (i + size > bytes.length) break;
        let point = first & (size === 1 ? 127 : size === 2 ? 31 : size === 3 ? 15 : 7);
        for (let j = 1; j < size; j++) {
          if ((bytes[i + j] & 192) !== 128) throw new Error("无效的 UTF-8 响应");
          point = point * 64 + (bytes[i + j] & 63);
        }
        if (
          point > 0x10ffff ||
          (point >= 0xd800 && point <= 0xdfff) ||
          (size > 1 && point < [0, 0, 128, 2048, 65536][size])
        )
          throw new Error("无效的 UTF-8 响应");
        text += String.fromCodePoint(point);
        i += size;
      }
      pending = bytes.slice(i);
      consume();
    },
    end() {
      if (pending.length) throw new Error("响应在文字中间断开");
      if (text.trim()) {
        text += "\n\n";
        consume();
      }
    },
  };
}

function requestJourney(platform, baseUrl, turn, callbacks) {
  if (!isServiceUrl(platform, baseUrl))
    throw new Error("请配置 HTTPS 服务；本机 HTTP 仅供开发者工具的开发版使用");
  let cancelled = false,
    finished = false,
    chunked = false;
  const turnId = `mini-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const decoder = createDecoder((event, data) => {
    if (cancelled || finished || data.turn_id !== turnId) return;
    if (event === "error") throw new Error("回应没有完整收到，请重试。");
    if (event === "done") {
      if (data.status !== "complete") throw new Error("回应没有完整收到，请重试。");
      finished = true;
    }
    callbacks.event(event, data);
  });
  const fail = (error) => {
    if (!cancelled) {
      cancelled = true;
      callbacks.error(error.message || "连接没有接上，请稍后再试。");
    }
  };
  const task = platform.request({
    url: `${baseUrl.replace(/\/$/, "")}/api/v1/journey`,
    method: "POST",
    enableChunked: true,
    responseType: "arraybuffer",
    timeout: 30000,
    header: { "content-type": "application/json", accept: "text/event-stream" },
    data: {
      session_id: turn.sessionId || turnId,
      turn_id: turnId,
      act: "confession",
      intent: "perspective",
      user_input: {
        type: "text",
        content: turn.text,
        ...(turn.emotion ? { emotion_hint: turn.emotion } : {}),
      },
      history: turn.history || [],
    },
    success(res) {
      if (cancelled) return;
      try {
        if (res.statusCode !== 200) throw new Error("服务暂不可用，请稍后再试。");
        if (!chunked && res.data) decoder.push(res.data);
        decoder.end();
        if (!finished) throw new Error("回应中途断开，请重试。");
      } catch (e) {
        fail(e);
      }
    },
    fail() {
      fail(new Error("连接没有接上，请稍后再试。"));
    },
  });
  task.onChunkReceived(({ data }) => {
    if (cancelled) return;
    chunked = true;
    try {
      decoder.push(data);
    } catch (e) {
      fail(e);
      task.abort();
    }
  });
  return () => {
    cancelled = true;
    task.abort();
  };
}
module.exports = { createDecoder, requestJourney };

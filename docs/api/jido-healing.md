# JIDO 疗愈前端需要的后端契约

- 来源：维护者提供的 `JIDO-wechat-tab-2026-10-30(1).zip` 内 `API.md`，2026-11-07 纳入 Five 仓库。
- 状态：保留原包要求的外部 JIDO 服务协议，尚未取得真实服务地址，未进行真实服务联调。此文档不表示 Five 后端或 `openapi.yaml` 已实现这些接口。
- 客户端配置：[config.js](../../apps/miniprogram/src/jido/config.js)，默认 `preview: true`、`apiBaseUrl: ""`。接入说明见[模块 README](../../apps/miniprogram/src/jido/README.md)，验证边界见[本轮记录](../reviews/2026-11-07-healing-tab-integration.md)。
- JIDO 不继承 Five 登录凭证。若外部服务需要鉴权，应另行确认 HTTP 与 WebSocket 的统一协议；不得直接复用 Five token，也不得在小程序中保存供应商密钥。

交付包仅包含前端。本文件用于主体方／后端同事核对已有服务，不能把假服务的固定结果当作真实 AI 联调成功。供应商密钥只放在后端；浏览器版旧 wisdom_segment 协议不满足当前前端需求。

所有 HTTP 地址基于 `apps/miniprogram/src/jido/config.js` 的 apiBaseUrl，使用 HTTPS；语音识别使用同域名 WSS。当前客户端没有额外鉴权头。如果主体后端需要 token，须在 HTTP 与 WebSocket 两个入口一起核对鉴权接法，不把供应商密钥塞入前端。

## 一次倾诉与后续回应

`POST /api/v1/journey`，请求 JSON，响应 `text/event-stream`。

```json
{
  "session_id": "同次旅程保持不变",
  "turn_id": "每次请求独立",
  "act": "confession",
  "intent": "perspective",
  "user_input": { "type": "text", "content": "今天有些焦虑。", "emotion_hint": "anxiety" },
  "history": []
}
```

user_input.content 非空且最多 500 字。emotion_hint 可省略，原生入口当前使用 anxiety／sadness／loneliness／workPressure／confusion／insomnia。history 仅包含用户主动续说时已确认的 user／assistant 完整消息对，每条有 role、content、status（complete），最多 16 条且共 8000 字；user 最多 500 字，assistant 最多 2000 字。

SSE 每条 data 为 JSON，必须携带匹配请求的 turn_id，事件以空行分隔：

```text
event: scene_directive
data: {"turn_id":"本轮ID","visual":"creek","audio":"water-flow"}

event: reply_delta
data: {"turn_id":"本轮ID","text":"听见了，先让自己歇一歇。","phase":"empathy"}

event: quote
data: {"turn_id":"本轮ID","text":"致虚极，守静笃。","source":"《道德经》第十六章"}

event: reply_delta
data: {"turn_id":"本轮ID","text":"这不是催你立刻平静，而是留出一点空隙。","phase":"interpretation"}

event: done
data: {"turn_id":"本轮ID","status":"complete"}
```

phase 可表达承接、共情、安慰和解读，当前使用 acknowledgment／empathy／comfort／interpretation。引文不合适时可以省略 quote；有引文必须确保原文与出处可靠。连续回复不一定重复发送 scene_directive，客户端会保留前轮物景；新场景须在客户端白名单内，不能传任意资源 URL。白名单见 `apps/miniprogram/src/jido/lib/content.js`、`apps/miniprogram/src/jido/lib/soundscape.js` 和场景组件。

危机响应可先发 `safety_alert`，data.category 为 crisis；客户端停止普通朗读与环境声、隐藏引文／转练习等普通入口，只显示后续安全回应。失败可发 error 事件，或 done.status 为 failed；缺少完整 done、HTTP 非 200、连接截断均视为失败，不用示例答案掩盖。

## 朗读

`POST /api/v1/tts/synth`，JSON 请求：

```json
{ "text": "这一段需要原样朗读的文字。" }
```

HTTP 200 返回完整音频二进制，Content-Type 为 audio/wav 或 audio/mpeg。不要返回 base64 JSON、供应商临时 URL 或未封装的 PCM。客户端会预合成并按次序播放，文字由对应音频真正 onPlay 驱动；单请求超时后可转为文字阅读。

## 语音倾诉

`WSS /api/v1/asr/stream`：

```text
server -> {"type":"ready"}
client -> binary: 16kHz / mono / signed 16-bit little-endian PCM
server -> {"type":"partial","text":"尚未完成的一句"}
server -> {"type":"final","text":"一句完整结果。"}
client -> binary: 剩余 PCM 尾部
client -> "stop"
server -> {"type":"final","text":"排空后的最后一句。"}
server -> {"type":"complete"}
```

partial 替换当前临时句，final 追加一条已完成句，不应重复发送同一句 final。客户端 ready 后才启动录音，停止时补发尾部并排空发送队列，再发送 stop；服务端须在 complete／close 前排空最终结果。error 事件与未正常完成就关闭连接会回到文字输入；前端不会展示供应商原始异常或自动送出识别文本。

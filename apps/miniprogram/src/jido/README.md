# JIDO 疗愈分包

本目录来自维护者提供的 `JIDO-wechat-tab-2026-10-30(1).zip`，原包 SHA-256 为 `6d86b9061bf479bc3f5a52e5debbc22532ac345703088b16b1d3513d09e66ad2`。2026-11-07 按维护者要求接入 Five 微信小程序，入口位于现有日历旁的“疗愈”标签。

## 结构与修改边界

Five 的主入口继续使用 `pages/today/index` 的 `screenName=healing` 自绘标签。“我的”页也可进入疗愈。本目录作为普通分包，承载表达、回应、呼吸、解忧引导和静心抄写页面；主页面导航与账号由 Five 管理。

适配保留原包 JavaScript、WXML、WXSS 和静态内容，主要调整返回宿主的路径、分包构建、宿主样式适配、字体复用及声音与录音生命周期。JavaScript 按文件保留 CommonJS 模块，避免独立打包页面时复制 `runtime` 和 `conversation` 单例。资源来源记录位于 `assets/audio/provenance.json` 与 `assets/scapes/provenance.json`。

标题复用 Five 已内嵌字体，正文使用系统宋体，不加入原包交接目录中的大字体文件，不请求第三方字体服务。本文件是维护说明，现有构建只复制明确列出的运行时扩展名，`README.md` 不进入小程序产物。

## 配置与可用范围

[config.js](config.js) 默认配置如下：

```js
module.exports = {
  preview: true,
  apiBaseUrl: "",
  hostHome: "/pages/today/index?section=healing",
};
```

- `preview: true`：倾诉回应明确展示为静态示例，录音识别和语音朗读不调用外部服务；本地呼吸、文字引导、环境声和抄写可独立使用。
- `apiBaseUrl`：真实 JIDO 服务的 HTTPS 地址。仅在服务实现并核对[外部 API 契约](../../../../docs/api/jido-healing.md)、配置 request/socket 合法域名及录音隐私能力后，才关闭 `preview` 联调。当前未提供真实服务地址，Five 后端也没有实现这些接口。
- `hostHome`：直接打开分包且没有宿主返回栈时使用。正常从疗愈标签进入时，返回已有宿主页，保留其页面上下文。

JIDO 保持匿名入口，不因访问自动登录或申请录音。录音由用户点击后申请所需权限；HTTP 与 WebSocket 请求不继承 Five 会话凭证，不接入供应商密钥。倾诉历史仅保存在当前疗愈会话内存中，离开旅程后清理，不写入 Five 账号资料或公共穿搭缓存。

静心抄写使用独立本机存储键 `jido.mini.inkworks.v1`，最多保存 20 份笔迹数据。当前没有作品列表、删除整理、相册导出或跨设备同步；保存成功仅表示数据已写入本机存储，不表示生成了可导出的图片。

## 验证与交接

从仓库根目录运行 `pnpm mini:build`，在微信开发者工具打开 `apps/miniprogram/dist`。疗愈内容不依赖 Five 今日接口成功，正常开发构建即可调试本地练习与示例回应。普通构建的主包和 JIDO 分包分别检查体积，不能把两个包的总和当成主包大小。

当前额外的 `pnpm mini:build:preview` 设计演示构建因主包超过项目 2 MiB 预算而失败；不影响上述普通开发构建。该演示模式包含 Five 既有设计夹具，不是接通 JIDO 外部服务的方式。

本轮自动检查、原生视觉调试与尚未完成的真实服务、真机和发布验证分别记录在[疗愈接入记录](../../../../docs/reviews/2026-11-07-healing-tab-integration.md)。

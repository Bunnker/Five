# ADR-0032：小程序使用独立的集中视觉主题

- 状态：Accepted
- 日期：2026-09-07
- 依据：[Issue #43](https://github.com/Bunnker/Five/issues/43)、[UI/UX V2 改版授权](../../design/mini-program-uiux-v2-brief.md)
- 调整：ADR-0031 中小程序强制复用网页主题变量的决定。
- 后续：[ADR-0040](0040-mini-program-led-client-ui-and-admin-preview.md) 要求网页同步当前小程序视觉；分端实现与集中主题方式继续保留。

## 背景

维护者认为 M1 的界面不够美观，明确要求 Antigravity 的 Gemini 3.8 重做 UI/UX 和原生前端。小程序中的导航区域、卡片密度和图片布局需要独立设计，强制拼接网页主题会限制此次改版，并使两端样式产生不必要的联动。

## 决策

小程序在 `apps/miniprogram/src/app.wxss` 集中定义主题变量和共享组件样式。原生导航栏无法读取 WXSS 变量，构建时从同一主题的 `--canvas` 同步导航栏和窗口底色。组件的静态紧凑变体写入集中样式，动态配色值由接口投影绑定。

继续复用现有公共接口、OpenAPI 类型与网页配色语义表；`isLight` 来自已确认的配色表，驱动浅色色点边框。日期、公开交付日、五档、内容版本、失效与分享解析继续由现有模块负责。

具体视觉与页面组织见 [V2 设计说明](../../design/mini-program-uiux-v2.md)。本决定授权本地前端改版，公开发布与真机验收仍按 M1 门槛执行。

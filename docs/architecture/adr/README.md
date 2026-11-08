# Architecture Decision Records

本目录记录 Five 已经接受或仍在讨论的关键产品技术决策。

## 状态

- `Proposed`：建议方案，尚未成为开发基线；
- `Accepted`：已经确认，开发与评审必须遵守；
- `Superseded`：已被后续 ADR 替代，文件仍保留用于追溯；
- `Rejected`：未采用。

## 规则

1. 已接受的 ADR 不原地改写核心结论；需要改变时新增 ADR，并把旧 ADR 标记为 `Superseded`。
2. PRD 定义产品范围和验收，ADR 解释不可轻易回退的设计决策。
3. 若 ADR 与当前 PRD 冲突，以较新的明确决策为准，并在同一变更中修正文档。

## 索引

- [ADR-0001：H5 与微信小程序共享一个内容域](0001-h5-and-wechat-mini-share-one-content-domain.md)
- [ADR-0002：先得到命理日，再计算标准干支日](0002-fortune-date-before-standard-ganzhi-day.md)
- [ADR-0003：不可变内容载荷、追加事件与派生海报](0003-immutable-content-payload-and-derived-posters.md)
- [ADR-0004：请求上下文与边缘缓存边界](0004-request-context-and-edge-cache-boundaries.md)
- [ADR-0005：P0 首页、导航与负向档交互](0005-p0-navigation-and-negative-tier-actions.md)
- [ADR-0006：素材来源与 AI 标识](0006-asset-sources-and-ai-labeling.md)
- [ADR-0007：P0 双端采用 Taro、React 与 TypeScript](0007-taro-react-for-p0-clients.md)
- [ADR-0008：后端采用 TypeScript 模块化单体与 PostgreSQL](0008-typescript-modular-monolith-and-postgresql.md)
- [ADR-0009：P0 采用匿名网页完成市场验证](0009-web-first-anonymous-market-validation.md)
- [ADR-0010：网页端采用 Next.js、React 与 TypeScript](0010-nextjs-for-web-client.md)
- [ADR-0011：首版由一人维护并保留大师核对记录](0011-single-operator-with-external-master-review.md)
- [ADR-0012：用固定日期答案表阻止错误结果上线](0012-fixed-calendar-answer-table-and-release-gate.md)
- [ADR-0013：首批图片在外部生成并人工检查后上传（已被 ADR-0023 取代）](0013-external-ai-images-with-manual-review.md)
- [ADR-0014：公开保留吉档名称并用配饰给出平衡建议（已被 ADR-0019 取代）](0014-public-tier-labels-and-accessory-balance-advice.md)
- [ADR-0015：单人维护版使用八个清晰的内容状态](0015-single-operator-content-states.md)
- [ADR-0016：提前批量生成每日图片，Codex 为主、中转为备用（已被 ADR-0023 取代）](0016-offline-image-batches-with-codex-and-relay-fallback.md)
- [ADR-0017：OpenAPI 是网页、后台和后端接口的唯一事实源](0017-openapi-as-interface-source-of-truth.md)
- [ADR-0018：使用最小 pnpm 工作区和版本化数据库迁移](0018-minimal-pnpm-workspace-and-versioned-migrations.md)
- [ADR-0019：公开页面直接显示完整五档算法标签](0019-public-pages-use-algorithm-tier-labels.md)
- [ADR-0020：单一维护者使用强密码、TOTP、恢复码与全局紧急开关（已被 ADR-0022 取代）](0020-single-operator-authentication-recovery-and-emergency-control.md)
- [ADR-0021：不可变图片快照与追加式交付投影](0021-immutable-image-snapshots-and-append-only-delivery.md)
- [ADR-0022：单一维护者统一使用账号密码登录（密码下限由 ADR-0026 调整）](0022-password-only-single-operator-authentication.md)
- [ADR-0023：自动滚动生产每日内容并保留人工上线门槛](0023-automatic-rolling-content-production-with-human-gates.md)
- [ADR-0024：自动内容先发布、后检查（公开生效时间由 ADR-0028 调整）](0024-publish-first-with-post-publication-review.md)
- [ADR-0025：后台采用月历式可视化内容运营（默认入口由 ADR-0027 调整）](0025-visual-monthly-content-operations.md)
- [ADR-0026：单一维护者密码下限调整为八位](0026-eight-character-admin-password-minimum.md)
- [ADR-0027：单一维护者后台采用运营视图与语义订正（时间边界部分由 ADR-0028 取代，一级数据入口由 ADR-0030 调整）](0027-single-operator-admin-operations.md)
- [ADR-0028：公开用户内容在北京时间 18:00 切换](0028-public-content-switches-at-18h.md)
- [ADR-0029：第一方匿名产品统计与可观测边界（报表放置与导航结论由 ADR-0030 调整）](0029-first-party-anonymous-product-analytics.md)
- [ADR-0030：后台提供可发现的匿名数据报表](0030-discoverable-anonymous-analytics-report.md)
- [ADR-0031：微信原生小程序复用公共内容域](0031-native-wechat-mini-program.md)
- [ADR-0032：小程序使用独立的集中视觉主题](0032-mini-program-independent-visual-theme.md)
- [ADR-0033：方案驱动的图库复用与每日轮换](0033-outfit-library-and-reusable-image-selection.md)
- [ADR-0034：固定搭配生图保存可恢复的生成结果](0034-durable-outfit-generation-checkpoints.md)
- [ADR-0035：后台编辑结果与应用模块接口（Proposed）](0035-admin-editing-workspace-and-module-interfaces.md)
- [ADR-0036：本日人工配色依据与原始历法结果分离（Proposed）](0036-date-scoped-manual-color-basis.md)
- [ADR-0037：按所展示日期派生年月干支](0037-date-level-ganzhi-year-month-display.md)

- [ADR-0038：小程序可选微信登录与独立用户会话](0038-optional-wechat-user-session.md)（Accepted，Issue #51）。

- [ADR-0039：后台布局与搭配、图库一级入口](0039-admin-shell-and-library-navigation.md)
- [ADR-0040：小程序优先运营与两端展示同步](0040-mini-program-led-client-ui-and-admin-preview.md)
- [ADR-0043：图片独立入库与日期选用分离](0043-independent-library-image-intake.md)
- [ADR-0042：素材追加检查与当前复用资格](0042-append-only-image-inspections.md)

- [ADR-0041：微信账号穿搭收藏与简洁个人中心](0041-account-outfit-favorites.md)

- [ADR-0044：按文件身份应用素材全局停用](0044-file-identity-image-withdrawal.md)

- [ADR-0045：待检查图片可先绑定日期草稿](0045-pending-inspection-outfit-drafts.md)

- [ADR-0046：每日三套运营目标与草稿配图进度](0046-three-outfit-planning-progress.md)

- [ADR-0047：公开日期入口读取真实每日内容](0047-public-date-navigation.md)

- [ADR-0048：日期编辑保存即生效](0048-save-date-content-live.md)

- [ADR-0049：公共日历摘要与日期标签](0049-public-calendar-summary.md)

- [ADR-0050：混色备选缺失时先展示现有两套](0050-available-outfit-pair.md)

- [ADR-0051：用户运营与独立穿搭偏好](0051-user-operations-and-preferences.md)

- [ADR-0052：三套运营目标与按日期连续访问](0052-daily-three-outfits-and-date-continuity.md)

- [ADR-0053：微信云托管部署准备与 COS 文件适配](0053-cloudrun-deployment-preparation.md)

- [ADR-0054：未来穿搭只提前开放至明天（已被 ADR-0060 取代）](0054-public-outfit-date-window.md)

- [ADR-0055：明日穿搭在北京时间当天 12:00 开放（已被 ADR-0060 取代）](0055-tomorrow-outfit-opens-at-noon.md)

- [ADR-0056：已确认 B 版分享封面与后台派生缓存](0056-selected-share-cover-derivatives.md)

- [ADR-0057：穿搭原图与预生成轻量图分离](0057-precomputed-outfit-image-previews.md)

- [ADR-0058：无配色答案的日签分享与首次使用引导](0058-share-conversion-and-first-use-guidance.md)

- [ADR-0059：保留分享设计，接入原生渠道与竞品式定位引导](0059-native-sharing-and-contextual-onboarding.md)
- [ADR-0060：公开穿搭提前开放未来三十日](0060-public-outfit-window-thirty-days.md)
- [ADR-0061：按人群频道投影每日穿搭并兼容旧三套内容（Proposed）](0061-audience-channel-content.md)
- [ADR-0062：按频道保存每日图片集合（Proposed）](0062-channel-image-set-storage.md)
- [ADR-0063：男女频道的生产任务与图片选择使用同一频道键](./0063-audience-aware-production-persistence.md)
- [ADR-0064：公共日运与个人八字日运分层（Accepted）](0064-public-daily-fortune-and-personal-mode-boundary.md)

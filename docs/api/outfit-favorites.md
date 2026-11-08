# 微信账号穿搭收藏

[Issue #53](https://github.com/Bunnker/Five/issues/53) / [ADR-0041](../architecture/adr/0041-account-outfit-favorites.md)。字段真源为 [OpenAPI](openapi.yaml)。

| 行为 | 接口 |
| --- | --- |
| 我的收藏 | GET `/api/v1/me/favorites?offset=0`，每页20条，返回items、total、nextOffset |
| 详情收藏状态 | GET `/api/v1/me/favorites/{fortuneDate}/{lookId}` |
| 收藏当前版本 | PUT 同路径，正文`{contentVersion}` |
| 取消收藏 | DELETE 同路径，无正文，幂等204 |

全部使用现有微信Bearer会话，用户由服务端确定，拒绝客户端userId；no-store和X-Request-Id适用于成功/错误。POST/PUT有正文用JSON，无正文请求在wx.request中显式text/plain，避免默认JSON解析空正文。接口共享现有单进程来源限流。

最多100条，在用户行锁内检查容量。同日期/方案的同版本重试不会改变时间；用户明确收藏当前新版本才更新引用。列表按savedAt倒序及日期/方案稳定排序，offset翻页；增删期间重新加载可避免位置变化导致遗漏。

列表preview来自当前安全公共内容，版本替换、下线、过期时为null，不返回旧图片/文字。公共90日保留期继续生效，收藏不是永久归档或付费访问权。紧急停止阻断GET/PUT，但允许取消收藏和退出。

400 INVALID_ARGUMENT、401 UNAUTHENTICATED、404 LOOK_NOT_FOUND、409 CONTENT_VERSION_CHANGED/FAVORITES_LIMIT_REACHED、429 RATE_LIMITED、503 WECHAT_AUTH_UNAVAILABLE/PUBLIC_ACCESS_STOPPED。客户端不将错误转为空列表；登录失效及离开页面时清空私有展示，过期响应丢弃。

迁移`000026_create_outfit_favorites.mts`仅新建收藏引用表和索引，保留用户外键；非空时拒绝down，避免删掉真实收藏。设计演示禁止提交夹具收藏，真实原生详情使用已发布日期和版本。

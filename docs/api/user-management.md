# 用户资料、偏好和后台运营

关联[Issue #64](https://github.com/Bunnker/Five/issues/64)、[ADR-0051](../architecture/adr/0051-user-operations-and-preferences.md)。字段真源为[OpenAPI](openapi.yaml)，类型和管理端校验由契约生成；小程序使用独立轻量响应校验，避免将整个管理端schema装入主包。

## 小程序接口

| 方法与路径 | 用途 |
| --- | --- |
| GET `/api/v1/me/profile` | 本人资料、修订和穿搭频道选项 |
| PUT 同路径 | 保存昵称、头像与穿搭偏好 |
| POST `/api/v1/me/account-requests` | 本人申请注销或撤回 |
| GET `/api/v1/me/recommendations/{fortuneDate}` | 根据本人偏好筛选当天安全的图片，场景优先排序 |
| GET `/api/v1/me/feedback?offset=0` | 本人反馈和用户可见处理答复 |
| POST `/api/v1/me/feedback` | 提交关联日期/版本/穿搭的反馈 |

所有接口使用现有微信Bearer会话；用户ID由服务端确定，不接收客户端userId。响应固定no-store，请求编号贯穿响应。写入要求`Idempotency-Key`；修改资料和账号申请正文带`revision`，重复同请求重放结果，旧修订返回409。

资料示例：

```json
{
  "revision": 1,
  "nickname": "小禾",
  "preferences": {"audience": "women", "scenes": ["commute"]}
}
```

频道可选 `women`（女装）或 `men`（男装）。选择保存在 PostgreSQL 的 `wechat_users.preferences`（JSONB）。原有 `all` 值表示未选择，`audienceOptions` 保留一项禁用的 `all` 供旧客户端解析，新客户端只展示女装和男装。省略 `preferences` 时保留原值，旧客户端仍可提交已存在的 `all`，已选频道的账号提交 `all` 返回 409。

登录账号以 `profile.preferences.audienceConfirmationVersion` 判断是否完成当前引导。缺失或低于当前版本的账号需确认，即使已选过频道。明确确认时在 `preferences` 内同时发送女装或男装与当前版本（`1`），服务端在同一事务保存频道和确认版本。普通资料修改省略版本时保留原值。

`scenes` 可选 `commute` 和 `casual`，空数组表示不限。偏好由用户主动选择，独立于资料性别、每日五档和当日配图数量。已选频道缺图时保留偏好并如实返回缺口。如果同日的旧公开投影可用，但所选频道不可用，推荐保留同日内容版本并返回空穿搭。尚未选择时，私有推荐按女装筛选旧公开投影，保留内容版本和账号未选择状态。推荐只提供已发布的安全图片。

`avatarBase64`省略表示保持、null表示清除，其他值必须为PNG/JPEG/WebP文件Base64，解码后最多256KiB、最多400万像素、只接受单帧。服务端旋正、去元数据并转成256px JPEG。响应`avatarDataUrl`仅通过私人资料交付，不接受头像外链。

创建反馈要求当天当前版本和实际lookId（一般使用意见可为null），每账号每小时最多10条。自己的反馈列表不混入他人记录。公众号/网页现有匿名反馈保持原入口，本模块管理登录用户的反馈。

私有推荐受紧急停止控制，资料、账号申请和反馈记录保持可用。用户退出/切换账号时清空私有展示并丢弃晚到响应；偏好请求耗时扣除公共内容剩余展示期限。

## 后台接口

- GET `/admin/api/v1/users`：20条分页，支持昵称/编号搜索、状态、人群、待注销筛选；返回总账号、七日新增、七日登录人数及待注销数量。
- GET `/admin/api/v1/users/{userId}`：资料与最近50条操作记录，不返回openid或会话凭据。
- GET `/admin/api/v1/users/{userId}/favorites`：按当前安全内容读取收藏，失效内容不交付旧图。
- GET `/admin/api/v1/users/{userId}/recommendations/{fortuneDate}`：与小程序使用同一推荐模块。
- POST `/admin/api/v1/users/{userId}/actions`：撤销会话、停用、恢复、处理本人注销申请。
- GET `/admin/api/v1/user-feedback`：按用户/状态分页查询登录用户反馈。
- PUT `/admin/api/v1/user-feedback/{feedbackId}`：修改处理状态及用户可见答复。

后台沿用Cookie、可信Origin、CSRF保护。写入要求修订、幂等键、原因或处理说明；账号状态、会话撤销、反馈和审计在同一事务中保存。两个管理员页面或重试不能覆盖更新后的记录。昵称/偏好由本人编辑，后台不提供冒用修改入口。

注销处理仅接受已有本人申请；清除头像昵称、偏好、收藏、关联反馈、旧幂等响应和原备注，解除原微信标识关联，保留匿名账号及最小操作事实。注销后的旧账号不可恢复，再次登录按新身份建立账号。

`USER_NOT_FOUND`（404）、`USER_REVISION_CONFLICT`/`USER_OPERATION_CONFLICT`/`USER_PREFERENCE_UNAVAILABLE`（409）、`USER_ACCOUNT_RESTRICTED`（账号受限）、`INVALID_ARGUMENT`（400）、`RATE_LIMITED`（429）与现有稳定错误共同使用。账号停用后登录返回401并说明原因，旧会话不再授权私有读取。

## 原生填写来源

头像和昵称使用微信的主动填写控件，参考[微信小程序官方组件说明](https://github.com/wechat-miniprogram/mp-user-avatar/blob/master/README.md)。仅复用平台控件，未引入该归档组件或云开发依赖，不宣称静默同步微信资料。系统头像选择及真机权限表现仍需手机验收。

## 2026-09-17兼容修复

推荐沿用公共图片地址：支持站内 `/api/v1/image-assets/{assetId}` 和HTTP(S)完整地址，拒绝其他协议、协议相对地址和控制字符。保留完整响应校验。场景偏好 `casual` 同时匹配图库的 `daily` 与 `casual`，`commute` 匹配通勤；未知场景不加分。仅重排该日期真实安全方案，不修改五档颜色。

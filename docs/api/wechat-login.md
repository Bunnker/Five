# 小程序微信登录接口

- 任务：[Issue #51](https://github.com/Bunnker/Five/issues/51)
- 决定：[ADR-0038](../architecture/adr/0038-optional-wechat-user-session.md)
- 唯一字段真源：[OpenAPI](openapi.yaml)，生成类型来自`@five/api-contract`。
- 此登录不影响公开内容响应，不授予会员或付费权限，不使用管理员Cookie。

| 接口                                | 输入                                  | 成功                                                       |
| ----------------------------------- | ------------------------------------- | ---------------------------------------------------------- |
| POST `/api/v1/auth/wechat/sessions` | JSON `{code}`                         | 200 `{accessToken,tokenType:"Bearer",expiresAt,user:{id}}` |
| GET `/api/v1/auth/session`          | `Authorization: Bearer <accessToken>` | 200 `{expiresAt,user:{id}}`                                |
| DELETE `/api/v1/auth/session`       | 同上                                  | 204；合法格式但已失效的凭证也幂等返回204                   |

登录POST有JSON正文，使用`Content-Type: application/json`。GET和DELETE不发送正文；微信客户端须显式使用`Content-Type: text/plain`覆盖`wx.request`默认JSON类型，Bearer仍仅放在Authorization请求头。本次真实联调已复现“无正文DELETE加JSON类型”触发HTTP 400，现已修复并新增回归用例；不要为绕过解析错误发送伪造的JSON正文。

所有认证响应带`Cache-Control: no-store`和`X-Request-Id`。无或坏格式Bearer为401；code失效、重复使用为AUTHENTICATION_FAILED；字段不正确为INVALID_ARGUMENT；来源限流为429 RATE_LIMITED并带Retry-After；未配置、微信或数据库不可用为503 WECHAT_AUTH_UNAVAILABLE。错误使用现有ErrorEnvelope，不转发上游原始响应。

客户端仅提交wx.login提供的code，拒绝额外openid/userId等身份字段。用户ID为不透明值，凭证为32字节随机数的43字符base64url文本，绝对有效7天；客户端不得解析。openid、session_key、AppSecret不出现在响应中，当前不收集手机号、昵称或头像。

服务端使用FIVE_WECHAT_APP_ID和FIVE_WECHAT_APP_SECRET。前者必须与小程序project.config.json一致；后者仅放服务端私密环境，不进入客户端包、Git、日志或对话。配置缺失不会阻断匿名内容服务。真实开发需要微信账号AppSecret，测试使用注入的微信接口替身，不通过运行时开关制造假用户。

新增PostgreSQL迁移保存独立微信用户与会话哈希，具体见迁移`000025_create_wechat_user_sessions.mts`。原有管理员身份、内容版本、缓存、日历与付费演示完全独立。

## 本地联调状态（2026-09-11）

本机已验证真实`wx.login`官方交换、页面重新进入后的恢复与实际DELETE撤销。数据库已在备份、独立恢复演练和46张旧表原有列数据指纹对比通过后，顺序应用000020–000025迁移，见[数据库准备证据](../../output/miniprogram/wechat-login-database-preparation.json)。本机HTTP运行时导出问题已修复并启动，未启动Worker或支付。

本轮退出通过现有会话模块调用真实DELETE完成，退出后重新进入仍为匿名且本地无会话；再次真实登录仍关联同一内部用户。另通过非持久探针消失确认开发者工具AppService重建，本地存储会话恢复与GET验证通过，最终保持已登录，未改变会员或内容权限。

原生action sheet已显示，菜单选项点击尚未完成UI验收。开发者工具的存储恢复不等于手机真机冷启动通过；目前未部署、未提交微信审核，也未完成真机HTTPS验证。完整证据、历史测试结果与全仓check未全绿的范围见[实现与验收](../reviews/2026-09-11-wechat-login-implementation.md)。

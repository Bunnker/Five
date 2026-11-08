# 小程序可选微信登录实现与验收

- 任务：[Issue #51](https://github.com/Bunnker/Five/issues/51)
- 范围：[ADR-0038](../architecture/adr/0038-optional-wechat-user-session.md)、[冻结接口](../api/wechat-login.md)
- 状态：已完成本机真实微信登录、恢复、撤销、再次登录身份复用，以及开发者工具AppService重建后的本地存储恢复。最终保持已登录。原生退出菜单的选项点击尚未验证。未提交微信审核或部署。

## 已实现

原生首页分享旁新增“微信登录”入口，登录成功显示“已登录”，可退出当前会话。登录为可选操作，不影响匿名浏览。当前设计演示的会员/解锁状态不由真实登录改变；本轮不实现支付、个人资料、手机号或头像昵称。

后端新增独立WechatAuthModule，提供创建、读取、删除用户会话三个接口。固定官方code2Session端点，5秒超时、16KB上游响应限制、拒绝重定向、不重试一次性code；上游身份只在后端使用。AppSecret、openid、session_key及token不进入普通日志；当前不保存session_key或UnionID。

用户按(AppID,OpenID)唯一关联内部ID，会话为256位随机Bearer凭证，7天绝对过期；数据库只保存token的SHA256。一次性code仅作10分钟哈希声明，防止并发重放；失败登录也最多清理128条过期声明。退出、过期、请求限流、no-store及解析错误统一响应已覆盖。

客户端集中管理会话恢复、登录、退出、重试及晚到响应。token只放私有模块和专用本地storage，不进page数据或URL。退出失败保留待撤销意图，后续优先撤销；不会把晚到结果恢复为已登录。

## 实际验证

| 验证                                    | 结果                                                                                                                               |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 冻结OpenAPI及生成类型一致性             | 通过                                                                                                                               |
| 契约包测试                              | 本次36项通过；前次34项通过                                                                                                         |
| 后端登录HTTP测试                        | 本次27项通过，含新增无正文DELETE回归；前次26项通过                                                                                 |
| 官方微信适配器替身测试                  | 15项通过；与HTTP测试合计42项，前次合计41项                                                                                         |
| 前次后端基础回归                        | 815项通过，130项依赖专用环境的用例跳过；不作为本次重新执行全套回归的记录                                                           |
| 微信登录独立PostgreSQL测试              | 新建临时库、执行000001–000025迁移，4项持久化测试通过，空表回滚/重建通过，测试库已删除                                              |
| 小程序全部测试                          | 77项通过                                                                                                                           |
| 全工作区严格类型检查                    | 通过                                                                                                                               |
| 登录相关代码ESLint、格式检查            | 通过                                                                                                                               |
| 后端构建、小程序构建、原生WXML/WXSS编译 | 通过                                                                                                                               |
| 微信开发者工具实际首页                  | 登录入口可见，原匿名页面、日期和穿搭布局保留                                                                                       |
| 本机数据库备份与迁移演练                | 备份恢复至独立副本后顺序执行000020–000025；46张旧表原有列数据指纹一致，再应用至本机业务库成功                                      |
| 真实微信登录及暖恢复                    | 官方code2Session交换成功；数据库关联1个用户，重新进入页面后恢复成功                                                                |
| 真实退出与本地状态清理                  | 实际DELETE成功；退出完成时客户端为anonymous、本地storage无会话、数据库活跃会话0条/已撤销2条；随后reLaunch仍为anonymous且无本地会话 |
| 再次登录复用身份                        | 再次点击真实微信登录后，数据库仍为1个用户，活跃会话1条/已撤销2条                                                                   |
| 开发者工具AppService重建后的恢复        | 非持久探针消失，登录恢复为authenticated且storage有会话；显示“已登录”，会员仍为false、内容权限为free                                |

独立PG测试覆盖唯一用户并发登录、会话哈希、有效期/撤销、失败登录的过期code清理。迁移回退在已有用户时拒绝删除身份数据，空表回退及重新迁移已通过。这组受控测试使用接口替身，没有请求真实微信；真实交换证据另记于下节。本次新构建的小程序演示主包为1,840,803字节；前次记录为1,840,639字节。

`pnpm check`已执行，停在全仓格式检查。首次75项中包含本轮home-page.test.ts，该文件已格式化复查；其余为已有原型/截图元数据等文件，未为了本轮登录批量改写。不能将整仓check报告为全绿；上表各项为单独实际执行结果。

## 本机真实联调记录

用户已在本机填写AppSecret，后端AppID与小程序配置一致，配置已由真实官方交换验证有效。本文及联调证据不记录凭证值。构建产物在Node.js 24下的运行时导出问题已修复，`start:http`已运行HTTP服务；本次未启动Worker、调用支付接口或部署。

脱敏后的最终状态、检查结果和剩余限制见[真实联调证据](../../output/miniprogram/wechat-login-live-verification.json)。成功读取会话返回200、no-store及请求编号，响应不含上游身份或accessToken；AppSecret未进入小程序构建包。

数据库从此前000019状态完成备份、独立副本恢复、000020–000025顺序迁移与旧数据对比后，再将相同迁移应用至本机业务库。迁移后新表记录包括24条图片画像、36条搭配使用记录；46张旧表原有列的数据指纹保持一致。详见[数据库准备证据](../../output/miniprogram/wechat-login-database-preparation.json)。此次不是跳过历史迁移或手工建登录表。

真实登录从原生“微信登录”入口调用`wx.login`，由后端完成官方交换。数据库用户数为1，页面重新进入后会话恢复成功。`reLaunch`验证的是页面层面的暖恢复，共享会话模块可能仍在内存中，不能据此宣称冷启动storage恢复已完成。

退出联调曾真实复现HTTP 400：微信请求无正文的DELETE仍使用默认`application/json`，触发服务端空JSON解析失败。客户端现按是否有正文设置Content-Type：有正文的登录POST使用`application/json`，无正文GET/DELETE显式使用`text/plain`。修复后实际DELETE成功，客户端状态回到anonymous、storage不再含会话；该轮数据库记录为活跃会话0条、已撤销2条。

原生“已登录”按钮已点击并展示退出action sheet，但当前模拟器自动化工具不支持点击该原生菜单选项。本次撤销通过现有`p.auth.logout()`调用真实HTTP DELETE完成，未伪造请求响应或登录状态；这证明会话撤销链路，不代表“点击退出菜单选项”全链路已验收。

退出后的`reLaunch`仍显示anonymous且storage无会话。随后再次点击真实`.fh-auth`入口登录，数据库用户数保持1，活跃会话1条、已撤销2条，证明相同小程序和微信身份复用既有内部用户。

另在`getApp()`设置不持久化探针，再执行`simulator_refresh`重新编译。探针消失，确认AppService已重建；客户端从本地存储恢复并经GET验证后显示“已登录”，状态为authenticated、storage有会话。此时会员仍为false、内容权限为free，真实身份未改变演示会员权限。这是开发者工具内的运行时重建与存储恢复证据，不是手机真机冷启动验收。最终保留已登录状态供继续检查。

![真实微信登录成功](../../output/miniprogram/wechat-login-real-success.jpg)

## 最终复验与发布前仍需完成

1. 原生退出菜单选项的实际点击仍需人工或受支持的UI自动化完成，不能用业务方法调用替代这项UI验收。
2. 真机仍需要手机可达且配置正确的HTTPS域名、备案及平台检查；尚未完成真机HTTPS、部署或微信审核，本地通过不等于上线通过。

## 复验命令

```sh
pnpm contract:check
pnpm --filter @five/miniprogram typecheck
pnpm --filter @five/miniprogram test
pnpm --filter @five/backend exec vitest run src/wechat-auth/wechat-auth.http.test.ts src/wechat-auth/wechat-code.exchange.test.ts
pnpm exec dotenv -e .env -- node apps/backend/scripts/check-wechat-auth-postgres.mjs
pnpm mini:build:preview
```

独立数据库检查脚本仅接受本机PostgreSQL地址，并只创建/清理它自己随机命名的临时库。不得把生产数据库URL传给该脚本。

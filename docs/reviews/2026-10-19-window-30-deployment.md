# 未来三十日穿搭窗口部署与小程序上传

- 日期：2026-10-19
- 规格：[ADR-0060](../architecture/adr/0060-public-outfit-window-thirty-days.md)
- 状态：服务器已部署，小程序开发版已上传；未提交微信审核，未发布正式小程序版本。

## 服务端

服务端公开穿搭规则改为：以同一次服务端 `RequestContext.civilDate` 为基准，当前日期之后未来30日（含第30日）均允许读取安全公开版本；第31日及以后只返回基础五行。原明日12:00门槛、缓存门槛和相关错误文案已移除。

服务器使用镜像 `five-app:20261019-window-v2`，内部健康检查返回 `database=reachable` 与 `status=ready`。生产 Compose 先备份后切换；切换失败脚本会恢复原应用镜像。

公网验证：

- `GET /api/v1/calendar?startDate=2026-10-19&endDate=2026-11-18` 返回31天，31天 `contentAvailable=true`；
- `GET /api/v1/daily/2026-11-18` 返回200；
- `GET /api/v1/daily/2026-11-19` 返回404，错误为 `availability=future`，文案为“该日期暂未开放穿搭，请选择未来30日内的日期。”；
- 当前数据库、图片卷、Worker和后台数据未重置，没有新增迁移。

验证记录：[公网边界结果](../../output/deployment/five-window-20261019/production-verification.json)。

## 小程序

小程序同步了日期选择、未来窗口和文字：

- 日历说明改为“未来30日内的五行与穿搭，内容以已发布版本为准”；
- 超出窗口或没有公开版本时使用统一的“请选择未来30日内的日期”提示；
- 分享页改为“分享所选日期”，正文按钮改为“查看所选日期五行穿衣 吉色穿搭”；
- 保留 `five-intro-v3` 引导版本标记；发布构建使用正式HTTPS接口并开启合法域名校验。

验证：小程序144项测试、严格类型检查通过；网页公共日期函数测试随全套网页736项测试通过。发布构建主包1,777,444字节，微信编译包1,765,660字节。

微信开发版 `0.1.13.20261019` 已上传，AppID 为 `wxbe3b2754cac74125`；预览码见 [preview.png](../../output/miniprogram/window-30-20261019/preview.png)。上传不等于审核或正式发布。

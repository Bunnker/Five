# 分享卡片显示通用品牌图：线上封面服务缺失

- 日期：2026-10-13
- 范围：[Issue #73](https://github.com/Bunnker/Five/issues/73) / [ADR-0056](../architecture/adr/0056-selected-share-cover-derivatives.md)
- 状态：后端修复已部署，公网封面与开发者工具原生下载、分享回调验证通过；维护者已配置微信接口和下载域名，电脑微信及手机实际分享预览仍待验收。

## 复现与原因

维护者提供的微信分享预览显示师傅人物和“每日五行 / 穿搭参考”，缺失日期、日五行和大吉色。该画面与包内 `apps/miniprogram/src/assets/share-brand-friend.png` 完全对应。

部署前，线上10月13日和14日公共内容均HTTP 200；对应好友和朋友圈封面接口均404，响应为 `Cannot GET /api/v1/share-covers/...`，表明线上运行程序未注册新分享路由，不是日内容缺失。客户端 `ShareCoverSession` 下载失败后使用通用品牌图，标题仍保留日期，因此形成截图中的现象。

复现命令：

```sh
python3 output/share-diagnosis-20261013/check-live-cover.py
```

部署前执行 exit 1，两个格式均404；原始结果保存在 [pre-deploy-verification.json](../../output/share-diagnosis-20261013/pre-deploy-verification.json)。此检查不调用生图或改内容数据；部署后的四张封面检查见下文独立验证记录。

## 代码验证与样张

后端构建通过。后端测试893通过、157条件测试跳过；小程序129通过。两次命令的过滤参数实际未限制到单文件，故如实记录全量结果。

读取线上2026-10-14安全公开内容，使用现有渲染器本地生成好友和朋友圈PNG，分别104,991及182,568字节。实际查看确认完整年月日、金日、辛酉日、大吉水色、中文色名和师傅人物存在。样张用于展示已有实现的正确效果，不代表线上已交付。

- [好友样张](../../output/share-diagnosis-20261013/friend-20261014.png)
- [朋友圈样张](../../output/share-diagnosis-20261013/timeline-20261014.png)
- [输入与渲染记录](../../output/share-diagnosis-20261013/local-render.json)

## 线上部署

最初通过 `five-hk` SSH连接时在banner阶段超时，备用连接被主机身份校验拒绝，没有绕过校验。维护者随后打开阿里云Workbench并恢复终端焦点。本轮通过Computer Use在其已登录终端中完成部署，目标为香港服务器 `8.218.185.101`、现有 `/opt/five` 部署。

以当前线上镜像 `five-app:20260924-noon` 为基础，仅覆盖分享封面编译模块、分享专用Worker入口、配色语义表及既有师傅与字体素材，生成 `five-app:20261013-share-cover`。先运行隔离HTTP容器和一次性分享封面派生检查，再切换现有HTTP容器并新增只生成分享封面的Worker。没有执行数据库迁移，没有替换网页、原后台Worker或PostgreSQL容器，没有调用付费生图。

HTTP与分享Worker共用现有持久化素材目录。保留日期公开窗口、版本匹配和紧急下线控制；10月15日仍返回404，错误版本封面也返回404。新HTTP容器健康检查为healthy；分享Worker日志 `failed: 0`。隔离容器在生产验证通过后已停止。

- [部署包](../../output/deployment/five-share-cover-20261013-1345.tar.gz)：192,988字节，SHA-256 `76e103780bb35156de8fc7df1f04fd4284ff15028aa91fb9ce643b6002991a62`，服务器解包前已核对一致。
- [白名单与来源记录](../../output/deployment/five-share-cover-20261013-1345/source-info.json)
- [准备脚本](../../output/deployment/five-share-cover-20261013-1345/prepare.sh)与[切换脚本](../../output/deployment/five-share-cover-20261013-1345/activate.py)：保存旧Compose，切换失败会恢复原HTTP配置。
- [服务器切换结果](../../output/share-diagnosis-20261013/server-activate-result.png)与[最终状态](../../output/share-diagnosis-20261013/server-final.png)

服务器备份及日志位于 `/opt/five-deployments/five-share-cover-20261013-1345/`，其中 `compose.before.yaml` 为本次切换前备份，`production-verification.json` 为服务器内四张封面验证结果，`activate.log` 记录 `PRODUCTION_PASSED`。此记录不是小程序发布或审核通过证据。

## 公网验证

部署后执行：

```sh
python3 output/share-diagnosis-20261013/verify-production.py
```

命令exit 0；10月13日与14日的好友、朋友圈封面共四张均HTTP 200，PNG尺寸分别为1000×800及1000×1000，响应包含 `image/png`、`Cache-Control: no-store` 与请求编号。首页、后台登录页和 `/today` 均HTTP 200；错误版本及10月15日内容继续404。结果见[公网验证JSON](../../output/share-diagnosis-20261013/production-public-verification.json)。

实际查看从公网下载的10月14日两张图片，确认完整年月日、金日、辛酉日、大吉水色、中文色名和右侧师傅形象存在。公网文件校验值与服务器生产验证结果一致：

- [好友封面](../../output/share-diagnosis-20261013/live-friend-2026-10-14.png)，SHA-256 `d7e01bf52b177e88afdf422de6a8f652d11636290dc0f2232cff037146a47e5c`。
- [朋友圈封面](../../output/share-diagnosis-20261013/live-timeline-2026-10-14.png)，SHA-256 `36b7ee8c4a890aae2bc4816101765c5494b7f368b72b98763bb4299f98991c08`。

公网检查发生过TLS超时与HTTP/2 framing错误，重试后完整下载成功。本次验证证明接口可访问与图片完整，不证明中国大陆各网络的稳定性或手机实际分享效果。本地与Linux预览的JPEG像素边缘存在微小舍入差异，预览比较单独记录，不以本地PNG字节相同作为线上验收条件。

## 微信域名刷新与原生验证

维护者随后提供微信后台截图，确认 `request`、`uploadFile`、`downloadFile` 均已保存 `https://five.8-218-185-101.sslip.io`。因此当前问题不能继续归因于维护者未配置域名，也不需要其重复保存。

开发者工具当前逻辑层仍使用旧列表，仅包含腾讯云默认域名；真实 `wx.downloadFile` 返回 `downloadFile:fail createDownloadTask:fail url not in domain list`。普通重开项目没有刷新该逻辑层列表。在“项目设置 → 项目配置 → 域名信息”刷新并重新编译后，工具展示三项正确域名，首页恢复 `ready`。

- [刷新前原生下载结果](../../output/share-diagnosis-20261013/domain-refresh/before.json)
- [刷新后原生下载与分享回调](../../output/share-diagnosis-20261013/domain-refresh/after.json)

刷新后，10月13日好友封面真实下载返回HTTP 200，`wx.getImageInfo` 确认PNG尺寸1000×800。页面分享会话已缓存好友和朋友圈两张临时文件，`onShareAppMessage` 返回10月13日金日标题、匹配内容版本的路径与动态临时图片路径，未使用 `five-share-brand` 备用图。验证时账号环境为开发版；合法域名校验保持开启，没有模拟下载成功或修改生产数据。

## 剩余条件

开发者工具原生验证通过不能证明电脑微信使用了同一代码版本和域名缓存。电脑微信的UI点击工具返回 `AXError.notImplemented`，未完成其实际分享预览验收。需要彻底关闭该客户端的小程序，重新打开后发起新分享预览，并核对实际使用的版本；手机、收件人落地页和鸿蒙仍待验收。

本轮未修改微信后台设置、重新上传小程序、提交审核或发布。已发送卡片不承诺自动更新。长期域名安排与大陆网络稳定性验收另行保留，不能把已有合法域名配置描述为尚未完成。

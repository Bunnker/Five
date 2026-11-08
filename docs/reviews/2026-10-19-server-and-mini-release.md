# 服务器更新与小程序开发版上传

2026-10-19，维护者明确授权将当前前后端上传服务器及微信小程序，并由维护者自行提交微信审核。对应Issue #74、ADR-0058与ADR-0059。本轮完成服务器部署及开发版上传，未提交微信审核、未发布小程序正式版。

## 交付

- 服务器：既有香港服务器，入口`https://five.8-218-185-101.sslip.io`，沿用`/opt/five`现有部署。
- 网页、HTTP和Worker统一更新到`five-app:20261019-share-onboarding`。主Worker已包含分享派生任务，旧独立分享Worker停止并从当前Compose移除，旧容器保留用于回退。
- 数据库、管理员及微信配置、原始图片继续复用；未导入本地业务数据，未重置账号。服务器与本地均为29个迁移，本次没有新增数据库迁移。没有配置或调用付费生图。
- 小程序AppID：`wxbe3b2754cac74125`；开发版本：`0.1.11.20261019`；官方CLI上传成功，微信编译包1,787,391字节。
- 正式包使用线上HTTPS，关闭开发预览，开启合法域名检查。上传前后65个发布文件SHA-256一致；未包含本机API地址、环境文件、私钥或本地调试覆盖配置。

包含已认可的日签分享、新手引导、好友/群聊原生卡片、朋友圈原生图片分享和真实小程序码海报；穿搭图的320px缩略图与768px展示图同时部署。引导文案沿用Gemini 4认可稿。

## 验证

- 接口契约、366日日历标准答案、ESLint与严格类型检查通过。
- 基础测试1,829项通过，157项数据库条件测试在普通测试中跳过；独立PostgreSQL集成检查149项通过，使用隔离临时数据库。
- 服务器从白名单源码完整构建API契约、后端和Next.js网页成功；小程序正式构建成功。
- 隔离准备207张图片的预览派生，失败0；首轮生成9份分享派生，失败0。
- 切换前隔离HTTP、切换后服务器公网以及本机公网各执行16项检查：今日内容、三套原图/缩略图/展示图、好友封面、朋友圈封面、小程序码海报、扫码入口与错误版本拒绝，均通过。
- 网页首页、后台登录页HTTPS成功；HTTP与网页容器健康，PostgreSQL原容器保持运行，主Worker报告ready。
- 发布工程在开发者工具开启域名校验时首页ready、development=false、三套穿搭可读；手动重看引导正常。真实下载分享封面和海报成功，分享回调返回日期/版本及临时图片，不使用备用品牌图。
- 实际查看线上日签，含公历、中文农历、完整干支、当日五行与原师傅肖像，不展示推荐色答案。

## 限制与既有状态

全仓`pnpm format:check`报告630个文件的格式问题，包含既有源码及大量历史输出/交付目录；未批量格式化无关文件，因此不宣称完整`pnpm check`通过。`git diff --check`通过。

服务器未配置公共缓存主动清理端点，主Worker该任务报告retrying。当前Caddy配置只有压缩与反向代理，没有共享响应缓存模块；本轮没有新增缓存或更改此配置，未宣称跨网络60秒更新验收通过。

开发者工具验证不能代替手机实际收发、扫码、保存相册和不同设备的原生菜单验收。微信审核及正式发布由维护者后续操作。

## 证据与回退

本地证据目录：`output/deployment/five-release-20261019/`。

- [交付结果](../../output/deployment/five-release-20261019/result.json)
- [微信上传回执](../../output/deployment/five-release-20261019/upload-info.json)
- [公网验证](../../output/deployment/five-release-20261019/public-verification/verification.json)
- [原生分享验证](../../output/deployment/five-release-20261019/native-after.json)
- [原生分享截图](../../output/deployment/five-release-20261019/release-share.png)
- [切换日志](../../output/deployment/five-release-20261019/activate.log)

源码包SHA-256：`b14a5e321b35fce10d26f63db2ec4d43d5263b6b57b86ec46ae3bc9154aef14b`。部署使用当前工作区的白名单源码快照；没有Git提交或推送，不将历史基线提交冒充本次完整版本。

服务器备份在`/opt/five-deployments/five-release-20261019/`，包含权限受限的数据库快照、原环境和Compose，以及隔离/生产验证结果。需要回退应用时，将`compose.before.yaml`恢复到`/opt/five/compose.yaml`，再启动原HTTP、网页、主Worker与独立分享Worker；无需恢复数据库。新派生图片可保留，旧模板封面由旧Worker重新派生。隔离HTTP容器已停止。

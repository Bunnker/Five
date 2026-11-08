# 小程序开发版本上传

- 日期：2026-10-12。
- 授权：维护者要求“你帮我操作上传代码”；只上传开发版本，未提审、未发布。
- AppID：wxbe3b2754cac74125。
- 版本：0.1.9.20261012。
- 上传方式：已登录的微信开发者工具官方CLI，命令返回exit code 0与`upload`成功；无需调整上传密钥白名单。
- 微信编译后包大小：1,697,822字节。

## 本次上传内容

包含进入小程序首页的可跳过登录弹窗、顶部登录入口移除、无背景墨色分享入口、B版日期人物分享封面预取及本地备用图修复。登录、内容可读范围和真实业务权限沿用现有后端。

发布构建指定`https://five.8-218-185-101.sslip.io`，合法域名检查为true，关闭开发预览；静态包扫描未包含本机API地址或私钥文件。上传前保存文件SHA-256清单，上传后逐项一致。此前已通过131项小程序测试、类型检查和本轮源码ESLint。

同一构建已通过官方CLI生成手机预览码。该码是开发预览，不表示已经设置体验版、审核或正式发布。

## 实际公网状态与限制

公网今日接口HTTP 200，TLS验证正常，返回2026-10-12及三套穿搭。新分享封面路径返回HTTP 404，正文为`Cannot GET /api/v1/share-covers/...`，证明正式服务尚未暴露新增路由。本轮未部署服务端；上传包会按既有逻辑降级为本地品牌备用图，不能宣称正式日期封面已可用。

正式提审前需要部署封面HTTP接口及Worker、核对微信downloadFile合法域名，并完成手机登录、内容图片、好友卡片及朋友圈单页检查。本轮不把电脑或CI上传成功写成手机验收通过。

## 证据

- [上传汇总](../../output/miniprogram/upload-20261012/result.json)
- [微信上传回执](../../output/miniprogram/upload-20261012/upload-info.json)
- [微信预览回执](../../output/miniprogram/upload-20261012/preview-info.json)
- [手机预览码](../../output/miniprogram/upload-20261012/preview.png)
- [包文件清单](../../output/miniprogram/upload-20261012/package-manifest.json)

微信官方[CI说明](https://github.com/wechat-miniprogram/miniprogram-ci-dist)用于核对上传与预览边界；本次执行的是已安装开发者工具CLI，其参数以`cli upload --help`及`cli preview --help`为准。

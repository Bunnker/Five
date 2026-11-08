# 首页日期从今天起展示：部署与验收记录

2026-09-24，维护者要求首页不再显示昨天及更早日期；过去已发布穿搭由日历导航进入。需求记录于 [Issue #68](https://github.com/Bunnker/Five/issues/68)。网页与原生小程序首页七日条均以服务端 `RequestContext.civilDate` 为首日，展示今天及未来六日；18:00 首页正文切到明天不改变首日。主页前一天及滑动不得从今天退到昨天；月历和历史分享仍可访问保留期内的已发布内容。后天及以后仍只展示基础五行。

小程序 109 项、网页 733 项测试通过；两端类型检查、所改源码 ESLint、发布构建通过。小程序发布构建继续使用 `https://five.8-218-185-101.sslip.io` 且 `urlCheck=true`。官方 `miniprogram-ci` 已上传开发版本 `0.1.4.20260924` 并生成 `output/miniprogram/forward-home-20260924/preview.jpg`，上传及预览代码包均为 1,425,744 字节。尚未提交微信审核或发布正式版，真机预览仍待维护者确认。

网页新镜像 `five-app:20260924-forward-home` 仅替换 `web` 容器；`backend-http`、Worker 与 PostgreSQL 保持原镜像和数据。`/opt/five` 已指向 `/opt/five-releases/20260924-forward-home`。公网浏览器 375px 验证首页日期条为 9月24—30日，首两项标为今天、明天；底部日历可选9月23日并进入其穿搭页。网页与后端容器均健康，`/api/v1/today` 返回 200。验收截图：`output/playwright/five-forward-home-20260924/home-375.png`。

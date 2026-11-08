# 收藏穿搭与“我的”本地验收

- [Issue #53](https://github.com/Bunnker/Five/issues/53)，[范围决定](../architecture/adr/0041-account-outfit-favorites.md)，[接口](../api/outfit-favorites.md)。
- 已完成后端、原生页面与本地联调；未部署、推送或提交微信审核，手机真机仍待验收。

## 用户可用行为

首页底部新增“我的”，穿搭详情提供收藏/取消及“我的收藏”入口。未登录时由主动点击收藏触发微信登录。我的页面显示账号登录状态、收藏列表、取消、分页、空态、失败重试和直接退出按钮。沿用纸色、细框、墨绿与既有字体，没有新增会员或付费入口。

收藏只保存用户与日期/方案/所见版本的引用，读取时重新核对公开内容。不匹配原版本或已下线、过期时显示暂不可用，图片故障有占位。最多100条，每页20条。原生设计夹具不写入真实收藏库，公共日期和匿名浏览不变。

## 已执行验证

| 检查 | 结果 |
| --- | --- |
| 小程序测试 | 82项通过，含退出后晚到响应丢弃、隐藏页面清理和收藏请求行为 |
| 登录、收藏HTTP及公共紧急开关专项 | 60项通过，含账号隔离、幂等、版本替换/下线、撤销后拒绝和紧急停止 |
| 契约包 | 36项通过；OpenAPI校验与生成类型一致 |
| 独立PostgreSQL | 从空库迁移，2项通过；110次并发写入只有100次成功，用户隔离、连接恢复、容量释放、翻页和版本更新通过；回退至收藏迁移前再重建通过，临时库已清理 |
| 前后端类型检查、后端构建 | 通过 |
| 原生构建、WXML/WXSS编译 | 通过 |
| 限定ESLint与格式检查 | 通过 |

本机业务库先保存私密备份，再按顺序应用新增收藏及图库接入迁移；两条迁移仅新增表/索引/保护触发器，没有改写旧内容。详情见[迁移证据](../../output/miniprogram/favorites-database-preparation.json)。独立库测试使用模拟身份，不调用微信或付费供应商。

## 开发者工具真实操作

使用已发布的2026-08-09穿搭与原有真实微信会话，未用designPreview夹具代替业务接口：

1. 原生详情读取ready，初始未收藏。
2. 点击收藏，进入“我的”：total=1，显示对应穿搭图片、标题、日期和AI标识。
3. 点击收藏卡回到详情，仍为ready且favoriteSaved=true。
4. 取消收藏后，“我的”恢复total=0和空态；验证产生的收藏已清理。
5. 在可见区域点击“退出登录”，页面phase=anonymous、items=0、本地storage无会话；直接按钮是真实UI操作，不是上一轮的业务方法代调。
6. 再点击微信登录恢复账号。

![真实收藏列表](../../output/miniprogram/favorites-mine-real.jpg)

![退出后的匿名个人中心](../../output/miniprogram/favorites-mine-anonymous.jpg)

调试HTTP使用本机3101端口，保留其他开发工作占用的3100服务。小程序调试构建连接3101；运行命令：

```sh
HTTP_PORT=3101 pnpm exec dotenv -e .env -- pnpm --filter @five/backend start:http
FIVE_MINIPROGRAM_API_ORIGIN=http://127.0.0.1:3101 pnpm mini:build:preview
pnpm exec dotenv -e .env -- node apps/backend/scripts/check-favorites-postgres.mjs
```

无支付/生图/Worker调用，未增加真实手机号、昵称头像或个人档案。全仓pnpm check此前存在原型等格式问题，本轮不报告整仓全绿；上述检查为实际定向执行结果。收藏仍遵守公共内容保留期，未实现永久历史归档或手机真机跨设备验收。

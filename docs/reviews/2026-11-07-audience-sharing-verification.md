# 男女频道收藏、分享与海报验证

本轮仅修改相关公共读取、派生图片、契约、调用方和测试。没有修改自动生产、覆盖规划器、图库库存或业务数据库，也没有操作浏览器、调用付费生图、提交、部署或上传小程序。

## 已接通的行为

- 收藏继续使用现有日期、内容版本及全局 `lookId`，在默认、女装、男装的当前安全公共投影中唯一定位；相同兼容结果去重，不同事实冲突拒绝。保存和列表读取都覆盖男装；图片下线后读取当前安全交付，不复活旧素材。
- 原生分享封面和小程序海报接受可选 `audience=women|men`。读取、Worker、存储 key、下载和客户端缓存按频道隔离；明确请求男装而没有安全男装内容时拒绝，不借默认女装资源。
- 小程序码保留旧 `日期.20位摘要` 格式；新频道加 `w` / `m` 后缀，共30字节。码落地返回频道，再次读取普通日期接口仍携带该频道。旧码仍使用原兼容投影。
- 网页海报请求与响应增加可选 audience，幂等请求摘要、持久化复用、Worker 领取、两次安全读取和二维码落地均保留频道。网页日期、分享和海报入口继续传递明确频道。
- 新增迁移38，为海报保存 audience 及实际交付图片身份，并把频道纳入复用唯一键。历史记录保留原省略语义；没有图片身份的旧任务不作为已验证安全的新任务复用，会在正常请求时重建。
- 海报文件读取前后均检查当前公开内容、频道、版本和实际交付图片身份，使用 `no-store`。同一内容版本内图片下线后，旧海报也不能继续按“版本未变”交付；任务查询返回失效状态。普通不含穿搭图片的日历分享封面仍可在该频道有安全内容时交付。

## 验证证据

运行命令：

```bash
pnpm exec dotenv -e .env -- node apps/backend/scripts/check-audience-sharing-postgres.mjs
pnpm --filter @five/backend test src/favorites src/share-cover src/poster
pnpm --filter @five/web test src/lib/poster-job.test.ts 'src/app/daily/[fortuneDate]/page.test.tsx' src/components/today-share-action.test.tsx src/components/today-page-content.test.tsx src/app/share/page.test.tsx src/app/poster/page.test.tsx src/app/poster/poster-actions.test.tsx src/lib/today-entry.test.ts
pnpm --filter @five/miniprogram test src/lib/share-cover.test.ts src/lib/native-poster-share.test.ts src/lib/poster-entry.test.ts
pnpm contract:check
```

隔离 PostgreSQL 脚本为每个测试文件创建唯一的本地测试库，执行迁移并在结束后删除本轮创建的库；不会迁移普通业务库。真实链验证使用六个合成频道素材冻结并发布内容，经 `PostgresPublishedContentReader` 读取，然后执行收藏真实写库与列表、三个兼容/频道投影的9个PNG、男装海报码落地、男女独立持久任务与实际 `FixedSvgPosterRenderer` PNG、图片领域服务下线和公开资源回读。下载图片及微信码是隔离测试适配器生成的无人物PNG，没有调用真实微信或付费图片供应商。

测试发现并修复了领取海报任务时显式 SQL `RETURNING` 漏掉 audience 的问题；仅验证新建记录或服务入参无法发现这个持久化断点。另验证男装主图下线后旧男装海报404、女装海报200，男装收藏只读取安全备用图片；一般日历封面与海报码仍保留男装上下文。缺男装频道时所有明确男装派生入口拒绝。

本轮实际结果：隔离 PostgreSQL 三个文件共7项通过，包含迁移37旧记录到38、双频道唯一键并存和拒绝丢失身份的回滚；后端相关目录73项通过（依赖隔离数据库的用例不计入普通测试通过数，实际数据库验证另计），网页8文件83项通过，小程序3文件16项通过。后端、网页、小程序类型检查、相关ESLint、Prettier及契约检查通过。

这些证据不代表真实男女库存齐备、业务数据库已迁移、微信公众号/小程序码供应商调用、网页浏览器、真机、小程序上传或公开环境验收通过。独立缺频道发布仍仅形成[只读设计报告](2026-11-07-independent-channel-publication-audit.md)，未实现对应自动生产变更。

# 搭配库与图库设计审查

- 日期：2026-09-08。
- 任务：[Issue #45](https://github.com/Bunnker/Five/issues/45)。
- 审查对象：[产品设计](../product/outfit-library-and-image-reuse.md)与 [ADR-0033](../architecture/adr/0033-outfit-library-and-reusable-image-selection.md)。
- 结论：用户确认方向已形成设计规格；可以先进入契约与迁移工作，尚未实现运行时。

## 当前代码依据

- [结构化搭配生成](../../apps/backend/src/content-production/structured-daily-content.generator.ts)当前主要使用固定的单色、双色、三色公式。
- [生图提示词](../../apps/backend/src/content-production/daily-outfit-image-prompt.ts)当前只进一步选择少量颜色与场景，没有完整模板驱动的具体单品结构。
- [自动生图 Worker](../../apps/backend/src/content-production/content-image-production.worker.ts)在任务领取后直接调用供应商，尚未先查询方案图库。
- [订正图库](../../apps/backend/src/day-correction/postgres-correction-image-library.ts)已经具有历史素材复用与安全校验基础，但其配色签名基于档位颜色集合，不能代替逐单品颜色位置匹配。
- [图片候选上传](../../apps/backend/src/content-production/daily-image-candidate.uploader.ts)已有任务来源复查；它发生在生成调用之后，新的生产入口必须把已有结果检查提前。

## 设计中已处理的问题

1. 同颜色集合、不同上下装不能互换图片：以具体方案和已确认实际分类匹配。
2. 同图重复与内容丰富冲突：硬条件先筛选，历史与未来预留共同参与轮换，软偏好可解释地放宽。
3. 一次准备未来 30 日时重复选图：日期预留事务化，并发规划重新验证占用。
4. 模板更新污染旧版本：模板、方案、分类依据有独立修订，已冻结内容只通过新版本替换。
5. 图片跨日期复用后难以下线：沿用原素材身份与全局停用事实，单独新增日期绑定。
6. 图库审核意外恢复首次发布门槛：长期复用资格与 ADR-0024 本地首次发布明确分开。
7. 通用技巧图片不符当天配色：本次只在每日具体方案中加入简短要点，独立课堂保持后续范围。
8. 外部调用超时后重复扣费：记录不明结果，支持幂等时使用稳定操作编号，不能以本地任务幂等声称供应商恰好扣费一次。

## 当前验证与后续验收

本轮只验证新增文档格式、本轮差异空白与本地相对链接；没有运行运行时测试、改数据库、调用付费供应商、上传对标图片、提交、推送或部署。设计中列出的行为测试尚未执行，不代表功能已经通过验收。

实际检查结果：新增三份文档通过显式 Prettier 检查；本轮涉及的既有文档通过 `git diff --check`；以编辑前工作区副本比较本轮变更，新增行没有尾随空白；11 份文档中的 63 个本地相对链接目标均存在。Issue #45 正文与准备稿逐字比对一致，标签回读为 `enhancement`、`ready-for-agent`。

下一步首先补 OpenAPI 与升级迁移，再依次实现记录、选择、复用、生产和后台操作。独立真实图片供应商、公开环境、大陆网络和小程序真机验收继续分别记录。

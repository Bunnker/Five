# ADR-0063：男女频道的生产任务与图片选择使用同一频道键

- 状态：Proposed（本地实现和 fresh PostgreSQL integration 已验证，正式环境迁移尚未执行）
- 日期：2026-11-01
- 范围：每日图片生产、候选图片上传/选择、男女频道推荐

## 背景

Five 现在需要同时维护女装和男装频道。两个频道可以在同一天使用相同的图片槽位名称，例如 `required_primary`。如果数据库只用 `fortuneDate + imageSlot` 识别任务和选择，男装任务会覆盖女装任务，或者错误地读取另一频道的候选图。

旧内容仍然只有一个 legacy 图片组，因此这次变更必须保留旧数据和旧调用的含义。

## 决定

在生产任务、current 指针、候选图片和选择记录中使用统一的频道身份：

```text
legacy
adult_women
adult_men
adult_unisex
adult_general
```

旧行和省略频道的旧请求使用 `legacy`。频道化记录使用具体 `adult_*` 值。

生产任务和 current 指针使用以下复合身份：

```text
fortune_date + audience_code + image_slot
```

图片选择使用：

```text
draft_id + audience_code + image_slot
```

同一频道内仍然只能有一张当前主图、一张当前备选图和一张可选图。男女频道各自最多 3 个槽位，因此一个双频道生产日最多返回 6 个槽位。

## 数据库迁移

- `000031_add_audience_to_draft_image_slots`：给候选和选择增加 `audience_code`；选择主键改为 `(draft_id, image_slot, audience_code)`。
- `000032_add_audience_to_content_production_jobs`：给 job/current 增加 `audience_code`；current 主键改为 `(fortune_date, audience_code, image_slot)`；相关外键、唯一键和索引同步扩展。
- `000033_allow_prompt_reuse_per_generation`：允许人工重试在新的 generation revision 中复用稳定的 prompt version。
- `000034_allow_channelized_production_slot_counts`：允许每日生产状态聚合最多 6 个图片槽位。

旧数据默认迁移为 `legacy`。下迁移在发现频道记录无法安全合并时主动失败，不静默覆盖历史任务或选择。

## 运行时行为

- 内存生产 store 和 PostgreSQL store 都按频道隔离 current、job、selection、claim、complete、failure 和 retry。
- 投影和 refresh SQL 按频道生成槽位，再聚合所有频道的必备图 readiness。
- legacy 3 槽响应保持旧结构；非 legacy 槽位返回 `audience` 对象。
- Admin HTTP 上传和选择接口接收可选 `audience`，并映射到统一的 `adult_*` 值。
- 小程序和网页使用 `all / women / men` 作为用户侧选择值，服务端响应仍使用领域中的 `adult_*` 值。

## 验证边界

本地 fresh PostgreSQL 数据库已完整应用迁移并通过 production current integration，包括 legacy 三槽、频道化六槽、失败重试、自动选择、手工选择和发布冻结链路。正式数据库迁移、正式图库导入、人工图片评审和小程序真实环境验收仍然是发布前置条件。

# ADR-0062：在每日图片集合中按频道分组槽位

- 状态：Proposed
- 日期：2026-10-31
- 关联：[ADR-0061](0061-audience-channel-content.md)、[ADR-0033](0033-daily-image-assets-and-reuse.md)

## 背景

Five 已经可以在内容快照中按 `adult_women` 与 `adult_men` 投影不同的 `looks` 和
`outfitFormulas`，但现有 `AdminDailyImageSet` 仍然是一个 `contentVersion` 一行，最多保存
三个图片槽位。它只能承载一套频道的 `required_primary`、`required_alternative` 和
`optional`，不能同时承载男女两套独立图片。

只给快照增加 `audience_channels` 会产生一个危险的半实现：文本和 look 可以切换，图片槽位
却仍然只能对应其中一个频道。另一频道可能出现找不到槽位、错误复用图片，或者把女装图片投影
到男装的情况。

## 选择

保留 `daily_image_sets` 的现有数据库主键和快照生命周期，在同一个图片集合的 `slots` 中增加
频道字段。每个频道独立拥有最多三个槽位：

```json
{
  "audience": { "code": "adult_men", "label": "成年男性" },
  "imageSlot": "required_primary",
  "lookId": "look-men-primary"
}
```

`audience` 至少支持 `adult_women` 与 `adult_men`，旧快照没有该字段时按 `adult_women` 兼容
读取。数组最多六个槽位；槽位唯一性、主图/备选图覆盖、封面素材唯一性和图片下线都按
`audience + imageSlot` 分组检查。男女频道继续共享同一个 `fortuneDate`、`contentVersion`、
五行结果、有效期和发布状态，但每频道的图片、槽位和检查状态独立。

## 为什么暂不拆数据库主键

把 `daily_image_sets` 拆成 `contentVersion + audience` 两行在语义上很清楚，但会同时改变图片
撤回事件、缓存清理、发布读取、海报派生和旧版本外键，迁移风险高。频道字段放进已有 JSON
集合可以保留现有生命周期事务和旧快照读取路径，并把复合键规则集中在图片集合校验模块中。

如果后续频道数量或素材生命周期需要独立扩展，再另行提出拆表 ADR；当前目标是先可靠支持男女
各自三槽位。

## 迁移边界

1. OpenAPI 与运行时契约为 `ImageSetSlotDelivery` 增加 `audience`，将图片集合槽位上限从 3
   调整为 6；旧没有 `audience` 的三槽快照继续按成年女性兼容读取。
2. `isAdminDailyImageSet`、`hasDailyImageCoverage`、`minimumDailyImageSlots` 和所有图片
   服务按频道分组，分别验证每组至少一个主方案和另一个不同槽位。
3. 图片生产任务、选择记录、幂等键、检查点和后台进度增加频道维度；双频道日期最多创建六个
   图片槽位，单频道仍保持原来的三槽位目标。
4. `published-content-projector` 先按请求频道选择频道槽位，再绑定该频道的 `lookId`；缺少
   频道槽位时返回该频道的真实缺口，不能从另一频道借图。
5. 发布前置检查按 `adult_women`、`adult_men` 分别验证公式、look、素材引用、权利材料、AI
   标识和频道槽位；当前只有一套三槽位时，带双频道模块的版本必须拒绝发布。
6. `DailyOutfitUse`、收藏、详情、分享和海报引用保存频道或保证频道内 `lookId` 全局唯一，避免
   同一天男女方案互相覆盖。

## 验收

- 同一 `fortuneDate` 和 `contentVersion` 可以在一个图片集合中读取男女两组槽位，分别返回
  两套三槽位结果。
- `audience=women` 永远只读取 `adult_women` 槽位，`audience=men` 永远只读取
  `adult_men` 槽位。
- 旧没有频道字段的图片集合仍能按成年女性兼容读取。
- 下线某一频道图片不会删除或切换另一频道的素材。
- Worker 重试、缓存清理、海报派生、收藏和详情读取都使用频道上下文，不能发生跨频道漂移。
- 一个频道只有一或两套图时，另一个频道仍能正常展示；缺图频道返回真实 `insufficient`，不
  静默借用另一频道。
- 数据库、OpenAPI、后台预览、网页、小程序和真实 HTTP 读取全部通过双频道测试后，才允许把
  男女推荐标记为正式交付。

在该迁移完成前，`audience_channels` 只能视为文本/方案投影接缝，不能宣称已经支持男女图片
同时公开推荐。

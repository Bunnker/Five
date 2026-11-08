# 搭配库与图库：契约、管理与每日候选

2026-09-16，[Issue #59](https://github.com/Bunnker/Five/issues/59)／[ADR-0048](../architecture/adr/0048-save-date-content-live.md)将待补检查改为后续维护事实，不再阻塞匹配图片选用与日期保存生效。下文原有“待检查只能存草稿”的资格说明由该决定覆盖；明确失败、停用和失配仍拒绝，检查数据不伪造通过。

2026-11-07，默认生产 Worker 在本地接入男女双频道 `library_reuse` 准备模式，联合选图、固定预留、真实方案投影与审计使用同一写事务；缺图不创建生图任务。准备来源回传于 `DailyContentProduction.imagePreparationMode`，图已准备不代表生成任务完成。图库查询与选用的现有管理接口保持不变，下文旧阶段“自动规划尚未接通”描述仅用于历史。当前业务库尚未迁移，旧公开/排期/订正和旧生产日期受保护，真实男装库存不足、独立缺频道发布及正式运行验收仍未完成，见[本地验证](../reviews/2026-11-07-gender-daily-library-verification.md)。


2026-09-16，Issue #57 / [ADR-0046](../architecture/adr/0046-three-outfit-planning-progress.md) 将运营准备目标设为每日三套。运营概览、日历及日期详情的 `AdminDaySummary.outfitProgress` 返回当前来源的配图进度，例如：

```json
{
  "source": "editing",
  "targetCount": 3,
  "selectedCount": 3,
  "pendingReviewCount": 3,
  "missingSlots": []
}
```

`source=editing` 表示未生效编辑，计数包含已绑定但待检查的原图；停用图不计，同文件不重复计数。`pendingReviewCount=null` 表示展示快照不提供检查事实。旧 `requiredImages` 继续表示历史两张必备图的交付状态，不能再用它表示当前草稿配了几套。没有完整图片组时仍从独立选中绑定读取已有图，不能因为完整预览为空而把已有配图清零。

2026-09-16，Issue #57 / [ADR-0045](../architecture/adr/0045-pending-inspection-outfit-drafts.md) 增加 `SelectDayOutfitRequest.savePendingInspection`（默认 false）。维护者可将符合当日配色、分类完整且无失败检查的待检查原图保存到日期草稿；返回 `replacement_required`，审核事实与正式复用资格不变，冻结继续阻止。检查补齐后需正常重新选用。自动生产不启用该选项。

请求示例（原每日选用 PUT，仍需当前工作修订、CSRF 和幂等键）：

```json
{
  "planVersion": "outfit-plan-example",
  "assetId": "asset-example",
  "allowRecentReuse": false,
  "savePendingInspection": true,
  "reason": "先安排本月日期草稿，完成图片检查后重新确认"
}
```

`canSavePendingInspection` 由服务端根据当前素材状态给出，前端不自行把“不符合选用条件”转为可保存。该模式不接受 `assetId=null`，不会触发生图任务。草稿内允许保留明确待补的材料引用，不将引用标为权利已确认。

- 日期：2026-09-10。
- 任务：[Issue #45](https://github.com/Bunnker/Five/issues/45)。
- 状态：18 项库管理、独立上传、素材追加检查与日期选用操作已接通；生成到冻结及发布使用记录已验证，自动规划继续。追加检查验收见[接入记录](../reviews/2026-09-11-image-inspections.md)。
- 行为依据：[产品规格](../product/outfit-library-and-image-reuse.md)、[ADR-0033](../architecture/adr/0033-outfit-library-and-reusable-image-selection.md)。

## 契约入口

[openapi.yaml](openapi.yaml) 是唯一字段事实源。15 项操作属于 `Admin outfit library`，均标记 `x-implementation-status: implemented`。每日选用 PUT 可复用已有素材或以 `assetId=null` 请求固定方案生成。整体发布、排期和自动规划并未因接口实现而自动完成，最新证据见[生成流程验证](../reviews/2026-09-09-outfit-generation-flow.md)。

| 操作               | 接口                                                                         | 语义                                               |
| ------------------ | ---------------------------------------------------------------------------- | -------------------------------------------------- |
| 查询、创建模板     | `GET / POST /admin/api/v1/outfit-templates`                                  | 创建可编辑工作副本，初始不启用                     |
| 读取、保存模板     | `GET / PUT /admin/api/v1/outfit-templates/{templateId}`                      | 保存工作副本，递增对象修订，不覆盖已冻结版本       |
| 冻结版本           | `POST /admin/api/v1/outfit-templates/{templateId}/versions`                  | 固定新模板版本并选择是否启用                       |
| 启用与暂停         | `PUT /admin/api/v1/outfit-templates/{templateId}/availability`               | 影响后续选择，不改已发布内容                       |
| 查询、创建方案     | `GET / POST /admin/api/v1/outfit-plans`                                      | 具体方案引用不可变模板版本，保存实际单品和颜色     |
| 读取方案           | `GET /admin/api/v1/outfit-plans/{planVersion}`                               | 读取不可变方案                                     |
| 查询图库           | `GET /admin/api/v1/outfit-images`                                            | 按日五行、用途、方案、颜色、单品、场景和月份筛选   |
| 读取、保存分类     | `GET / PUT /admin/api/v1/outfit-images/{assetId}`                            | 保留原素材，追加分类修订与复用开关                 |
| 查询使用记录       | `GET /admin/api/v1/outfit-uses`                                              | 查询预留、公开使用与释放记录                       |
| 读取、选择每日方案 | `GET / PUT /admin/api/v1/day-corrections/{correctionId}/outfits/{imageSlot}` | 在订正工作副本中整体选择方案与图片，或请求缺图生成 |

现有图片上传、预览、安全停用、订正 `apply`、发布和排期接口继续使用，不为相同操作另造入口。选择操作不直接发布。

`GET / POST /admin/api/v1/outfit-images/{assetId}/inspections` 已接通来源/检查历史读取和追加检查。六项允许待检查，权利材料、AI标识独立记录；服务端计算结论，写入仍需If-Match、幂等键与CSRF。当前投影参与新选用，原素材和已发布/排期快照保持；受影响未提交选用需要重新确认。检查不会打开暂停复用开关，也不等同于下线。具体见 [ADR-0042](../architecture/adr/0042-append-only-image-inspections.md)。

2026-09-11 增量：[ADR-0043](../architecture/adr/0043-independent-library-image-intake.md) 区分图库独立入库与既有草稿上传。`POST /admin/api/v1/outfit-images` 已实现并完成隔离验证，接收文件与既有来源元数据；不要求日期、草稿或图片位置，不修改任何日期。新素材待分类/检查，重复文件定位原素材，不覆盖原来源、分类与停用状态。上传回执与素材同事务保存，重试返回原结果；分类仍通过上述 GET/PUT 接口维护。网页上传入口可以继续进入原分类编辑器，业务库尚未部署该增量。

## 写入与分页约定

### 频道化使用记录

2026-11-03，延续 [ADR-0061](../architecture/adr/0061-audience-channel-content.md) 与 [ADR-0063](../architecture/adr/0063-audience-aware-production-persistence.md) 的频道身份，`DailyOutfitUse` 增加可选的 `audience` 对象，例如 `{"code":"adult_men","label":"成年男性"}`。频道化记录以 `draftId + audience.code + imageSlot` 区分同一草稿内的日期槽位，女装和男装可分别拥有同名主图、备选图和第三套；对外记录身份仍为 `useId`。

没有保存频道事实的旧记录保持原结构，省略 `audience`，对应内部 `legacy` 身份。省略不等于男装、女装或成人通用，不根据用户资料、图片外观或当前模板推测旧记录的人群。`origin=legacy_content` 只表示未绑定搭配方案的内容来源，因此新频道内容的补记也可以同时带 `audience`，不能仅凭 `origin` 判断频道。

冻结、预留复制、发布与图片下线后的实际交付记录使用同一频道及槽位身份，不能把另一频道的封面写入本条使用记录。同一内容版本仍共享日期、五行和五档；`audience` 不创建另一套日期事实。这个兼容字段不意味着自动生产入口、图库选用、数据库迁移或公开部署已经完成，运行验证分别记录。

图库的日期候选 GET 使用 `?audience=adult_women|adult_men` 选择目标频道；同一路径的选用 PUT 在 `SelectDayOutfitRequest.audience` 中传完整对象，例如 `{"code":"adult_men","label":"成年男性"}`。`DayOutfitSelection.audience` 返回本次候选所属频道，legacy 响应省略。明确选择的频道必须已经存在于该草稿的 `audience_channels`；频道草稿省略频道或指定不存在的频道返回 `INVALID_STATE_TRANSITION`，不从另一组推断默认，也不借图。旧无频道草稿省略时保持 legacy 行为。候选分页游标须绑定频道，不能跨频道续读；选用仍需当前订正 ETag、CSRF 和幂等键。

- 所有操作要求管理员会话；写操作继续要求同源 Origin、CSRF 和幂等键，修改现有对象同时要求 `If-Match`。
- 创建模板和不可变方案没有可供回传的旧对象 ETag；其幂等作用域分别为集合名称。其他操作使用目标对象 ID；幂等记录还区分操作者和操作名。
- 模板与图库读取返回不透明强 ETag。素材存在但尚未分类时返回 `revision=0`、`profile=null`、不可复用；首次保存也必须原样回传该 ETag。
- 日期选用沿用已有 day-correction ETag，绑定订正及草稿修订；幂等重试先恢复原结果，再判断新的修订冲突。
- `assetId=null` 明确请求按指定方案准备图片。任务与预留写入成功返回 `202`，已有图片可使用返回 `200`；两者都不能宣称已完成公开版本替换。
- 列表使用绑定筛选条件的不透明 keyset 游标，默认 20 条、最多 50 条。模板按更新时间、方案按创建时间、图片按素材 ID、使用记录按内容日期排序，并以唯一 ID 打破并列；非法或跨筛选游标返回 `INVALID_ARGUMENT`。
- 新增 `OUTFIT_NOT_ELIGIBLE` 表示方案或图片不符合选用条件。原因枚举区分硬条件、近期重复和未来预留；仅后两项允许显式放宽。
- 所有响应继续 `no-store`，携带请求编号。分类、权利、预留和内部版本只在管理接口出现。
- 待替换记录保留在使用历史中，但不继续占用未来日期，也不进入图片的 `reservedDates`；其已经实际公开的历史仍参与重复判断。

[示例文件](examples/outfit-library.json)提供模板、方案、待分类素材、合格素材、历史未知记录、图库复用与缺图生成等场景。`pnpm contract:check` 同时检查示例、反例和管理契约声明。库管理的运行时写入采用从 OpenAPI 提取的共享 JSON Schema，并补充实际单品、颜色角色与版本的语义校验；使用固定版本 Ajv 及格式校验器，服务端和管理页面共用，不另写一份字段定义。

## 已接通的管理与候选能力

- 后台“更多 → 内容与素材”进入 `/admin/library`：模板新建、复制、编辑、版本启用与暂停；在不可变模板版本上保存具体配色；图片分类、关联方案、复用开关与使用记录。
- `pnpm outfit:seed` 提供 20 套完整模板的显式初始化命令。重复运行恢复原操作结果，不覆盖维护者后续编辑；不会调用生图。当前只在隔离测试库验证，不能把命令存在理解为日常库已初始化。
- 每日候选 GET 在一个 PostgreSQL 只读一致快照内读取模板、图片和使用事实，返回沿用订正工作副本的 ETag。读取不创建任务、预留或发布内容。
- 排序先检查硬条件，再比较重复间隔、相邻模板家族、主题偏好、已有图片与使用频次；14 日是默认软偏好。使用次数按不同内容日期去重，已释放但有实际发布事实的历史仍计入，未发布且已取消的预留不计入。
- 实际图片核对单品、颜色位置、穿法、月份、场景与厚度；封面要求全身构图。相同方案、同文件别名及同组裁切不能作为同日不同封面；分别通过 `garment_mismatch`、`weight_mismatch`、`same_day_duplicate` 等原因解释。近期重复及未来预留是软条件，其他条件不允许靠 `allowRecentReuse` 绕过。
- 候选分页绑定订正、槽位、工作副本修订及排序结果摘要。资格或预留变化导致旧排序失效时返回 `400 INVALID_ARGUMENT`，要求从第一页刷新，避免静默漏项或重复。
- 未配置 Five 图片生成服务时，生成候选返回 `generation_unconfigured`；配置后可派发固定方案任务，使用保存的原槽位快照防止覆盖后续修改。原通用重生成入口不能为已绑定方案的槽位另行生成不相关的候选。

### 按适用日五行查图

`GET /admin/api/v1/outfit-images` 增加 `dayElement` 与 `imageSlot`，后台图库对应“适用日五行”和“图片用途”。例如：

```http
GET /admin/api/v1/outfit-images?dayElement=metal&imageSlot=required_alternative&month=9&scenario=commute&eligible=true&limit=20
```

这会查找适合金日备选图的九月通勤图片。金日大吉属水、次吉属金；黑色为主、白色为辅可匹配，主辅反转不能仅因颜色集合相同而通过。

- 仅传 `dayElement`：图片中已分类颜色全部属于该日大吉、次吉、平即可进入管理查询，可包含细节图，不代表已经满足封面用途。
- 同时指定 `imageSlot`：要求全身构图和明确主色位置，主色属于大吉，不含较差或不利色；备选图还必须有次吉且不含平色。只传用途、不传日五行时，匹配五种日五行中任一种即可。
- 未分类图片在启用上述任一筛选时排除；清空后仍可查找并整理。`eligible` 独立筛选复用资格，配色匹配不会自动完成检查、确认分类或启用复用。
- 最终在某日选用仍核对实际方案、衣物、月份、场景、模板版本、素材状态和轮换，不能直接用图库搜索替代每日候选与选用接口。单日人工依据写入尚未接通。
- 筛选参与游标作用域；改动日五行或用途后必须从第一页读取。存储层继续扫描后续批次直到填满结果或读完，不能因前 50 张均不匹配就提前返回空页。

页面切换筛选时丢弃旧查询及旧分页响应；从使用记录返回保留当前条件。真实列表加载与筛选交互已从原页面提取，前端只发送条件，不计算五档。独立对象地址、刷新后恢复 URL 条件和完整新导航仍在重设计范围内，见[本阶段验证](../reviews/2026-09-10-outfit-element-query.md)。

### 图库选用写入

每日选用 PUT 的图库分支已接通。目标必须是尚未提交、已有日历和文字的订正工作副本；初始缺图也可选用，必备图片齐全后再组装完整内容。在数据库中串行核对跨日期预留，同时锁住目标订正、草稿、所选模板及已知素材别名，再重新计算选择资格。`allowRecentReuse` 只放宽近期与未来占用提示；暂停复用、错误颜色、旧模板版本和同日重复仍拒绝。

成功时在同一事务内追加目标日期使用记录、绑定原素材、更新槽位选择、投影实际单品和配方、递增草稿与订正修订，并保存审计及幂等结果。重复操作先返回原结果；其他旧修订提交返回 412。替换已有选用会释放旧预留并保留事件；失效旧生成任务保留原次数和修订计数，不伪造额外尝试或费用。

文案、单品、场景、人群与替代说明来自同一方案。多色单品按“同一件衣物的不同颜色部分”完整展示；旧方案细节图不会随新方案继续交付。每件单品合并后的说明须符合既有 120 字限制，目的与要点合计不超过 300 字；无法完整展示的方案在保存或选用时明确拒绝，不截断。操作原因限制为 500 字，与现有图片选择记录一致。

当前该写入不会直接发布或排期，仍由既有订正 apply 执行。图片尚未完成或选用失效时不能冻结；生成完成后只在原槽位未变化时自动选入。冻结、排期、发布、取消、替换和恢复已同步使用记录，详见[发布使用验证](../reviews/2026-09-09-outfit-publication-usage.md)。

### 固定方案任务的恢复机制

Worker 已能识别绑定 `outfit_use_id` 的任务，从不可变方案生成 `five-outfit-plan-v1` 提示词，精确列出每件衣物的颜色、版型、材质、长短和穿法。迁移 000021 增加生成检查点：先保存调用意图，收到结果后保存上传所需的图片与来源，上传成功后转为既有素材引用并删除临时字节。

上传、完成记录或数据库确认丢失时先恢复已有结果；没有结果且无法确认供应商是否执行时，记录待核对并停止自动重生成。原始生成时间跨重试保持不变。具体取舍见 [ADR-0034](../architecture/adr/0034-durable-outfit-generation-checkpoints.md)。

每日选用 PUT 已接入请求与预留的事务派发、完成后自动选入和冻结前等待检查，验证使用真实数据库、真实图片存储与假供应商。本次生成结果以 `imageOrigin=current_generation` 与图库已有图片区别；允许首次选用并不改变其原检查、权利和 AI 标识状态。自动规划和追加检查入口仍须接通后再验收完整生产流程。

### 发布与使用事实

冻结时关联不可变内容版本；排期继续预留，取消及替换释放旧记录，重排或恢复另建记录保留原终态。公开事件记录服务端实际列出的封面、细节和备用素材；响应可选 `publishedAssetIds` 表示已知公开素材，缺少凭据时省略，不把未知当作零。它不代表用户实际浏览或穿着。

图库最近使用日期、按图查询和新一轮选择使用公开事件中的实际图片身份。版本发布后单图下线改变交付时，会补记新的公开素材，同时保留原图过去已公开的事实。`legacy_import` 是迁移导入；`legacy_content` 是当前运行中没有方案依据的旧内容记录，两者均不编造计划版本。

## 公共投影兼容

本阶段不改变现有公共路径、`DailyContent`、`PublicLook` 或 `GarmentItem`，旧内容保持可读。图库选用已把具体方案投影为现有 `looks`、`outfitFormulas`、`items` 和 `alternatives`，后续生成完成时也须复用这一规则：

1. 公共 `lookId`、`formulaId` 仍在每日不可变快照内定义与互相引用，不直接暴露模板、方案或分类的内部版本。
2. 场景、人群、标题、穿法和替代说明来自选中方案；单品颜色来自同一方案的具体部件，不能由提示词再次随机选择。
3. 普通单品投影为一项 `GarmentItem`。多色单品可按底色、纹样形成明确命名的颜色条目，说明它们属于同一件衣服，完整颜色同时进入相应配方；不得静默丢掉次要颜色。若投影超过既有数组或文本上限，创建方案时拒绝，不能截断后发布。
4. 常规单色、双色、三色配方继续遵守当前 PRD；实际方案与配方的 `lookIds` 必须一致。比例是穿搭参考，不从照片像素宣称精确测量。
5. 全身图和细节图分别进入既有封面与细节集合，多角度不增加每日方案数；仍保持 2+1 封面规则。

## 数据结构与升级

[迁移 000020](../../apps/backend/migrations/000020_create_outfit_library.mts)增加以下存储，不替换既有素材表：

| 表                              | 保存的事实                         |
| ------------------------------- | ---------------------------------- |
| `outfit_templates`              | 模板工作副本、修订和选中的模板版本 |
| `outfit_template_versions`      | 不可变模板版本                     |
| `outfit_plans`                  | 不可变具体方案与服务端匹配签名     |
| `outfit_image_profile_versions` | 原 `assetId` 对应的分类修订        |
| `outfit_image_profile_currents` | 当前分类指针，尚未分类时为空       |
| `daily_outfit_uses`             | 日期、槽位、方案和素材的使用投影   |
| `outfit_library_events`         | 追加式变更与补录证据               |
| `outfit_library_idempotency`    | 固定业务意图的请求摘要与结果       |

自动生产与订正图片任务各增加可空的 `outfit_use_id`。新任务绑定生成型预留，进而固定方案；已绑定任务不能改绑或清空。旧任务维持空绑定，不推断历史方案。后续 Worker 必须从任务绑定读取方案，并在执行及完成时检查预留是否仍有效，不能读取当前页面最后选择的方案替代旧任务依据。

数据库已约束模板版本归属、对象修订、单个草稿槽位的有效使用唯一性、原生必备封面去重、图片分类与方案关联、任务日期槽位归属，以及不可变记录的修改、删除和清空保护。库管理、选用、生成、冻结和发布记录保持各自业务事务一致；选用在锁内重新检查目标日期、实际单品与跨日轮换。自动规划仍未接通，不能据此宣称自动推荐已全面启用。

旧素材只补入空分类指针。迁移根据已有活跃指针、排期指针、发布审计和当前交付投影补记可确认的使用，记录 `legacy_import`；不伪造模板、具体方案、分类版本或首次浏览时间。`usedAt` 仅在已有发布审计提供时刻时填写，它表示发布使用，不表示真实用户浏览；后来才记录的交付投影不能证明某图最早出现的时刻。

没有真实来源依据的未发布版本不补成公开使用。原始图片、文件校验值、生成日期、内容快照、活跃与排期指针以及旧任务业务字段不改写。历史补录的原始数据可从保留来源重新生成，因此仅有该类派生数据时允许回滚；已有新模板、分类、选用变更、操作结果或新审计后拒绝回滚，保留历史并向前修复。

## 可复现验证

- `pnpm contract:check`：OpenAPI、生成类型、19 个正例、16 个反例和 15 项管理操作的契约保护声明。
- `pnpm check`：契约、366 日日历答案、格式、规则、类型和基础测试。
- `pnpm postgres:integration:check`：在临时隔离数据库中运行新旧迁移及存储回归，结束后清理。
- 仅运行图库迁移及 HTTP 数据库验证：`pnpm exec dotenv -e .env -- node apps/backend/scripts/check-poster-postgres.mjs --outfit-library-only`。
- 选择与分类规则：`pnpm --filter @five/backend exec vitest run src/outfit-library/outfit-selection.test.ts src/outfit-library/outfit-library.rules.test.ts`。

这些命令不调用图片供应商。当前尚未对日常使用的业务数据库执行新迁移；后续本地服务升级和正式部署分别验证。

第一阶段结果见[契约与迁移验证记录](../reviews/2026-09-08-outfit-library-contract-migration.md)，最新进度见[管理与候选验证记录](../reviews/2026-09-09-outfit-library-catalogue-selection.md)。

2026-09-14：[同文件停用修复](../reviews/2026-09-14-global-image-withdrawal.md)统一了现有版本停用、别名交付及缓存意图。`withdrawalEvents`按文件投影并保留原事件身份；独立图库停用命令和影响清单未包含在上述18项接口中。

## 2026-09-17三套目标

Issue #65 / ADR-0052允许在混色库存不足时，为备选选择另一款大吉色真实搭配；保留同日去重、主色、大吉/次吉限制、季节和来源检查。第三套现在参与自动生产请求，历史 `completedImageSlots` / `pendingImageSlots` 仍是已弃用的两张最低交付计数，完整情况读取 `imageSlots` 和三套进度。自动冻结在准备截止前等待进行中的第三套，截止时已有安全两套仍可展示，缺口进入未来30天运营待办。

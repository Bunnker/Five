# 每日男女图库准备：本地验证与真实库存缺口

日期：2026-11-07。

本记录区分源码与隔离数据库行为、业务库只读结果、图片候选和正式交付。未执行业务数据库迁移、正式图库导入、真实业务 Worker、上传、部署或真机验收；本轮男装 V2 候选已通过 ChatGPT web Pro 逐张生成和下载，但仍不是正式入库或公开交付。完整目标仍见[交付计划](../product/gender-recommendation-delivery-plan.md)。

## 自动图库准备

[生产 Worker](../../apps/backend/src/content-production/content-production.worker.ts)明确请求女装、男装及内部 `library_reuse` 模式。管理生成接口省略频道时仍保持旧行为；图库模式不创建图片任务，也拒绝生图重试，不用“生成完成”表示图库素材已准备。

[准备事务](../../apps/backend/src/content-production/postgres-library-reuse-production.ts)与[联合规划](../../apps/backend/src/outfit-library/daily-outfit-coverage.ts)把同日六槽作为一次分配处理：

- 读取真实方案、当前分类和检查、模板可用性、全局停用与使用历史；必备槽优先，同日跨频道检查素材ID、SHA、方案签名和图片组，拒绝不同身份的同一张图重复占槽。
- 有效已有预留固定保留，重跑只补缺槽。固定选择失效或搜索未完成时，不新增预留，并保留明确错误。
- 候选绑定、固定分类修订的 `daily_outfit_uses`、槽位选择、审计及真实单品/配方投影在同一事务完成。通用配色文字不代替真实方案。
- 最终可选目录限定到本次已锁定的模板版本与素材ID，锁扫描后并发导入的新行下一轮才参与；既保持跨日期占用的新鲜读，也不把未锁的新素材写成预留。
- `pending` 检查、材料和AI记录按[ADR-0048](../architecture/adr/0048-save-date-content-live.md)如实保留；明确失败、撤销、停用、分类不完整、失配仍拒绝，不把待补记录改成通过。
- 已公开、已排期、存在开放订正和旧生成模式的日期受保护。不覆盖历史快照，也不为已公开但没有 production 的日期新建另一份生产内容。

[迁移37](../../apps/backend/migrations/000037_add_library_reuse_production.mts)保存准备来源，旧记录默认 `automatic_generation`；存在图库准备记录时拒绝回滚丢弃来源。迁移只在临时隔离数据库执行，业务库尚未升级。

## 两套安全降级与配方

三套仍为每频道运营目标。第三套未齐时，自动发布在 `prepareBy` 前等待，截止后复用既有安全两套规则，不能重命名槽位或补出不存在的第三套。[ADR-0050](../architecture/adr/0050-available-outfit-pair.md)允许主方案加混色备选，也允许主方案加原第三套。

真实方案投影清理旧配方指向不存在或已改变配方的 look 引用。缺第三图时保留合法的空 `lookIds` 通用配方骨架；完整三套实际 look 与三个配方双向精确对应时，允许三套属于同一种配方类型，仍检查主辅档位、比例、颜色和引用。不因三套都是双色而拒绝合法的真实方案，也不放过断引用和不利主色。

任一频道仅有0或1套时，当前冻结仍要求每频道至少两套，因此自动链会等待整个日期。独立缺频道交付尚未实现；不能宣称缺男装时仍能由这条新自动链单独发布女装。既有已公开日期保持原内容，不受本地源码变更影响。

## 业务库只读覆盖

[覆盖命令](../../apps/backend/scripts/check-daily-outfit-coverage.ts)使用只读一致快照，不创建草稿、图片、预留或生产任务：

```bash
pnpm daily-outfit:coverage --from 2026-11-07 --to 2026-12-06 --output output/research/daily-outfit-coverage/2026-11-07-2026-12-06-v2.json
```

[实际报告](../../output/research/daily-outfit-coverage/2026-11-07-2026-12-06-v2.json)读取113个方案、222张图库素材、664条使用证据。30日都沿用当前活动版本的配色依据，独立逐日重选结果如下：

| 范围 | 可选槽位 | 目标槽位 |
| ---- | -------: | -------: |
| 女装 |       68 |       90 |
| 男装 |        0 |       90 |
| 合计 |       68 |      180 |

齐备日0、确定不足日30、搜索未知日0，状态为 `insufficient_inventory`，实际退出码2。报告不模拟新增跨日预留，也不保留特定草稿的固定选择，因此它是库存与规则评估，不能作为30日实际排期完成凭据。生产模式另在写事务中保留原预留。

搜索上限会单独返回 `search_incomplete`、退出码3，并计入 `unknownDays`；未知不能误报为确定缺图。CLI隔离mock已验证这条退出路径。读取或输入错误为1，齐备为0。

## 图片复核与入库准备

此前的[29张视觉汇总](../../output/research/gender-lifestyle-20261026/candidate-visual-rollup-20261107.json)合并前轮4张与本轮实际原图查看25张：候选视觉通过9、确定返工18、不确定2。文件SHA全部匹配原manifest；未修改原图、原prompt pack、原候选状态或正式图库标记。

[18条返工提示词](../../output/research/gender-lifestyle-20261026/male-candidate-visual-rework-prompts-20261107.json)保留实际单品与色位，并轮换场景和风格，明确两鞋可见、站姿清晰与自然材质。两张背景书本/文字不确定图单列，不混入确定返工。

[9张入库预检包](../../output/research/gender-lifestyle-20261026/male-visual-pass-intake-preflight-20261107.json)保留文件、尺寸、SHA、会话URL、固定prompt及方案来源。9张均为1024×1536，低于8MiB上传限制，完整planRef均匹配109方案来源；但没有真实 `generatedAt` 及已回读的服务端 `planVersion`，权利引用待建立，全部 `readyForExecute:false`。没有用文件mtime、下载时间或文件名冒充生成时间，没有伪造权利批准。

按原109个新增男装方案，已下载29、未下载80；另有18张确定返工及19张女装缺图，共117张待取得有效结果，其中1条已提交ChatGPT Pro待回读。两张不确定图若返工则增至119。以上是原批次素材任务数量，方案修订后应重新核对引用和数量。

## 原男装方案覆盖上限

后续优先级检查对完整111方案再做只读核对：109个拟新增方案加业务库2个正式男装方案，签名唯一。仅按真实当日配色依据及月份，原矩阵在当前30日的90个男装槽位中只有25个有任一方案适用，最多5日能选择三种不同签名。火、土、水依据的日期三槽均为空；木依据缺混色备选；只有金依据5日具有三槽完整的方案能力。来源、逐日证据与10项未执行的结构替换建议见[完整矩阵说明](../../output/research/gender-lifestyle-20261026/male-plan-upper-bound-111-20261107.md)。

这已经是忽略图片、轮换、材料和家族限制的理论上限，不能把全部原提示词生成完视为每日覆盖会自动齐备。已记录[修订建议](../product/gender-plan-coverage-revision-proposal.md)：维持111个目标，先以独立新批次修订未提交方案的主辅色与季节容量，保留原29个文件和1条待回读请求的证据，再验证连续日期并继续批量生图。

## 已执行验证

- `pnpm channel-freeze:postgres:check`：4个独立临时数据库、22项通过，运行结束均删除本次数据库。包含默认Worker先选五补六且原五个身份不变、真实方案精确投影、完整三套同kind、两种真实安全对在截止前等待/截止后排期并发布、无库存重跑、已有公开日保护、并发新入库下一轮再选，以及既有频道冻结、选用、生成与停用回归。全部使用合成数据和零付费任务。
- 后端定向9个文件、95项通过：覆盖联合规划、覆盖读取、生产Worker/service/status、自动发布、真实方案投影、首次冻结及生命周期。
- 网页定向3个文件、39项通过：API运行时校验、月历和内容工作台；后端与网页严格类型检查通过。
- `pnpm contract:check`通过：OpenAPI lint、生成类型一致、图库25个正例/24个拒绝输入/18项保护操作、生产频道及选图频道契约。
- `pnpm male-plan:check`通过109个方案、109个唯一签名；`pnpm male-plan:image-candidates:check`通过29个唯一已下载候选及80个缺项，视觉结论另见上述人工图像观察记录。

未运行全仓 `pnpm check` 或 `pnpm smoke`；没有把定向验证表述为整个产品通过。源码及相关文档差异空白检查通过，文档相对链接另行回读核对。

## 尚未完成的交付

- 男装 V2 的98条新提示词与10批队列已按方案固定；截至本次复核，前34张已由 ChatGPT web Pro 逐张生成并下载，44张候选 C2PA 审计已闭合；第20张鞋型需复核，其余33张通过视觉初看，不能把剩余64张或其他批次批量假设为成功。旧待回读砖红大衣已完成一次读取和下载，不重提。
- 先修订男装方案配色与季节矩阵，再正式导入并回读真实版本映射；补齐图片来源元数据、C2PA声明时间、人工检查、权利材料和AI标识，再通过合法图库API分类和启用复用。当前新图仍未正式审核或入库。
- 女装 V2 的63个新冬季方案已经生成固定的 canonical prompt pack 和6批待执行队列（11、11、11、11、11、8），每条都绑定真实 draft SHA、方案快照、五行色码、成年面孔年龄段和复核禁项；目前仍未提交到 ChatGPT Pro、未生成、未审核或入库。两段真实历史窗口的90/90结果只是在假设每个新方案各有一张合格图下成立，不能把方案排程当作图片交付。
- 44张现有候选的正式导入执行前置检查已经完成：真实 OpenAPI 回读字段、独立上传与草稿绑定的契约差异、权利材料、六项 inspection、AI 标识和日期选用顺序均已写入执行前置产物；当前 `ready=0`，没有上传或数据库写入。
- 完成剩余生图与返工后，重跑真实覆盖；现有活动日期通过正常新草稿/新版本补入频道，不能覆盖旧快照。
- 业务库迁移、默认自动运行和缺频道独立交付仍需完成，随后验收小程序日期、频道、详情、收藏、分享与偏好；本地测试不代表这些步骤已发生。

前34张 V2 图片均已保存到本地候选目录，并在[图片来源审计](../../output/research/gender-lifestyle-20261026/image-provenance-c2pa-audit-20261107.md)和[图库导入预检台账](../../output/research/gender-lifestyle-20261107/gallery-import-preflight-ledger-20261107.md)中按文件 SHA、C2PA 硬绑定、3条断言哈希、COSE签名和提示词方案引用逐张记录：

- [male-v2_double_coat_turtleneck-water-cyan-black-20261107.png](../../output/imagegen/male-plan-v2-20261107/male-v2_double_coat_turtleneck-water-cyan-black-20261107.png)：`9397d6917811f432d14fa1fad2cadf127ec7c82033bb699107e744dd442ae3f0`；
- [male-v2_short_puffer_thermal-wood-red-cyan-20261107.png](../../output/imagegen/male-plan-v2-20261107/male-v2_short_puffer_thermal-wood-red-cyan-20261107.png)：`9cd3764e45e2b455a4de6829f424b6f95523c66c2f0a5f9b10a389afc6fb69c6`；
- [male-v2_duffle_coat_cable-water-cyan-black-20261107.png](../../output/imagegen/male-plan-v2-20261107/male-v2_duffle_coat_cable-water-cyan-black-20261107.png)：`0aeb4aca2a998c334d9e2553e0b0caeec19d9b6865b1018462f39dccde11ac4c`；
- [male-v2_long_down_oxford-earth-ivory-khaki-20261107.png](../../output/imagegen/male-plan-v2-20261107/male-v2_long_down_oxford-earth-ivory-khaki-20261107.png)：`5123a0124ea2abdf611caacc908b83232487bf7b981a9ba93dd05a4d3db83aa6`。
- [male-v2_lined_parka_halfzip-wood-red-green-20261107.png](../../output/imagegen/male-plan-v2-20261107/male-v2_lined_parka_halfzip-wood-red-green-20261107.png)：`56e6ca8feaaf02dc7f248183dd267e8db3afac7e5647d36d5dbd04c7a8d129ce`。
- [male-v2_belt_coat_cardigan-fire-coffee-red-20261107.png](../../output/imagegen/male-plan-v2-20261107/male-v2_belt_coat_cardigan-fire-coffee-red-20261107.png)：`7d2acff966730695af4ebb2ca889ba918260d156aeb90f666562418858292a8f`。
- [male-v2_shell_fleece_layers-earth-ivory-coffee-20261107.png](../../output/imagegen/male-plan-v2-20261107/male-v2_shell_fleece_layers-earth-ivory-coffee-20261107.png)：`331ddeca879ba9b449995421d43d3feab509a9fa030ad8d2e04fe4b4015508d8`。
- [male-v2_heavy_blazer_rollneck-wood-red-cyan-20261107.png](../../output/imagegen/male-plan-v2-20261107/male-v2_heavy_blazer_rollneck-wood-red-cyan-20261107.png)：`0f3ae7d9e4c69716e2dc0c8cd71b01292e224ff833078483fc3a7422a1aeefc9`。
- [male-v2_wool_chore_mockneck-metal-navy-white-20261107.png](../../output/imagegen/male-plan-v2-20261107/male-v2_wool_chore_mockneck-metal-navy-white-20261107.png)：`dde190250febcd938622d0b1e76a0b38fd7c4dd0f34cdf01179a89beb00b84dc`。
- [male-v2_quilted_carcoat_crew-earth-ivory-khaki-20261107.png](../../output/imagegen/male-plan-v2-20261107/male-v2_quilted_carcoat_crew-earth-ivory-khaki-20261107.png)：`e714ac53f8d0f9a8060a8814d696a1913c414fc20382266edf0e8a4c590a0447`。
- [male-v2_insulated_bomber_pile-fire-coffee-purple-20261107.png](../../output/imagegen/male-plan-v2-20261107/male-v2_insulated_bomber_pile-fire-coffee-purple-20261107.png)：`100815e46995fe41f1d6c27d3baacf84c44bbe1ddd71b31a659f489e3f85cb45`。
- [male-v2_shearling_bomber_denim-metal-navy-ivory-20261107.png](../../output/imagegen/male-plan-v2-20261107/male-v2_shearling_bomber_denim-metal-navy-ivory-20261107.png)：`df112266dc02b8ad0dbe9f8553b07fc7daa73a68868c40a3d7270914dc8e2b13`。
- [male-v2_double_coat_turtleneck-wood-red-green-20261107.png](../../output/imagegen/male-plan-v2-20261107/male-v2_double_coat_turtleneck-wood-red-green-20261107.png)：`17d67940fcf6b559e34dfa1f0971c5acd38f489932804bef1cca22919a3d90be`。
- [male-v2_short_puffer_thermal-water-cyan-navy-20261107.png](../../output/imagegen/male-plan-v2-20261107/male-v2_short_puffer_thermal-water-cyan-navy-20261107.png)：`42b93ee1d648868ffb9d8115ec39f0785c32a877cf1d7cfb3d3b916d89dffa54`。
- [male-v2_duffle_coat_cable-wood-red-green-20261107.png](../../output/imagegen/male-plan-v2-20261107/male-v2_duffle_coat_cable-wood-red-green-20261107.png)：`74ddf4766fa976793381743f46c46772466650fc9073866a5381e82d81620e4c`。
- [male-v2_heavy_blazer_rollneck-earth-ivory-coffee-20261107.png](../../output/imagegen/male-plan-v2-20261107/male-v2_heavy_blazer_rollneck-earth-ivory-coffee-20261107.png)：`bd465c6d21397a191a7febf6c21f2fac88d2545a7f03e5c72a075066fe5bd42c`。
- [male-v2_belt_coat_cardigan-earth-ivory-coffee-20261107.png](../../output/imagegen/male-plan-v2-20261107/male-v2_belt_coat_cardigan-earth-ivory-coffee-20261107.png)：`28ccd6a64f0523e6b3cdb794129e50a02ec11b3d5e8eb3c31f497f83808d5058`。
- [male-v2_wool_chore_mockneck-fire-coffee-purple-20261107.png](../../output/imagegen/male-plan-v2-20261107/male-v2_wool_chore_mockneck-fire-coffee-purple-20261107.png)：`b7c4ff80d1f3ac7d5a7d455947ef228d1f1de00124b493fa527f0618ea3bc535`。
- [male-v2_lined_parka_halfzip-metal-navy-white-20261107.png](../../output/imagegen/male-plan-v2-20261107/male-v2_lined_parka_halfzip-metal-navy-white-20261107.png)：`cdcb15dd1de3228d1c137781a59d8704c9ad2bac5f27df548c532db586ea9a5c`。

十九张图的来源模型都只登记为 `gpt-image`，没有从元数据推断 GPT Image 2 或 Pro 档位；外部根信任、撤销和 TSA 信任仍未验证。十九张目前均为候选资产，正式图库预检为 `readyForExecute=0/29`，尚未正式审核、入库或公开交付。

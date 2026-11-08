# 后台重设计与现有工程的接入映射

2026-09-11，关联 [Issue #46](https://github.com/Bunnker/Five/issues/46)、[重设计规格](admin-redesign-brief.md)和 [ADR-0035](../architecture/adr/0035-admin-editing-workspace-and-module-interfaces.md)。基础布局和六个一级入口已按 [ADR-0039](../architecture/adr/0039-admin-shell-and-library-navigation.md) 接入；其余页面仍按下述顺序迁移，不代表整版完成。

## 保留的真实入口

| 当前入口                                   | 当前源码与职责                                        | 新设计中的位置与接入约束                                                               |
| ------------------------------------------ | ----------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `/admin`                                   | `AdminOperationsToday`，当前/下一期运营概览           | 保留今日工作台，消费服务端运营状态；不能用原型固定日期代替                             |
| `/admin/calendar`                          | `CalendarLoader`，按月读取运营摘要                    | 内容日历；保留只读读取、不创建草稿、不延长编辑租期                                     |
| `/admin/calendar/[fortuneDate]`            | `AdminDayDetailView`、单日配色及搭配选择模块          | 日期工作台；展示与编辑分开，复用已验证的并发、保存、生效和图文预览处理                 |
| `/admin/library?tab=templates`             | `OutfitLibraryScreen`、`TemplateEditor`、`PlanEditor` | 搭配库可直接发现；模板与具体配色方案使用现有契约，不能照抄原型的简化 `typeId` 数据模型 |
| `/admin/library?tab=images`                | `OutfitLibraryScreen`、`ImageEditor`                  | 图库可直接发现；保留旧链接兼容，使用现有分类修订、资格与使用记录                       |
| `/admin/analytics`                         | `AdminAnalyticsReportScreen`，页面支持7/30日查询      | 保留“数据”入口与已有报告；本次六页原型没有覆盖它，不能在重设计时删除                   |
| `/admin/issues`                            | 运营问题列表                                          | 运维待办；使用真实可操作问题和定位日期，不用静态红点或虚构任务计数                     |
| `/admin/security`                          | `SecurityEventsPanel`                                 | 保留安全事件与审计能力，继续受后台会话保护                                             |
| `/admin/emergency`                         | `EmergencyControlPanel`                               | 保留紧急控制入口；图库“暂停复用”不能替代安全下线与紧急控制                             |
| `/admin/content`                           | `ContentWorkbench`                                    | 保留高级内容管理；现导航“恢复安全版本”和“高级配置”指向同一地址，应收束成一个明确入口   |
| `/admin/content/drafts/[draftId]`          | 草稿详情页                                            | 保留对象地址与旧操作兼容；普通日常入口从日期工作台进入                                 |
| `/admin/content/versions/[contentVersion]` | 不可变版本详情页                                      | 保留版本查看、追溯与高级操作；不把历史版本原地变成可编辑对象                           |
| `/admin/login`                             | 既有单人后台登录                                      | 复用认证与会话，不引入新账号体系或另一套后台服务                                       |

入口证据来自 [导航](../../apps/web/src/app/admin/admin-navigation.tsx)、[图库页面](../../apps/web/src/app/admin/library/page.tsx)、[统计页面](../../apps/web/src/app/admin/analytics/page.tsx)、[安全页面](../../apps/web/src/app/admin/security/page.tsx)及[紧急控制页面](../../apps/web/src/app/admin/emergency/page.tsx)。本轮没有据此声称已完成这些真实页面的整体验收。

## 采用与舍弃

维护者 2026-09-11 补充：后台以小程序运营为主，网页和后台目标效果预览同步当前小程序界面，见 [ADR-0040](../architecture/adr/0040-mini-program-led-client-ui-and-admin-preview.md)。下面的管理流程继续采用；旧网页预览仅是接入中的已有实现，不再作为最终视觉基线。

采用 OJO + Gemini 的后台视觉规范、信息分组、四标签日期工作台、图库筛选和矩阵入口思路。真实页面继续使用 React/TypeScript、既有视觉基础组件和 OpenAPI 类型；后台样式放在明确作用域内，不改变公开网页和小程序主题。

原型 `model.js` 的固定日期、模拟发布、sessionStorage、数据URL图片、简化历史和任务示例不进入真实业务层。原型的“新建类型”“删除方案”“四项检查”也不是接口事实：必须分别核对现有模板/分类范围、可用性操作和完整检查字段，不能因原型存在按钮就新增或削减业务能力。

## 实施顺序

1. 已接入真实后台布局和导航：搭配、图库可以直接进入，保留全部既有入口，合并重复的高级入口；库标签与 URL 同步。见[阶段验收](../reviews/2026-09-11-admin-shell-integration.md)。
2. 日期编辑按已有工作副本和预览契约接入。把请求顺序、修订冲突、幂等和输入保留集中在日期应用模块；页面只呈现状态和发送操作意图，不能仅把大页面整体搬进一个Hook。
3. 库页面保留筛选和对象地址，按当前模板/方案/素材定义接入。矩阵统计须有服务端事实来源，不能把首个分页当全库数量。
4. 全局上传与素材追加检查已接入，见[上传验收](../reviews/2026-09-11-library-image-intake.md)和[检查验收](../reviews/2026-09-11-image-inspections.md)。同文件停用与版本详情状态已修正，见[停用验证](../reviews/2026-09-14-global-image-withdrawal.md)。继续补齐自动规划/复用优先、图库独立停用及影响清单；未实现的生成入口明确标注，不能假报任务已创建。
5. 在真实接口环境中验证登录、日期浏览、已有编辑继续、上传分类、方案选图、保存/发布/恢复、失败重试及权限边界。原型24项布局检查不能替代真实后台验收。

## 实现时继续遵守

- 业务日期与可执行动作由服务端决定；三类公共配方与2+1图片位置是不同概念。
- 公开预览复用公开组件及投影；不能让后台的简化原型冒充真实用户端版式。
- 发布内容通过新草稿、新版本替换，保留素材身份、来源与历史引用。
- 阅览日历和工作台不隐式写入；生成与业务变更保持PostgreSQL事务一致。
- 主后台接入前继续保留现有页面可用；不覆盖其他任务的未提交改动，不将本地验证表述成部署或公开试用完成。

# 人物与纪日左右排版调整

> 此版被用户后续否定。当前主卡以[四图指导的Ojo册页重设计](mini-program-ojo-folio-refinement.md)为准，第三列、装裱框及左题签已按新要求加入；下文保留历史记录。

> Issue #48 后已补齐真实年/月/日干支展示，见[ADR-0037](../architecture/adr/0037-date-level-ganzhi-year-month-display.md)。旧记录中的缺字段限制已解除。

- 2026-09-10，承接[原型同步 V7 / Issue #47](mini-program-ui-sync-v7.md)。
- 用户提供人物在左、纪日和竖排题字在右的参考图，明确要求反重力 Gemini 发挥设计判断重新布局中间主卡。
- 本轮仅改原型和原生主卡排版，不变更日历算法、权益、五档、配饰和详情。

保留已认可的人物山水、两句传承文案、动态纪日、今日/明日/当日宜穿及绢布色样；不恢复大“金色/火色”、圆按钮、第三句口号或右侧多余山峰。图片仅作视觉素材，文字由HTML/WXML渲染。

数据限制：当前公开CalendarInfo只有日干支ganzhiDay，没有年/月干支字段。可增加与选中日期一致的日干支；不照抄参考图示意文字、不添加前端算法或假年/月字段。其后如要完整年月日干支，需独立更新正式契约与服务端投影。

设计由实际Antigravity CLI的Gemini 3.8 Flash High执行，在隔离目录读参考图与当前两端代码；根代理接收后审查、验证和整合。生图仍遵守用户指定的ChatGPT Pro路线，本轮不调用新生图。

## 已实现与实测

- 反重力Gemini会话：`bcede58a-2312-48f7-85fb-f0e9f9a29fc1`。实际修改原型app.js主卡、style.css主卡、原生首页WXML与WXSS；其余业务逻辑不变。
- 左侧48%人物画幅，右侧纪日与两列竖排题字，底部继续显示动态宜穿标题及绢布。现有照片未镜像或换人。
- 根据375px实际截图回传Gemini精修，移除碰到脸部的渐隐，并放大题字。原生使用裁切容器与明确图片尺寸/位移，避免依赖image内部object-position。
- 根代理补充纪日自然换行和星期整体换行保护，防止长日期挤到五行小章；农历与日干支采用至少12px等效字号。
- 原型375px实际截图检查通过；430px尺寸检查无横向溢出。今天/明天均421px高（375px视口）。8/9显示乙卯日，8/10显示丙辰日；未到12点的免费明天没有主卡。
- 小程序构建、WXML/WXSS原生编译及46项客户端测试通过；开发者工具375px实看人物脸部、合十手势、两列题字与两日切换。最终设计演示包2,040,647字节，未超过2MiB。
- 仍遵守V7演示与真实接口边界，没有新增年/月干支字段或新的日期算法，没有上传发布。

[Gemini设计说明](../../output/playwright/five-gemini-calendar-ui/gemini-portrait-left-design.md)与[交给Gemini的任务](../../output/playwright/five-gemini-calendar-ui/gemini-portrait-left-brief.md)。

![原生左人右字](../../output/miniprogram/portrait-left-tomorrow.jpg)

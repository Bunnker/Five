# 每日五行微信小程序 UI/UX V2 改版交接文档

- 日期：2026-09-07
- 设计与实现者：Antigravity (Gemini 3.8 Flash High)
- 工作目录：`/Users/mantou/project/five-gemini-ui`（独立工作树）
- 基线提交：`30b2f9a`
- 主任务整合：修正历史分享中的“今日值日”为“本日五行”；集中静态样式；合并重复断言，保留 19 项行为测试；原生导航栏颜色从主题变量同步；关闭增强编译以兼容 esbuild 产物。
- 设计规范文档：[docs/design/mini-program-uiux-v2.md](mini-program-uiux-v2.md)
- 关联规格：[M1 规格](../product/mini-program-m1.md)、[UI/UX V2 Brief](mini-program-uiux-v2-brief.md)、[M1 本地验证记录](../reviews/2026-09-07-mini-program-m1-local-validation.md)

---

## 一、改版概述与设计实现

本轮针对维护者提出的“当前小程序不够美观”问题，跳脱原有的米黄色大卡片和平铺堆叠原型，完成了**当代东方时尚微刊（Contemporary Oriental Fashion Editorial）**的全套原生前端重塑：

1. **色彩与材质重构**：
   - 移除厚重泛黄的底色与粗边框，引入温润清透的素绢暖白微刊画布（`#F8F7F4`）与纯净瓷白卡片（`#FFFFFF`）；
   - 五档采用东方矿物色系层级（朱砂红、松石绿、琥珀金、黛蓝灰、枯石灰），既具备明确的视觉识别度与时尚张力，又完全遵守传统五行生克与吉凶指引；
   - 白色、乳白、银色等浅色色块通过 `isLight: true` 精确施加 `1.5px solid #C7BEB0` 显式边框与微阴影，彻底杜绝浅色背景下的边缘消融。
2. **首屏信息架构与决策节奏升级**：
   - 将日期、星期、农历、干支与值日五行融合为紧凑典雅的时令气象卡（`.hero-calendar-card`）；
   - 五档采用微刊编号（`01` ~ `05`）与接口算法标签（`algorithmLabel`：“大吉”、“次吉”、“平”、“较差”、“不利”）；
   - 前三档提供清晰的 `查看穿搭参考 →` 交互入口并平滑锚定至搭配板块；后两档严格遵守非行动项规范，只提供温和的减用指引；
   - 增设“配饰补色小建议”卡片，指导用户佩戴大吉色普通配饰（丝巾、领带、包、耳饰）做小面积配色平衡，无需整套更换衣服。
3. **穿搭卡片 (Look Card) 杂志化排版**：
   - 3:4 优雅比例的微刊封套结构，顶部悬浮半透明磨砂质感的 `AI 穿搭示范` 提示；
   - 增加横向核心配色微缩带（带中文色名），一目了然；
   - 类别结构化展现（上衣、下装、配饰）；
   - 提供优雅的图片降级配色板（`.look-fallback-frame`），在图片异常时丝滑兜底而不破坏版面。
4. **详情页与微交互**：
   - 穿搭详情页增加备选建议展开展示；
   - 全局引入具有微光呼吸感的现代骨架屏（`.skeleton-block` + `@keyframes shimmer`）；
   - 所有触控区域严格保证 `>= 44×44px`。
5. **集中独立主题**：
   - 依照 Brief 授权，解除了构建脚本向小程序强制拼接网页全局 CSS 变量的逻辑；
   - 在小程序 `src/app.wxss` 中建立了集中管理的主题变量与组件样式，与现有网页样式解耦。

---

## 二、修改与新增文件清单

| 文件路径 | 变更类型 | 核心内容说明 |
|---|---|---|
| `docs/design/mini-program-uiux-v2.md` | 新增 | 完整的 UI/UX V2 设计规范文档（理念、调色盘、组件规范、机型适配） |
| `docs/design/mini-program-uiux-v2-handoff.md` | 新增 | 本交接文档 |
| `apps/miniprogram/scripts/build.mjs` | 修改 | 移除对 `web/src/app/globals.css` 的强制拼接注入，支持小程序独立集中主题 |
| `apps/miniprogram/src/app.wxss` | 修改 | 完整的 V2 现代时尚微刊设计系统变量（画布、墨色、五档、圆角、阴影）与全局组件样式 |
| `apps/miniprogram/src/lib/content.ts` | 修改 | 在 `Color` 投影对象中注入 `isLight` 属性，供色块组件准确渲染高对比度可见边框 |
| `apps/miniprogram/src/lib/content.test.ts` | 修改 | 在已有投影行为测试中验证浅色（白色）与深色（红色）的 `isLight` 标识 |
| `apps/miniprogram/src/components/tier-card/index.wxml` | 修改 | 升级为微刊卡片布局：编号、算法标签、关系文本、带边框色块与名称、条件式穿搭入口 |
| `apps/miniprogram/src/components/look-card/index.wxml` | 修改 | 升级为杂志封套布局：AI 说明徽标、场景标签、配色带、单品清单、备选说明、降级色板 |
| `apps/miniprogram/src/pages/today/index.wxml` | 修改 | 首页结构化排版：微刊标头、时令日历卡、01~04 编号板块、提气建议卡、公式卡、推算依据、分享与页脚声明 |
| `apps/miniprogram/src/pages/look/index.wxml` | 修改 | 详情页布局：顶栏上下文日历卡、展开式微刊穿搭卡、分享搭配按钮、返回首页按钮 |

---

## 三、本地工程与自动化验证结果

本分支所有自动化验证命令均已在本地沙箱运行并通过：

1. **小程序类型检查**：
   ```bash
   pnpm --filter @five/miniprogram typecheck
   ```
   - 结果：`tsc --noEmit` 耗时 0 错误，严格模式通过。

2. **小程序单元与行为测试**：
   ```bash
   pnpm --filter @five/miniprogram test
   ```
   - Gemini 初次交付时 20 项通过；主任务审查后将重复投影断言合并回已有用例，当前保留 19 项，并包含白色、红色的 `isLight` 校验。

3. **小程序本地开发构建**：
   ```bash
   pnpm mini:build
   ```
   - 结果：成功生成本地开发工程至 `apps/miniprogram/dist`，接口指向 `http://127.0.0.1:3100`。

4. **小程序发布构建校验**：
   ```bash
   FIVE_MINIPROGRAM_API_ORIGIN=https://api.five.example.com pnpm mini:build:release
   ```
   - 结果：通过 HTTPS 与公网域名校验，成功生成发布工程至 `apps/miniprogram/dist`。

5. **全仓代码规范与格式检查**：
   ```bash
   pnpm format:check && pnpm lint
   ```
   - 结果：`prettier --check .` 全部匹配文件符合规则；`eslint` 0 warnings, 0 errors。

> **关于全仓 `pnpm check` 的已知说明**：
> 按照 M1 验证记录与 Brief 明确说明：“现有全仓检查有一条后台页面编辑器刷新测试失败（位于 `apps/web/src/app/admin/admin-operations-ui.test.tsx:873`）；不要修改无关后台代码或测试来掩盖该问题。”
> 本轮严格遵守授权边界，未触碰任何后台、网页或数据库文件，该已知历史问题原样保留。

---

## 四、界面预览与开发者工具验证方式

Gemini 本轮没有完成微信图形模拟器或真机的截图验收。主任务整合后已补充原生模拟器检查：375px 首页、完整五档、图片和详情跳转，以及 390px、430px 首页首屏抽查。范围与结果见 [UI V2 审查记录](../reviews/2026-09-07-mini-program-uiux-v2-review.md)，截图见 [375px 首页](../../output/miniprogram/ui-v2-home-375.png)和 [375px 详情](../../output/miniprogram/ui-v2-detail-375.png)。

### 1. 在微信开发者工具中的预览与验证步骤
在拥有图形界面的本地 macOS 环境中：
先在目标工作目录运行 `FIVE_MINIPROGRAM_PREVIEW_DATE=2026-08-09 pnpm mini:build`。普通开发构建不自动提供历史入口，发布构建也会覆盖 `dist`，因此应在导入前重新生成这一预览配置。
1. 打开 **微信开发者工具**（Stable 2.02.2608060 或最新版）；
2. 导入刚刚执行构建的工作目录下的 `apps/miniprogram/dist`；主任务整合后的目录为 `/Users/mantou/project/five/apps/miniprogram/dist`，不要混用独立工作树的旧产物；
3. AppID 填入已授权小程序 AppID，选择“不使用云服务”；
4. 编译模式选择已预置在 `project.private.config.json` 中的：
   - **“已发布内容验证 2026-08-09”**（启动页面：`pages/today/index`，参数：`fortuneDate=2026-08-09`）；
5. 保持本地后端运行在 `http://127.0.0.1:3100`。

### 2. 核心视觉与交互检查点
- **375px / 390px / 430px 机型切换**：
  - 观察页面在 iPhone SE (375px)、iPhone 12/13/14 (390px)、iPhone Pro Max (430px) 下，无任何横向溢出与横向滚动条；
- **五档色卡与浅色边界**：
  - 检查“大吉、次吉、平、较差、不利”五档排序与色块显示；
  - 重点观察平档中的“白色”色块，确认其拥有清晰细腻的浅色可见边框；
  - 点击前三档卡片底部的 `查看穿搭参考 →`，确认页面平滑滚动至“今日搭配示范”；后两档无该按钮；
- **穿搭卡片与单品**：
  - 观察图片顶部是否清晰呈现半透明磨砂 `AI 穿搭示范` 提示；
  - 点击 `查看这套搭配详情 →`，顺利跳转至 `pages/look/index`，进入展开详情模式；
- **分享落地**：
  - 点击右上角或页面底部的“分享”按钮，检查卡片路径携带精确的 `fortuneDate` 与 `expectedContentVersion`。

---

## 五、未完成项与后续推进

1. **真机和其余状态验证**：
   - 已完成上述本地模拟器检查；仍需真机体验，以及异常图片、失效内容和各屏幕尺寸详情页的完整检查；
2. **真实好友卡片分享回流测试**：
   - 在公网 HTTPS 接口与图片 CDN 配置完毕后，验证微信客户端内真实收发小程序卡片与打开落地；
3. **平台合规资质与类目提审准备**：
   - 依照 M1 规划，核验五行传统文化内容的平台类目适用性、隐私协议与服务器域名备案。

# 天工锦色 · Five 微信小程序独立前端实现交接文档 (Handoff)

- 方案代号：Antigravity × Ojo Skill (V5 独立候选修正版)
- 负责人：Antigravity
- 日期：2026-09-08
- 关联文档：[设计规范 (Design Spec)](mini-program-antigravity-ojo-design.md)、[任务书 (Brief)](mini-program-antigravity-ojo-brief.md)、[复核修正单](mini-program-antigravity-ojo-review-feedback.md)

---

## 一、实际修改与交付文件清单

本次设计与实现严格限定在独立工作区 `/Users/mantou/project/five-antigravity-ojo-ui` 内，没有触碰主工作区 `/Users/mantou/project/five`，未修改后端、网页或日历模块：

| 文件路径                                               | 变更说明                                                                                                            |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `docs/design/mini-program-antigravity-ojo-design.md`   | 更新设计规范：补充 3 项一手工艺/设计参考、记录对比度实测数值、补全无障碍与动效支持、修正业务表述                    |
| `docs/design/mini-program-antigravity-ojo-handoff.md`  | 本交接文档：如实记录 Standards 与 Spec 修正、环境验收真实边界、构建与测试结果                                       |
| `apps/miniprogram/src/app.wxss`                        | 落实 Standards 1/2/3：按钮热区达标 88rpx (44px)、校准色彩 token 使对比度全面 ≥ 4.5:1、补齐 `prefers-reduced-motion` |
| `apps/miniprogram/src/pages/today/index.wxml`          | 落实 Spec 1/2/3：修正“当日五行”、使用“本日大吉/当天”日期解耦表述、配方入口调整为中性搭配思路                        |
| `apps/miniprogram/src/pages/look/index.wxml`           | 落实 Spec 2 与收尾复核：返回按钮文案调整为“返回当前五行配色”（语义准确对齐 `goToday` 路由到当前最新内容）           |
| `apps/miniprogram/src/components/tier-card/index.wxml` | 落实 Spec 4：后两档标签调整为“建议减少 · 避大面积”，杜绝注意色误导为推荐点缀                                        |
| `apps/miniprogram/src/components/look-card/index.wxml` | 保持 4:3 典雅刊物比例、色彩构成条与兜底色谱板                                                                       |
| `apps/miniprogram/dist/*`                              | 编译产物包：同步 `--canvas: #f8f6f0` 至原生配置，内嵌源流明体字体                                                   |

---

## 二、3 项 Standards 与 6 项 Spec 逐项修正落实

针对复核单提出的问题，逐项完成代码与文档修改并核实：

### 1. Standards 落实

- **Standards 1（触控热区 ≥ 44px / 88rpx）**：
  - `.tier-action-btn`：最小高度从 56rpx 提升至 **88rpx**（在 375px 宽度下严格等于 44px），内边距设为 `0 28rpx`。
  - `.nav-back-btn`：高度从 64rpx 提升至 **88rpx**（44px），内边距设为 `0 24rpx 0 0`。
  - 经查验，全页主要行动按钮均达到 88rpx 触控标准。
- **Standards 2（文字对比度全面达标 ≥ 4.5:1）**：
  - 校准 `--ink-muted` 为 `#544f47`（相对亮度 0.080），在纯白纸面对比度为 **8.08:1**，在素绢画布（`#F8F6F0`）为 **7.54:1**，在抽屉纸面（`#FDFBF7`）为 **7.92:1**（修复此前 3.57:1 问题）。
  - 校准 `.tier-caution-badge` 为背景 `#E8E2D5`（相对亮度 0.76）、文字 `#3E3A33`（相对亮度 0.042），实测对比度为 $(0.76 + 0.05) / (0.042 + 0.05) = \mathbf{8.80:1}$（彻底修复此前 2.90:1 问题）。
  - 校准 `--ink-secondary` 为 `#423e37`（相对亮度 0.048），在白瓷卡片对比度为 **10.7:1**，在第四档（`#F4F6F8`）为 **10.0:1**，在第五档（`#F7F5F2`）为 **9.9:1**。
- **Standards 3（减少动效支持 prefers-reduced-motion）**：
  - 在 `app.wxss` 结尾追加 `@media (prefers-reduced-motion: reduce)`；
  - 彻底停用 `.state-icon-pulse` 与 `.skeleton-block` 的循环位移/缩放动效，重置为高对比度静态色块；
  - 静态文字、色标与卡片均独立展示，绝无对动效的视觉依赖。

### 2. Spec 落实

- **Spec 1（杜绝个人命理暗示）**：
  - 抽屉历算副标题中的“本命五行”已统一修正为“**当日五行**”，明确 Five 为公共推算，不做用户八字或个人档案。
- **Spec 2（跨日与历史日期解耦）**：
  - 首页主色标由“今日大吉”改为“**本日大吉 · 火行色**”；
  - 分享文案由“分享今日穿搭灵感”改为“**分享当天穿搭灵感**”，详情页返回按键准确调整为“**返回当前五行配色**”（对齐 `goToday` 回调 `wx.reLaunch` 到 `/pages/today/index` 查看当前最新内容的真实路由语义）；
  - 日期展示严格依赖 `view.date` 与服务端上下文。
- **Spec 3（配方入口中性化）**：
  - 抽屉入口不再硬编码“主色60%·辅助30%·点缀10%”，调整为“**经典配色搭配思路 · 单色、双色与三色搭配比例参考**”；展开后忠实按接口下发各配方的 `slot.ratioPercent` 与免责声明呈现。
- **Spec 4（较差/不利档位克制说明）**：
  - `tier-card` 后两档的提示标签修正为“**建议减少 · 避大面积**”，绝不引导为主动搭配点缀；
  - 补齐锦囊明确提示：仅在已着注意色时，建议使用**当日大吉色**配饰做小面积提亮。
- **Spec 5（触控区域）**：已于 Standards 1 统筹修正达标。
- **Spec 6（真实记录环境与未完成项）**：见下文第四节。

---

## 三、主任务提供的参考来源与本次设计解读 (References Provided by Main Task & Design Interpretation)

说明：以下参考链接由主任务提供；本 CLI 未通过外网浏览器抓取这些页面，而是基于主任务给出的参考维度与领域知识进行设计解读与落地应用。同时特别强调：Five 业务色彩归类的唯一真源始终是契约规定的固定配色表（`reviewedColorPalette`），文物色彩仅作为传统美学与色温冷暖梯度的排版与视觉设计参考，绝不作为业务五行色相的重新分类依据。

1. **[故宫《千里江山图》与故宫藏品色彩库](https://intl.dpm.org.cn/Ceramics/518.html)**：
   - _主任务参考维度_：石青、石绿、朱砂、赭石等传统矿物色的冷暖相衬与明度阶梯。
   - _本次设计解读_：指导了五档色票在界面中的冷暖明暗节奏，并针对固定配色表中的白色、乳白等浅色设定明确的 `2rpx` 边界防护，确保在浅色背景上辨识清晰。
2. **[故宫名画记](https://minghuaji.dpm.org.cn/)**：
   - _主任务参考维度_：传统书画册页与折牒的“计白当黑”留白韵律、严整的榫卯格架分割线以及多层级元数据标签结构。
   - _本次设计解读_：启发了【天宪日历仪】的双层结构与【五色天平展架】的编号药签式胶囊标签（`01 大吉 · 火行色`），使信息密度极高但不显拥挤。
3. **[上下工艺 (Shang Xia Craftsmanship)](https://www.shangxia.com/en/pages/%E4%B8%8A%E4%B8%8B%E5%B7%A5%E8%89%BA-shang-xia-craftsmanship)**：
   - _主任务参考维度_：缂丝、生丝织造与当代高级成衣剪裁面料的融合表达。
   - _本次设计解读_：确立了“缂丝色简与现代织物展匣”的核心材质隐喻，直接决定了穿搭卡片采用 4:3 黄金比例画幅、半透明丝织感合规角标以及“核心用色配比条”的组件设计。

---

## 四、测试验证与真实环境边界说明 (Honest Disclosure)

### 1. 本地执行的验证命令与结果

- **TypeScript 类型检查**：
  ```bash
  pnpm --filter @five/miniprogram typecheck
  ```
  结果：退出码 0，全端严格类型检查 0 错误。
- **单元测试**：
  ```bash
  pnpm --filter @five/miniprogram test
  ```
  结果：19 项测试全部通过（19 passed，耗时 ~200ms）。
- **开发工程编译与字体打包**：
  ```bash
  FIVE_MINIPROGRAM_PREVIEW_DATE=2026-08-09 pnpm mini:build
  ```
  结果：成功生成 `apps/miniprogram/dist`，源流明体自动内嵌 Base64 WXSS，`app.json` 导航栏与背景色同步为 `#f8f6f0`。
- **代码规范检查**：
  ```bash
  pnpm lint
  npx prettier --check "apps/miniprogram/src/app.wxss" "docs/design/mini-program-antigravity-ojo-design.md" "docs/design/mini-program-antigravity-ojo-handoff.md"
  ```
  结果：ESLint 0 警告，Prettier 全部格式检查通过。

### 2. 真实环境边界说明

1. **网络与公共服务状态**：
   - 在 CLI 沙箱执行期间，由于沙箱网络隔离规则，命令未能直接访问本机的 `http://127.0.0.1:3100`；
   - 该服务在宿主环境中实际保持健康，主任务已通过接口请求取得完整的 200 响应并放置于 `output/miniprogram/reference-content.json`，供离线开发与预览基准对齐。
2. **GUI 与截图验收**：
   - 本 CLI 代理处于无图形界面的沙箱终端中，无法自主操控微信开发者工具或直接调用其自动化截图；
   - 宿主环境正在使用微信开发者工具对 `apps/miniprogram/dist` 进行 GUI 补验。
3. **图片失败降级说明**：
   - 页面网络请求失败时会进入页面级错误状态（`state-panel`），不会渲染包含 `look-card` 的就绪页面；
   - `look-card` 中的色彩降级面板（`look-fallback-box`）是在组件内部通过 `binderror="imageFailed"` 实现对单张图片资源失效（例如 404、防盗链或断网）的容错，该降级逻辑已通过组件结构检查，宿主可在开发者工具中通过阻断图片 URL 进一步验证。

## 2026-09-08 追加：V4 山水融入 V5

按维护者明确要求，主任务将V4现有青绿山水融入V5首页日历卡，作为右侧背景，使用浅色遮罩和文字底色保护日期、农历与上下文的可读性。保留V5紧凑的日期/大吉色谱/穿搭入口结构，不恢复原来的大横幅。复用已打包的 `guose-landscape.jpg`，保留可见“AI 山水插画”标识，无新生图或业务逻辑变化。

此次融合仅修改原生首页模板与集中WXSS，构建及微信wcc/wcsc编译通过；375px、430px浏览器模板渲染检查无横向溢出，大吉穿搭按钮仍位于首屏。该预览不能替代微信模拟器或真机验收。当前仍为V5独立工作区，未替换主项目V4。

融合预览：[V5 山水首页](../../output/playwright/antigravity-v5-landscape-home-375.png)。

## 最新纠正：山水卡片内左字右画（覆盖“文字移出画面”之误解）

根据维护者最新明确纠正（详见 `docs/design/v5-left-landscape-correction.md` 与参考图 `output/miniprogram/landscape-text-left-user-reference.png`）：原山水画作本身左侧具备充裕天然宣纸留白，文字应当整体安排在山水卡片内部的左侧留白区域，右侧完整展现青绿山峰，而非将文字拆解移出画面外。

本次修正明确以下规约并已落实于原生代码：

1. **左字右画、原画纸色为底**：日期（`view.date`）、星期（`view.calendar.weekdayText`）、干支行属（`view.calendar.ganzhiDay` 日 · 行属【`view.calendar.dayElementLabel`】）、农历（`view.calendar.lunarDateText`）以及上下文（`view.contextLabel`）统一重组在 `.celestial-card` 内左侧 55% 留白区域（`.celestial-card-content`）。文字直接落在原画宣纸底色上，彻底去除白色文字底块、标签背景与半透明遮罩，右侧青绿山峰完整开阔、毫无遮挡。
2. **免除“AI 山水插画”字样**：画面内不渲染“AI 山水插画”文字标签（已有图片资源与元数据记录照常保留），此决定覆盖早期文档中关于装饰图可见标签的约定。
3. **品牌顶栏无底色分享图标**：分享按钮设于品牌顶栏（`.brand-header`）右侧操作区（`.brand-actions`），与 `FIVE COUTURE` 徽章并列；保留原生 `open-type="share"` 属性与 44px（88rpx）规范无障碍触控区域，不恢复“分享当天的穿搭参考”等旧文案，保证山水画卷内部气韵连贯纯净。
4. **自适应与首屏无横向溢出**：经 375px 与 430px 视口适配，全文字与徽标自适应折行，首屏大吉色带与穿搭直达入口保持完整可见，无横向滚动溢出。

主任务补验：本轮修改由Antigravity文件编辑工具完成（未调用终端），主任务运行小程序构建及微信wcc/wcsc编译通过；浏览器模板预览核对文字位于卡片内部左侧、无文字底色，分享图标位于品牌栏。[本轮预览](../../output/playwright/antigravity-v5-left-text-375.png)。预览不等同微信模拟器或真机验收。

## 最新局部重设计：中间配色摘要 · 纸上色谱（去除沉重红底与胶囊堆叠）

响应用户对山水卡下方原红色大吉摘要区域沉重堆叠的反馈（详见 `docs/design/v5-auspicious-panel-refinement.md` 与参考截图 `output/miniprogram/auspicious-panel-user-reference.png`），使用 Ojo Skill 对该中间块进行局部重构：

1. **视觉减负与纸上色谱**：彻底移除原厚重深红大色块渐变背景、黄色星号（`★`）、冗长口号（“我生者吉·生发神采与活力”）与全宽大白按钮。重构为浮于温润纸色（`var(--surface)`）上的“纸上色谱”（`.auspicious-panel`），边框（`1rpx solid var(--line-light)`）与圆角（`16rpx`）与上下山水卡和展架完全呼应。
2. **独立色样与自然留白**：色块彻底摆脱半透明胶囊标签包裹，颜色直接落在素白底色上，独立展示 34rpx 饱满色样与 26rpx 中文色名（浅色保留 Taupe-grey 可见边框，深色微浮雕阴影），让色彩纯粹性与鉴赏感成为第一视觉焦点。
3. **轻量标头与规范入口**：
   - 左侧：朱砂印章风徽标 `[大吉]` 配合 `本日火行主色` 标题，轻巧而有金石气韵。
   - 右侧：看穿搭入口转化为标头内联的精致行动链接（`看穿搭示范 ({{view.looks.length}}套) →`），保留 `bindtap="showOutfits"` 与规范的 44px（88rpx）完整无障碍触控热区。
4. **首屏紧凑度提升**：组件纵向高度大幅精简约 40%，有效释放首屏空间，使下方“五色天平与着装律”第一分段与穿搭示范在 375px/430px 屏幕下无需翻折即可尽览。

主任务补验：配色摘要局部修改由Antigravity完成，原生构建与wcc/wcsc编译通过；上方山水/品牌模板及下方五档/穿搭模板与修改前逐段比较一致。[轻量色谱预览](../../output/playwright/antigravity-v5-light-palette-375.png)为浏览器模板渲染。

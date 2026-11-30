# 每日五行小程序

2026-11-10：当前首页已接入 Gemini 4 方案的“每日五行／每日运势”顶部专区。日常使用 `pnpm mini:build` 并打开 `apps/miniprogram/dist`，读取真实接口与当前日期。设计样例单独构建到 `dist-preview`，不覆盖普通工程，也不再保留免费/会员或中午解锁模拟。

最新字体修正：日期条与三行日期统一完整臻楷字集，收紧至64px等效日期区；三列题字和宜穿题额采用自然书法字形，去掉单独黑体加粗。[实测与当前规格](../../docs/design/mini-program-calendar-readability.md#日期楷体与紧凑间距最新)。

当前日期权限按[ADR-0060](../../docs/architecture/adr/0060-public-outfit-window-thirty-days.md)开放未来30日内已发布内容，无会员或中午开放门槛。历史字体与交互记录见[字体与交互验收](../../docs/design/mini-program-calendar-readability.md)，其中旧解锁演示不再适用。

当前视觉已按原册页基调重新还原，覆盖下文粗黑体、大色圆的历史微调；人物区域直接沿用原图，日期与色名仍为原生文字。[最新基调与验收](../../docs/design/mini-program-album-reference-baseline.md)。

原生 TypeScript/WXML/WXSS 客户端，任务见 [Issue #42](https://github.com/Bunnker/Five/issues/42)，范围见 [M1 规格](../../docs/product/mini-program-m1.md)。

当前采用 Gemini × Ojo Skill 的首页 UI V6，由 Gemini 3.8 Flash High 设计并实现，主任务审查与整合。界面使用小程序独立的集中主题，五行配色语义继续复用网页配色表。代码已由 esbuild 预打包，工程关闭开发者工具增强编译，避免本机工具二次处理时出现入口模块未定义。

2026-09-10 已同步[原型确认版 V7](../../docs/design/mini-program-ui-sync-v7.md)：人物山水、五组绢布色样、日历/日期条、自然配色说明、配饰图和改良详情。当前事实以本节及[V7验收](../../docs/reviews/2026-09-10-mini-program-ui-v7.md)为准，下方V4/V5/V6保留演进记录。

后续主卡已按参考图由反重力Gemini改为[左人右字](../../docs/design/mini-program-portrait-left-layout.md)：左侧完整人物，右侧纪日与两列竖排题字，新增接口已有的日干支，绢布与业务规则保持。

当前已按用户四张参考图升级为[Ojo册页主卡](../../docs/design/mini-program-ojo-folio-refinement.md)：装裱人物画幅、左题签、右侧三列居中楷书、日期与日五行纸签、宜穿题额。日期三行已统一左对齐；Issue #48 已补齐接口年/月干支，第三行按所选日期展示完整年月日。旧响应缺少字段时仅显示已有日干支，不由客户端推算。见[干支展示验收](../../docs/reviews/2026-09-10-ganzhi-year-month-display.md)；仍保留真实接口与演示构建边界。

最新微调：日期三行统一加粗黑体、楷书题字加重，主卡色样恢复为柔和圆形并保留中文名；绢布不再在当前主卡展示。[实际效果与验收](../../docs/design/mini-program-ojo-folio-refinement.md#加粗字体与柔和圆形色样验收)。

## 查看完整设计演示

```sh
FIVE_ALLOW_OVERSIZE_PREVIEW=1 pnpm mini:build:preview
```

只有查看静态设计样例时，才用微信开发者工具打开 `apps/miniprogram/dist-preview`，工程名为 `five-miniprogram-design-preview`，选择“静态设计样例（非实时内容）”。已有样例日期直接可读，没有会员、单日解锁和中午门槛；没有样例或处于准备状态的日期不伪造正文。这里可查看双专区、十二生肖定位、日期切换和穿搭详情，不能把样例内容当作已发布结果或分享给好友。

`pnpm mini:build` 和 `pnpm mini:build:release` 输出到 `dist`；发布构建强制关闭演示并删除夹具图片，即便环境变量误设也不能携带演示数据。构建先写临时完整产物，再原子替换文件，避免开发者工具读到半成品组件。普通/发布构建检查主包不超过2MiB；上面的超限例外仅用于包含额外样例图片的本地设计预览。

## 本地启动

在仓库根目录运行：

```sh
pnpm install
pnpm local:setup
pnpm exec dotenv -e .env -- pnpm --filter @five/backend dev:http
```

另开终端运行 `pnpm mini:open`，重新构建后打开微信开发者工具的 **`apps/miniprogram/dist`** 工程，默认进入「当前内容」。macOS 会查找系统和用户的应用程序目录，其他安装路径可以用 `FIVE_WECHAT_DEVTOOLS_CLI` 指定。也可以运行 `pnpm mini:build` 后手动导入同一工程。开发构建默认请求 `http://127.0.0.1:3100`，读取后台已发布内容。

管理员微信登录开发者工具后可编译和预览。模拟器使用本机地址；真机需使用手机可达的地址。使用公开环境前配置 HTTPS 接口和图片域名，不把本机 `127.0.0.1` 当成手机能访问的服务。

日常用 `pnpm mini:open` 启动时直接读取 `/today`。调试指定日期时，可运行 `FIVE_MINIPROGRAM_PREVIEW_DATE=YYYY-MM-DD pnpm mini:build`，该日期须位于服务端开放窗口且已有安全公开版本。下次 `pnpm mini:open` 会恢复「当前内容」编译条件。

```sh
FIVE_MINIPROGRAM_API_ORIGIN=https://api.example.com pnpm mini:build:release
```

上面的域名仅说明变量用法，不能直接用于 Five。发布构建会校验显式 HTTPS Origin，启用域名检查，不包含开发预览标识、测试或运行时密钥。`AppSecret` 不属于客户端配置。

源码更改后重新运行构建，开发者工具会读取更新后的 `dist`。目录内生成的 `project.private.config.json` 不作为配置事实源；切换到发布构建后检查工具本地设置仍开启合法域名校验。

## 当前页面

- `pages/today/index`：今日、完整五档、颜色、穿搭、依据及指定日期分享落地。
- `pages/look/index`：穿搭详情与该方案的主动好友分享。

日期、时辰和五档只使用公共接口；展示期限消费服务端 `s-maxage`，扣除 `Age` 与请求耗时。到期、回到前台和版本变化均重新读取整包；隐藏后的旧请求不能重新显示内容。M1 不保存用户身份或离线内容。

历史分享的 `200 + s-maxage=0` 表示本次仍可展示的安全内容，不能当成无内容，也不能缓存复用；客户端最多展示 60 秒便重新确认版本和下线状态。今日接口的零期限则立即失效。失败时显示明确状态，每 15 秒在前台重试一次，隐藏后停止。

## 检查

`pnpm check` 包含严格类型与客户端行为测试；`pnpm mini:build` 生成原生工程。实际编译、375px 页面、管理员扫码真机预览和好友分享还需微信开发者工具验收。公开发布仍受平台审核、备案、合法域名和真实网络验收约束。

## 国色成衣 UI V4

2026-09-08 使用本地 Ojo UI/UX Skill 实现国风改版，规格见 [国色成衣](../../docs/design/mini-program-guose-design.md)。首页原创山水和标题字体位于 `src/assets`，字体在构建时内嵌，不需要访问外部字体域名。完整五档、图片与详情、配方/依据展开和原生分享继续使用公共内容投影。素材来源与授权见 [assets 说明](src/assets/README.md)。

## 天工锦色 UI V5

2026-09-08 按用户确认接入 [V5 设计](../../docs/design/mini-program-antigravity-ojo-design.md)：沿用 V4 原创山水和内嵌字体，日期文字位于画面左侧留白，分享改为顶部图标，大吉摘要采用浅纸色、独立色点与轻量穿搭入口。装饰山水不显示 AI 标题，来源记录和穿搭图既有标识保留。集成与原生验收见 [复核记录](../../docs/reviews/2026-09-08-antigravity-ojo-ui-review.md)。

## Gemini 原生首页 V6

按[接入规格](../../docs/design/mini-program-gemini-v6-native.md)实现用户确认的设计，穿搭示范放在五档、配饰建议和推算依据之后。原型的穿搭选项卡接为原生状态；前三档按公式字段关联对应方案，刷新后只保留仍有效的选择。详情使用原生页面，好友分享使用微信能力；生产客户端不读取静态JSON或网页原型。

## 可选微信登录（Issue #51）

2026-10-13审核整改：首页直接匿名浏览，首次进入、返回及会话恢复不自动弹登录。顶部不显示登录入口，用户可在“我的”主动登录，收藏等账号功能按需登录；已有会话自动恢复。登录不要求填写头像昵称，不接入手机号授权。演示模式不伪造登录，不因登录开放会员或未来日期。后端配置 `FIVE_WECHAT_APP_ID` / `FIVE_WECHAT_APP_SECRET`，AppID须与本小程序一致，AppSecret只保存在服务端私密环境。

后端按[登录契约](../../docs/api/wechat-login.md)提供会话创建/恢复/退出；部署前需按版本顺序完成数据库迁移。登录状态本地仅保存不透明凭证及必要状态，退出或401失效后清理；失败可重试。不要把凭证加入页面数据、日志或URL。

当前实际验证与真实联调未完成项见[实现验收](../../docs/reviews/2026-09-11-wechat-login-implementation.md)。

## 本地分享封面预览（2026-10-12）

真实接口模式除了HTTP还需运行分享派生任务。在仓库根目录另开终端执行`pnpm dev:share-covers`，它只运行已有分享封面缓存，不启动内容发布或付费生图。HTTP和任务需读取同一`.env`，使用同一图片存储；线上完整Worker已经含此步骤。

首页“分享”入口打开微信原生好友分享；朋友圈从微信菜单进入。未生成封面或离线时使用包内品牌图转存的微信本地文件，避免开发者工具直接解析包路径破图。完整验证见[分享接入记录](../../docs/reviews/2026-10-12-share-cover-integration.md)。

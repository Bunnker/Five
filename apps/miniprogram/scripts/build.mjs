import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
  copyFile,
  rename,
  stat,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isIP } from "node:net";
import { homedir, tmpdir } from "node:os";
import { checkPackageSizes } from "./package-size.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const release = process.argv.includes("--release");
const openDevTools = process.argv.includes("--open");
const designPreview = !release && process.argv.includes("--design-preview");
if (openDevTools && (release || designPreview)) {
  throw new Error("打开微信开发者工具请使用普通开发构建。");
}
const previewDate = release || openDevTools ? undefined : process.env.FIVE_MINIPROGRAM_PREVIEW_DATE;
if (previewDate && !/^\d{4}-\d{2}-\d{2}$/.test(previewDate)) {
  throw new Error("预览日期格式应为 YYYY-MM-DD。");
}
const apiOrigin =
  process.env.FIVE_MINIPROGRAM_API_ORIGIN ?? (release ? "" : "http://127.0.0.1:3100");
let origin;
try {
  origin = new URL(apiOrigin);
} catch {
  throw new Error("请设置 FIVE_MINIPROGRAM_API_ORIGIN 为接口的完整 Origin。");
}
if (
  origin.origin !== apiOrigin ||
  origin.username ||
  origin.password ||
  !["http:", "https:"].includes(origin.protocol) ||
  (release &&
    (origin.protocol !== "https:" ||
      isIP(origin.hostname.replace(/^\[|\]$/g, "")) !== 0 ||
      /(^|\.)(localhost|local|test)$/.test(origin.hostname)))
) {
  throw new Error("接口地址必须是 HTTP(S) Origin；发布构建必须使用公开 HTTPS 域名。");
}

// 先构建完整目录再逐文件原子替换，避免工具监听期间读到已删除但尚未重建的组件。
// 设计样例与真实接口构建隔离，预览不得覆盖开发工具默认打开的普通工程。
const publishedOut = join(root, designPreview ? "dist-preview" : "dist");
const out = await mkdtemp(join(tmpdir(), "five-miniprogram-build-"));
const entries = [];
async function collect(directory, relative = "") {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const name = join(relative, entry.name);
    const source = join(directory, entry.name);
    // 字体稍后内嵌；主卡已改为代码色圆，历史绢布图集无需进入客户端包。
    if (
      name === "assets/guose-display.woff2" ||
      name === "assets/five-inscription.woff2" ||
      name === "assets/five-calligraphy.woff2" ||
      name === "assets/five-fortune-calligraphy.woff2" ||
      name === "assets/five-calendar-print.woff2" ||
      name === "assets/five-brush-candidate.woff2" ||
      name === "assets/silk-color-atlas.png"
    )
      continue;
    if (!designPreview && (name === "development" || name === "assets/design-preview")) continue;
    if (entry.isDirectory()) await collect(source, name);
    else if (
      /\.(json|wxml|wxss|png|jpg|svg|woff2|txt|m4a)$/.test(entry.name) ||
      // 几渡的 runtime/conversation 由多个页面共享，逐文件保留 CommonJS 单例。
      (name.startsWith("jido/") && entry.name.endsWith(".js") && !entry.name.endsWith(".test.js"))
    ) {
      await mkdir(dirname(join(out, name)), { recursive: true });
      await copyFile(source, join(out, name));
    } else if (
      entry.name === "app.ts" ||
      (/^(pages|components)\//.test(name) && entry.name === "index.ts")
    ) {
      entries.push(source);
    }
  }
}
await collect(join(root, "src"));
await build({
  entryPoints: entries,
  outdir: out,
  outbase: join(root, "src"),
  bundle: true,
  format: "cjs",
  platform: "neutral",
  target: "es2018",
  minify: release,
  minifySyntax: true,
  treeShaking: true,
  define: {
    FIVE_MINIPROGRAM_API_ORIGIN: JSON.stringify(apiOrigin),
    FIVE_MINIPROGRAM_DEVELOPMENT: JSON.stringify(!release),
    FIVE_MINIPROGRAM_DESIGN_PREVIEW: JSON.stringify(designPreview),
  },
});
// 小程序拥有独立集中的主题与样式定义（UI/UX V2），不再强制拼接网页 CSS 变量。
// 原生导航栏不读取 WXSS，构建时同步画布色，避免系统区域仍沿用旧主题。
const theme = await readFile(join(root, "src/app.wxss"), "utf8");
// 将字体字集内嵌到产物，首次打开不依赖额外字体域名或网络请求。
const displayFont = await readFile(join(root, "src/assets/guose-display.woff2"));
const elementFont = await readFile(join(root, "src/assets/five-inscription.woff2"));
const calligraphyFont = await readFile(join(root, "src/assets/five-calligraphy.woff2"));
const fortuneFont = await readFile(join(root, "src/assets/five-fortune-calligraphy.woff2"));
const calendarFont = await readFile(join(root, "src/assets/five-calendar-print.woff2"));
const brushFont = await readFile(join(root, "src/assets/five-brush-candidate.woff2"));
const fortuneFontFace = `@font-face { font-family: "FiveFortuneCalligraphy"; font-style: normal; font-weight: 400; font-display: swap; src: url("data:font/woff2;base64,${fortuneFont.toString("base64")}") format("woff2"); }`;
await writeFile(
  join(out, "app.wxss"),
  fortuneFontFace +
    "\n" +
    `@font-face { font-family: "GenRyuMinTW"; font-style: normal; font-weight: 500; font-display: swap; src: url("data:font/woff2;base64,${displayFont.toString("base64")}") format("woff2"); }\n@font-face { font-family: "FiveInscription"; font-style: normal; font-weight: 400; font-display: swap; src: url("data:font/woff2;base64,${elementFont.toString("base64")}") format("woff2"); }\n@font-face { font-family: "FiveCalligraphy"; font-style: normal; font-weight: 400; font-display: swap; src: url("data:font/woff2;base64,${calligraphyFont.toString("base64")}") format("woff2"); }\n@font-face { font-family: "FiveCalendarPrint"; font-style: normal; font-weight: 400; font-display: swap; src: url("data:font/woff2;base64,${calendarFont.toString("base64")}") format("woff2"); }\n@font-face { font-family: "FiveBrushCandidate"; font-style: normal; font-weight: 400; font-display: swap; src: url("data:font/woff2;base64,${brushFont.toString("base64")}") format("woff2"); }\n${theme}`,
);
const canvasColor = theme.match(/--canvas:\s*(#[\da-f]{6})\s*;/i)?.[1];
if (!canvasColor) throw new Error("小程序主题必须定义六位 HEX 的 --canvas 颜色。");
const appConfigPath = join(out, "app.json");
const appConfig = JSON.parse(await readFile(appConfigPath, "utf8"));
appConfig.window = {
  ...appConfig.window,
  backgroundColor: canvasColor,
  navigationBarBackgroundColor: canvasColor,
};
await writeFile(appConfigPath, JSON.stringify(appConfig, null, 2) + "\n");
const config = JSON.parse(await readFile(join(root, "project.config.json"), "utf8"));
// 工具优先读取私有编译条件。普通工程明确启动首页，覆盖上一次的指定日期。
const startup = designPreview
  ? { name: "静态设计样例（非实时内容）", query: "designPreview=1&fortuneDate=2026-08-09" }
  : previewDate
    ? { name: `已发布内容验证 ${previewDate}`, query: `fortuneDate=${previewDate}` }
    : { name: "当前内容", query: "" };
const condition = {
  miniprogram: {
    current: 0,
    list: [{ id: 0, pathName: "pages/today/index", scene: null, ...startup }],
  },
};
if (!release) {
  await writeFile(
    join(out, "project.private.config.json"),
    JSON.stringify({ condition, setting: { urlCheck: false } }, null, 2) + "\n",
  );
}
await writeFile(
  join(out, "project.config.json"),
  JSON.stringify(
    {
      ...config,
      ...(designPreview ? { projectname: `${config.projectname}-design-preview` } : {}),
      miniprogramRoot: "./",
      setting: { ...config.setting, urlCheck: release },
      ...(!release ? { condition } : {}),
    },
    null,
    2,
  ) + "\n",
);
async function filesIn(directory, relative = "") {
  const files = [];
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const name = join(relative, item.name);
    if (item.isDirectory()) files.push(...(await filesIn(join(directory, item.name), name)));
    else files.push(name);
  }
  return files;
}
const outputFiles = await filesIn(out);
let packageSizes;
try {
  packageSizes = checkPackageSizes(
    await Promise.all(
      outputFiles.map(async (name) => ({ name, bytes: (await stat(join(out, name))).size })),
    ),
    (appConfig.subPackages ?? appConfig.subpackages ?? []).map(({ root }) => root),
    {
      allowOversize: designPreview && process.env.FIVE_ALLOW_OVERSIZE_PREVIEW === "1",
    },
  );
} catch (error) {
  await rm(out, { recursive: true, force: true });
  throw error;
}
await mkdir(publishedOut, { recursive: true });
const previousFiles = await filesIn(publishedOut);
for (const name of outputFiles.sort(
  (a, b) => Number(a.startsWith("pages/")) - Number(b.startsWith("pages/")),
)) {
  const target = join(publishedOut, name);
  await mkdir(dirname(target), { recursive: true });
  const temporary = `${target}.five-build-tmp`;
  await copyFile(join(out, name), temporary);
  await rename(temporary, target);
}
const retained = new Set(outputFiles);
for (const name of previousFiles) {
  if (!retained.has(name)) await rm(join(publishedOut, name), { force: true });
}
if (!designPreview)
  await rm(join(publishedOut, "assets/design-preview"), { recursive: true, force: true });
await rm(out, { recursive: true, force: true });
console.log(
  `已生成${release ? "发布" : designPreview ? "设计演示" : "本地开发"}工程：${publishedOut}\n接口：${apiOrigin}\n主包：${packageSizes.mainBytes}字节${packageSizes.subPackages.map(({ root, bytes }) => `\n分包 ${root}：${bytes}字节`).join("")}\n合计：${packageSizes.totalBytes}字节（本地产物，最终编译体积以微信工具为准）`,
);
if (openDevTools) {
  const macCli = "wechatwebdevtools.app/Contents/MacOS/cli";
  const cli =
    process.env.FIVE_WECHAT_DEVTOOLS_CLI ??
    [join("/Applications", macCli), join(homedir(), "Applications", macCli)].find(existsSync);
  if (!cli) {
    throw new Error("找不到微信开发者工具 CLI，请设置 FIVE_WECHAT_DEVTOOLS_CLI。");
  }
  execFileSync(cli, ["open", "--project", publishedOut, "--lang", "zh"], { stdio: "inherit" });
}

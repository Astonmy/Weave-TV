# 改版交接（阶段 2 起点）

本文件记录《WeaveTV 深度改版》的当前进度与下一步，供新会话直接接手。

## 已完成

- **阶段 0**：全仓 Toonflow→WeaveTV；剩余旧名仅外部契约（赞助已按用户要求删除，`/web/toonflow/*`、`signPath` slug、`skills/v118workflow/references/sourceMap.md` 的历史 commit 链接、模型供应商 id `apiMart` 保留）。`packages/branding` 为品牌单一真实源。
- **阶段 1**：`apps/web/src/styles/{tokens,elementPlus,index}.scss` 已接入 `main.ts`；`packages/assets/logoMark.svg` 与 favicon `apps/web/public/weaveTvIcon.svg` 已改为白色圆角块 + 黑鸟；`styles/brand.scss` 不再对新标志做暗色反相。`packages/assets/logo.iconset` 与 `logo.ico` 仍待同步。
- **阶段 2 文档**：[docs/informationArchitecture.md](docs/informationArchitecture.md)。
- **阶段 3 文档**：[docs/capabilityInventory.md](docs/capabilityInventory.md)（25 项能力基线）。
- **设计语言**：[docs/designLanguage.md](docs/designLanguage.md)（令牌、色彩、形状、图标与故意保留清单）。

## 已定的默认决策

项目库作为登录落地页；设置暂不路由化（留给阶段 4）；时间线留到阶段 3；`companyName/author` 为 `Astonmy`，联系邮箱 `astonmy0916@gmail.com`；暗色跟随系统。**配色为纯黑白双主题**，primary、accent 与成功/警告/危险语义色全部使用灰阶；旧 `#409eff` 设置值读取时迁移为跟随主题。**标志与应用图标采用白色圆角块 + 黑鸟**。

## 已完成（T2.1a / T2.1b / T2.1c 外壳）

1. `apps/web/src/pages/home/index.vue`：侧栏收敛为 `projects`（项目库，hero 与项目列表同屏）、`explore`、`capabilities`（原插件市场，标题与入口同步改名）、`assets`（管理员）、`trumanMap`（工具区）。`sectionAlias = { home: "projects", pluginMarket: "capabilities" }` + `resolveSection()`，旧书签与 `#hash` 继续可用；未知分区回落 `projects`。
2. 项目库：`pages/projects/index.vue` 标题/计数/引导文案、网格 260px；`projectCard.vue` 悬停上浮+阴影+主色描边；`projectCover.vue` 封面 16:9 + 品牌渐晕占位；`projectLaunchCard.vue` 虚线"新建"卡。
3. 创作台外壳：`workspaceMenu.vue` 显示当前项目名、退出改为"返回项目库"并说明文件保留；`workspace/index.vue` 品牌渐晕背景、`.vue-flow` 与网格层透明（点阵保留）、`?view=` 深链与切换回写 URL；`canvasEmpty.vue` 快捷项品牌色图标块。
4. i18n：`extract` 消息 4488 → 4491（`项目库`、`能力中心` 等）。

## 下一步

1. 白模预演迁入 `/workspace?view=trumanMap`：将创建请求接入创作台项目创建链路，再移除侧栏入口。
2. 阶段 3 能力逐项验收与阶段 4 安装器素材、产物命名和文档重写。
3. 完成原生图标位图极性同步及 i18n/build/typecheck 验收。

## 施工纪律（本次会话踩过的坑）

- 批量改文件一律显式 UTF8 读写：`[System.IO.File]::ReadAllText($p, $utf8)` / `WriteAllText`，**不要**用 `Get-Content`/`Set-Content` 默认编码，也不要 `ReadAllText(path)` 单参形式（Windows 下按 ANSI 解码会把中文写成乱码）。
- 替换脚本先用单文件 dry-run 并核对 diff，再全量跑；PowerShell 里 `@(@('A','B'))` 遍历得到的是字符串，`$p[0]` 取到首字符，会把文件写成字符级损坏。
- 原生/安装器文件（`apps/desktop/native/*`、`installer/*`）改动前先 `git diff` 确认有无用户未提交改动，破坏后只能 `git checkout HEAD --` 还原并重做。
## 黑白化收口记录（阶段 2 视觉）

- pages/home/index.vue：欢迎区三张轮播卡 SVG 由蓝调（#409eff/#6db5ff/#337ecc/#13202f）改中性灰阶（#1f1f22/#232326/#1b1b1e + #f5f5f5/@.12 光晕 + #3f3f46/#a1a1aa 卡片块）。
- pages/workspace/index.vue：右下角 AI 助手按钮原青紫流体（#6edfdc/#96f9f0/#8588ff/#adfff0/#10aec1/#765bd3 等）全部改为 --el-* 与 color-mix 灰阶，ilter: saturate() 改 rightness()。
- pages/home/pages/home/index.vue：发送按钮 12 个浅色常量改为 --el-color-primary / --el-bg-color（暗色下白底黑字、浅色下黑底白字）。
- 主题色设置：defaultUiSettings.primaryColor 默认改为空字符串，lib/appearance.ts 仅在填了六位 hex 时才覆盖 --el-color-primary，否则移除内联覆盖让令牌生效；设置面板显示"跟随主题"；"节点连线高亮颜色"默认回退 #d4d4d8。用户仍可在设置里选具体色值（能力保留）。

## 整仓验收扫描（2026-12，阶段 0/1 交付前）

- 0 字节跟踪文件 0 个；md 中旧名残留 0（仅外部契约）；快速开始指向 `https://github.com/Astonmy/Weave-TV.git`。
- `@weavetv/branding` 被 6 个文件引用（electrobun 配置、桌面 build/packageLinux、web about/homeAccount、品牌包自身）。
- 能力基线 nodes 9 / tools 12 / skills 3 / teams 1 = 25，未减；11 个注册全局名见 [capabilityInventory.md](capabilityInventory.md)「不可改的注册名」。
- `apps/mobile/native/manifest.xml` 相对 HEAD 仅 1 行差异（`android:label`），无字符级损坏。

## 剩余工作（按依赖顺序）

1. 白模预演迁入 `/workspace?view=trumanMap`：现 `pages/home/pages/trumanMap/index.vue` 把创建请求 `emit("create", {...})` 交给 `/home` 的 `createProject`，迁入创作台需重建目录选择与 `sceneProject` 全屏接管。
2. 阶段 3 / T3.2 能力逐项升级（尚未开始任何一项）。
3. 阶段 4 安装向导位图与 PKG 背景图：本机无 `makensis`（`packageWindows.ts:20` 写死路径），只能在 CI windows runner 验证。
4. 图标：`logoMark.svg` 与 favicon 已更新为白块黑鸟；`packages/assets/logo.iconset` 和 `logo.ico` 位图尚需同步重制。
5. i18n：新增导航键后同步 20 个语言文件，保持 `bun run --filter '@weavetv/i18n' extract` 通过。
6. 验收：web build + typecheck（既有两条错误之外的不得新增）；三个旧深链手测可达；`git diff` 确认 `weaveTvCanvas` 格式、工作区目录、多租户路径零改动。

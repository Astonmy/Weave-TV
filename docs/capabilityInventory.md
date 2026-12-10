# WeaveTV 能力清单（阶段 3 / T3.1 基线）

本清单是后续所有改版的验收基线：**任何一项能力的 id、注册名、入口都不得删除或改名**，只能在现有基础上增强。

## 不可改的注册名

宿主与插件之间的挂载契约，改名即失效，**只允许新增不允许改名或删除**（全部小驼峰）：

`weaveTvNodes`、`weaveTvNodeHost`、`weaveTvNode`、`weaveTvToolHost`、`weaveTvToolClient`、`weaveTvToolViews`、`weaveTvTool`、`weaveTvTiptapHost`、`weaveTvExts`、`weaveTvExtHost`、`weaveTvExt`。

其中 `weaveTvTiptapHost` 常被误写成 `weaveTvTipTapHost`，以代码为准。
**基线核验（2026-12）**：`packages/nodes` 9 个、`packages/tools` 12 个、`packages/skills` 3 个、`packages/teams` 1 个，合计 25 项，与下列清单逐项对齐；阶段 0/1/2 的改名与改版未增删任何能力。

## 1. 节点（packages/nodes）

注册机制：构建产物挂到 `window.weaveTvNodes[node]`（[packages/nodeScaffold/index.ts](packages/nodeScaffold/index.ts)），节点 id 与目录同名，宿主按 id 加载。

| 节点 id | 用途 |
| --- | --- |
| `textNode` | 文本输入与编辑 |
| `imageNode` | 图像输入/处理 |
| `videoNode` | 视频输入/处理 |
| `audioNode` | 音频输入/处理 |
| `imageGenerationNode` | 图像生成 |
| `videoGenerationNode` | 视频生成 |
| `audioGenerationNode` | 音频/配音生成 |
| `frameAnalysisNode` | 视频分帧与画面分析 |
| `trumanMap` | 白模预演（3D 走位与镜头预演） |

## 2. 工具（packages/tools）

工具通过脚手架打包为 `.tool.js`，宿主暴露 `weaveTvToolHost`。

| 工具 id | 用途 |
| --- | --- |
| `askUser` | 向用户追问、结构化选择 |
| `assetOperator` | 素材增删改查 |
| `browser` | 内置浏览器操作 |
| `canvas` | 画布读写与节点编排 |
| `ffmpeg` | 转码、抽帧、拼接 |
| `pluginDeveloper` | 插件开发辅助 |
| `sandbox` | 沙箱执行 |
| `skillOperator` | 技能调用 |
| `trumanMap` | 白模预演控制 |
| `webFetch` | 抓取网页正文 |
| `webSearch` | 联网搜索 |
| `workspace` | 工作区文件操作 |

## 3. 技能（packages/skills）

| 技能 id | 用途 | 备注 |
| --- | --- | --- |
| `canvas` | 画布操作指引 | 当前维护 |
| `workflow` | 工作流编排指引 | 当前维护 |
| `v118workflow` | 历史工作流指引 | 保留，`references/sourceMap.md` 记录来源 commit，属历史记录，不删 |

## 4. 团队（packages/teams）

| 团队 id | 用途 |
| --- | --- |
| `storyboardTeam` | 分镜团队：多角色协作产出分镜 |

## 5. 验收口径

1. 上表 25 项逐一能在界面里被调用到（阶段 3 完成后逐项手动点验）。
2. 注册名不变：`weaveTvNodes.<id>`、`weaveTvToolHost`、`weaveTvTipTapHost`、`weaveTvExts[id]`、`weaveTvSkills`、团队 `tags` 中的标识。
3. 数量不得减少：节点 9、工具 12、技能 3、团队 1。
4. 新增能力才允许扩展本清单，并在同一文件记录新增项与入口。

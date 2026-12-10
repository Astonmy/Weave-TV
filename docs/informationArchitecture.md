# WeaveTV 信息架构（阶段 2 / T2.1 提案）

本文件是阶段 2 的施工底稿：先给出现状证据，再给出目标结构、能力落点对照表和迁移约束。**文档通过后**才按 §4 的顺序改代码。

## 1. 现状（代码证据）

路由只有五个入口，[apps/web/src/router/index.ts](apps/web/src/router/index.ts)：

| 路由 | 组件 | 说明 |
| --- | --- | --- |
| `/` | — | `publicWeb ? /home : /hello` |
| `/hello` | `@/pages/hello/index.vue` | 首次启动引导，完成后重定向 `/home` |
| `/home` | `@/pages/home/index.vue` | 应用外壳，侧栏切换分区 |
| `/canvas` | — | 直接重定向到 `/workspace`（历史路径） |
| `/workspace` | `@/pages/workspace/index.vue` | 创作台，dockview 面板 |
| `/admin` | `@/pages/multiTenant/router` | 多租户管理端 |

`/home` 的侧栏分区（[apps/web/src/pages/home/index.vue](apps/web/src/pages/home/index.vue)）：`home` 首页、`projects` 项目、`explore` 探索、`assets` 素材库（`role !== "user"` 才显示）、`pluginMarket` 插件市场（`!publicWeb`）、`trumanMap` 白模预演。

`/workspace` 的面板只有两个：[panels/canvas](apps/web/src/pages/workspace/panels/canvas)、[panels/document](apps/web/src/pages/workspace/panels/document)，画布文件读写集中在 [canvasFile.ts](apps/web/src/pages/workspace/canvasFile.ts)。

现状问题：

1. 侧栏分区是"功能堆放"，不是创作流程：首页有宣传轮播，项目是真正的入口却排在第二。
2. 白模预演、插件市场、素材库与"创作中"没有关系，却和项目并列在同一级。
3. 没有统一的时间线概念，分镜只存在于 `document` 面板与 TrumanMap 预演中。
4. `/canvas` 只是重定向残留，深层链接（`weavetv://`、插件跳转）可能仍在用。

## 2. 目标结构

一级只有四个目的地 + 一个系统区，每个都对应真实的创作动作：

| 一级 | 路径 | 承担的事 |
| --- | --- | --- |
| 项目库 | `/home?section=projects` | 落地页。最近项目、新建、导入画布、模板起步 |
| 创作台 | `/workspace/:projectId` | 画布 + 文档/分镜 + 素材 + 生成结果，全部创作在此 |
| 素材中心 | `/home?section=assets` | 跨项目的素材、模型、声音资产 |
| 能力中心 | `/home?section=capabilities` | 插件市场、节点/技能清单、MCP 与服务状态（原 `pluginMarket` 升级） |
| 探索 | `/home?section=explore` | 示例项目与作品展示，可一键复制为项目 |
| 系统区 | `/settings/*`、`/admin` | 账号、供应商、界面、多租户管理 |

导航层级收敛为：项目库 → 创作台（核心）→ 素材中心 / 能力中心 / 探索 → 系统区。白模预演从一级导航降为创作台内的一个视图入口（`/workspace?view=trumanMap`），因为它是"预演当前项目"，不是独立业务。

## 3. 能力落点对照（不得丢失）

| 现有能力 | 现在的位置 | 改版后落点 | 约束 |
| --- | --- | --- | --- |
| 引导流程 | `/hello` | 不变，仍为首次启动入口 | 完成后继续跳 `/home?section=projects` |
| 首页轮播/公告 | `home` 分区 | 并入项目库顶部（仅无项目时展示） | 广告接口 `/web/toonflow/*` 不改 |
| 项目列表 | `projects` | 项目库主体 | 工作区目录规则、Pinia 持久化不变 |
| 探索 | `explore` | 探索分区 | 保持可复制为项目 |
| 素材库 | `assets` | 素材中心 | 角色可见性（`role !== "user"`）保留 |
| 插件市场 | `pluginMarket` | 能力中心的一个 tab | 安装/权限校验逻辑不动 |
| 白模预演 | `trumanMap` 分区 | 创作台内视图 | 不新增顶层导航 |
| 画布 | `workspace/panels/canvas` | 不变，仅调整外壳与工具栏 | **`weaveTvCanvas` 文件格式不改** |
| 文档/分镜 | `workspace/panels/document` | 不变 | 与画布联动逻辑不改 |
| 设置各面板 | 设置弹窗/面板 | 系统区，路由化为 `/settings/:panel` | 面板 id 与存储键不变 |
| 多租户管理 | `/admin` | 不变 | 路由与权限不改 |

## 4. 施工顺序（每步可单独验收）

1. **T2.1a 导航收敛**：侧栏分区改为 `projects / assets / capabilities / explore`，`pluginMarket` 更名 `capabilities` 并含三个 tab；`trumanMap` 移入创作台；旧 `showSection("trumanMap")`、`?section=pluginMarket` 保留别名重定向，避免插件与深链失效。
2. **T2.1b 项目库重做**：默认落地页、最近项目、空态引导（空态文案在 T1.3 一起定稿）、导入画布入口。
3. **T2.1c 创作台外壳**：顶栏（项目名/保存状态/导出）、左侧面板切换、底部状态栏；`dockview` 布局持久化键保持兼容。
4. **T2.2 画布与节点面板**：只改视觉与信息层次（节点标题、端口标签、选中态、右键菜单分组），**节点 id、`weaveTvNodes.<node>` 注册机制、端口类型不改**。
5. **T2.3 生成结果消费**：生成中/失败/重试/对比的统一表现，先复用现有 store，不新造状态层。

## 5. 验收

- 四个一级目的地均可从任意页面两步内到达；`/canvas`、`?section=pluginMarket`、`?section=trumanMap` 旧入口全部仍有响应。
- §3 对照表每一行都能在新结构里点开；插件市场安装、素材上传、画布保存、文档生成、白模预演逐项手动走通。
- `weaveTvCanvas` 文件、工作区目录、多租户路径三处零改动（用 `git diff` 自查）。
- 无新增依赖（`package.json` 不变），无新增测试文件。

## 6. 待确认

1. 项目库是否取代"首页"成为登录后的默认落地页（我建议是，首页内容降级为项目库的空态欢迎区）。
2. 设置是否路由化（`/settings/:panel`），还是继续用现在的外壳弹窗。
3. 时间线是否要在阶段 2 内新建（当前只有文档面板与白模预演），还是留到阶段 3 与生成能力一起做。

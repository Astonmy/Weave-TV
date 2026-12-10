# WeaveTV C 路线审计与分期实施方案

目标是将托管部署逐步迁至 Supabase Postgres 与 Storage、无状态 Bun API、共享队列和隔离执行器。本文交付当前未提交代码盘点、风险与实施顺序。

架构沿用 Bun、TypeScript、ES Modules、Express 与 Drizzle。API 负责鉴权、短事务与任务提交，Worker 承担媒体生成和工具执行，Supabase 保存共享业务状态与文件字节。

本文记录 2026 年 12 月 10 日的本地静态审计、阶段 0 首轮实施结果及后续设计建议。阶段验收项为待执行要求，实际检查结果单独记录。

## 本轮边界与需求基线

- 用户本轮要求先盘点未提交适配器、协同只读审计、设计并整理可执行分期方案。实现阶段从阶段 0 开始另行推进。
- 以 [多租户共识](../../.agent/multiTenantContext.md) 和 [开发规则](../../.agent/multiTenant.md) 为既有产品边界。独立模式默认 SQLite，并保留 MySQL 8.0 支持。Postgres 是 C 路线托管配置。
- 项目、任务、事件、设置与文件引用均须绑定服务端认证的归属。旧数据必须证明来源并明确登记，迁移保留源数据。
- 线上对象、对象版本和数据库记录的删除、软删除、级联删除均须针对具体操作取得用户明确确认。改名、失败回滚、替换保存和清理程序也受此约束。
- 沿用现有文件与模型网关能力。新增文件采用小驼峰，前端复用 `useWorkspaceFiles`，本地文件原语使用 `@weavetv/file`。
- 验证使用现有类型检查和构建命令，以及隔离环境手动验证。不新增测试模块、自检脚本或测试入口。

## 未提交代码盘点

起始分支为 `master...target/main`。审计范围包含 20 个已跟踪改动文件，以及下表的未跟踪实现。普通 `git diff` 不显示未跟踪文件，审计已额外阅读。

| 范围 | 当前实现 | 审计判断 |
| --- | --- | --- |
| [环境配置](../../.env.example)、[Server 依赖](../../apps/server/package.json)、[锁文件](../../bun.lock) | 增加托管数据库、共享加密密钥、首次初始化及 Supabase 配置，Server 显式依赖数据库包 | 已有配置入口，仍需启动期存储配置校验及部署配置矩阵 |
| [应用装配](../../apps/server/src/app.ts#L43)、[工具出口](../../apps/server/src/utils.ts) | 启动时校验托管数据库配置与模型共享密钥，挂接 workspaceStorage | 宿主启动副作用仍需处理 |
| [数据库入口](../../packages/multiTenant/db/index.ts#L29) | 环境变量选 Postgres，保留 SQLite/MySQL 分支 | 无效托管 DB 配置明确报错，连接失败不回退空 SQLite |
| 未跟踪的 [Postgres 实现](../../packages/multiTenant/db/postgres.ts)、[Schema](../../packages/multiTenant/db/postgresSchema.ts) | Bun SQL + Drizzle，身份、设置、路由、钱包和账本 | 具备行锁、CAS 和事务基础，缺项目登记与任务认领契约 |
| [模型出口](../../packages/multiTenant/models/index.ts)、[共享密钥](../../packages/multiTenant/models/secret.ts#L23) | 托管模式强制共享密钥 | 有助于多实例解密同一执行快照，密钥轮换仍待设计 |
| [托管模式](../../apps/server/src/utils/multiTenant/mode.ts)、[认证控制](../../apps/server/src/utils/multiTenant/index.ts)、[访问控制](../../apps/server/src/utils/multiTenant/runtime.ts)、[初始化路由](../../apps/server/src/routes/multiTenant/setup.ts) | 强制认证、停止另开创作监听、增加 HTTPS 同源初始化凭据 | 首次初始化后缺可用的托管管理入口 |
| 未跟踪的 [存储工厂](../../apps/server/src/utils/workspaceStorage/index.ts)、[契约](../../apps/server/src/utils/workspaceStorage/types.ts)、[本地适配器](../../apps/server/src/utils/workspaceStorage/local.ts)、[云适配器](../../apps/server/src/utils/workspaceStorage/supabase.ts)、[元数据 DDL](../../apps/server/src/utils/workspaceStorage/schema.sql) | 工作区基础文件能力抽象，REST 元数据与 Storage 字节分开保存 | 当前属于不完整适配，存在本地回归与云并发、故障一致性缺口 |
| 六条文件路由 | list/read/write/mkdir/remove/rename 切换适配器 | copy/link/stream/export/importImage 等仍要求本地目录 |
| [Web 启动](../../apps/web/src/bootstrap/multiTenant.ts)、[会话类型](../../packages/multiTenant/userWeb/types.ts)、未跟踪的 [初始化页面](../../apps/web/src/components/hostedSetup.vue) | 新增 adminConfigured 和首次部署表单 | 需联查管理页面入口和新文案翻译覆盖 |
| `.ua/` 现有分析产物 | 已在工作树中 | 本轮审计不将其作为运行架构或实现依据 |

## 风险与源码依据

### 需要先处理的兼容与数据保护问题

1. ~~本地删除的根目录保护已退化为检查原始字符串。~~ 阶段 0 首轮已在本地适配器增加真实路径根保护，覆盖 write/mkdir/remove 与 rename 源、目标；尚待软测验证 `./`、`./.` 和符号链接边界。依据见 [本地适配器](../../apps/server/src/utils/workspaceStorage/local.ts#L72)、[删除与根保护](../../apps/server/src/utils/workspace/files.ts#L87)。
2. ~~本地适配器把相对路径交给旧锁，丢弃工作区目录。~~ 阶段 0 首轮已把本地锁改为解析真实绝对路径，并令适配器锁契约异步化；Supabase 锁仍为进程内精确路径锁，后续须用共享 CAS/租约解决跨实例及父子操作协调。依据见 [适配器锁](../../apps/server/src/utils/workspaceStorage/local.ts#L94)、[原锁实现](../../apps/server/src/utils/workspace/files.ts#L134)。
3. Supabase 当前改名包含源对象与源元数据删除，覆盖写直接改变原对象。此链路既有部分提交风险，也会在运行验证时触发线上删除。首次试点应采用独立测试库和桶，云文件删除及涉及删除的改名不得直接用于线上验证。依据见 [写入与改名](../../apps/server/src/utils/workspaceStorage/supabase.ts#L182)。

### 共享存储尚未完成的契约

| 风险 | 机制与影响 | 实施要求 |
| --- | --- | --- |
| 项目标识依赖目录文本 | 当前 key 为认证后的 role/id 与客户端 directory 的哈希，路径别名、搬迁或大小写变化可能对应不同 key，也缺可查询的项目归属记录 | 稳定 projectId、归属与服务端存储映射，旧目录登记到同一项目。依据见 [key 与身份](../../apps/server/src/utils/workspaceStorage/supabase.ts#L21) |
| 快照版本检查非原子 | 路由先读旧字节算 hash，再上传，Map 只锁当前进程精确路径，两个实例可同时通过检查并覆盖 | 数据库短事务内条件发布版本，目录与子路径操作也需协调。依据见 [保存路由](../../apps/server/src/routes/workspaces/files/write.ts#L22)、[云锁](../../apps/server/src/utils/workspaceStorage/supabase.ts#L262) |
| 元数据与字节分步提交 | 先上传再 upsert，后一步失败会使旧 revision 指向新字节。目录改名逐个复制再删除，失败后无恢复日志 | 不可变对象、写入操作记录、条件发布指针和可重入对账。依据见 [云实现](../../apps/server/src/utils/workspaceStorage/supabase.ts#L189) |
| 文件入口混用存储 | copy/link/stream/export/importImage、媒体生成、项目目录解析仍走磁盘 | 沿实际调用链建立入口矩阵，试点所需入口全部走项目存储。依据见 [链接](../../apps/server/src/routes/workspaces/files/link.ts#L12)、[流式读取](../../apps/server/src/routes/workspaces/files/stream.ts#L19)、[项目解析](../../apps/server/src/utils/workspace/index.ts#L47) |
| 读取内存与协议回归 | 云分支整 Buffer 返回，缺 Range/206。本地 stat 的整文件摘要读取已在阶段 0 首轮移除；云范围读取与流式传输仍待完成 | 普通 stat 只读属性，文本快照按需摘要，媒体提供范围读取与流式传输。依据见 [读取路由](../../apps/server/src/routes/workspaces/files/read.ts#L15)、[本地 stat](../../apps/server/src/utils/workspaceStorage/local.ts#L54)、[前端 Range](../../apps/web/src/lib/workspaceFiles.ts#L93) |
| 目录语义不同 | 云 list 不先验证父路径是否存在且为目录，write 自动补父目录，mkdir 使用 upsert 存在竞争，云 remove 也未复用最后画布保护 | 明确根、父目录、独占创建、空目录、最后画布和路径大小写语义，并由事务约束实现。依据见 [云目录操作](../../apps/server/src/utils/workspaceStorage/supabase.ts#L145)、[本地目录操作](../../apps/server/src/utils/workspaceStorage/local.ts#L34) |
| 数据访问与凭据边界 | 元数据走 PostgREST，身份等关系数据走 Drizzle。RLS 仅启用，service key 仍具有广泛权限，RLS 本身不能证明应用请求已按租户隔离 | 关系数据访问归并 Drizzle，Storage 留 HTTP 适配。显式认证归属，每个发布操作重验归属，分离迁移与运行凭据。依据见 [REST 调用](../../apps/server/src/utils/workspaceStorage/supabase.ts#L52)、[DDL](../../apps/server/src/utils/workspaceStorage/schema.sql#L17) |

### 管理、进程与任务边界

- 托管请求全部被标为 publicWeb，管理路由和管理授权均拒绝此入口。即使放通路由，管理认证还检查本进程 `adminSessionHash`，另一 API 实例无法使用同一管理登录。需分别解决路由权限与共享会话。依据见 [访问控制](../../apps/server/src/utils/multiTenant/runtime.ts#L148)、[管理控制](../../apps/server/src/utils/multiTenant/index.ts#L50)、[认证内存门槛](../../packages/multiTenant/auth/index.ts#L134)。
- 媒体任务已有先记意图后预占、原请求摘要、供应商恢复凭据、确定性输出名、取消墓碑和账单幂等。任务 JSON、外置 blob 在本地，`active`、控制器、完成 Promise 和锁在内存。缺共享 revision、执行租约、fencing token 与跨实例取消。状态查询可以触发恢复，重启后依赖客户端重新查询。依据见 [任务记录与缓存](../../apps/server/src/utils/media/tasks.ts#L38)、[任务恢复与取消](../../apps/server/src/utils/media/tasks.ts#L510)。
- 账单 SQL 幂等可以复用，无法单独提供供应商请求 exactly-once。供应商已接受但任务 ID 尚未持久化时，重投可能重复付费。该状态需要供应商幂等键、查询能力或人工核对。依据见 [生成恢复](../../apps/server/src/utils/media/generation.ts#L299)、[账单预占](../../packages/multiTenant/db/postgres.ts#L187)。
- 媒体任务直接在 HTTP 进程执行，全局上限 1000，缺统一总时限与按账号配额。取消主要中止本地等待，缺完整远端取消契约。依据见 [执行与上限](../../apps/server/src/utils/media/tasks.ts#L412)、[生成入口](../../apps/server/src/routes/ai/media/generate.ts#L21)。
- Agent 会话、指令队列、提问、画布回传和 A2A 上下文保存在内存，历史 JSONL 及自动化配置在磁盘。多租户普通用户当前仍受 Agent 路由限制，后续开放这些能力前需要共享运行与事件协议。依据见 [活跃会话](../../apps/server/src/agent/runtime/sessions.ts#L80)、[提问](../../apps/server/src/agent/bridge/question.ts#L8)、[画布](../../apps/server/src/agent/bridge/canvas.ts#L11)、[自动化](../../apps/server/src/agent/runtime/automations.ts#L12)。
- 插件动态 import 后在宿主中执行，供应商 VM 的初次求值超时不覆盖后续函数调用，普通子进程和 VM 均不足以承载租户不可信代码隔离。依据见 [工具加载](../../apps/server/src/utils/plugins/tools.ts#L91)、[供应商执行](../../apps/server/src/utils/media/provider.ts#L652)。
- 应用装配仍有本地供应商清理、插件同步，conf 模块导入会建目录并修改配置，独立入口会初始化 MCP、设备互联与自动化。托管模式需要显式启动职责拆分。依据见 [应用装配](../../apps/server/src/app.ts#L53)、[配置初始化](../../apps/server/src/utils/conf/index.ts#L11)、[服务启动](../../apps/server/src/index.ts#L25)。

## 依赖与部署核对

- Bun 1.4.5 与当前 Bun SQL 驱动路线一致。Drizzle 和 mysql2 已直接声明，mysql2 服务于保留的 MySQL provider。Supabase 使用 fetch，依赖清单无需因当前实现额外加入客户端 SDK。依据见 [数据库依赖](../../packages/multiTenant/db/package.json)、[Postgres 驱动](../../packages/multiTenant/db/postgres.ts#L1)、[Docker 基线](../../Dockerfile#L1)。
- 当前 Compose 仅转发 API 和更新地址，未转发托管数据库、共享密钥、初始化凭据及 Supabase 配置，同时挂载本地 data 卷。阶段 1 需要补齐托管部署配置与 secret 注入，阶段 4 需要独立 Worker 运行角色。依据见 [Compose](../../compose.yaml#L9)。
- Docker 复制源码和工作区后安装依赖，保留动态加载所需文件。[忽略规则](../../.dockerignore) 未排除现有 `.ua/` 分析产物，从当前工作树构建时它们也可能进入镜像。发布阶段应明确构建上下文与运行产物清单。依据见 [Docker 构建](../../Dockerfile#L9)。
- Web 构建虽然读取 WEAVETV 前缀配置，但 define 只显式注入公共地址。当前审查未发现数据库或 Storage 密钥注入浏览器构建的路径。初始化密钥通过请求头传输，仍须 HTTPS 与同源验证。依据见 [Vite 配置](../../apps/web/vite.config.ts#L14)、[初始化请求](../../apps/web/src/components/hostedSetup.vue#L73)。
- 已准入的供应商命令行子进程采用完整 `process.env`，部署后可能继承数据库和 Storage 密钥。当前多租户模式禁止供应商命令行能力，未发现本轮真实密钥泄漏。后续 Worker 沙箱须使用明确的环境变量白名单及最小任务凭据，不能直接搬用该继承方式。依据见 [子进程环境](../../apps/server/src/utils/media/provider.ts#L187)。
- 当前元数据 SQL 是未跟踪文件，身份和账务结构主要由运行时 initialize 执行 CREATE/ALTER。阶段 1 应产出可审核迁移资产和 schema 版本检查。实际 Supabase 直连或 pooler 的 TLS、search_path、权限及 bundle 动态加载仍待隔离环境验证。依据见 [结构初始化](../../packages/multiTenant/db/postgres.ts#L362)、[Server 打包](../../apps/server/scripts/build.ts#L19)。

## 当前工作区与磁盘入口矩阵

本轮已沿路由与核心工具静态追踪。阶段 2 前必须将下列云存储候选入口改为同一 projectId 与 storage 契约，桌面本机能力继续标记为桌面专用。

| 入口/数据 | 当前路径与处理 | 托管适配状态 |
| --- | --- | --- |
| 文件 list/read/write/mkdir/remove/rename | `routes/workspaces/files/{list,read,write,mkdir,remove,rename}.ts` | 已走 workspaceStorage；读写 Range、原子版本发布及删除安全未闭环 |
| 文件 copy/importImage/export/link/stream | 同目录 `copy.ts`、`importImage.ts`、`export.ts`、`link.ts`、`stream.ts` | 仍直接要求本地目录；签名链接为进程内密钥，不可跨实例验证 |
| 文件 reveal | `reveal.ts` 调桌面 shell 打开本机文件位置 | 桌面专用能力，托管 API 不应尝试打开 Worker 本地文件 |
| 项目选择与登记 | `routes/workspaces/list.ts` 枚举服务端 `data/workspaces` 并返回绝对路径 | 本地目录模型，需迁移到 projectId 列表；旧目录登记需显式授权 |
| 媒体生成产物 | `utils/media/generation.ts` 将结果解析、校验并写入 workspace；图片/音频/视频工具可能读本地参考文件 | task 状态和输出依赖项目磁盘；需由 Worker 使用对象存储输入/输出引用 |
| 媒体任务检查点 | `utils/media/tasks.ts` 写 `conf.path/mediaTasks` JSON 与 blob | 本地持久化；阶段 4 改共享任务表与对象引用 |
| Agent 对话 | `agent/runtime` 将 `.agent/sessions/*.jsonl` 作为会话存储，锁在本进程 | 共享历史和运行状态未做；阶段 5 |
| Agent 交互 | bridge 的问题/画布回传 Map，连接按本机运行会话匹配 | 多实例不可路由；阶段 5 |
| Agent 自动化 | `agent/runtime/automations.ts` 将配置存本地并由进程 timer 调度 | 单实例文件调度；阶段 5 |
| 全局素材 | `utils/assets` 写入 `conf` 同级 `assets/` | 本地全局数据，须单独定义归属与迁移，不能默认跨账号共享 |
| 插件、供应商、技能及配置 | `conf`、provider/tool/node/ext/skill 安装目录及 `initializePlugins` | 宿主级本地配置/代码；需先界定托管只读发布资产、平台管理配置与不可信执行隔离 |
| MCP、设备互联、独立自动化 | `apps/server/src/index.ts` 启动本机连接与定时运行时 | 拆分 API/Worker/桌面运行角色，不能只换数据库 |

工作区普通账号当前有 `data/multiTenant/workspaces/<userId>` 磁盘隔离，不等价于项目登记。Agent 对普通用户目前受访问门禁限制；列入迁移矩阵不代表已开放其能力。

## 目标架构与设计决策

```mermaid
flowchart LR
  web[Web 和桌面客户端] --> api[无状态 Bun Express API]
  api --> db[(Supabase Postgres)]
  api --> storage[(Supabase 私有 Storage)]
  db --> worker[持租约的独立 Worker]
  worker --> sandbox[按任务隔离的执行环境]
  sandbox --> provider[模型供应商与媒体工具]
  worker --> storage
  worker --> db
  web --> events[可重连的事件读取]
  events --> db
```

### 决策一，稳定项目登记与单一写入端

建议采用稳定 `projectId`，服务端记录归属、存储 provider、迁移状态和版本。旧 directory 是兼容映射的输入，必须规范化并验证归属。现有账号隔离先映射到已知用户归属，组织租户与共享权限按后续需求扩展。

每个项目任一时刻只有一个权威写入端。迁移按项目灰度，切换时短暂冻结新写并排空既有保存及任务，再核验最终增量。此设计需要增加项目登记，但避免目录变更导致身份漂移及双写分歧。

### 决策二，不可变对象与数据库条件发布

建议为每次上传使用新的不可变对象 key。目录项指向已发布对象，字节准备完成后由短 SQL 事务校验归属、操作 ID、父目录、预期 revision 与唯一约束，再发布对象引用并递增版本。保持现有 SHA-256 revision 的客户端语义，并在服务端分别保存可校验摘要与单调版本。

写入意图包含 operationId、projectId、actor、路径、预期版本、目标对象、摘要、大小和状态。相同 operationId 不得对应不同请求。超时后先查操作记录与对象状态再决定继续，防止盲目重试覆盖。

目录改名在元数据事务中完成路径变更，文件指向同一不可变对象。需要防止改名期间写入旧子路径，可先用项目级短事务协调目录变更和文件发布。规模达到上限后再细化，严禁持数据库事务等待上传或 AI。

已上传未发布对象登记待核对。旧版本与未发布对象会增加存储成本，清理单独列出范围并取得授权。文件删除及会产生删除语义的业务操作沿用用户确认边界。

### 决策三，先使用 Postgres 共享任务队列

建议首期复用已有 Postgres，任务表同时承载待执行状态和可靠投递意图。Worker 采用短事务原子认领，例如基于 `FOR UPDATE SKIP LOCKED`，认领时递增 fencing token，续租和每次检查点、结果发布、终态更新均带当前 token 条件。

至少需要 taskId、projectId、归属、requestHash、kind、state、executionSnapshot、checkpoint、providerTaskId、chargeId、leaseOwner、leaseUntil、fencingToken、attempt、cancelRequestedAt 与 revision。租约以数据库时间计算，过期执行者无法发布结果。终态单向，取消意图不能被旧检查点覆盖。

此方案减少 Redis 与独立消息服务的首期运维依赖。代价是数据库承担领取与轮询，需要有界批量、退避、租户配额与索引。需要消息队列时再通过同一事务 outbox 投递，外部队列仅负责唤醒，任务表仍为权威状态。

### 决策四，执行隔离与 API 生命周期分开

API 处理共享状态及短事务，独立 Worker 调用已有 gateway 与供应商协议。媒体脚本、FFmpeg、插件工具等按执行风险放入进程外容器或平台等价沙箱，采用按任务临时目录、CPU/内存/磁盘/时限与网络限制。任务仅获得所需输入和输出对象能力，平台密钥不默认注入任意脚本。

具体容器或托管沙箱供应商尚未确定。已有 Worker、VM、命令行许可和工具 sandbox 可复用接口语义，部署级安全边界仍需在目标 Linux 或实际平台验证。

## 分期与任务包

依赖顺序为 `阶段 0 → 阶段 1 → 阶段 2 → 阶段 3`。阶段 4 依赖阶段 1、2 的共享状态与文件发布，可在迁移演练期间并行设计。阶段 5 依赖阶段 4 的执行与事件基础。

### 阶段 0，修复兼容基线并冻结入口清单

涉及 [本地适配器](../../apps/server/src/utils/workspaceStorage/local.ts)、[文件业务实现](../../apps/server/src/utils/workspace/files.ts)、六条文件路由、[存储工厂](../../apps/server/src/utils/workspaceStorage/index.ts)、[环境模板](../../.env.example)。

1. 让本地变更操作在规范化真实路径之后统一执行根保护。
2. 用解析后的真实工作区与目标路径生成锁键，与现有 copy、Agent、媒体等锁调用保持一致，保留父子路径互斥。
3. 普通 stat 移除整文件摘要读取，snapshot 或明确需要摘要时再计算。
4. ~~列出工作区创建、列表、画布、引用媒体、copy/link/stream、导入导出、Agent、全局素材、任务数据等实际入口和调用方。~~ 首轮静态入口矩阵已列于下文，详细存储迁移仍按各阶段执行。
5. ~~未知 storage provider 及缺失 Supabase 配置在启动时明确失败，避免误写本地存储。~~ 已在应用加载配置目录前校验 provider、Supabase URL、service key 与 bucket。

**当前进度（2026-12-10）**：阶段 0 首轮代码修复、入口盘点和启动 fail-closed 校验已完成。Server 现有类型检查已执行，但被仓库已有的缺失 ElectrobunConfig 导入阻断，详见“已完成验证与待验证项”。软测尚未执行。

验收由软测在隔离目录验证 `./`、`./.`、根目标改名、符号链接、两个项目同名文件、跨入口锁、独占创建、旧 revision 冲突、最后画布保护和大文件 Range。现有类型检查通过后再按仓库规则构建。回退保留已有工作树，按具体差异恢复本地入口，不执行整仓 reset。

### 阶段 1，共享身份、管理与项目登记

涉及 [认证包](../../packages/multiTenant/auth/index.ts)、[数据库接口](../../packages/multiTenant/db/schema.ts)、[Postgres 适配](../../packages/multiTenant/db/postgres.ts)、[访问控制](../../apps/server/src/utils/multiTenant/runtime.ts)、[管理授权](../../apps/server/src/utils/multiTenant/index.ts)、[Web 启动](../../apps/web/src/bootstrap/multiTenant.ts)、[前端文件入口](../../apps/web/src/lib/workspaceFiles.ts)、[工作区 Store](../../apps/web/src/stores/workspace.ts)。新增文件按所属模块小驼峰命名。

1. 在托管部署建立独立明确的管理入口及服务端角色授权，沿用桌面现有控制协议。
2. 将托管管理登录改为共享可撤销会话，处理本地 adminSessionHash 依赖，保留原生宿主的进程绑定语义。
3. 在 Drizzle 数据库接口中增加项目登记和旧目录映射，前端保存稳定 projectId，文件封装支持托管项目与独立目录兼容。
4. 将托管结构初始化移入可协调、可记录的发布步骤，运行请求只检查 schema 能力，迁移与运行数据库身份分离。
5. 明确 TLS、外部 origin、可信代理、Cookie 与 HTTPS 初始化策略。核算 `5 × API与Worker副本总数` 的应用连接上界及迁移余量，验证目标连接池模式和事务级锁行为。
6. 在现有 Compose/Docker 发布入口显式注入托管运行配置与 secret，明确构建上下文和产物清单。使用干净依赖安装、standalone bundle 和隔离启动验证发布闭环。

#### 项目登记的实施顺序（待实现）

| 顺序与负责人 | 交付物 | 在隔离环境中验收 |
| --- | --- | --- |
| 1 · 数据库发布 | 将托管身份、设置、账务和新增项目结构纳入有版本记录的迁移。迁移身份串行发布并核对约束，API 身份只检查所需版本和权限。改造鉴权等调用的 `initialize()` 后再收紧运行权限。 | 空库与已有结构均可升级，重复发布结果一致。API 无建表权限仍可登录；版本不兼容时拒绝就绪。 |
| 2 · 数据库适配器 | 在 SQLite、MySQL 8、Postgres 实现相同的按归属登记及查询接口。项目记录含服务端随机 `projectId`、归属角色和 ID、存储类型、服务端存储位置、版本。另存来源命名空间、旧目录及其完整摘要到项目的映射。 | 在同一事务写入项目及映射。对来源与目录摘要设置唯一约束，发生冲突后复核完整目录和归属。两个实例并发登记同一来源只返回一个 ID，其他账号无法取得映射。 |
| 3 · Server 项目与存储入口 | 以已认证身份查询项目，单独提供显式登记操作。`GET /api/workspaces/check` 保持目录校验职责。旧客户端携带 `directory` 时按已核验的映射解析，新客户端携带 `projectId`。同时提供两者时验证它们指向同一项目。 | 无效 ID、越权及两字段冲突全部拒绝。云项目在没有本地项目目录的 API 副本可打开；独立模式仍按目录打开且不触发建库。 |
| 4 · Web | 项目列表兼容旧记录。显式登记成功后保存 `projectId`，托管文件操作经 `useWorkspaceFiles` 携带该 ID。防抖保存开始时固定项目标识。 | 旧记录仍可打开，切换项目期间的待保存画布只写入原项目。移除最近项目只改列表。 |

**旧数据登记规则**

- 本地项目以稳定磁盘来源和经授权的真实路径定位。登记及后续访问复核账号根目录和符号链接边界。同一来源的登记在事务中协调，防止不同归属同时登记相同或重叠目录。已知主机旧项目由管理员明确登记到默认归属，最近项目、可浏览目录和用户名仅用于发现候选。[本地工作区解析](../../apps/server/src/utils/workspace/index.ts#L47)
- 旧 Supabase 项目保留原项目、桶与前缀。用原认证归属及原始 `directory` 文本按旧算法核对前缀，再绑定新 UUID。大小写或分隔符的改写会改变哈希。仅有目录、缺少归属证据的历史对象留待核对。登记本身无需移动对象。[旧前缀算法](../../apps/server/src/utils/workspaceStorage/supabase.ts#L18)
- 三种数据库统一按定长摘要索引，保留完整文本做精确比较，避免 MySQL 长路径索引和排序规则造成误判。MySQL 逐步核对 DDL 和 InnoDB，SQLite 使用短写事务，Postgres 在发布事务内协调迁移。退回旧客户端前核对它仍能读写同一存储位置；项目已切换写入端时按阶段 3 回退。

验收覆盖从 API 实例 A 登录后经实例 B 访问、两实例会话撤销、双实例首次初始化只建立一个管理员、托管管理员维护模型和用户、非管理员管理请求拒绝、项目越权拒绝及目录别名映射。回退保持同一权威数据库并使用兼容旧版本，禁止连接失败创建空库。

### 阶段 2，完成文件闭环与并发发布

涉及 [存储契约](../../apps/server/src/utils/workspaceStorage/types.ts)、[云适配器](../../apps/server/src/utils/workspaceStorage/supabase.ts)、[数据库接口](../../packages/multiTenant/db/schema.ts)、[文件读取](../../apps/server/src/routes/workspaces/files/read.ts)、[保存](../../apps/server/src/routes/workspaces/files/write.ts)及阶段 0 入口清单。

1. 在 Drizzle 中实现项目目录项、不可变对象引用和操作记录，替代当前独立 REST 元数据写入。
2. 把 expectedRevision 传入原子发布能力，保持现有调用方省略版本时的覆盖语义，并防止树结构与独占创建冲突。
3. 上传后核验对象，条件发布，支持查询 operationId 和安全继续。目录改名在元数据层原子提交，删除能力单独处理授权。
4. 为试点必须使用的链接、Range、复制和导入导出等入口接入同一授权与存储协议。下载能力要短时有效并绑定已授权项目与文件版本，多实例重启后可验证。
5. 检查普通用户 DTO、Storage key、桶私有权限、日志及错误信息，凭据仅保留在执行所需边界。

验收覆盖同旧版本并发写仅一次成功、父路径与文件类型冲突、发布前文件不可见、上传成功后响应丢失、目录改名并发写、中断重试、正确 206/416 和 MIME，以及不经整文件缓冲读取大媒体。失败时停止该项目写入，继续从已发布版本读取，保留对象和操作记录待核对。

### 阶段 3，按项目迁移和首个灰度

涉及阶段 1 项目登记、阶段 2 对象发布、[项目目录解析](../../apps/server/src/utils/workspace/index.ts)、[工作区前端入口](../../apps/web/src/lib/workspaceFiles.ts)。后续迁移工具属于业务迁移能力，应独立显式执行，并记录执行身份与进度。

1. 选择明确授权的项目和目标用户归属，记录迁移批次、源目录、目标 projectId、路径、大小、摘要、空目录及排除项。
2. 复制并保存可重入进度，进行影子读取对照。全局素材、媒体任务 blob、会话历史和配置单独列明来源，避免只复制项目目录造成遗漏。
3. 冻结该项目写入并排空保存与任务，复制最终增量，逐文件核验后事务切换唯一写入端。
4. 首个闭环为登录、打开项目、读取画布、条件保存、换 API 实例重读、引用媒体。通过后扩大项目范围。

验收覆盖重复执行迁移一致、文件数/空目录/总字节/逐文件 hash 一致、任务和相对素材引用正确、两个 API 实例使用同一项目。切换前可撤回灰度，切换后若已有新写，需冻结、反向同步并核验新增与路径变化，确认一致后再回切。仅保留源目录不足以保证可直接回退。

### 阶段 4，媒体任务共享队列与隔离 Worker

涉及 [媒体任务](../../apps/server/src/utils/media/tasks.ts)、[生成执行](../../apps/server/src/utils/media/generation.ts)、[供应商执行](../../apps/server/src/utils/media/provider.ts)、[生成路由](../../apps/server/src/routes/ai/media/generate.ts)、状态/取消路由、[模型网关](../../apps/server/src/utils/multiTenant/gateway.ts)及数据库接口。

1. 把任务记录与 checkpoint 放到共享数据库，参考媒体和产物引用不可变对象。保留现有 taskId、请求冲突检查、执行快照与取消墓碑语义。
2. 用短事务可靠记录任务和投递意图，账单状态通过同 taskId 幂等协调。跨操作失败由共享恢复器对账。
3. Worker 原子领取、续租、检查 token 并提交检查点与终态。状态查询只读共享状态，显式恢复意图入队，接管由 Worker 负责。
4. 先持久化取消意图，再通知执行者。每次续租及发布重验取消，已提交供应商任务按能力远端取消或持续核对成本。未知提交状态保留账务核对状态。
5. 增加租户公平并发、总时限、有界重试、退避和失败核对列表，配置按隔离环境容量确定。
6. 供应商与媒体工具在按任务隔离环境执行，先迁可信平台媒体链路，再评估其他工具。结果上传后经 token 条件发布，临时盘不作为唯一数据源。

验收包括提交前、上游已接收但凭据未落库、产物上传未发布、租约过期、取消先到、跨实例取消、Worker 强退和重复投递。旧执行者无法发布，账单只有一个有效结算，未知上游副作用不盲目重提交。回退先停新投递并排空或冻结在途任务，使用原 taskId 和账单对账，只有新任务进入回退执行器。

### 阶段 5，无状态 API 与 Agent/连接能力迁移

涉及 [启动入口](../../apps/server/src/index.ts)、[应用装配](../../apps/server/src/app.ts)、[配置](../../apps/server/src/utils/conf/index.ts)、[Agent 运行](../../apps/server/src/agent/runtime/index.ts)、[会话](../../apps/server/src/agent/runtime/sessions.ts)、提问/画布 bridge、自动化、MCP、插件服务和设备连接模块。

1. 托管 API 启动仅装配路由、认证与共享依赖，配置和插件来自明确版本的发布产物或共享配置，宿主维护动作在对应运行角色显式执行。
2. Agent 历史、待投递消息、问题、工具调用和运行归属持久化，由持租约执行器运行 SDK。插件 SDK 如要求本地文件，采用受控物化与检查点上传，持久化成功后再确认事件。
3. 事件携带 tenant/user/project/run、序号和调用 ID，支持重连续读，回答与工具结果去重，并验证当前连接持有者和撤销状态。
4. 定时任务迁至共享到期认领，单次运行唯一键，双调度器只认领一次。浏览器/MCP等有状态连接使用明确执行者路由和重连协议。
5. 停机先停止认领、处理租约和检查点、限制排空时长，再退出。API 与 Worker 分别具备 readiness 与故障监控。

验收使用无持久卷、无粘性会话的两个 API 实例滚动替换，确认任务查询/取消/问题回答可跨实例、事件无归属串扰、调度不重复。SDK 和工具有不可重放副作用时记录待核对。回退按能力和新会话灰度，既有执行由原执行器收尾并保留事件与检查点。

## 后续协同拆分与审查顺序

| 工作包 | 独立写入范围 | 前置依赖 | 集成审查重点 |
| --- | --- | --- | --- |
| 本地兼容 | workspaceStorage/local、文件六路由与原锁调用 | 阶段 0 | 根保护、路径锁、Range、本地独立模式 |
| 共享数据库 | packages/multiTenant/db、auth 及迁移入口 | 阶段 1 契约冻结 | ORM、一致性、约束、迁移角色、SQLite/MySQL兼容 |
| 对象与文件协议 | workspaceStorage、文件 HTTP 传输 | 项目/目录/操作记录契约 | 不可变版本、原子发布、部分失败恢复 |
| 媒体执行 | media/tasks、generation、provider 与独立 Worker | 任务表和文件发布契约 | 租约、取消、供应商未知副作用与账务 |
| 前端适配 | workspaceFiles、workspace Store、托管管理入口 | projectId 和会话协议 | 目录兼容、409保留修改、Range与多实例流程 |
| Agent 与事件 | agent/runtime、bridge、独立连接运行角色 | 共享队列与事件契约 | 消息确认、调用幂等、SDK物化与权限撤销 |

执行时同一文件只安排一个写入负责人，契约变更先评审后并行，集成人复查最终 diff 和正常入口。上述是建议分工，本轮子代理均只读。

## 已完成验证与待验证项

| 项目 | 本轮实际结果 |
| --- | --- |
| 本地 Bun 与依赖 | Bun 1.4.5，已装 Drizzle 0.45.4、mysql2 3.24.6。当前 PostgreSQL 使用 Bun 内置 SQL，Supabase 使用 fetch，未引入额外 PG/Supabase SDK |
| 数据库包类型检查 | 子代理在 packages/multiTenant/db 执行现有 `bun run typecheck`，exit 0 |
| 模型包类型检查 | 子代理在 packages/multiTenant/models 执行现有 `bun run typecheck`，exit 0 |
| Server 类型检查 | 子代理执行现有 `bun run typecheck`，exit 1，唯一输出为下方 TS2307 |
| 指定审计范围 git diff --check | 子代理报告通过，只有 LF/CRLF 提示 |
| 构建 | 本轮未执行。构建脚本包含构建目录写入和清理，静态审计采用读取脚本确认边界 |
| HTTP、数据库、Supabase、跨实例及故障恢复 | 本轮未实连、未启动服务、未验证行为 |

Server 的实际错误为 `electrobun.config.ts(1,39): error TS2307: Cannot find module './.hutch/devkit/api/config/ElectrobunConfig.ts' or its corresponding type declarations.` 需要按项目既有开发环境恢复该依赖后重新执行完整检查，不以空声明屏蔽错误。依据见 [构建脚本](../../apps/server/scripts/build.ts#L4)。

后续实施应在对应包目录执行现有 `bun run typecheck`。新增、移动、删除路由后，在 apps/server 先执行 `bun run routes`，再 typecheck 和 build。数据库、Supabase、HTTP 与故障验证均使用明确隔离的临时资源，并逐项报告实际结果。

具体待核验包括部署平台、区域与数据库/Storage是否同项目，连接池模式和证书，私有桶及运行角色权限，现有数据量和媒体大小分布，目标 RPO/RTO 与任务配额，沙箱平台，供应商幂等与取消能力，以及 SQLite/MySQL 的完整行为回归。方案当前建议以 Postgres 任务表、不可变对象和按项目灰度作为首期实现选择，这些属于设计建议。

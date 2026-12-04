# Project Notebook — Spec

Status: ready-for-agent

> 术语以 [GLOSSARY.md](../../GLOSSARY.md) 为准：**项目**、**条目**、**归属 Session**、**项目所有者**、**状态**、**写者**、**标题**、**孤儿条目**、**透视继承**。
> 相关 ADR：[0001 项目所有者可编辑任意条目](../../docs/adr/0001-project-owner-can-edit-any-entry.md)、[0002 fork 透视继承不复制数据](../../docs/adr/0002-fork-inheritance-is-virtual.md)、[0003 存储域而非 session 事件](../../docs/adr/0003-storage-domain-over-session-events.md)。
> 设计全文见 DESIGN.md（本地草稿，未入库）。

## Problem Statement

用户在一个**项目**里并行运行多个 session，分别负责不同功能。但每个 session 在做什么、做到哪一步、卡在哪，全靠用户自己记住；session 之间互不可见，无法互相了解彼此的任务进度、上下文和卡点；切换上下文成本高、容易遗漏。

## Solution

在 DSH 侧边栏提供一个项目级笔记本：左侧工作区每个 session 条目上有一个常驻状态点小图标，点击打开笔记本主面板，列出**项目**内所有 session 及其**条目**（目的、**状态**、进度、卡点、下一步）。每个 session 的 agent 通过工具只能写自己的**条目**；**项目所有者**可编辑任意**条目**；所有**项目**内 session 可读全部**条目**；写入后实时刷新。

## User Stories

1. 作为**项目所有者**，我希望在侧边栏看到一个**项目**内所有 session 的**条目**列表，以便不用逐个切换 session 就能掌握全局进度。
2. 作为**项目所有者**，我希望每条**条目**展示目的、**状态**、进度、卡点、下一步，以便快速了解每个 session 在做什么、做到哪、卡在哪。
3. 作为**项目所有者**，我希望每个 session 条目上有常驻状态点，以便一眼看出该 session 有无**条目**及其**状态**。
4. 作为**项目所有者**，我希望点击状态点打开笔记本面板并定位到对应 session，以便快速深入查看。
5. 作为**项目所有者**，我希望在 session 行的 hover 卡片里看到一行摘要（**标题**+**状态**），以便不打开面板也能扫一眼进度。
6. 作为**项目所有者**，我希望能编辑**任意**条目的全部业务字段并保存（ADR-0001），以便修正 agent 写错或过时的内容。
7. 作为**项目所有者**，我希望**条目**实时刷新（别的 session 写入后立即可见），以便看到的总是最新信息。
8. 作为**项目所有者**，我希望未写过**条目**的 session 显示「暂无总结」占位，以便知道哪些 session 还没沉淀进度。
9. 作为**项目所有者**，我希望从「暂无总结」占位直接「写一条」，以便替尚未自我汇报的 session 补上进度。
10. 作为**项目所有者**，我希望看到每条**条目**的更新时间和**写者**（agent/人），以便判断信息的新鲜度和来源。
11. 作为**项目所有者**，我希望已删除 session 的**孤儿条目**仍保留并标记「已删除」（Q7），以便历史进度不丢失。
12. 作为**项目所有者**，我希望面板默认聚焦当前活动 session 所在的**项目**且可切换项目，以便多项目并行时各看各的。
13. 作为**项目所有者**，我希望每条**条目**可折叠，以便列表在 session 较多时仍然可扫读。
14. 作为**项目所有者**，我希望面板在亮/暗主题下都正常、390px 宽度无横向溢出、中英文文案齐全，以便 UI 稳定可用。
15. 作为 session 的 agent（**归属 Session**），我希望用 `notebook_update` 更新自己**条目**的目的、**状态**、进度、卡点、下一步、**标题**，以便把进度沉淀给**项目**里其他 session 和人看。
16. 作为 session 的 agent，我希望 `notebook_update` 不接受目标 sessionId 参数、永远只写我自己的**条目**，以便物理上不可能误写别人的**条目**。
17. 作为 session 的 agent，我希望 `notebook_list` 在不传任何参数时列出我所在**项目**的全部**条目**，以便了解其他 session 的进展而不需要人告诉我 projectId。
18. 作为 session 的 agent，我希望 `notebook_list` 返回的**标题**能让我按会话标题/别名匹配到目标 session，以便人说「看 B 的进度」时我无需记忆 sessionId。
19. 作为 session 的 agent，我希望 `notebook_get` 能读某一条**条目**的完整字段（缺省读自己），以便深入细节。
20. 作为 session 的 agent，我希望笔记本内容不常驻我的上下文、只在需要时按需读取，以便不增加 prompt 负担。
21. 作为 fork 出的新 session 的 agent，我希望自己没写过**条目**时面板**透视继承**父 session 的**条目**（ADR-0002），以便延续的上下文立即可见。
22. 作为 fork 出的新 session 的 agent，希望我首次写自己的**条目**后与父 session 彻底独立，以便不污染父 session 的进度。
23. 作为无单一主线的杂乱 session 的 agent，我希望用 `idle` **状态**和描述性目的正常展示，以便「没有正在推进的目标」也是一种合法汇报。
24. 作为运行恶意/出错并行 agent 的**项目所有者**，我希望某个 agent 跨 session 写的企图在服务层被拒绝，以便**条目**不会被其他 session 污染。

## Implementation Decisions

### 总体结构（与官方 decoration 模板一致的两半结构）

- **宿主半**：`NotebookService`（继承 TypertRemoteService，命名空间 `notebook`，客户端即得 `ctx.remote.notebook`）+ 3 个工具 + 存储域。读、写、权限、变更通知全部收口在这一个服务里。
- **客户端半**：行内状态点（slot `sidebar.workspaces.session.row.leading`，id `notebook`，常驻可点击）+ 主面板（`main` 键控 slot，key `notebook`，自定义 key 不绑定任何 session）+ 通过 `ctx.remote.notebook.*` 读写、订阅 `notebook/changed` 实时刷新。可选增强：hover 卡片摘要（slot `sidebar.workspaces.session.row.hover`）。

### 数据模型（存储域 `notebook`，version 1，表 `rows`，键 = sessionId）

**条目**字段集已定（Q3），除**状态**枚举外全部自由文本：

- `sessionId`（唯一键）、`projectId`（写入时的缓存，**不作权威**，见 Q8）
- `title`（**标题**，默认回退到会话标题）
- `purpose`、`background`、`progress`、`takeaway`、`blockers`、`next`（自由文本；`context` 并入 `background`/`progress`，`files` 不单设，路径写进 `progress`/`next`）
  - `background`：来龙去脉的滚动摘要——写新 `progress` 前由 agent 把旧 `progress` 的有效内容融合进来（ticket 08 协议）
  - `progress`：只写最新进展增量
  - `takeaway`：本 session 的重要发现/可迁移结论；`notebook_list` 的跨 session 单行摘要（`background` 不进 list）
- `status`：枚举 `active | blocked | done | idle`，默认 `active`
- `updatedAt`（epoch ms）、`updatedBy`（**写者**：`agent | user`）

**条目**懒创建：某 session 第一次写入时才产生记录。

### 权限模型（一次操作、两种调用方）

- 读（list/get）：同**项目**任意 session / 任意用户，无限制。
- 写：统一到同一个宿主方法，差异仅在操作者身份。agent 路径取 `exec.agent.session.id`（宿主从 agent 循环取到的真实对象，客户端无法伪造），与目标不符即拒绝——且工具根本不提供目标参数，从根上杜绝跨 session 写。UI 路径操作者为人（**项目所有者**），按 ADR-0001 可写任意**条目**，宿主仍做二次校验，不信任客户端自报。
- v1 威胁模型聚焦「并行 agent 误写他人」；恶意插件伪造由「不信任客户端自报 + 可选 remoteAccess 加固」兜底。

### 项目归属（Q8）

- 权威判定在**读时动态求**：`ctx.workingDirectory.get(session)` → `ctx.workspaceRegistry.resolveByPath(cwd)` → workspace.id。
- 行内 `projectId` 只是写入时的缓存，便于过滤，不作权威；session 换目录后**条目**跟随 session 归入新**项目**。

### 透视继承（ADR-0002）

- fork 事件时**不**复制**条目**；读路径找不到本 session 的**条目**时，沿 `session.header.parentSession` 向上找一级父**条目**展示。
- v1 只透视一级：多级 fork 链中隔代不可见，显示「暂无总结」。已验证 `forkParent = session.header.parentSession`；全链回溯（`sessionQuery.traceSession`）列为未来增强。

### 孤儿条目（Q7）

- session 删除不级联删**条目**；**孤儿条目**在面板中置灰并标记「已删除」继续展示。

### 工具（agent 侧，按需读取、不常驻上下文）

| 工具 | 作用 | 参数 | 权限 |
|---|---|---|---|
| `notebook_list` | 列出本**项目**全部**条目** | `project?`（缺省=调用方所在项目） | 只读 |
| `notebook_get` | 读某条**条目** | `session_id?`（缺省=自己） | 只读 |
| `notebook_update` | 更新**自己**的**条目** | `purpose? background? progress? takeaway? status? blockers? next? title?` | 仅自己 |

- 无 `readOnly` 标志（tool 契约里不存在）；只读靠语义+命名+服务层强制。
- 用 `defineTool` 定义、`ctx.tools.register` 注册，自动进入 system-prompt 装配。命名遵循 shipped 的 snake_case 领域前缀惯例。

### 打包与兼容

- bundle `@local/project-notebook`：`cordis.patch.yml` 插入宿主插件；`dsh.client`（platform web，immediately true，inject 参考 Schedules）；locale en/zh（sentence case）；icon.svg（36×36 主题安全）；docs/DETAIL.md。
- 宿主依赖 `@deepseek-ai/dsh-storage-domain` / `dsh-typert-protocol` / `dsh-tools` / `zod`，版本与运行中 DSH 对齐（已验证 storage-domain 公开发布，本安装版对应 `0.2.2-rc.5`）。
- UI 规范：React 从浏览器模块表取；只做主题 token；不读别的插件 DOM；不用 iframe；副作用在 `apply` 里注册并返回清理；可见文案走 locale 服务。

## Testing Decisions

**好测试的标准**：只测外部行为（给定 actor 和输入，断言返回、拒绝、持久化结果和发出的事件），不断言内部实现（缓存怎么存、私有方法怎么调）。

**接缝（单 seam，已与用户确认）**：宿主 `NotebookService` 的公开接口——`writeRow(actorSessionId, patch, by)` / `listRows(projectId)` / `getRow(sessionId)`，加上三个工具的 exec 入口（用伪造的 `exec.agent.session.id` 调用）。平台服务（`storageDomain`、`workingDirectory`、`workspaceRegistry`、`sessions`）在边界处 mock。这是新建接缝里位置最高的一层，工具只是它的薄适配，存储域是它身后的实现细节，均不另开 seam。

**在该 seam 上覆盖的行为**：跨 session 写被拒绝；写自己成功并戳记 `updatedBy`/`updatedAt`；写后发出 `notebook/changed`；`notebook_list` 按动态判定过滤**项目**；`projectId` 缓存与动态判定不一致时以动态为准（Q8）；fork 未写时**透视继承**父**条目**、首次写后独立（ADR-0002）；**孤儿条目**保留并标记（Q7）；`idle` **状态**与描述性 purpose 的杂乱 session 正常落库与列出。

**客户端 UI 不做单元测试**：走 DESIGN.md §13 验证计划——安装后看 `application: applied`；`cordis_inspect_query` 确认服务/工具/slot 注册（Client 检查通道需页面在 http://127.0.0.1:62878 打开）；亮/暗主题、390px、中英文文案的人工检查；一次 UI/UX 评审。明确报告限制：安装与 slot 注册成功 ≠ 用户实际看到的东西，渲染需人工确认。

**Prior art**：本仓库是全新插件，无既有测试。宿主侧参考 `@deepseek-ai/dsh-goal`（GoalService）与 `@deepseek-ai/dsh-schedule`（emitChanged、defineDomain/domainTable）的结构；这两个包的测试不可见，故测试风格按上节标准自立。

## Out of Scope

- 富文本 / 附件 / 评论 / 历史版本（v1 纯文本字段）
- 跨**项目**聚合（面板一次看一个**项目**）
- 强制自动总结、自动提醒写（只按需读 + 显式写）
- 权限细分（字段级 ACL）
- 结构化阶段追踪（`stages` 数组，未来增强）
- 多级 fork 全链回溯（v1 只透视一级，见 ADR-0002）
- purpose 自动回填 goal、右侧栏 tab、**状态**点与 agent 运行态联动（均列为 v1 后增强项）
- 并发写冲突检测（v1 接受 last-write-wins）

## Further Notes

- 里程碑建议（来自 DESIGN.md §15）：M1 宿主半（服务+存储+3 工具）→ M2 客户端只读面板 → M3 编辑表单与权限 UI → M4 locale/icon/打包+验证全跑。
- 两个实现前验证项已完成：① forkParent = `session.header.parentSession`（全链用 `sessionQuery.traceSession`）；② `@deepseek-ai/dsh-storage-domain` 已在 npm 公开发布（本版 `0.2.2-rc.5`），bundle 可直接依赖。
- DESIGN.md 是本地设计草稿（已 gitignore，不入库）；本 spec 是给实现 agent 的交付物，GLOSSARY.md 与 docs/adr/ 是长期权威。

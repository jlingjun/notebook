# 项目级笔记本插件（Project Notebook）· 设计文档 v0.1

> 面向 DeepSeek Harness（DSH）的插件。本文是**设计草案**，用于先对齐方向再动手实现。
> 所有扩展点名称、服务签名、事件名均来自对当前安装版 DSH 源码与官方文档的核实（见文末"依据"）。

---

## 1. 背景与问题

用户在一个**项目**里通常会有多个 session 并行运行，分别负责不同功能。当前状态：

- 每个 session 在做什么、做到哪一步、卡在哪，全靠**用户自己记住**；
- session 之间互不可见，无法互相了解"任务做到哪一步、上下文是什么、卡点是什么"；
- 切换上下文成本高、容易遗漏。

**核心诉求**：在 DSH 里加一个侧边栏，展示"项目内所有 session 的总结列表"，每条说明该 session 的**主要目的、当前进度、上下文/卡点**；**别的 session 可以读，但不能写**。

---

## 2. 目标与非目标

### 目标
1. 提供一个**项目级**的笔记本面板，列出项目内所有 session 及其最新总结。
2. 每个 session 只有**自己**能写自己的那条总结；其他 session 只能读。
3. 既支持 **agent 通过工具自动写**（把进度沉淀下来），也支持**人在 UI 里手动写**。
4. 与 DSH 既有侧边栏机制**完全兼容**（用标准 slot / service / Remote 扩展点，不 hack）。

### 非目标（v1 不做）
- 不做富文本 / 附件 / 评论 / 历史版本（v1 是纯文本字段）。
- 不做跨项目聚合（面板一次看一个项目）。
- 不做强制自动总结（不自动抓取聊天记录生成摘要；由 agent/人显式写入，见 §9）。
- 不做权限细分（不引入"某个 session 只读某个字段"级别的 ACL）。

---

## 3. 核心概念与数据模型

### 3.1 概念
- **项目（Project）**：复用 DSH 的 **workspace**（工作区/目录）作为项目边界。一个 workspace 下挂多个 session，正好对应"一个项目多个 session"。
- **条目（Row）**：一个 session 对应**一条**笔记本记录，以 `sessionId` 为唯一键。
- **拥有者（Owner）**：条目只属于它对应的那个 session。

### 3.2 条目结构

```
NotebookRow {
  sessionId  : string                       // 唯一键 = session id
  projectId  : string                       // workspace id（冗余存一份，便于过滤）
  title      : string                       // 会话别名，默认回退到会话标题
  purpose    : string                       // 主要目的（做什么）
  status     : 'active' | 'blocked' | 'done' | 'idle'   // 状态
  progress   : string                       // 进行到哪一步
  blockers   : string                       // 卡点 / 阻塞
  next       : string                       // 下一步
  updatedAt  : number                       // epoch ms
  updatedBy  : 'agent' | 'user'             // 最近一次是谁写的
}
```

> 字段集已定（Q3）：5 个业务字段（`purpose` / `status` / `progress` / `blockers` / `next`）。
> `context`（关键上下文/结论）并入 `progress`；`files`（相关文件）v1 不单设，路径写进 `progress` / `next`。
> 除 `status` 枚举外全部自由文本——字段少，agent 愿意写、人省事。

条目**懒创建**：某个 session 第一次写（工具或 UI）时才产生记录；未写过的 session 在面板中显示为"暂无总结"占位。

---

## 4. 权限模型（核心约束）

**规则：一条记录只允许它所属的 session 写入；任何同项目的 session 都可以读。**

| 动作 | 谁能做 | 判定方式 |
|---|---|---|
| 读（list/get） | 同项目任意 session / 任意用户 | 无写限制，按 projectId 过滤 |
| 写（update） | agent：仅自己；人（所有者）：任意条目 | agent 路径 `exec.agent.session.id === sessionId`；UI 路径信任人的选择 |

写有两条路径，统一到**同一个宿主方法**（"一次操作、两种调用方"，官方 user-actions 规范）：

1. **Agent 工具路径**（`notebook_update` 工具）：操作者 = `exec.agent.session.id`。
   这是**宿主从 agent 循环里取到的真实活跃 agent**，客户端无法伪造，天然可信。
   → 若 `exec.agent.session.id !== 目标 sessionId`，**拒绝**。目标 sessionId 不提供参数，工具**只能写自己**，从根上杜绝跨 session 写。

2. **UI 路径**（面板里的"保存"）：操作者 = **人（项目所有者）**。Q1 已确认——人可直接编辑**任意** session 的条目。
   写入仍归属到被编辑条目的 session，权限规则对 agent 不变。

> 决策（Q1）：人 = 项目所有者，UI 可编辑任意条目；agent 仍严格限自己。
> 两条路径差异仅在"操作者身份"：agent 路径取 `exec.agent.session.id`（不可伪造），
> UI 路径取人点选的条目 session。写入逻辑（服务内同一校验函数）完全共用。

---

## 5. 架构总览

分两半，与官方 decoration 模板一致：

```
宿主半（Host）：index.js
  ├─ NotebookService  （跨 session 的存储 + 读写 + 权限 + 变更通知）
  ├─ notebook_* 工具  （给 agent 用，读写都走 NotebookService）
  └─ 存储域 notebook   （ctx.storageDomain，持久化）

客户端半（Client）：client.js
  ├─ 行内小图标        （sidebar.workspaces.session.row.leading，每个 session 条目一个）
  ├─ 主面板            （main 键控 slot，key = 'notebook'）
  │    └─ 项目 session 列表 + 每条总结 + 编辑表单
  └─ 通过 ctx.remote.notebook 读写，订阅 notebook/changed 实时刷新
```

```
         ┌────────────────────────────────────────────┐
         │  Agent（session 1..n）                      │
         │   notebook_list / notebook_get             │ ← 只读（读全项目）
         │   notebook_update（仅写自己）                │
         └───────────────┬────────────────────────────┘
                         │ exec.agent.session.id（可信）
                         ▼
   ┌─────────────────────────────────────────────┐
   │ NotebookService（宿主，命名空间 'notebook'）  │
   │   writeRow(actorSessionId, patch)           │ ← 权限校验
   │   list(projectId) / get(sessionId)          │
   │   → ctx.storageDomain 'notebook'            │ ← 持久化
   │   → ctx.emit('notebook/changed', ...)       │ ← 变更推送
   └───────────────┬─────────────────────────────┘
                   │ Typert Remote
                   ▼
   ┌─────────────────────────────────────────────┐
   │ Client：ctx.remote.notebook.*               │
   │   + ctx.remote.$on('notebook/changed', ...) │
   │   → 侧栏面板（main slot 'notebook'）         │
   └─────────────────────────────────────────────┘
```

---

## 6. 扩展点与实现要点（已核实）

### 6.1 入口：左侧工作区每个 session 条目上的小图标（Q6 已确认）

入口**不是**独立侧栏图标，而是挂在左侧工作区/session 列表里**每个条目**上的小图标。官方为 session 行提供了列表槽位（已核实）：

- `sidebar.workspaces.session.row.leading`（list）— 标题前 16px cell，常驻可见、可交互。
- `sidebar.workspaces.session.row.action`（list）— 行尾 hover 才出现的操作按钮。
- `sidebar.workspaces.session.row.trailing`（list）— 时间标签后的**非交互**图标。
- `sidebar.workspaces.session.row.hover`（list）— 行 hover 卡片内容段。

方案（v1）：
1. 在 `sidebar.workspaces.session.row.leading` 挂一个**状态点/小图标**（常驻，一眼可见该 session 有无总结 + 状态颜色）。
2. 点击它 → 打开 notebook 主面板（`main` slot key=`notebook`），定位到该项目并展开该 session。
3. 主面板仍是**项目级全量视图**（见 §9），可读全部、人可编辑任意条目。

```js
// client.js
const PANEL_ID = 'notebook'

// ① 主面板体：main 键控 slot（点图标后由 selectPanel 渲染）
ctx.slots.register({ name: 'main', key: PANEL_ID, locale: MANAGER_NS }, NotebookPage)

// ② 行内小图标：session 行 leading（常驻，可点击）
ctx.slots.register({ name: 'sidebar.workspaces.session.row.leading', id: 'notebook' }, RowIcon)
```

- `RowIcon` 收到该行的 session 信息（ownerProps 结构实现时用 `Slots.listSubTree` 确认），显示状态点；点击 → `ctx.layout.selectPanel('notebook')` 并定位。
- `main` 的自定义 key **不绑定任何 session**（官方文档原话），面板是项目级/全局的。
- 可选：同时在 `sidebar.workspaces.session.row.hover` 放一行摘要预览（"主题 + 状态"），悬停即可扫一眼。

### 6.2 宿主服务（跨 session 存储 + Remote）

```ts
// index.js（宿主半）
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { z } from 'zod'

class NotebookService extends TypertRemoteService {
  static inject = ['agents', 'sessions', 'storageDomain',
                   'workspaceRegistry', 'workingDirectory']
  static Config = z.object({})

  constructor(ctx, config) { super(ctx, 'notebook') }   // 命名空间 → ctx.remote.notebook

  protected async [Service.init]() {
    this.domain = await ctx.storageDomain.open(notebookDomain)   // 见 §7
    this.tools = ctx.tools   // 注册工具，见 §8
  }

  // —— 内部方法（唯一实现） ——
  async writeRow(actorSessionId, patch, by) {
    if (actorSessionId === undefined) throw new Error('notebook: no actor session')
    // 只能写自己
    if (patch.sessionId !== actorSessionId) {
      throw new Error(`notebook: session ${actorSessionId} cannot write session ${patch.sessionId}`)
    }
    const row = { ...(await this.getRow(patch.sessionId) ?? {}), ...patch,
                  updatedAt: Date.now(), updatedBy: by }
    await this.domain.table('rows').put(patch.sessionId, row)
    this.ctx.emit('notebook/changed', { projectId: row.projectId, sessionId: row.sessionId })
    return row
  }

  async listRows(projectId) { /* 过滤 projectId */ }

  // —— 对外 Remote ——
  @Remote('list')    remoteList(request, signal)  { ... }
  @Remote('get')     remoteGet(request, signal)   { ... }
  @Remote('write')   remoteWrite(request, signal) { return this.writeRow(request.sessionId, request, 'user') }
}
```

要点（均已核实）：
- `TypertRemoteService` 的子类通过 `super(ctx, 'notebook')` 绑定命名空间，客户端即得到 `ctx.remote.notebook`。
- `@Remote('方法名')` 装饰器把公有方法暴露为线端点；**客户端的"调用方会话"由 Typert 从连接主体现解析**（goals 服务同款：`@Remote('get') get(agent: Agent)`，客户端传 `sessionId`）。
- 变更推送：每次持久化写后 `this.ctx.emit('notebook/changed', ...)`（schedule 服务同款 `emitChanged()` 模式）。

### 6.3 工具（agent 侧，见 §8 签名）
用 `defineTool({...})` 定义，`ctx.tools.register(def)` 注册即可自动进入 system-prompt 装配。

### 6.4 客户端注入与服务
`client.js` 的 `inject` 参考 Schedules：`['slots','locale','remote','remote.notebook','sessions','workspaces','uiWorkspace','remoteAccess']`。

---

## 7. 存储设计

用**持久化存储域**（不是 session 事件，因为这是跨 session 数据）：

```ts
const notebookDomain = defineDomain({
  name: 'notebook',
  version: 1,
  tables: {
    rows: domainTable({
      valueSchema: z.object({
        sessionId: z.string().min(1),
        projectId: z.string().min(1),
        title:      z.string().default(''),
        purpose:    z.string().default(''),
        status:     z.enum(['active','blocked','done','idle']).default('active'),
        progress:   z.string().default(''),
        blockers:   z.string().default(''),
        next:       z.string().default(''),
        updatedAt:  z.number(),
        updatedBy:  z.enum(['agent','user']).default('agent'),
      }),
    }),
  },
})
```

- **键**：`sessionId`（一个 session 同一时刻只属一个项目，`projectId` 冗余存以便过滤）。
- `defineDomain` 在模块加载时校验 name/version，非法会直接抛错（早失败）。
- `domain.table('rows').put(key, value)` / `.get(key)` / `.entries()`；`ctx.storageDomain.open(spec)` 打开，写操作持久化后发 `domain/changed`。
- **为何不用 session 事件**：官方明确禁止给 session 追加自定义 `type` 的事件（读者只接受 `ignorable: true` 的未知事件，而 `Session.append` 无法打该标记）；跨 session 数据应放存储服务。

**项目归属判定**（读时动态求，不依赖手填 projectId）：
```
session 的工作目录 = ctx.workingDirectory.get(session)
项目 = ctx.workspaceRegistry.resolveByPath(cwd) → workspace.id
```

### 7.1 杂乱的 session（无统一主线）—— v1 已兼容

v1 的 5 个业务字段里**没有字段假设存在单一主线**：

- `purpose` 允许写"本 session 是仓库问答 / 杂项支持 / 目标中途切换过"这类**描述性内容**；
- `progress` 只记录"最近做了什么"，不假设按步骤推进；
- `status` 里的 `idle` 专门给"没有正在推进的目标，只是挂着"的 session。

所以"目标中途切换""目标完成后换了新目标"这类场景**不需要 schema 变化**，agent/人只需更新 `purpose` 和 `progress`。v1 不做结构化阶段追踪（见 §11 增强项）。

### 7.2 Fork 的 session —— 继承 + 独立覆盖

DSH 的 `sessions.fork()` 会产生一个新 `sessionId`（继承原 session 的上下文但独立演进）。处理规则：

| 场景 | 行为 |
|---|---|
| fork 出来的新 session 从未写过自己的条目 | 面板**展示**时"透视"继承父 session 的条目（数据层不复制） |
| fork 出来的新 session 写了自己的条目（agent 或人） | 以自己的 `sessionId` 落库一条新记录，从此**独立于父 session** |

实现：`fork` 事件（`session/created` 后由 fork 产生）时**不**复制条目；读路径 `getRow(sessionId)` 找不到时，向上找 `forkParent`，返回父条目。这样：
- 避免 fork 后两条"双胞胎"条目互相覆盖；
- 允许 fork 的 session 后续独立更新自己的进度，不污染父 session。

> ✅ 已验证（`cordis_inspect_query`）：forkParent = **`session.header.parentSession`**（`SessionHeader { id, createdAt, cwd?, parentSession?: SessionId, ... }`），`sessions.get(id).header.parentSession` 直接可得；多级祖先可用 `sessionQuery.traceSession(sessionId)`（返回 `{ ancestors: SessionRecord[], descendants, complete }`）。兜底：v1 只向上找一级即可。

---

## 8. 工具设计（agent 侧）

**按需读取、不常驻上下文**（用户明确要求）：notebook 内容**不注入** system prompt / 不常驻任何 session 的上下文；
agent 只在需要了解他人进度时，自己调 `notebook_list` / `notebook_get` 按需拉取。这样不会给每个 session 增加 prompt 负担。

### 8.1 让 agent 自己发现可用条目（不依赖人指定）

- `notebook_list` 默认列出**调用方所在项目**的全部条目（项目由 `ctx.workingDirectory` + `workspaceRegistry.resolveByPath` 自动判定），agent **不需要**传入 sessionId 或 projectId。
- agent 在需要"看看别的 session 有没有相关进度"时，直接调 `notebook_list`；得到条目后可再调 `notebook_get` 拿完整字段。
- 人若在 session 里提到"看 B 的进度"，agent 只需记住**B 的会话标题/别名**（`title` 字段已包含）；`notebook_list` 返回的 `title` 供 agent 匹配，无需记忆 sessionId。
- 因此"不要让用户指定，让 agent 自己发现"在 v1 已实现：`notebook_list` 无参数时返回全项目条目，agent 自己筛。

命名遵循 shipped 的 snake_case 领域前缀惯例（`team_task_*`、`schedule_*`、`job_*`）：

| 工具 | 作用 | 参数 | 权限 |
|---|---|---|---|
| `notebook_list` | 列出本项目所有 session 的总结 | `project?`（缺省=调用方所在项目） | 只读 |
| `notebook_get` | 读某一条总结 | `session_id?`（缺省=自己） | 只读 |
| `notebook_update` | 更新**自己**的总结 | `purpose? progress? status? blockers? next? title?` | 仅自己 |

要点：
- **没有 `readOnly` 标志**（已核实 tool 契约里不存在）。"只读"靠**语义 + 命名 + 服务层强制**：写工具内部永远 `sessionId = exec.agent.session.id`，不接受目标参数，因此 agent 物理上写不了别人。
- `notebook_update` 的 `status` 枚举与存储一致；`purpose` 建议默认回填该 session 的 goal（`ctx.goals.get(agent)` 的 objective），减少重复填写（见 §11 增强项）。
- 工具返回结构化结果；跨 session 写只会发生"工具无此参数"，不会被触发。
- 保留名只有 `run_code`（PTC 传输），`notebook_*` 无冲突。

---

## 9. UI 设计（左侧栏面板）

面板（`main` slot key=`notebook`，由 session 行上的小图标点击打开）布局：

```
┌─ Project Notebook ─────────────── [项目选择器 ▾] ─┐
│ 项目：~/workspace/foo                              │
│                                                    │
│ ▸ Session A  "接入支付"         ● active  2 分钟前  │
│    目的：接入微信支付回调                             │
│    进度：签名校验已通，正在联调退款                    │
│    卡点：沙箱环境密钥未下发                          │
│    下一步：等运维发密钥后跑退款用例                    │
│                                                    │
│ ▸ Session B  "重构 runner"     ● blocked  1 小时前 │
│    目的：把 runner 拆成八臂                          │
│    进度：拆到第 4 臂，卡在类型不匹配                  │
│    卡点：…                                          │
│                                                    │
│ ▸ Session C  （暂无总结 → "写一条"占位）             │
└────────────────────────────────────────────────────┘
```

- **列表来源**：项目（workspace）下的 session 列表（`workspaceRegistry` / 客户端 `sessions`、`workspaces` 服务），叠加 `notebook` 行。
- **项目选择器**：默认取当前活动 session 的 workspace；可切换。
- **每条可折叠**：展开看目的/进度/卡点/下一步；顶部一行显示会话标题 + 状态点 + 更新时间。
- **编辑**：点击自己会话条目上的"编辑" → 内联表单（purpose/progress/status/blockers/next）→ 保存走 `ctx.remote.notebook.write`。
- **别人的条目**：只读展示（无编辑入口）。
- **实时刷新**：订阅 `ctx.remote.$on('notebook/changed', ...)`，收到事件后刷新对应行。
- **规范**（官方 UI 规则，已核实）：
  - React 从浏览器模块表 `require('react')` 取，**不** `require('@deepseek-ai/dsh-client-ui-primitives')` 等 Client 包（会随版本变化、崩溃会清空槽位）。
  - 只做**主题 token**（`--dsw-alias-*`，经 `Theme.listTokens` 获取），不做写死颜色。
  - **不**读别的插件的 DOM/样式；**不**用 iframe；**不**往 `document.body` 写东西。
  - 可见文案走客户端 locale 服务；英文标题用 sentence case。
  - 组件副作用（订阅、定时器）在 `apply` 里用 `ctx.effect`/`ctx.on` 注册并返回清理；工厂必须无副作用。

---

## 10. 授权与安全

- **Agent 路径**：`exec.agent` 是宿主 agent 循环给的真实对象，`exec.agent.session.id` 不可伪造 → 跨 session 写天然被拦在服务内。
- **UI 路径**：活动 session 由外壳提供；宿主仍二次校验 `sessionId === actorSessionId`，不信任客户端自报。
- **可选加固**：接入 `remoteAccess`（`ctx.remoteAccess.whenAccess('notebook/write', ...)` 控制 UI 写入口的可见性）；`@Remote` 端点本身可声明 `notebook/write` action 走远程访问策略（shipped 的 `RemoteAccessService` 已支持 `${namespace}/${method}` 形式的 action）。
- v1 威胁模型聚焦"**并行的 agent 误写他人**"，而非"恶意插件伪造"；后者通过不信任客户端自报 + 可选 remoteAccess 兜底。

---

## 11. 增强项（v1 之后可考虑）

- **purpose 自动回填 goal**：读 `ctx.goals.get(agent)` 把 objective 预填进 purpose，减少 agent 重复说明。
- **写提醒（可选）**：若希望 agent 主动更新，可在某 session 自己的 prompt 里加一句"完成重要里程碑后调用 `notebook_update` 更新进度"；但 v1 默认不加，避免打扰。写不写完全由 agent/人决定。
- **右侧栏 tab**：把同一面板同时挂到右侧栏，给用户第二个入口。
- **状态点联动**：把 `status` 与 session 运行态（`agent/status`、`agent/error`）做轻量联动展示。
- **结构化阶段追踪（v1 不做）**：把 `progress` 升级为 `stages: [{ name, done, note }]`，配合"目标中途切换"显式标记 stage 完成/废弃。v1 用自由文本即可，见 §7.1。

---

## 12. 安装与打包结构

```
@local/project-notebook/
├─ package.json        # dsh.bundle.patch + dsh.client（platform:"web", immediately:true, inject:[...]）
├─ cordis.patch.yml    # - insert: [ { id: project-notebook, name: '@local/project-notebook', config: {} } ]
├─ index.js            # 宿主半：NotebookService + 工具注册 + 存储域
├─ client.js           # 客户端半：侧栏图标 + 主面板 + 读写/订阅
├─ icon.svg            # 36×36，无底砖，主题安全（见 artwork 规范）
├─ locale/
│   ├─ en.json         # meta.title / meta.description（sentence case）
│   └─ zh.json         # 同上
└─ docs/
    └─ DETAIL.md        # 恰一行：![Feature result](preview.svg)
```

- `package.json` 关键字段（已核实模板）：
  ```json
  {
    "name": "@local/project-notebook",
    "type": "module",
    "exports": { ".": "./index.js", "./client": "./client.js",
                 "./locale/*.json": "./locale/*.json", "./icon": "./icon.svg" },
    "files": ["index.js","client.js","cordis.patch.yml","locale/*.json","docs","icon.svg"],
    "dsh": {
      "bundle": { "patch": "./cordis.patch.yml" },
      "client": { "platform": "web", "immediately": true,
                  "inject": ["@deepseek-ai/dsh-client-ui-conversation",
                             "@deepseek-ai/dsh-client-ui-layout",
                             "@deepseek-ai/dsh-client-ui-sidebar"] }
    }
  }
  ```
- 宿主 `index.js` 依赖 `@deepseek-ai/dsh-storage-domain`、`dsh-typert-protocol`、`dsh-tools`、`zod`（同 dsh-schedule 的 peer/dep 写法）。✅ 已验证：`@deepseek-ai/dsh-storage-domain` 已发布到 npmjs.org（MIT、`publishConfig.access: public`，本安装版对应 `0.2.2-rc.5`，即 registry `next` tag），bundle 可正常把它列为 dependency 安装；**版本需与运行中 DSH 对齐**（避免 spec/zod 版本漂移；domain 按 `name` 全局单开，两份包拷贝不会冲突，因为 open/验证都发生在宿主侧的 facility）。`dsh-typert-protocol` / `dsh-tools` / `zod` 同样按安装版 pin 版本。

---

## 13. 验证计划

1. 安装后看 `application: applied`（不是看日志/进程/页面 boot 载荷）。
2. 用 `cordis_inspect_query` 确认：
   - Host 服务 `notebook` 出现（Service.listService）；
   - 工具 `notebook_list/get/update` 出现在 Tool.listTools；
   - Client 侧 `main` key=`notebook`、`sidebar.workspaces.session.row.leading` id=`notebook` 已注册（Slots.listSubTree，**需页面已连接**）。
3. 功能自测：
   - session A 的 agent 调 `notebook_update` 写自己 → 面板出现并实时刷新；
   - session B 的 agent 调 `notebook_list` → 能读到 A 的总结；
   - 尝试让 B 写 A →（工具无此参数，物理不可写）→ 已满足"不能写"。
   - **fork 场景**：fork session A → 新 session 无自己条目时面板显示继承 A 的条目；新 session 写自己后独立，A 条目不变。
   - **杂乱 session**：写一个 purpose="仓库问答/杂项" 的条目，确认面板正常展示、agent 能 `notebook_list` 读到。
4. UI 检查：亮/暗主题、390px 无横向溢出、无 slot 崩溃日志、中英文文案。
5. UX 评审：按官方 verification 规范跑一次 UI/UX 专家评审（可用 subagent 或自查并说明）。
6. 明确报告限制：安装与 slot 注册成功 ≠ 用户实际看到的东西（页面渲染需人工确认）。

> 当前环境注意：本会话里 Client 检查通道未连接（`Slots.listSubTree` 曾超时）。做 UI 验证前需先在 `http://127.0.0.1:62878` 打开/重连页面。
> 两个实现前验证项均已完成：①forkParent = `session.header.parentSession`（或 `sessionQuery.traceSession` 拿祖先链）；②`@deepseek-ai/dsh-storage-domain` 已在 npm 公开发布（本版 `0.2.2-rc.5`），bundle 可直接依赖。

---

## 14. 待确认问题（Open Questions）

全部已定（用户确认）：
- **Q1 人的写权限**：✅ 人可编辑任意 session 条目（agent 仍严格限自己）。
- **Q2 项目边界**：✅ 项目 = workspace（目录）。
- **Q3 总结字段**：✅ `purpose` / `status`(active|blocked|done|idle) / `progress` / `blockers` / `next`；`context` 并入 `progress`，`files` 不单设。
- **Q4 写来源**：✅ agent 工具写 + 人手动写，两者都要。
- **Q5 更新时机**：✅ v1 只做按需读 + 显式写，不做自动提醒写（如以后需要，作为可选增强再加）。
- **Q6 入口位置**：✅ 左侧工作区每个 session 条目上的小图标（`sidebar.workspaces.session.row.leading`），点击打开面板。

---

## 15. 里程碑建议

| 阶段 | 内容 | 交付 |
|---|---|---|
| M0 | 对齐 §14 的 6 个问题，冻结数据模型 | 定稿设计 |
| M1 | 宿主半：NotebookService + 存储域 + 3 个工具 | 可被 agent 调用的读写 |
| M2 | 客户端半：侧栏图标 + 只读面板（列表+展开+实时刷新） | 能看全项目进度 |
| M3 | 编辑表单（自己条目可写）+ 权限 UI 表现 | 完整闭环 |
| M4 | locale/icon/详情页 + 打包 + 验证计划全跑 | 可安装的 bundle |

---

## 附：主要依据（本安装版已核实）

- 面板模式（`sidebar.panellist` + `main` 键控 slot）：`@deepseek-ai/dsh-client-ui-schedule/src/client/index.ts`（PANEL_ID='schedules'、slot 注册）、`dsh-client-ui-layout/src/client/AppFrame.tsx`、`dsh-client-ui-sidebar/src/client/{index,PanelIcon,SidebarRoot}.tsx`。
- Slot 全目录 / 服务全目录 / 事件全目录：`cordis_inspect_query`（Slots.listSubTree、Service.listService、Event.listEvents）。
- 宿主 Remote 服务：`@deepseek-ai/dsh-goal/src/index.ts`（GoalService extends TypertRemoteService、`super(ctx,'goals')`、`@Remote`、`Service.init`）、`dsh-schedule/src/{index,storage}.ts`（emitChanged、defineDomain/domainTable）。
- 工具契约：`@deepseek-ai/dsh-tools/src/{contracts.ts,schema.ts}`（defineTool、ToolDefinition、无 readOnly、exec.agent）。
- 存储域：`@deepseek-ai/dsh-storage-domain/src/{spec.ts,domain.ts}`。
- 项目/工作目录：`@deepseek-ai/dsh-workspace/src/types.ts`、`dsh-working-directory/src/index.ts`。
- Session 谱系（fork）：`cordis_inspect_query` 实查 `sessions` 服务（`get/list/fork`）、`sessionQuery` 服务（`traceSession`/`listSessions`/`filterSessions({kind:'cwd'})`）、`SessionHeader.parentSession`。
- 打包模板：`dsh-doc/templates/decoration/*`（cordis.patch.yml、client.js、index.js、package.json）。
- 规范文档：`dsh-doc/references/{ui-plugin.md,practices.md,host-plugin.md,verification.md,tool-design.md,user-actions.md,plugin-details.md,artwork.md,configuration.md,plugin-development.md}`。

# 客户端经 namespaces 映射表句柄访问远程命名空间

上线后排查「面板读取失败（namespace-missing）」时一度误判为「守卫门面（guard facade）拦截了属性路径」，并怀疑过其他插件干扰。逐项证伪后确认的真实机制是 **cordis 的 inject 门控**：

`ctx.remote.notebook` 这类点分路径由 cordis 的 traceable 代理解析——代理发现服务存在（`reflect.props['remote.notebook']`）后，会经**消费方自己的 ctx** 再走一次标准服务解析（`Reflect.get(ctx, 'remote.notebook')`），而标准解析只在点分服务名已进入该 fiber 的 committed 快照时才命中，进入 committed 的前提是把它声明进 fiber 的 **inject**。内置客户端正是这么做的（如目标 UI 的 `inject` 含 `'remote.goals'`）。

本插件无法照做：`remote.notebook` 命名空间由本插件自己的 `$mount` 在 `apply` 里创建，而 cordis 的 inject 只有「必需」语义——声明了就会让 fiber 停在等待态，等服务出现才启动，形成自我死锁（fiber 永不启动 → 永远没人挂载）。

排查中排除的假设：①第三方插件（billion-context、dsh-better-sidebar、hindsight）均未挂钩 `internal/get` 等 cordis 内部事件，无干扰证据；②动态插件守卫门面（dsh-cordis-client-runner）只包裹代理生成（forge）插件，不包裹 bundle 客户端——当时 `ctx.typert` 抛错被误读为守卫的 `denyRead`，实际就是 cordis 对未声明服务的标准报错（"cannot get property without inject"）；③平台 bug 假设不成立，属性机制对声明了 inject 的消费者工作正常。

另外观测到命名空间在 `$mount` 返回后仍**晚数秒**（实测约 8 秒）才可用（`createNamespace` 的 fiber 调度时序），面板必须容忍这段窗口。

## Consequences

- 自挂载命名空间的插件访问它，走 `ctx.remote.namespaces.get(ns).service`（映射表句柄）或 `ctx.get('remote.<ns>')`（`reflect.get` 查全局 store，不受 inject 门控）；属性路径保留为第一选择仅为兼容「未来若改为由装配层预挂载、可正常声明 inject」的形态。本插件的三路回退顺序：prop → map → get。
- 面板对 `notebook/namespace-missing` 自动重试（每秒一次，上限 20 次）覆盖晚到窗口。
- 槽位注册必须同步、先于 `$mount`：`$mount` 曾因 contribution 缺 `descriptor.service` 与 codec 的 `typeSymbol`/`create`（typert-registry 的 `validateInvocation` 硬性要求）抛错，把图标注册一起拖死。现在 `$mount` 独立在自己的 effect 里，失败只影响数据面。
- 浏览器模块表里 `zod` 是种子模块且**必须**使用：纯占位 codec 过不了 `validateInvocation`。
- `validateContribution` 的冲突检查（`namespace in this`）意味着命名空间方法名不能与服务自有属性（`ctx`、`name`、`namespace`、`methods`、`invokeRemote`、`empty`）冲突——本插件的 `get`/`view`/`watch` 等均安全。
- 诊断教训：见到「访问某服务抛错」先查 inject 声明，不要急于归因到运行环境包裹层。

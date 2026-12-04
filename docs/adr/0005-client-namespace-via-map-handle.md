# 客户端经 namespaces 映射表句柄访问远程命名空间

上线后排查「面板读取失败」时发现两件事。其一：bundle 客户端插件运行在 dynamicCordisContext 守卫门面之后（未声明的服务访问会被 `denyRead` 直接抛错），而文档化的属性路径 `ctx.remote.notebook` 在门面之下**解析不到**——即使命名空间已挂载、`remote.namespaces` 映射表里已有 `notebook`，属性仍是 `undefined`（浏览器实测：`namespace resolved via map`）。同一段代码在裸 cordis（Node 复现环境）里属性路径是好的，所以这是守卫代理层的行为差异，疑似平台 bug，值得上游反馈。其二：`createNamespace` 里 `await fiber` 的结算时机使命名空间**晚数秒**（实测约 8 秒）才出现在映射表里，面板必须容忍这段窗口。

改为：`namespace()` 依次尝试三条路径——`ctx.remote.notebook`（裸 cordis 下成立，保留兼容）→ `ctx.remote.namespaces.get('notebook').service`（守卫环境下的有效路径）→ `ctx.get('remote.notebook')`（绕过声明检查的服务查找）——任一成功即用。面板对 `notebook/namespace-missing` 自动重试（每秒一次，上限 20 次）以覆盖晚到窗口。

## Consequences

- 任何在本插件之后开发的 bundle 客户端，访问自己的远程命名空间都应走映射表句柄，不要依赖 `ctx.remote.<ns>` 属性路径。
- 槽位注册必须同步、先于 `$mount`：`$mount` 曾经因为 contribution 缺 `descriptor.service` 和 codec 的 `typeSymbol`/`create`（typert-registry 的 `validateInvocation` 硬性要求）抛错，把图标注册一起拖死。现在 `$mount` 独立在自己的 effect 里，失败只影响数据面，不影响图标。
- 浏览器模块表里 `zod` 是种子模块且**必须**使用：`validateInvocation` 要求每个非 `src-json` codec 带 `typeSymbol` 与 `create`，纯占位对象过不了注册。
- `validateContribution` 的冲突检查（`namespace in this`）意味着命名空间方法名不能与服务自有属性（`ctx`、`name`、`namespace`、`methods`、`invokeRemote`、`empty`）冲突——本插件的 `get`/`view`/`watch` 等均安全。

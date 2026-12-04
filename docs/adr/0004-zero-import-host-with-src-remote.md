# Host 插件零裸导入，远程方法走 gateway 的 SRC 发现模式

DESIGN.md 原方案是宿主侧 `NotebookService extends TypertRemoteService`，依赖 `@deepseek-ai/dsh-typert-protocol` 等包的 import。实际安装时发现：以本地目录（`link:`）安装的 bundle，Node 按其真实路径做裸导入解析，应用的内部 loader 只负责入口模块本身，不接管嵌套解析——`import '@deepseek-ai/dsh-tools'` 直接 `ERR_MODULE_NOT_FOUND`。

改为：宿主代码**不 import 任何包**。服务是普通 class，实例上挂手写的 `typertRemote` 绑定（`{service, serviceKey, namespace}`），原型上挂 `REMOTE_METHODS` 标记（`@deepseek-ai/dsh-typert-protocol/remote-methods` 字符串键，v1 格式），经 `ctx.provide('notebook', service)` 注册。API gateway 的 SRC 模式（`resolveSrcDescriptor`）会从方法签名推导参数与编解码（`src-json`），无需 zod、无需预生成 typert 描述符——`@deepseek-ai/dsh-goal` 等内置包的 `/remote` 模块正是这套机制的生成产物，我们只是手写等价物。工具（`notebook_get` 等）直接构造 `ToolDefinition` 普通对象（`{name, description, parameters, output, execute}`）交给 `ctx.tools.register`，不经 `defineTool`。

## Consequences

- 对运行中的 DSH 版本零依赖漂移风险：不 pin 任何 `@deepseek-ai/*` 版本，升级宿主不会破坏安装。
- 代价是失去了 `defineTool`/zod 的参数校验与类型推导，校验逻辑（`validatePatch`、手写 JSON Schema）要自己维护；输出 schema 只能用 `dsh-tools` JSON Schema 子集（不支持 `type` 数组、`oneOf` 单分支）。
- 参数名是远程协议的一部分：gateway 按 `Function.prototype.toString` 解析形参名（须为互不重复的纯标识符，末位 `signal` 表示取消信号），重命名参数即破坏线协议。
- 客户端同样手写 remote contribution，经 `ctx.remote.$mount` 注册 `remote.notebook` 命名空间。后续修正（见 ADR-0005）：codec 不能是 `{mode: 'strict'}` 纯占位——`validateInvocation` 要求 `typeSymbol` 与 `create`，浏览器模块表的种子模块 `zod` 可用且必须用它。

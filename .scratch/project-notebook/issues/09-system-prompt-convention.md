# 系统提示词注入更新约定

Status: resolved

## 背景

「什么时候更新记事本」的约定目前只活在 `notebook_update` 的工具描述里——这是弱通道，已两次实证会漏（ticket 08 完成后我忘了更新自己的条目）。

备选方案比较：

- **改用户项目的 AGENTS.md**：只覆盖单个仓库、安装时改用户文件不礼貌、卸载后约定残留。
- **`ctx.systemPrompt.section()`**（dsh-system-prompt 提供的官方通道）：全局注册后出现在**每个会话的系统提示词**里，所有项目生效；禁用/卸载插件即自动消失；系统提示词是 agent 行为约束的最强通道。

本 ticket 采用后者。成本：每次系统提示词组装约 +80 token（系统提示词有缓存，不是每轮都重新计费）。

## 需求

1. `index.js` 在 `apply` 里调用 `ctx.systemPrompt.section({ name, order, text })`（返回值交给 `ctx.effect` 包裹，卸载自动清理）。order 取 2950（工具区块尾部、MCP 之前）。
2. 段落文本（英文，与系统提示词语言一致）：

   > Project Notebook: this session has a persistent notebook entry the project owner watches in the Notebook panel. Update it with `notebook_update` whenever the entry no longer represents the conversation's current state — a conclusion or decision, a changed direction, a milestone, a blocker, or wrapping up. Field protocol: before writing a new `progress`, fold the still-relevant content of the old `progress` into `background` and pass both together; `progress` holds only the latest increment; `takeaway` records important findings; update `title` when the conversation's focus evolves.

3. seam 测试：`apply` 后 fake 的 `systemPrompt.section` 恰被调用一次，名称 `notebook:convention`、文本含关键协议句；返回的 disposer 被挂到 effect 上。

## 验收

- 新开会话的系统提示词里能看到该段（GUI 会话的 system-prompt 节点可检查）。
- 禁用/卸载插件后段落消失。
- 全量测试绿。

Blocked by: 08
Blocks: —

## Answer

- 新增 `plugin/src/prompt.js`：`registerPromptConvention(ctx)` 注册 `notebook:convention` 段（order 2950），文本即 ticket 审定的协议（staleness 触发 + 融合三步 + 槽位职责）。`ctx.effect` 包裹，卸载自动清理。
- `index.js`：`inject` 增加 `systemPrompt`，`apply` 末尾调用 `registerPromptConvention(ctx)`。
- seam 测试 37→38：注册一次、名称/关键协议句/有限 order、disposer 触发后段落消失。
- 待用户重启 DSH 后生效（宿主代码变更）；生效后可在会话的 system-prompt 节点看到该段。

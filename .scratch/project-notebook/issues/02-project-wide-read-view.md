# 02: 项目级只读视图

**What to build:** `notebook_list` 工具（缺省=调用方所在**项目**，按 cwd → workspaceRegistry 动态判定，Q8）+ 面板全量列表：列出**项目**内所有 session，有**条目**的可折叠展开（目的/进度/卡点/下一步）、无**条目**的显示「暂无总结」占位；每条显示**标题**、状态点、更新时间、**写者**；订阅 `notebook/changed` 实时刷新；项目选择器默认当前活动 session 的 workspace、可切换。可选增强：session 行 hover 卡片显示一行摘要（**标题**+**状态**）。

**Blocked by:** 01 Tracer bullet — 自写自读闭环

**Status:** ready-for-agent

- [ ] `notebook_list` 无参数调用返回调用方所在**项目**的全部**条目**，含**标题**字段供按会话标题匹配
- [ ] 面板列出**项目**内所有 session，未写过的显示「暂无总结」占位
- [ ] 每条**条目**可折叠，展开显示目的/进度/卡点/下一步
- [ ] 每条显示**标题**、**状态**点、更新时间、**写者**（agent/人）
- [ ] 任一 session 写入后，其他打开的 panel 经 `notebook/changed` 实时刷新，无需手动重载
- [ ] 项目选择器默认取当前活动 session 的 workspace，切换后列表随之切换
- [ ] 演示：两个 session 各写一条**条目**，互相通过 `notebook_list` 读到对方，面板实时可见
- [ ] 单 seam 测试覆盖：list 按动态判定过滤**项目**、行内 projectId 缓存与动态判定不一致时以动态为准
- [ ] （可选）hover 卡片显示一行摘要

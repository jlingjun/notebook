# 背景/要点字段与融合协议

Status: resolved

## 背景

当前 `progress` 是单字段全量替换：agent 想保留旧进展只能自觉把旧文本拼进新值（「累积式重写」是写法习惯，不是机制）。讨论结论（用户提出）：把「来龙去脉」与「最新进展」分成两个槽位，融合交给 agent 的智能而不是机械拼接——`background` 每次更新时由 agent 融合「已有背景 + 即将被替换的旧进展」生成，`progress` 从此只写最新增量。另加 `takeaway` 槽位表征本 session 的重要发现/可迁移结论，供跨 session 浏览。`title` 机制上早已可更新，缺的是「焦点演变时更新」的约定。

设计原则：不机械强校验，靠四层抓手让协议落地——schema 结构暗示（background 在 progress 前）、工具描述写死步骤、返回值里违规当场提醒、面板可见可改（ADR-0001 兜底）。

## 需求

1. **新字段**：`background`、`takeaway` 加入 `PATCHABLE_FIELDS` 与 `parseRow`（默认 `''`，旧记录免迁移）。
2. **工具描述协议**（`notebook_update`）：写死三步——写新 `progress` 前先把旧 `progress` 有效内容融合进 `background` 一并传入；`progress` 只写最新增量；`title` 随对话焦点演变更新。不记得当前内容先 `notebook_get`。
3. **违规提醒**：`notebook_update` 检测到「替换了非空 `progress` 且本次未传 `background`」时，返回文本附提醒（不拦截、不报错）。
4. **list 输出**：`notebook_list` 条目增加 `takeaway`（跨 session 浏览的单行摘要）；`background` 留在 `notebook_get` 全文读取，不进 list（控制 list 体积）。
5. **面板**：编辑表单与详情展示增加「背景」「要点」两个区块；locale zh/en。

## 验收

- seam：新字段写入/读取回环；旧记录（无新字段）parseRow 后 `background`/`takeaway` 为 `''`；提醒在「替换非空 progress 未传 background」时出现、传了 background 或 progress 原为空时不出现；list 条目含 takeaway 不含 background。
- smoke 绿；面板表单与详情出现新区块。

Blocked by: —
Blocks: —

## Answer

- `model.js`：`PATCHABLE_FIELDS` 增 `background`/`takeaway`（background 排在 progress 前，参数顺序即协议暗示）；`emptyRow`/`parseRow` 默认 `''`，旧记录免迁移。
- `tools.js`：`notebook_update` 参数描述写清各槽位角色（background 滚动融合、progress 只写增量、takeaway 是 list 里的单行摘要、title 随焦点演变），工具总描述写死三步协议（先融合再写新进展、不记得先 `notebook_get`、何时写）。违规提醒：execute 先 `getRow` 读旧行，若替换了非空 `progress` 且未传 `background`，返回文本附 Reminder（不拦截）。
- `notebook_list`：条目含 `takeaway`、剔除 `background`（list 保持浏览体积；背景走 `notebook_get` 全文）；schema 同步为 `LIST_ROW_PROPERTIES`。
- `client.js`：详情展示与编辑表单各加「背景/要点」两个区块（locale zh 背景/要点，en Background/Takeaway），表单初始值含新字段。
- 测试：seam 33→37（新字段回环、legacy 记录默认值、提醒触发四种情形、list 含 takeaway 不含 background），smoke 4，全绿。spec.md 数据模型同步。

# Project Notebook

DSH 插件：同一**项目**内跨 session 共享进度笔记——每个 session 写自己的一条**条目**，同项目的其他 session 和**项目所有者**可读。

## Language

### 边界与归属

**项目（Project）**:
一个 DSH workspace（工作区/目录），是笔记本的边界：条目按项目过滤，面板一次只看一个项目。
_Avoid_: 仓库、repo、文件夹

**条目（Entry）**:
一个 session 在**项目**里的一条笔记，包含目的、进度、卡点、下一步和**状态**。第一次写入时才存在（懒创建）。
_Avoid_: Row、记录、总结、note

**归属 Session（Owning Session）**:
**条目**唯一对应的那个 session；只有它的 agent 能写这条条目，其他 session 的 agent 只读。
_Avoid_: Owner、拥有者（与**项目所有者**混淆）

**项目所有者（Project Owner）**:
使用该**项目**的人；可以在面板里编辑任意**条目**，不受**归属 Session** 限制。
_Avoid_: Owner、管理员

### 条目内容

**状态（Status）**:
**条目**的自报进度状态：`active`（有目标正在推进）、`blocked`（被卡住）、`done`（目标完成）、`idle`（没有正在推进的目标，只是挂着）。由 agent 或人显式写入，与 DSH 的"当前活动 session"、goal 状态、agent 运行态均无联动。
_Avoid_: 运行态、在线状态

**写者（Writer）**:
最近一次写入**条目**的来源：agent 或人（**项目所有者**）。只记录来源，不改变条目的**归属 Session**。

**标题（Title）**:
**条目**的展示名，默认回退到**归属 Session** 的会话标题。

### 生命周期

**孤儿条目（Orphan Entry）**:
**归属 Session** 已被删除的**条目**；数据保留不删，面板中标记「已删除」继续展示。

**透视继承（Inherited Entry）**:
fork 出的新 session 未写过自己的**条目**时，面板展示其父 session 的条目；数据层不复制，新 session 首次写入后彻底独立。v1 只向上透视一级。
_Avoid_: 复制继承

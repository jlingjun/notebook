# Project Notebook · 项目笔记本

[中文](#中文) | [English](#english)

---

## 中文

### 简介

Project Notebook 是一个 DeepSeek Harness（DSH）插件，为项目（workspace）里的每个 session 提供一张持久的状态卡片——记录它的**主要目的、当前状态、进度、卡点和下一步**——并集中展示在侧边栏的 Notebook 面板里。这样，并行运行的多个 session 不再互不可见：任何 session 都能随时了解其他 session 在做什么、做到哪一步、卡在哪里。

主要功能：

- **项目级笔记本面板**：侧边栏中列出项目内所有 session 的状态卡片，实时刷新；每个 session 行上的小图标一眼可见状态，点击即可打开面板。
- **agent 自动写**：每个 session 的 agent 可以通过 `notebook_update` 工具沉淀自己的进度；通过 `notebook_list` / `notebook_get` 按需读取全项目其他 session 的总结（不常驻上下文，不给 prompt 增加负担）。
- **人可手动编辑**：作为项目所有者，你可以在面板里直接编辑任意条目。
- **权限隔离**：agent 只能写自己 session 的条目，从机制上杜绝跨 session 误写；读取不限。
- **兼容 fork 与删除**：fork 出的 session 在写自己的条目前继承显示父 session 的条目；源 session 被删除后，条目保留并标记「已删除」。
- **本地存储**：数据保存在本机持久化存储域中，不离开这台机器；停用插件只隐藏面板和工具，不删除已存条目。

### 安装

前置要求：已安装 DeepSeek Harness（Desktop 或 Web GUI）。以下三种方式任选其一。

#### 方式一：从 npm 安装（推荐，可在线升级）

- **界面**：侧边栏打开 **Plugins** → **Add plugin**，输入 `notebook-for-dsh`，点击 Install。
- **命令行**：`dsh plugin add notebook-for-dsh`
- 之后有新版本时，可在该插件详情页的 **Versions** 区一键 **Update**。

#### 方式二：从 GitHub 安装

插件位于本仓库的 `plugin/` 子目录，直接把带子目录的 git 地址粘贴到 **Add plugin** 即可：

```
https://github.com/jlingjun/notebook.git#path:plugin
```

命令行等价：`dsh plugin add "https://github.com/jlingjun/notebook.git#path:plugin"`

#### 方式三：从 tarball 安装

1. 从 [Releases](https://github.com/jlingjun/notebook/releases) 下载 `notebook-for-dsh-x.y.z.tgz`。
2. **Add plugin** 中填入该文件的本地绝对路径（或直接填 Release 附件的 URL）。
3. 命令行等价：`dsh plugin add /path/to/notebook-for-dsh-x.y.z.tgz`

#### 安装后

- 安装完成（状态 `applied`）后，打开或刷新 Web 界面：左侧工作区每个 session 条目上会出现一个小图标，点击即可打开 Notebook 面板；建议在新会话中确认 agent 可调 `notebook_list` / `notebook_update`。
- **停用**：在 **Plugins** 页面关闭即可，面板和工具随之隐藏，已保存的条目不会删除。

### 发布（维护者）

1. 在 [plugin/package.json](plugin/package.json) 中 bump 版本号。
2. 打 tag 并推送：`git tag v0.2.0 && git push origin v0.2.0` —— [release.yml](.github/workflows/release.yml) 会自动打包 tarball 并创建 GitHub Release。
3. 发布到 npm：在 `plugin/` 目录执行 `npm publish`（首次需 `npm login`）。
4. 从源码本地调试：**Add plugin** 选择本仓库的 `plugin/` 目录即可（目录链接安装，改代码后重启生效）。

---

## English

### Introduction

Project Notebook is a DeepSeek Harness (DSH) plugin that gives every session in a project (workspace) a persistent status card — its **purpose, status, progress, blockers and next step** — collected in a Notebook panel in the sidebar. Parallel sessions are no longer invisible to each other: anyone can see at a glance what the others are doing, how far they have gotten, and where they are stuck.

Main features:

- **Project-wide notebook panel**: the sidebar lists status cards for every session in the project and refreshes live; a small icon on each session row shows its status, and clicking it opens the panel.
- **Agents write their own cards**: each session's agent can record its progress with the `notebook_update` tool, and read other sessions' entries on demand via `notebook_list` / `notebook_get` (nothing is kept in context, so prompts stay lean).
- **Humans can edit too**: as the project owner you can edit any entry directly in the panel.
- **Write isolation**: an agent can only write its own session's entry — cross-session writes are impossible by design; reads are unrestricted.
- **Fork and deletion aware**: a forked session shows its parent's entry until it writes its own; entries of deleted sessions are kept and marked "deleted".
- **Local storage**: data stays on this machine in a persistent storage domain; disabling the bundle hides the panel and tools without deleting stored entries.

### Installation

Prerequisite: DeepSeek Harness (Desktop or Web GUI). Pick one of the three options below.

#### Option 1: Install from npm (recommended, updatable in place)

- **GUI**: open **Plugins** in the sidebar → **Add plugin**, enter `notebook-for-dsh`, and click Install.
- **CLI**: `dsh plugin add notebook-for-dsh`
- When a new version is published, update with one click in the **Versions** section of the plugin's detail page.

#### Option 2: Install from GitHub

The plugin lives in the `plugin/` subdirectory of this repository. Paste the git URL with the subdirectory fragment into **Add plugin**:

```
https://github.com/jlingjun/notebook.git#path:plugin
```

CLI equivalent: `dsh plugin add "https://github.com/jlingjun/notebook.git#path:plugin"`

#### Option 3: Install from a tarball

1. Download `notebook-for-dsh-x.y.z.tgz` from [Releases](https://github.com/jlingjun/notebook/releases).
2. In **Add plugin**, enter the local absolute path of the file (or the URL of the release asset directly).
3. CLI equivalent: `dsh plugin add /path/to/notebook-for-dsh-x.y.z.tgz`

#### After installation

- Once installed (status `applied`), open or refresh the web interface: a small icon appears on each session row in the workspace sidebar — click it to open the Notebook panel. Verify in a new session that the agent can call `notebook_list` / `notebook_update`.
- **Disable**: switch the bundle off on the **Plugins** page; the panel and tools are hidden and stored entries are kept.

### Releasing (maintainers)

1. Bump the version in [plugin/package.json](plugin/package.json).
2. Tag and push: `git tag v0.2.0 && git push origin v0.2.0` — [release.yml](.github/workflows/release.yml) packs the tarball and creates the GitHub Release automatically.
3. Publish to npm: run `npm publish` in `plugin/` (`npm login` first time).
4. Local development from source: point **Add plugin** at this repo's `plugin/` directory (linked install; restart after code changes).

---

## 许可 · License

MIT — 见 [LICENSE](LICENSE)。 · MIT — see [LICENSE](LICENSE).

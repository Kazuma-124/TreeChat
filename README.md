# TreeChat · 树形 AI 对话

纯本地桌面应用（Electron + React + TypeScript + `node:sqlite`），把 AI 对话组织成**树**：每个节点是一条（用户输入, 模型回复）对，对任意节点追问会挂出子节点，同一话题自然长出多条可独立浏览的分支。

无需注册账号、不连接任何远程服务——对话树、节点与附带资源全部保存在本机，API Key 在本机加密存储。离开这台电脑的只有你主动发起的模型请求。

---

## 核心概念

- **树（tree）**：一次完整对话的组织单元，侧边栏切换。
- **节点（node）**：一条（input, reply）问答对；头节点为统一前置节点（无内容，作为树的根挂载点）。
- **两轮机制**：
  - 第一轮：正常对话，把应用自组的**干净祖先路径**（根→当前父，跳过空头节点）发给主模型。
  - 第二轮：把「切分提示词 + 原始输入 + 第一轮回复 + 资源」发给可独立配置的切分模型（**不带上下文**），判断能否把当前问答**切分**成 N 个平级子节点（如把"综述"拆成多个具体问题）；解析/调用失败一律回退不切分。
- **提示词包**：主模型/切分模型提示词可树级覆盖全局；切分包的输出格式段由应用内置锁定（与解析器强绑定），任务段可微调。

## 数据

- 数据目录在项目内 `data/`：`treechat.db`（SQLite 8 表）、`resources/`（资源文件，DB 只存路径 + hash）、`orphans/`（孤儿资源，按已查重/未查重分两类）、`.masterkey`（API key 加密主密钥）。
- API key 保存链路：UI 输入 → IPC → 主进程 AES-256-GCM 加密落库（`enc:v1:...`）；使用时仅在真正发请求前一刻解密，渲染进程永不接触明文。
- 同步策略：DB 是唯一权威，treeStore 树结构、apiConfig 模型方案缓存等运行时内存数据是 DB 的**只读投影**——先写 DB 成功，再按变更描述增量同步投影。

## 功能

- 三栏布局：左侧边栏（树列表 + 全局搜索 + 功能入口）、中部对话页、右侧画布式树视图（可缩放/拖动）。
- 对话页三段：上部祖先路径历史 / 中部当前问答聚焦（大卡牌）/ 下部子节点卡牌群（一排，中间主展示，左右切换）。滚动不切换位置；点击卡牌看详情不切换；右键卡牌菜单切换/删除（删除需确认窗口）。
- 模型配置：主模型 / 切分模型方案独立配置（多套方案），全局默认 + 树级覆盖。
- 资源：提问可附带图片 / 文件 / 代码 / 文本，先上传（写盘 + pending）再引用；空闲时按 hash 查重合并。
- 容量预警：父节点 `context_tokens` 超阈值时状态驱动预警（不拦截）；超限被 API 拒绝后提示错误。
- 孤儿资源页：无引用资源（含从未被引用的 pending）的查看与彻底删除。

## 开发运行（本项目内开发调试）

需要 Node.js ≥ 24（用到内置的 `node:sqlite`）。

```bash
npm install          # 安装依赖
npm run dev          # 开发调试：vite 前端 + electron 窗口一起拉起，改动即时生效
npm run dev:win      # 同 dev；（实验性）electron 的 stdout 被管道接管时可能启动崩溃的 Windows 环境使用，给它独立控制台
npm run build        # 构建前端产物到 dist/
npm run dist         # 产出安装包（electron-builder）
```

数据层 / 流程自测：直接运行 `scripts/*Smoke.mjs`（纯 Node，不依赖 electron）。

## 用户使用（拿到安装包后）

- 双击安装包完成安装，从桌面快捷方式或开始菜单启动。**不需要安装 Node、不需要命令行**。
- 所有对话、节点与附带资源保存在本机数据库文件里；复制该文件即可备份或迁移到另一台机器。
- 说明：安装包构建与发布尚未完成（打包版数据目录方案待定，见 `docs/plan.md` 备注；且当前 Electron 44 在本机存在启动兼容问题待解决），本节为使用预期。

## 目录结构

```
electron/           主进程
  main.js           窗口生命周期 + 装配区（数据目录 → initDb → 投影注册 → IPC）
  db.js             node:sqlite 连接 + 8 表建表 + 事务规则函数 + 关键查询
  preload.cjs       contextBridge 白名单（window.treechat.*）
  ipc/register.js   通道注册（22 个）
  ipc/dispatch.js   统一变更分发 + 投影注册表（8.1）
  services/         apiClient / messageBuilder / promptAssembler / splitParser /
                    chatPipeline / resourceService / resourceCache / apiConfig /
                    treeStore / crypto
src/                渲染进程（React + TS）
  App.tsx           三栏布局 + 页面切换 + 数据流
  components/       ChatWindow / TreeView / TreeSidebar / NodeCard / TokenBadge /
                    ResourceTray / ContextMenu / ConfirmDialog / ApiSettings /
                    PromptPackManager / OrphanManager / ErrorBoundary
scripts/            smoke 测试与诊断脚本
docs/               设计总纲.md（唯一权威）/ plan.md（开发计划）
```

## 文档

- `docs/设计总纲.md`：唯一权威文档（核心定位 / 数据 / 功能 三层，21 章 + 附录）。
- `docs/plan.md`：带复选框的开发计划 + 决策拍板记录。

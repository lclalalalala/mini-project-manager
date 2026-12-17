# Mini Project Manager

一个完全离线、单文件运行的 HTML 项目管理工具。应用本身是一个 HTML 文件，项目数据保存在同目录的可读 JSON 文件中。

**无需服务器，无需账号，运行时不发起任何网络请求。**

任务树、Kanban、Gantt、里程碑、依赖、进度和 CSV / Excel 导出都可以直接从 `file://` 打开使用。

## 版本与更新

当前版本为 **1.3.2**。完整的版本号和更新内容见 [CHANGELOG.md](CHANGELOG.md)。

## 为什么做这个项目

大多数项目管理工具把重要数据锁在服务里。Mini Project Manager 选择把数据交还给用户：

- **可携带**：复制 HTML 和 JSON 两个文件到任何地方，不需要安装或数据库。
- **离线优先**：构建产物运行时零外部请求。
- **人类可读**：可以直接编辑 JSON，也可以放进 Git 或交给脚本处理。
- **对 Agent 友好**：内置 skill 教编码 Agent 如何编辑和校验项目，不需要打开浏览器。
- **多视图同步**：同一份数据同时驱动任务树、Kanban 和 Gantt。

## 功能

- 任务树：汇总任务、里程碑、负责人、标签、备注、优先级和产物链接
- Kanban：拖动任务卡改变状态
- Gantt：拖动任务条改期、拖动两端调整工期、拖动进度点更新完成度；“添加依赖关系”模式可从起点任务拖到终点任务，也可单击已有连线删除依赖
- 汇总任务自动计算日期和进度
- 工期按工作日输入，保存时换算为自然日，并同时显示自然日和工作日
- 任务可附产物链接与产物说明；列表和已完成看板卡片提供快捷入口
- 支持 FS / SS / FF / SF 四类依赖，以及自然日 / 工作日 lag
- 海蓝（默认）、森林、日落三套配色，均支持浅色和深色模式
- 导出 CSV 和 Excel `.xlsx`，Excel 中包含彩色甘特图工作表
- Chromium 授权后可直接写回同一个 JSON
- 其他浏览器自动降级为上传 / 下载 JSON
- 浏览器和独立 Node CLI 共用同一套校验规则

## 快速开始

### 创建一个项目目录

不构建应用也可以直接使用内置的 skill 初始化一个可打开的项目：

```bash
node skill/mini-pm/scripts/init-project.mjs ./my-project --title "我的项目"
```

生成内容：

```text
my-project/
├── project-manager.html
└── project-data.json
```

双击 `my-project/project-manager.html`，点击“打开项目”选择 `project-data.json`，或直接把 JSON 从 Windows 资源管理器 / macOS 访达拖入页面即可。也可以直接点击“载入示例”体验。

### 从源码构建

```bash
npm install
npm run build
open dist/project-manager.html
```

`npm run build` 会生成完全自包含的 `dist/project-manager.html`，使用时不需要启动开发服务器。

### 开发模式

```bash
npm run dev
```

## Agent Skill

`skill/mini-pm` 是给编码 Agent 使用的独立 skill。它的核心任务是直接编辑 canonical 的 `project-data.json`，并证明修改结果是合法的：

1. 读取当前 JSON。
2. 尽量把相关修改合并到一次写入中。
3. 运行内置校验器。
4. 修复所有错误，直到退出码为 `0`。

HTML 面板是给人看的，Agent 不需要浏览器就能添加任务、修改负责人、安排排期、编辑里程碑、删除任务分支或重排同级任务。

发布可分发的 skill 到本地 `release/` 目录：

```bash
npm run release
```

输出：

```text
release/mini-pm-v<version>.zip
release/manifest.json
dist/mini-pm/
dist/mini-pm.zip
```

脚本会先构建并生成 `dist/mini-pm.zip`，再按 `package.json` 的版本号复制到 `release/`，同时写入 zip 大小和 SHA-256。`release/` 是本地产物目录，不提交到 Git。

发布包包含 HTML 资源、初始化脚本、校验器、数据模型参考和示例项目；完整许可证文本内嵌在 HTML 中。

服务模式：

```bash
node skill/mini-pm/scripts/serve-project.mjs ./my-project
```

打开终端打印的地址；单项目直接进入甘特图，多项目显示项目列表供选择。

## 工作原理

```text
project-manager.html                 project-data.json
├─ 内联 UI 和运行时依赖              ├─ schemaVersion
├─ 不加载外部脚本                    ├─ revision / updatedAt
└─ 不保存项目数据                    ├─ project
        │                            └─ tasks[]
        │
        ├─ JSON.parse → normalize → schema + graph validation
        ├─ ProjectStore（唯一真相源）
        ├─ 任务树 / Kanban / Gantt 渲染
        └─ CSV / XLSX 导出
```

浏览器只有在用户选择、拖入文件或授权后才能读写 JSON，不能静默发现同目录文件。Chromium 拖入 JSON 后可以继续写回原文件，并记住文件句柄；其他浏览器会下载新的 JSON 副本。

浏览器和 Node 校验器共用同一份源码：

```text
src/model/validate-document.ts
        ├─ 内联进 project-manager.html
        └─ 构建为 skill/mini-pm/scripts/validate-project.mjs
```

独立校验器是生成文件，不要手工修改。

## 数据模型

canonical 数据文件是 JSON：

```json
{
  "schemaVersion": "1.0.0",
  "revision": 1,
  "updatedAt": "2026-01-01T09:00:00.000Z",
  "project": {
    "id": "proj-example",
    "title": "Example Project",
    "timezone": "Asia/Shanghai"
  },
  "tasks": []
}
```

任务日期使用 `YYYY-MM-DD`，`end` 包含当天。`durationDays` 是自然日工期。里程碑要求 `start === end` 且 `durationDays: 1`。汇总任务的日期和进度由浏览器根据子任务计算。

完整字段说明见 [docs/data-model.md](./docs/data-model.md)。

## 项目结构

```text
.
├── src/                  # TypeScript 应用、共享校验、Node CLI 入口
├── skill/mini-pm/        # Agent skill 和预构建单文件 HTML
├── scripts/              # 构建、校验、parity test、smoke test、E2E
├── docs/                 # 设计说明、数据模型、导出与浏览器限制
├── examples/             # 示例项目 JSON
├── index.html            # Vite 开发入口
├── package.json
└── THIRD_PARTY_NOTICES.md
```

## 开发

```bash
npm install
npm run dev              # Vite 开发服务器
npm run build            # 类型检查 + 构建单文件 HTML + 重建校验器
npm run validator:build  # 只重新生成独立校验器
```

## 测试

```bash
npm run test:validation  # 浏览器 / CLI 校验一致性，不启动浏览器
npm run test:init        # skill 初始化只生成 HTML 和 JSON 两个文件
npm run test:server      # 服务模式发现、项目列表和保存测试
npm run test:smoke       # 对构建后的 file:// 应用做 Playwright smoke test
npm run test:save        # 保存期间切换项目 / 编辑的并发回归测试
ALLOW_REMOTE_SKILL_TEST=1 npm run skill:test  # Pi 功能 E2E + 性能报告
```

`npm run test:server`、`npm run test:smoke` 和 `npm run test:save` 需要本机 Chromium；在 macOS 上需要在 Codex 工作区沙箱外执行。

`skill:test` 需要 `pi` CLI 和模型网络访问。它会临时把 shell 工具交给远程模型，因此默认拒绝运行；只在可丢弃的环境中显式设置 `ALLOW_REMOTE_SKILL_TEST=1`。测试会从空目录开始，让 Agent 初始化工作区、创建任务树、安排依赖、修改任务和里程碑、删除分支、重排同级任务并校验结果。

最近一次性能记录见 [docs/skill-performance.md](./docs/skill-performance.md)。

## 设计约定

- HTML 运行时必须自包含：不依赖 CDN、外部字体请求、图片或脚本；品牌字体随构建内联。
- `project-data.json` 是唯一的项目数据源；`localStorage` 不能成为第二份数据。
- 所有视图都从 `ProjectStore` 渲染，组件不保存独立的任务副本。
- 保存前必须通过结构和依赖图校验。
- 浏览器和 CLI 必须共用同一份校验源码。
- 颜色统一放在 `src/theme.css`，组件只使用语义变量。

更多说明：

- [架构与数据流](./docs/architecture.md)
- [离线文件访问与保存行为](./docs/offline-save.md)
- [CSV / Excel 导出格式](./docs/export-formats.md)
- [配色系统](./docs/theme-system.md)
- [功能需求](./docs/requirements.md)

## 限制

- 浏览器不能静默发现同目录 JSON，用户必须选择文件或授权。
- Firefox 和 Safari 只支持上传 / 下载，不支持原地写回。
- 当前版本没有后端、多人同步、自动排期或关键路径引擎。
- 汇总任务的日期和进度在浏览器打开前可能不是最新值，面板加载时会重新计算。

## 贡献

欢迎提交 Issue 和 Pull Request。请保持改动聚焦，遵循 Conventional Commits，并在提交前运行相关测试。

不要提交 `dist/`、`node_modules/` 或日志文件。`skill/mini-pm/scripts/validate-project.mjs` 是有意提交的生成文件，用来保证 skill 在没有 `npm install` 时也能工作；需要更新时运行 `npm run validator:build`。

## License

MIT。详见 [LICENSE](./LICENSE)。

第三方许可证和声明见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)；构建产物会在 HTML 中内嵌完整许可证文本。

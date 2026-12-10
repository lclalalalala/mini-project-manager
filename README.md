# Mini Project Manager

一个完全离线、双击即可运行的 HTML 项目管理工具。应用是一个 HTML 文件，项目数据保存在同目录的 JSON 文件中，支持任务列表、Kanban、Gantt、里程碑、依赖关系与进度追踪。

> 当前已完成 MVP：单 HTML 应用 + 同目录 JSON，支持任务树、Kanban、DHTMLX 甘特图、依赖、自动汇总与 CSV / Excel 导出。

## 目标

- 创建与切换项目
- 任务列表、Kanban、Gantt 三种视图共享同一份数据
- 负责人、里程碑、依赖关系与完成进度
- 甘特图支持鼠标拖动任务条、拖动两端调整工期、拖动进度点更新进度
- 甘特图左侧任务行可上下拖动，调整同级任务顺序并写回 `order`
- 甘特条 hover 显示详情 tooltip 和缩放把手；拖动/缩放时显示实时日期、自然日和工作日
- 甘特时间轴高亮今日列
- 海蓝 / 森林 / 日落三套配色，均支持浅色与深色模式
- HTML 应用运行时零网络请求
- 同目录 JSON 数据文件，便于人类和 Agent 编辑
- 人类与 Agent 都可安全修改结构化数据
- Chromium 授权写回 JSON，其他浏览器下载新副本
- 导出 CSV 与 Excel `.xlsx`，其中 Excel 含彩色甘特图工作表

## 技术方向

预研结论采用方案 A，并已按实际依赖落地：

- Gantt：DHTMLX Gantt Community Edition 10.1.1（MIT）
- Kanban：SortableJS + 自定义 DOM
- 任务列表：原生 HTML table/tree
- 校验：Zod 4
- 构建：TypeScript + Vite + vite-plugin-singlefile
- 校验产物：共享校验模块 + 浏览器内联 + 独立 Node CLI
- JSON 解析：浏览器原生 `JSON.parse`
- 唯一数据源：同目录 `project-data.json`
- 导出：CSV + Excel `.xlsx`（xlsx-js-style，SheetJS CE + cell styles，Apache-2.0）

详细论证见 [研究文档](./docs/README.md)。
功能范围见 [功能需求清单](./docs/requirements.md)。

## 快速开始

直接使用构建产物：

```bash
npm install
npm run build
open dist/project-manager.html
```

双击 `dist/project-manager.html`，选择同目录的 `dist/project-data.json` 即可试用示例项目；无需安装依赖或启动服务。也可以打开 `dist/project-manager.html` 后点击“载入示例”。

开发模式：

```bash
npm run dev
```

离线 smoke test（需要本机 Chromium；macOS 上需在沙箱外执行）：

```bash
npm run test:smoke
```

校验一致性测试（不启动浏览器）：

```bash
npm run test:validation
```

Mini Project Manager Agent skill：

```bash
npm run build
npm run skill:publish   # dist/mini-pm/ + dist/mini-pm.zip
npm run skill:test      # Pi 功能 E2E + token/耗时报告
```

浏览器不会自动读取同目录文件。首次需要选择一次数据文件；之后打开 HTML 会默认尝试恢复上次的 JSON，Chromium 有权限时直接加载，否则点击一次重新授权（也可在提示中选择“每次访问都允许”）。若要求完全零点击，需要本地 helper（见 [离线保存与导出](./docs/offline-save.md)）。

## 项目结构

```text
.
├── README.md
├── docs/          # 预研、架构、数据模型、导出与 MVP 蓝图
├── src/           # TypeScript 应用、共享校验与 Node CLI 入口
├── scripts/       # 构建、校验一致性测试、smoke test
├── examples/      # 示例项目 JSON
├── dist/          # 构建产物（project-manager.html + project-data.json + licenses）
└── THIRD_PARTY_NOTICES.md
```

## 开发约定

- 源码可使用 TypeScript / Vite，但构建产物必须只有一个 HTML 应用；数据文件单独分发
- 数据只保存在同目录 JSON 中，不以 `localStorage` 作为项目数据源
- 浏览器只能通过用户选择/授权访问 JSON，不能静默发现同目录文件
- 视图由统一 `ProjectStore` 派生，组件内部状态不得写回项目数据
- 保存前必须通过结构和依赖图校验
- 浏览器与 Agent CLI 共用 `src/model/validate-document.ts`，不要复制校验规则
- 优先保证键盘操作、移动端布局和深色模式
- 颜色统一放在 `src/theme.css`；组件只使用语义变量，详见 [配色系统](./docs/theme-system.md)

## 状态

- [x] 初始化仓库
- [x] 完成完全离线 HTML + JSON 方案预研
- [x] 完成组件选型与 MVP 蓝图
- [x] 实现 HTML + JSON 应用
- [x] 实现 CSV / Excel 导出
- [x] 通过 `file://` 离线 smoke test（0 个外部网络请求）

## License

MIT. See [LICENSE](./LICENSE).

# Mini Project Manager

一个完全离线、双击即可运行的单 HTML 项目管理工具。应用与项目数据在同一个文件中，支持任务列表、Kanban、Gantt、里程碑、依赖关系与进度追踪。

> 当前处于预研完成、待实现阶段。

## 目标

- 创建与切换项目
- 任务列表、Kanban、Gantt 三种视图共享同一份数据
- 里程碑、依赖关系与完成进度
- 单 HTML 产物，运行时零网络请求
- 人类与 Agent 都可安全修改结构化数据
- Chromium 授权保存，其他浏览器下载新副本

## 技术方向

预研结论采用方案 A：

- Gantt：DHTMLX Gantt Community Edition
- Kanban：SortableJS + 自定义 DOM
- 任务列表：原生 HTML table/tree
- 校验：Zod / Zod Mini
- 构建：TypeScript + Vite + vite-plugin-singlefile
- 唯一数据源：`<script type="application/json" id="project-data">`

详细论证见 [研究文档](./docs/README.md)。

## 快速开始

应用实现后，构建出的单个 HTML 可直接双击打开，无需安装依赖或启动服务。

## 项目结构

```text
.
├── README.md
├── docs/          # 预研、架构、数据模型与 MVP 蓝图
└── .gitignore
```

## 开发约定

- 源码可使用 TypeScript / Vite，但构建产物必须只有一个 HTML
- 数据只保存在 HTML 的 canonical JSON 区块中，不以 `localStorage` 作为项目数据源
- 视图由统一 `ProjectStore` 派生，组件内部状态不得写回项目数据
- 保存前必须通过结构和依赖图校验
- 优先保证键盘操作、移动端布局和深色模式

## 状态

- [x] 初始化仓库
- [x] 完成完全离线单 HTML 方案预研
- [x] 完成组件选型与 MVP 蓝图
- [ ] 实现单文件应用

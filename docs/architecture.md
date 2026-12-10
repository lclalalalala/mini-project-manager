# 架构与选型

## 1. 目标与约束

### 1.1 产品目标

- 双击单个 HTML 文件即可运行，不需要 Server；
- 支持任务列表、Todo/Kanban、Gantt、里程碑、依赖关系和进度；
- 项目数据与应用代码在同一个文件中；
- 人类可以查看和编辑数据，Agent 可以在稳定边界内修改数据；
- 项目文件可复制、归档、版本控制和离线分发。

### 1.2 运行时约束

- 运行时不访问 CDN、字体服务、图片服务或任何外部接口；
- 不使用需要 Server 的路由、API 或数据库；
- 核心功能在 `file://` 下可用；
- 单 HTML 构建产物不产生外部 JavaScript、CSS、字体或图片文件；
- 保存能力受浏览器安全模型限制，不能假设可以静默覆盖原文件。

### 1.3 边界说明

“完全离线”指**运行时完全离线**。开发阶段仍允许使用 npm、TypeScript、Vite 和测试工具；这些依赖必须在构建时被内联或消除。

## 2. 推荐技术组合

| 层 | 选型 | 作用 |
| --- | --- | --- |
| Gantt | DHTMLX Gantt Community Edition | 时间轴、层级任务、里程碑、四类依赖、进度、拖拽与内联编辑 |
| Kanban | SortableJS + 自定义 DOM | 同列排序、跨列移动，事件回写 `status` 与 `order` |
| 任务列表 | 原生 HTML table/tree | MVP 的增删改、层级展开与折叠 |
| 校验 | Zod / Zod Mini | JSON 结构校验与清晰的错误信息 |
| 构建 | TypeScript + Vite + vite-plugin-singlefile | 类型约束、开发体验、单 HTML 输出 |
| 数据 | 单个 `application/json` script 块 | 唯一 canonical 项目数据 |

### 2.1 需求判定

| 需求 | 预研判断 | 说明 |
| --- | --- | --- |
| 完全离线、无 CDN | 可满足 | 构建阶段内联 |
| 双击 HTML、无需 Server | 可满足 | 必须做 `file://` smoke test |
| 软件和数据同一 HTML | 可满足 | 唯一 JSON 数据块 |
| Gantt、依赖、里程碑、层级、进度 | 可满足 | 依赖 DHTMLX CE |
| Kanban/Todo 拖拽 | 可满足 | SortableJS |
| Agent 稳定修改 | 可满足 | marker + JSON + `schemaVersion` |
| 静默覆盖原文件 | 不可满足 | 浏览器安全模型不允许 |
| 用户授权后覆盖 | Chromium 可满足 | File System Access API |
| Firefox/Safari 保存 | 需要改造 | 下载新 HTML 副本 |
| 自动排期、关键路径、资源负载 | 需要改造或商业版 | 不进入 MVP |

## 3. 五套候选组合

| 方案 | 组件组合 | 覆盖 | 单文件成本 | 结论 |
| --- | --- | --- | --- | --- |
| A 平衡型 | DHTMLX CE + SortableJS + 原生树 + Zod + Vite singlefile | 完全满足 | 低—中 | 最推荐 |
| B UI 优先 | SVAR Svelte Gantt OSS + SortableJS + Svelte + Zod | 核心满足 | 中 | 适合统一 Svelte 技术栈 |
| C Grid 优先 | DHTMLX CE + SortableJS + Tabulator + Zod | 完全满足 | 中—高 | 确认需要高级 Grid 时使用 |
| D 最轻量 | Frappe Gantt + SortableJS + 原生表格 + Zod Mini | 需要改造 | 低 | 层级、里程碑需自建 |
| E 传统 JS | jsGantt Improved + SortableJS + 原生表格 + Zod | 需要改造 | 低 | 备选 |

### 3.1 为什么不直接上完整 Kanban 套件

Kanban 的核心逻辑很小：

```text
按 status 分组 → 渲染任务卡 → 跨列拖动 → 更新 task.status / order
```

SortableJS 已经覆盖同列排序、跨列移动和事件输出。完整 Kanban 套件通常还会引入自己的 board/card/store 模型，增加 canonical JSON 与组件内部状态不一致的风险。

### 3.2 为什么 MVP 不引入 Tabulator

Tabulator 能提供嵌套数据树、展开收起、筛选排序和行内编辑，但会带来 bundle、适配和样式成本。MVP 先用原生 table/tree 验证核心模型；只有确认需要冻结列、复杂筛选和批量编辑后，再评估引入。

## 4. 组件判断

### 4.1 DHTMLX Gantt Community Edition

适合作为首选 Gantt：

- 覆盖 hierarchical tasks、milestone、FS/SS/FF/SF 四类依赖；
- 支持 inline editing、filter、drag-and-drop、project summary、zoom 和自定义时间尺度；
- 可用于 plain JavaScript，并带 TypeScript 类型定义；
- 自动排期、关键路径和资源管理不属于 MVP。

必须注意：

- 不要把 DHTMLX 的 `data[]` / `links[]` 当作项目的长期存储格式；
- 使用 `DhtmlxAdapter` 在 canonical task 与组件数据之间转换；
- 组件事件必须转换为 `ProjectStore` 命令，而不是直接改组件内部对象；
- **许可证与分发义务必须在落地前核验**，尤其是对外分发单 HTML 的场景。

### 4.2 SVAR

SVAR OSS core 可覆盖 summary task、milestone、四类依赖、层级、拖拽、resize、进度编辑、inline editor 和筛选排序。但会更深地绑定 Svelte 5 或 React 生态，更适合作为方案 B。

### 4.3 Frappe Gantt

适合做轻量时间条视图。依赖、日期和进度拖动容易实现，但层级 task tree、里程碑类型和复杂项目结构需要额外建模。

### 4.4 任务树

MVP 使用原生 table、缩进、展开按钮和受控编辑即可。树形交互需要额外关注键盘操作与 `aria-expanded`，不要只实现鼠标点击。

## 5. 单 HTML 运行架构

```text
project.html
├─ <style>                         内联样式
├─ <script id="project-data"
│          type="application/json"> canonical 项目数据
└─ <script type="module">          内联应用代码
        │
        ▼
  JSON.parse
        ▼
  schemaVersion 检查 → migration → Zod 校验 → 图校验
        ▼
  ProjectStore（唯一真相源）
        ├─ TaskTreeView
        ├─ KanbanView
        └─ GanttView
```

### 5.1 数据区

```html
<!-- PROJECT_DATA_BEGIN -->
<script type="application/json" id="project-data">
{
  "schemaVersion": "1.0.0",
  "project": {
    "id": "proj-demo",
    "title": "示例项目",
    "timezone": "Asia/Shanghai"
  },
  "tasks": []
}
</script>
<!-- PROJECT_DATA_END -->
```

marker 是 Agent 的编辑边界。Agent 只应修改两个 marker 之间的内容，不触碰 UI 代码、样式和事件绑定。

### 5.2 启动流程

1. 读取 `#project-data` 的文本；
2. `JSON.parse`；
3. 检查 `schemaVersion`，必要时执行 migration；
4. 使用 Zod 校验结构；
5. 校验 parent 关系与 dependency 图；
6. 构造 `ProjectStore`；
7. 三个视图订阅 Store 并渲染。

任何一步失败都应显示可读错误，并阻止保存，避免把损坏数据覆盖回文件。

## 6. ProjectStore 与 adapter

### 6.1 唯一真相源

```text
UI event → ProjectStore command → validate → emit → 三个视图重绘
```

禁止以下结构：

- Gantt 自己保存一份 tasks；
- Kanban 自己保存一份 cards；
- 任务列表自己维护一份 rows；
- 用 `localStorage` 再保存一份 canonical 项目数据，形成双真相源。

`localStorage` 只能用于临时草稿、恢复提示或 UI 偏好，不能替代 HTML 中的数据块。

### 6.2 Store 职责

- 持有 canonical `ProjectDocument`；
- 对外提供只读 snapshot；
- 通过命令修改任务、依赖、顺序和项目元数据；
- 每次修改后执行结构校验和图校验；
- 校验通过后通知订阅者；
- 为后续 undo/redo 保留命令记录能力。

### 6.3 Adapter 职责

| Adapter | 方向 | 约束 |
| --- | --- | --- |
| DhtmlxAdapter | canonical ↔ DHTMLX 数据 | 不持久化 DHTMLX 结构 |
| KanbanAdapter | canonical ↔ 分组/卡片 | 只映射 status 与 order |
| TaskTreeAdapter | canonical ↔ 树行 | 不引入 Tabulator `_children` |

### 6.4 建议源码结构

```text
src/
  main.ts
  model/
    types.ts
    schema.ts
    migrate.ts
    graph-validation.ts
  store/
    project-store.ts
    commands.ts
  adapters/
    dhtmlx-adapter.ts
    kanban-adapter.ts
    task-tree-adapter.ts
  views/
    task-list.ts
    kanban.ts
    gantt.ts
  persistence/
    project-data-block.ts
    html-serializer.ts
    file-system-save.ts
    download-fallback.ts
  styles/app.css
index.html
vite.config.ts
tests/
  schema.test.ts
  dependency-cycle.test.ts
  export-reload.test.ts
  offline-smoke.spec.ts
```

## 7. 单文件构建

### 7.1 示意配置

```ts
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig({
  base: "./",
  plugins: [viteSingleFile({ removeViteModuleLoader: true })],
  build: {
    target: "es2020",
    sourcemap: false
  }
});
```

输出文件名和插件选项以当前版本官方文档为准。关键验收点不是配置长什么样，而是 `dist/` 最终只有一个可双击运行的 HTML。

### 7.2 容易破坏单文件目标的技术点

| 技术点 | 风险 | MVP 策略 |
| --- | --- | --- |
| 动态 import / lazy route | 产生外部 chunk | 避免 |
| `public/` 资产 | 构建后仍是外部文件 | 改为源码 import 或内嵌 |
| SVG | 外部文件或 CSS 引用 | inline SVG、字符串或 data URI |
| Web Worker | 独立脚本或 Blob 加载 | MVP 避免；必要时 Blob worker |
| WASM | 独立 binary 和异步加载 | MVP 不引入 |
| 自定义字体 | 外部字体文件 | 优先系统字体；必须内嵌时 base64 |
| 大图片/附件 | HTML 体积失控 | 只存文本备注或外部路径 |
| 多页面/History Router | 依赖 Server 或额外 HTML | 单页面 tab/hash |
| 严格 CSP | 阻断 inline JS/CSS | 单独评估；必要时 hash |

### 7.3 构建后检查

- `dist/` 只有目标 HTML；
- 没有运行时外部 `src` / `href` / `fetch` 网络请求；
- 断网后用 `file://` 打开；
- 能新增任务、切换 Kanban、拖动、校验、导出并重新打开；
- 浏览器控制台无报错。

## 8. 非功能基线

### 8.1 可访问性

- 所有表单控件有可见 label；
- 键盘可以到达并操作主要功能；
- 不能只提供拖拽排序，需提供移动/改状态的替代操作；
- 焦点可见，对话框使用原生 `<dialog>` 或等价焦点管理；
- 尊重 `prefers-reduced-motion`；
- Gantt 组件的可访问性需要单独实测，不能假定组件自动达标。

### 8.2 性能

- 每次 Store 变更都全量重绘三个视图可能在任务量大时变慢；
- MVP 先测量真实任务数量下的表现，再决定是否做增量更新或虚拟化；
- Gantt 渲染和大列表 DOM 数量应纳入 PoC 体积/性能预算。

### 8.3 安全

- 序列化 JSON 时将 `<` 转义为 `\u003c`，避免文本中的 `</script>` 提前结束数据块；
- 不把用户输入直接拼进 HTML；
- 不引入运行时外部脚本；
- 对导入 JSON 和 Agent 修改执行同一套校验。

### 8.4 兼容性

| 浏览器 | 目标 |
| --- | --- |
| Chromium | 主目标；支持 File System Access API 保存 |
| Firefox | 核心功能可用；保存走下载副本 |
| Safari | 核心功能可用；保存走下载副本 |

所有浏览器都必须通过 `file://` 加载 smoke test。

## 9. 结论

方案 A 能把开发资源集中在统一任务模型、跨视图同步、数据校验、保存和 Agent 编辑边界上。只有确认任务表需要 Excel 级高级筛选、冻结列和批量编辑后，才引入 Tabulator；只有确认自动排期、关键路径或资源管理是刚需后，才评估商业 Gantt 能力。


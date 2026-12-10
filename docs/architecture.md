# 架构与选型

## 1. 目标与约束

### 1.1 产品目标

- 双击单个 HTML 文件即可运行，不需要 Server；
- 支持任务列表、Todo/Kanban、Gantt、里程碑、依赖关系和进度；
- 应用是单个 HTML 文件，项目数据是同目录的 `project-data.json`；
- 人类可以查看和编辑数据，Agent 可以在稳定边界内修改数据；
- 支持 CSV / Excel 导出；
- 项目文件可复制、归档、版本控制和离线分发。

### 1.2 运行时约束

- 运行时不访问 CDN、字体服务、图片服务或任何外部接口；
- 不使用需要 Server 的路由、API 或数据库；
- 核心功能在 `file://` 下可用；
- HTML 应用不产生外部 JavaScript、CSS、字体或图片文件；
- JSON 数据文件必须与 HTML 一起分发，但由用户显式选择后才能读取或写回；
- 保存能力受浏览器安全模型限制，不能假设可以静默发现同目录文件。

### 1.3 边界说明

“完全离线”指**运行时完全离线**。开发阶段仍允许使用 npm、TypeScript、Vite 和测试工具；这些依赖必须在构建时被内联或消除。

应用不再采用“应用 + 数据同一个文件”，而是“一个 HTML 应用 + 一个同目录 JSON 数据文件”。浏览器不能通过相对路径自动读取同目录文件：在 Chromium 中，`fetch('./project-data.json')` 在 `file://` 下会被拦截；必须通过文件选择器或 File System Access API 获得用户授权。

## 2. 推荐技术组合

| 层 | 选型 | 作用 |
| --- | --- | --- |
| Gantt | DHTMLX Gantt Community Edition 10.1.1（MIT） | 时间轴、层级任务、里程碑、四类依赖、进度、拖动缩放、tooltip 与同级行排序 |
| Kanban | SortableJS + 自定义 DOM | 同列排序、跨列移动，事件回写 `status` 与 `order` |
| 任务列表 | 原生 HTML table/tree | MVP 的增删改、层级展开与折叠 |
| 校验 | Zod / Zod Mini | JSON 解析后的对象结构校验与清晰的错误信息 |
| 构建 | TypeScript + Vite + vite-plugin-singlefile | 类型约束、开发体验、单 HTML 应用输出 |
| 数据 | 同目录 `project-data.json` | 唯一 canonical 项目数据 |
| 导出 | 原生 CSV + xlsx-js-style 1.2.0（Apache-2.0） | CSV / Excel 快照导出；Excel 含彩色甘特图 |

### 2.1 需求判定

| 需求 | 预研判断 | 说明 |
| --- | --- | --- |
| 完全离线、无 CDN | 可满足 | 构建阶段内联 |
| 双击 HTML、无需 Server | 可满足 | 必须做 `file://` smoke test |
| HTML 应用 + 同目录 JSON | 可满足（需用户选择） | 不能自动发现同目录文件 |
| Gantt、依赖、里程碑、层级、进度 | 可满足 | 依赖 DHTMLX CE |
| Kanban/Todo 拖拽 | 可满足 | SortableJS |
| Agent 稳定修改 | 可满足 | JSON + revision + `schemaVersion` |
| 静默覆盖原文件 | 不可满足 | 浏览器安全模型不允许 |
| 用户授权后覆盖 | Chromium 可满足 | File System Access API |
| Firefox/Safari 保存 | 需要改造 | 下载新 JSON 副本 |
| 自动排期、关键路径、资源负载 | 需要改造或商业版 | 不进入 MVP |
| CSV / Excel 导出 | 可满足 | 用户主动导出，不是 canonical |

### 2.2 为什么选择 JSON sidecar

| 原因 | 说明 |
| --- | --- |
| 不能安全改自身 HTML | 浏览器不允许页面静默重写自己的源文件；授权写回 HTML 也会带来序列化与运行时 DOM 污染 |
| JSON 更适合 AI/脚本 | 严格语法、原生 `JSON.parse`、`jq`/Schema/Zod 工具链成熟 |
| 数据与代码解耦 | HTML 只负责应用逻辑，JSON 只负责项目数据，升级应用时不必重写数据 |
| 保存边界更清晰 | 用户选择 JSON 后，应用只写数据文件，不碰自身代码 |
| 导出扩展方便 | JSON 可稳定派生 CSV / Excel，而不影响 canonical |

代价是分发从“一个文件”变成“HTML + JSON 两个文件”，并且每次新会话通常需要重新连接数据文件。

如果“自动发现同目录文件 + 静默读写”是硬需求，纯浏览器方案不成立；需要把 HTML 放进本地 Go helper/桌面壳中，由本地进程持有文件权限。该模式下 JSON 仍是首选。

如果接受“每次访问单独授权”，Chromium 纯浏览器可以复用 IndexedDB 中的文件 handle，只弹一次权限提示而不重新选文件；仍需用户手势，不是零点击。

## 3. 五套候选组合

| 方案 | 组件组合 | 覆盖 | 成本 | 结论 |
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
- 支持 inline editing、filter、drag-and-drop、同级行排序、project summary、zoom 和自定义时间尺度；
- 可用于 plain JavaScript，并带 TypeScript 类型定义；
- 自动排期、关键路径和资源管理不属于 MVP。

必须注意：

- 不要把 DHTMLX 的 `data[]` / `links[]` 当作项目的长期存储格式；
- 使用 `DhtmlxAdapter` 在 canonical task 与组件数据之间转换；
- 组件事件必须转换为 `ProjectStore` 命令，而不是直接改组件内部对象；
- **许可证已核验**：DHTMLX Gantt 10.x Community Edition 使用 MIT 许可证；构建产物附带 `THIRD_PARTY_NOTICES.md` 与 `licenses/` 目录。
- CE 不包含 timeline markers；今天通过 `timeline_cell_class` 与 `scale_cell_class` 给日期列和表头添加高亮类，不绘制竖线。

### 4.2 SVAR

SVAR OSS core 可覆盖 summary task、milestone、四类依赖、层级、拖拽、resize、进度编辑、inline editor 和筛选排序。但会更深地绑定 Svelte 5 或 React 生态，更适合作为方案 B。

### 4.3 Frappe Gantt

适合做轻量时间条视图。依赖、日期和进度拖动容易实现，但层级 task tree、里程碑类型和复杂项目结构需要额外建模。

### 4.4 任务树

MVP 使用原生 table、缩进、展开按钮和受控编辑即可。树形交互需要额外关注键盘操作与 `aria-expanded`，不要只实现鼠标点击。

## 5. HTML + JSON 运行架构

```text
project-manager.html                  project-data.json
├─ <style> 内联样式                    ├─ schemaVersion
├─ <script type="module"> 内联应用      ├─ revision / updatedAt
└─ 无项目数据                           ├─ project
        │                               └─ tasks[]
        │
        │ 用户选择 JSON 文件 / 重新授权 handle
        ▼
  File.text() → JSON.parse
        ▼
  schemaVersion 检查 → migration → Zod 校验 → 图校验
        ▼
  ProjectStore（唯一真相源）
        ├─ TaskTreeView
        ├─ KanbanView
        └─ GanttView
        │
        ├─ CSV / Excel 导出（只读快照）
        ▼
  用户授权后写回 JSON / 下载新 JSON
```

### 5.1 数据文件

```json
{
  "schemaVersion": "1.0.0",
  "revision": 1,
  "updatedAt": "2026-12-10T09:30:00+08:00",
  "project": {
    "id": "proj-demo",
    "title": "示例项目",
    "timezone": "Asia/Shanghai"
  },
  "tasks": []
}
```

Agent 直接编辑 JSON 文件，不触碰 HTML 应用代码、样式和事件绑定。HTML 不再承载项目数据，也不需要在保存时重写自身。

### 5.2 启动流程

1. 页面加载，默认尝试从 IndexedDB 恢复上一次打开的 JSON；
2. 有权限时直接读取；无权限时显示“授权访问”或“重新选择文件”，由用户手势触发；
3. 通过 `File.text()` 读取文本；
4. 使用原生 `JSON.parse` 转换为普通 JavaScript 对象；
5. 检查 `schemaVersion`，必要时执行 migration；
6. 使用 Zod 校验结构；
7. 校验 parent 关系与 dependency 图；
8. 构造 `ProjectStore`；
9. 三个视图订阅 Store 并渲染。

任何一步失败都应显示可读错误，并阻止保存，避免把损坏数据覆盖回文件。

### 5.3 校验源码与构建产物

浏览器和 Agent CLI 使用同一份校验源码，避免两套规则漂移：

```text
src/model/validate-document.ts        ← 唯一校验源码
        │
        ├─ Vite 构建 → 内联进 project-manager.html
        └─ scripts/build-validator.mjs
                → skill/mini-pm/scripts/validate-project.mjs
```

- `validate-document.ts` 负责 Zod 结构校验、normalize、依赖图校验和 warning。
- 浏览器通过 `parseProject()` / `prepareDocument()` 调用它，失败时抛出 `ProjectValidationError`。
- Node CLI 通过 `src/cli/validate-project.ts` 调用它，输出 `OK`、`WARN`、`ERROR` 和退出码。
- `skill/mini-pm/scripts/validate-project.mjs` 是生成文件，不手工修改。
- `npm run test:validation` 用同一组 fixture 比对共享模块与生成 CLI 的 `ok`、错误码、错误消息、警告码和退出码。

这样既能保持 HTML 完全自包含，又能让 Agent 不启动浏览器直接运行 `node validate-project.mjs project-data.json`。

## 6. ProjectStore 与 adapter

### 6.1 唯一真相源

```text
UI event → ProjectStore command → validate → emit → 三个视图重绘
```

禁止以下结构：

- Gantt 自己保存一份 tasks；
- Kanban 自己保存一份 cards；
- 任务列表自己维护一份 rows；
- 用 `localStorage` 或 IndexedDB 再保存一份 canonical 项目数据，形成双真相源。

`localStorage` 只能用于临时草稿、恢复提示或 UI 偏好；IndexedDB 可以保存文件 handle，但不能保存一份独立项目数据来替代 JSON。

### 6.2 Store 职责

- 持有 canonical `ProjectDocument`；
- 对外提供只读 snapshot；
- 通过命令修改任务、依赖、顺序和项目元数据；
- 每次修改后执行结构校验和图校验；
- 校验通过后通知订阅者；
- 为后续 undo/redo 保留命令记录能力；
- 为 CSV / Excel 导出提供只读快照。

### 6.3 Adapter 职责

| Adapter | 方向 | 约束 |
| --- | --- | --- |
| DhtmlxAdapter | canonical ↔ DHTMLX 数据 | 不持久化 DHTMLX 结构 |
| KanbanAdapter | canonical ↔ 分组/卡片 | 只映射 status 与 order |
| TaskTreeAdapter | canonical ↔ 树行 | 不引入 Tabulator `_children` |
| CsvExportAdapter | canonical → CSV 行 | 只读、可丢失扩展字段 |
| XlsxExportAdapter | canonical → 工作簿 | 只读、不写公式/宏 |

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
    csv-export-adapter.ts
    xlsx-export-adapter.ts
  views/
    task-list.ts
    kanban.ts
    gantt.ts
  persistence/
    json-io.ts
    json-serializer.ts
    file-handle-store.ts
    file-system-save.ts
    download-fallback.ts
  styles/app.css
index.html
vite.config.ts
tests/
  schema.test.ts
  dependency-cycle.test.ts
  export-reload.test.ts
  export-csv.test.ts
  export-xlsx.test.ts
  offline-smoke.spec.ts
```

## 7. HTML 应用构建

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

输出文件名和插件选项以当前版本官方文档为准。关键验收点不是配置长什么样，而是 `dist/` 中只有一个可双击运行的 HTML 应用，JSON 数据由用户选择的同目录文件提供；如果引入 `.xlsx` 导出库，也必须被内联并计入体积预算。

### 7.2 容易破坏单 HTML 应用目标的技术点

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
| XLSX 库 | 打包体积明显增加 | 采用 xlsx-js-style（SheetJS CE + styles）；比 ExcelJS 轻，且能写入填充色 |

### 7.3 构建后检查

- `dist/` 中的 HTML 应用没有外部 JavaScript/CSS/字体；
- 没有运行时外部 `src` / `href` / `fetch` 网络请求；
- 断网后用 `file://` 打开，选择同目录 JSON；
- 能新增任务、切换 Kanban、拖动、校验、保存并重新打开；
- 能导出 CSV / Excel；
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
- Gantt 渲染、XLSX 导出和大列表 DOM 数量应纳入 PoC 体积/性能预算。

### 8.3 安全

- JSON 解析后立即转换为普通对象并执行 Zod 校验；
- 渲染 `title`、`notes` 等字段时转义 HTML，不直接拼入 `innerHTML`；
- 不引入运行时外部脚本；
- 对导入 JSON 和 Agent 修改执行同一套校验；
- CSV 导出时转义以 `= + - @` 开头的单元格，避免 Excel 公式注入；
- XLSX 导出只写字符串/数字，不写公式、宏或外部链接。

### 8.4 兼容性

| 浏览器 | 目标 |
| --- | --- |
| Chromium | 主目标；支持 File System Access API 保存 |
| Firefox | 核心功能可用；保存走下载副本 |
| Safari | 核心功能可用；保存走下载副本 |

所有浏览器都必须通过 `file://` 加载 smoke test。

预研实测（Chromium headless，macOS）：`file://` 是 secure context，`showOpenFilePicker`、`showSaveFilePicker`、`showDirectoryPicker` 均存在；`fetch('./project-data.json')` 和 XHR 读取同目录文件失败；`<input type="file">` 读取和 IndexedDB 可用。原生文件选择器的实际交互仍需人工验收。

## 9. 结论

方案 A 能把开发资源集中在统一任务模型、跨视图同步、JSON 读写、数据校验、导出和 Agent 编辑边界上。只有确认任务表需要 Excel 级高级筛选、冻结列和批量编辑后，才引入 Tabulator；只有确认自动排期、关键路径或资源管理是刚需后，才评估商业 Gantt 能力。

JSON 是 canonical；YAML 仅作为可选导入/导出；CSV / Excel 是只读导出视图。详细导出方案见 [CSV / Excel 导出方案](./export-formats.md)。


# Mini Project Manager 研究文档

> 状态：MVP 已实现。数据 canonical 为同目录 JSON；Gantt 复用 DHTMLX Gantt Community Edition 10.1.1（MIT），导出使用 xlsx-js-style（Apache-2.0）。

## 研究问题

如何做出一个**完全离线、双击即可运行**的 HTML 项目管理工具，同时满足：

- 任务列表、Todo/Kanban、Gantt、里程碑、依赖关系和进度状态；
- 应用是一个 HTML 文件，项目数据保存在同目录的 JSON 文件中；
- 人类可以直接编辑，Agent 可以安全地修改结构化数据；
- 不依赖 CDN、Server、安装包或运行时网络请求。

## 核心结论

推荐采用**方案 A：平衡型组合**。

| 能力 | 选型 |
| --- | --- |
| Gantt、层级、里程碑、依赖 | DHTMLX Gantt Community Edition 10.1.1（MIT） |
| Kanban 拖拽 | SortableJS + 自定义列与卡片 DOM |
| 任务列表 | MVP 使用原生 HTML table/tree |
| 数据校验 | Zod 或 Zod Mini |
| 开发与构建 | TypeScript + Vite + vite-plugin-singlefile |
| 唯一持久化数据 | 同目录 `project-data.json` |
| JSON 解析 | 浏览器原生 `JSON.parse` |
| 导出 | CSV + Excel `.xlsx`（xlsx-js-style，Apache-2.0；含彩色 Gantt sheet） |

推荐理由：

- 最复杂的排期可视化交给成熟 Gantt 组件；
- Kanban 只引入拖拽能力，视觉与数据绑定保持可控；
- 任务树先用原生实现，避免过早引入第二个大型 Grid；
- 三个视图共享同一个 `ProjectStore`，不各自维护任务副本；
- canonical JSON 与视图 adapter 分离，便于人类和 Agent 修改；
- HTML 不再修改自身，降低保存风险。

## 三条必须提前接受的边界

1. **HTML 应用与 JSON 数据是两个文件。** 源码仍可使用 TypeScript、Vite 和 npm 依赖；构建产物是一个 HTML 应用，数据是同目录的 `project-data.json`。
2. **浏览器不会自动获得同目录文件权限。** Chromium 中需要用户选择一次 JSON 文件或文件夹，之后才能读取和写回；新会话通常需要重新连接/授权。Firefox/Safari 用文件输入读取、下载新 JSON 保存。
3. **组件状态不是项目数据。** DHTMLX 的 `data`/`links`、Kanban 的卡片状态、任务表格的行数据都只能是 adapter 格式，不能写回 canonical JSON。

> 方案调整原因：浏览器不能安全地静默重写自身 HTML；同目录 JSON 可以承载人类/Agent 编辑，也避免应用修改自身代码。代价是“单文件分发”变成“HTML + JSON 两个文件”。

如果需要**自动发现同目录文件并静默读写**，纯浏览器方案不成立；应改为本地辅助进程（推荐 Go + 内嵌 HTML），见 [离线保存与导出 §16](./offline-save.md#16-若静默读写是硬需求本地辅助进程)。

如果接受**每次访问单独授权**，Chromium 纯浏览器可以做到“首次选择一次，后续只点击授权、不重新选文件”，见 [离线保存与导出 §4.3](./offline-save.md#43-每次访问只授权不重新选文件)。这仍不是零点击，也不适用于 Firefox/Safari 的写回。

应用启动时会默认尝试恢复上一次打开的 JSON：handle 仍有效且有权限时直接加载；否则显示一次授权或重新选择入口。

## 文档索引

| 文档 | 内容 |
| --- | --- |
| [功能需求清单](./requirements.md) | P0/P1/P2 功能范围、验收点、暂不纳入项与待确认问题 |
| [架构与选型](./architecture.md) | 目标、需求判定、五套组合、HTML + JSON 运行架构、ProjectStore、构建约束 |
| [数据模型与校验](./data-model.md) | canonical JSON、TypeScript 接口、图校验、加载顺序、Agent 编辑协议 |
| [离线保存与导出](./offline-save.md) | 同目录权限、File System Access API、JSON 读写、下载回退、冲突检测 |
| [CSV / Excel 导出](./export-formats.md) | CSV 列定义、XLSX 工作簿、公式注入、验收清单 |
| [配色系统](./theme-system.md) | 三套配色、语义 token、类型/状态分工、新增方案步骤 |
| [MVP 蓝图](./mvp-plan.md) | 第一阶段范围、第二阶段范围、非目标、实施顺序、验收标准、风险 |
| [Skill E2E 与性能](./skill-performance.md) | mini-pm 的 Agent 功能测试、token/耗时记录与热点分析 |
| [参考资料](./references.md) | 预研涉及的官方文档与核验提醒 |

## 已落地范围

1. `dist/project-manager.html` 单文件应用与同目录 `project-data.json`；
2. 文件选择器、IndexedDB handle 记忆、按会话重新授权；
3. 任务树、Kanban、DHTMLX 甘特图共享同一个 `ProjectStore`；
4. 依赖 FS/SS/FF/SF、自然日/工作日 lag、级联删除和 summary 自动汇总；
5. Chromium 写回同一 JSON，revision 冲突阻止覆盖；
6. CSV 和 `.xlsx` 导出；
7. `file://` 离线 smoke test，运行时 0 个外部网络请求。


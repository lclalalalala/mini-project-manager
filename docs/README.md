# Mini Project Manager 研究文档

> 状态：预研完成，应用本体尚未实现。

## 研究问题

如何做出一个**完全离线、双击即可运行**的单 HTML 项目管理工具，同时满足：

- 任务列表、Todo/Kanban、Gantt、里程碑、依赖关系和进度状态；
- 应用与项目数据在同一个 HTML 文件中；
- 人类可以直接编辑，Agent 可以安全地修改结构化数据；
- 不依赖 CDN、Server、安装包或运行时网络请求。

## 核心结论

推荐采用**方案 A：平衡型组合**。

| 能力 | 选型 |
| --- | --- |
| Gantt、层级、里程碑、依赖 | DHTMLX Gantt Community Edition |
| Kanban 拖拽 | SortableJS + 自定义列与卡片 DOM |
| 任务列表 | MVP 使用原生 HTML table/tree |
| 数据校验 | Zod 或 Zod Mini |
| 开发与构建 | TypeScript + Vite + vite-plugin-singlefile |
| 唯一持久化数据 | `<script type="application/json" id="project-data">` |

推荐理由：

- 最复杂的排期可视化交给成熟 Gantt 组件；
- Kanban 只引入拖拽能力，视觉与数据绑定保持可控；
- 任务树先用原生实现，避免过早引入第二个大型 Grid；
- 三个视图共享同一个 `ProjectStore`，不各自维护任务副本；
- canonical JSON 与视图 adapter 分离，便于人类和 Agent 修改。

## 三条必须提前接受的边界

1. **单 HTML 是构建产物。** 源码仍可使用 TypeScript、Vite 和 npm 依赖，但构建后必须只剩一个 HTML，运行时无外部资源。
2. **浏览器不能静默覆盖双击打开的 HTML。** Chromium 需要通过 File System Access API 获得用户授权；Firefox/Safari 只能下载新副本，由用户手工替换。
3. **组件状态不是项目数据。** DHTMLX 的 `data`/`links`、Kanban 的卡片状态、任务表格的行数据都只能是 adapter 格式，不能写回 canonical JSON。

## 文档索引

| 文档 | 内容 |
| --- | --- |
| [架构与选型](./architecture.md) | 目标、需求判定、五套组合、单 HTML 运行架构、ProjectStore、构建约束 |
| [数据模型与校验](./data-model.md) | canonical JSON、TypeScript 接口、图校验、加载顺序、Agent 编辑协议 |
| [离线保存与导出](./offline-save.md) | 保存能力边界、File System Access API、下载回退、序列化、离线验收 |
| [MVP 蓝图](./mvp-plan.md) | 第一阶段范围、第二阶段范围、非目标、实施顺序、验收标准、风险 |
| [参考资料](./references.md) | 预研涉及的官方文档与核验提醒 |

## 下一阶段

先做一个纵向 PoC，而不是直接铺开三个视图：

1. 单 HTML 中放入 `project-data` 和 3 个示例任务；
2. 完成解析、schema 校验和依赖图校验；
3. 用同一个 Store 渲染任务列表与 Kanban；
4. 接入 Gantt，确认里程碑与依赖能正确显示；
5. 在断网状态下用 `file://` 打开，完成新增、拖动、导出和重新打开验证。


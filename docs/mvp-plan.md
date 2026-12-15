# 实施蓝图

## 1. 第一阶段目标

做出一个可双击运行的 HTML 应用，配套同目录 JSON 数据文件，完成：

- 通过文件选择器/文件输入读取 `project-data.json`；
- 打开 HTML 时默认尝试恢复上一次打开的 JSON；
- 任务列表的新增、编辑、删除、层级展开与折叠；
- 删除父任务时级联删除后代并清理依赖；
- Kanban 的 `todo / doing / blocked / done` 跨列移动；
- Gantt 的任务条、进度、里程碑和依赖；
- canonical JSON 的解析、结构校验、图校验和迁移；
- summary 日期与进度自动汇总；
- `end` 包含当天，自然日工期 + 工作日展示；
- Chromium 授权写回同一个 JSON、Firefox/Safari 下载副本；
- 导出 CSV 和 Excel `.xlsx`；
- 断网 `file://` 环境下的完整 smoke test。

## 2. 第一阶段：必须完成

### 2.1 数据层

- [ ] `project-data.json` 示例与加载入口；
- [ ] 原生 `JSON.parse`、普通对象转换与序列化；
- [ ] `schemaVersion`、migration 框架；
- [ ] Zod schema；
- [ ] parent cycle、dependency cycle、missing ID、日期范围校验；
- [ ] `end` 包含当天，`durationDays` 自然日换算；
- [ ] 删除父任务级联删除后代并清理依赖；
- [ ] 同一对任务允许多种依赖类型，拒绝相同 `taskId + type` 重复；
- [ ] `lagDays` 支持 `calendar` / `working`，默认 `calendar`；
- [ ] summary 日期/进度自动汇总；
- [ ] revision 与外部修改冲突检测；
- [ ] 加载失败时阻止保存并显示可读错误。

### 2.2 视图层

- [ ] 任务列表：新增、编辑、删除、层级展开/折叠；
- [ ] 任务详情显示自然日/工作日工期；
- [ ] Kanban：按 status 分组、卡片渲染、跨列拖动、同列排序；
- [ ] Gantt：任务条、进度、里程碑、dependency；
- [ ] summary 条显示汇总范围和进度；
- [ ] 搜索与基础筛选（状态/优先级/类型/标签/逾期）；
- [ ] 三个视图都由同一个 `ProjectStore` 派生；
- [ ] 视图操作统一走 Store 命令，不直接改组件内部数据。

### 2.3 持久化

- [ ] Chromium：文件选择器读取 JSON，File System Access API 写回；
- [ ] IndexedDB 保存文件 handle，支持重新连接/授权；
- [ ] 打开 HTML 时自动尝试恢复上次 JSON；
- [ ] Firefox/Safari：文件输入读取，下载新 JSON 副本；
- [ ] 导出前校验，导出后可重新打开；
- [ ] 保存失败不丢失当前内存状态。

### 2.4 导出

- [ ] CSV 导出：扁平任务表、依赖编码、UTF-8 BOM、公式注入转义；
- [ ] Excel 导出：`.xlsx` 工作簿，至少包含 `Project`、`Tasks`、`Dependencies`；
- [ ] 导出使用只读快照，不修改 canonical JSON；
- [ ] 导出文件带 `revision` / `updatedAt`；
- [ ] Chromium 使用保存选择器，其他浏览器下载。

### 2.5 离线验收

- [ ] HTML 应用无外部 JavaScript/CSS/字体依赖；
- [ ] 同目录 JSON 可被找到并由用户选择；
- [ ] 无运行时外部请求；
- [ ] 断网 + `file://` 可选择 JSON、新增、拖动、校验、保存、导出；
- [ ] 浏览器控制台无未处理错误。

## 3. 第二阶段

- 依赖编辑器和拖线确认；
- undo / redo command stack；
- 高级筛选、搜索历史、JSON/YAML import/export；
- YAML 注释保留（Document API，可选）；
- 外部文件变化轮询/手动重载；
- Agent 修改 diff preview；
- 更完整的键盘操作与可访问性；
- 大任务量下的增量渲染或虚拟化；
- Excel 导出样式、字段说明 sheet 和列宽优化。

## 4. 暂不纳入

- resource leveling；
- critical path；
- auto-scheduling；
- 二进制附件；
- 多人实时协作；
- 自动发现同目录文件、零点击加载/保存（纯浏览器模式做不到；本地 helper 作为另一运行模式评估）；
- Web Worker 和 WASM；
- Excel 级高级筛选、冻结列和批量编辑（除非确认是刚需）；
- 多用户、权限和云端同步。

## 5. 实施顺序

### PoC-0：先打通一条纵向链路

1. 建一个最小的 HTML 应用和 `project-data.json`；
2. 在 JSON 中放入 3 个示例任务；
3. 用文件输入读取 JSON，完成解析、schema 校验、图校验；
4. 渲染任务列表和 Kanban；
5. 接入 Gantt，显示任务条、里程碑和一条依赖；
6. 在 Chromium 中用文件选择器读取并写回 JSON；
7. 导出 CSV，确认中文、逗号、换行和依赖；
8. 用 `file://` 打开，完成新增、拖动、级联删除、保存、重新打开；
9. 检查 summary 汇总、end 包含当天和主任务工作日数。

PoC-0 的目标不是做完整 UI，而是尽早暴露：

- HTML 应用是否真的不依赖外部资源；
- JSON 文件选择/授权体验是否可接受；
- DHTMLX 在 `file://` 下是否正常；
- 三个视图是否能共享同一个 Store；
- JSON 保存/导出与冲突检测是否可行；
- XLSX 库是否值得加入体积预算。

### 正式实施顺序

1. 数据模型与校验；
2. JSON 读取、解析、序列化；
3. Store 与命令；
4. 任务列表；
5. Kanban；
6. Gantt；
7. 保存、重连与导出；
8. 离线与跨浏览器验收；
9. 性能与可访问性补强。

## 6. 验收标准

第一阶段完成需要同时满足：

- HTML 应用可双击运行，并显示明确的数据文件入口；
- 无运行时网络请求；
- JSON 可被 Agent 单独修改；
- 三个视图数据一致；
- 非法 parent/dependency 图会被拒绝；
- 删除父任务会级联删除后代并清理依赖；
- summary 日期/进度自动汇总；
- `end` 包含当天，自然日工期与工作日数正确；
- 依赖 lag 的自然日/工作日计数正确；
- 关闭再打开后数据完整；
- Chromium 可写回同一个 JSON；
- 保存/下载后的 JSON 可再次打开；
- CSV 导出可用于 Excel/LibreOffice 打开；
- Excel `.xlsx` 可打开且包含任务、依赖和项目元数据；
- 主要操作可用键盘完成；
- 移动端布局不阻断核心操作；
- 没有未处理的 console error。

## 7. 风险与缓解

| 风险 | 等级 | 缓解 |
| --- | --- | --- |
| DHTMLX CE 许可证与分发义务 | 已缓解 | 10.1.1 CE 为 MIT；构建产物在 HTML 中内嵌 notices 和完整许可证文本 |
| File System Access API 兼容性 | 中 | 下载回退 + 明确提示 |
| 用户需重新连接数据文件 | 中 | IndexedDB handle + 清晰重连入口 |
| 外部编辑与浏览器修改冲突 | 高 | revision/hash 检测 + 阻止覆盖 |
| `file://` 加载差异 | 中 | 每个候选浏览器都做 smoke test |
| HTML 体积过大 | 中 | 设体积预算；PoC 先测量 |
| 三视图状态不同步 | 高 | 唯一 Store + adapter + 集成测试 |
| 保存时数据损坏 | 高 | 先校验、完整写入、保留副本 |
| Gantt 可访问性不足 | 中 | 单独实测，提供列表替代操作 |
| summary 加权规则未验证 | 中 | 先写测试，确认按工期加权符合预期 |
| CSV 公式注入 | 中 | 导出时转义公式样单元格 |
| XLSX 库体积/许可证 | 已缓解 | 采用 xlsx-js-style 1.2.0（Apache-2.0）；单 HTML 约 2.4 MB |

## 8. 编码前必须确认

1. 工作日是否只排除周末，还是要支持法定节假日；
2. summary 进度加权时，无工期子任务按 1 天计是否符合预期；
3. `lagUnit` 的 working 是否与工期展示使用同一套周末/节假日规则；
4. revision 是否足够，还是需要 hash/lastModified；
5. ~~DHTMLX CE 的许可证是否可用于目标分发方式~~：10.x CE 已确认 MIT；
6. 目标浏览器矩阵与最低版本；
7. HTML 体积预算和最大任务量；
8. ~~Excel 导出使用 SheetJS 还是 ExcelJS~~：已采用 xlsx-js-style 1.2.0，以支持彩色甘特图。

## 9. 最终判断

从当前技术组合开始。它把最复杂的排期可视化交给成熟组件，把 Kanban 控制权留给项目自己，把任务树保持在原生可控范围，并用唯一 canonical JSON 解决跨视图同步、Agent 编辑和 CSV/Excel 导出。

只有确认任务表必须达到 Excel 级高级筛选、冻结列和批量编辑后，才引入 Tabulator；只有确认自动排期、关键路径或资源管理是刚需后，才评估商业 Gantt 能力。


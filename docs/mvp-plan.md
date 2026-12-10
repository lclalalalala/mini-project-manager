# MVP 蓝图

## 1. MVP 目标

做出一个可双击运行的单个 HTML 项目文件，完成：

- 任务列表的新增、编辑、删除、层级展开与折叠；
- Kanban 的 `todo / doing / blocked / done` 跨列移动；
- Gantt 的任务条、进度、里程碑和依赖；
- canonical JSON 的结构校验、图校验和迁移；
- Chromium 授权保存、Firefox/Safari 下载副本；
- 断网 `file://` 环境下的完整 smoke test。

## 2. 第一阶段：必须完成

### 2.1 数据层

- [ ] `project-data` 数据块与 marker；
- [ ] `schemaVersion`、migration 框架；
- [ ] Zod schema；
- [ ] parent cycle、dependency cycle、missing ID、日期范围校验；
- [ ] 加载失败时阻止保存并显示可读错误。

### 2.2 视图层

- [ ] 任务列表：新增、编辑、删除、层级展开/折叠；
- [ ] Kanban：按 status 分组、卡片渲染、跨列拖动、同列排序；
- [ ] Gantt：任务条、进度、里程碑、dependency；
- [ ] 三个视图都由同一个 `ProjectStore` 派生；
- [ ] 视图操作统一走 Store 命令，不直接改组件内部数据。

### 2.3 持久化

- [ ] Chromium：File System Access API 保存；
- [ ] Firefox/Safari：下载新 HTML 副本；
- [ ] 导出前校验，导出后可重新打开；
- [ ] 保存失败不丢失当前内存状态。

### 2.4 离线验收

- [ ] 构建产物只有一个 HTML；
- [ ] 无运行时外部请求；
- [ ] 断网 + `file://` 可新增、拖动、校验和导出；
- [ ] 浏览器控制台无未处理错误。

## 3. 第二阶段

- 依赖编辑器和拖线确认；
- summary 日期与进度自动汇总；
- undo / redo command stack；
- 筛选、搜索、JSON import/export；
- Agent 修改 diff preview；
- 更完整的键盘操作与可访问性；
- 大任务量下的增量渲染或虚拟化。

## 4. 暂不纳入

- resource leveling；
- critical path；
- auto-scheduling；
- 二进制附件；
- 多人实时协作；
- Web Worker 和 WASM；
- Excel 级高级筛选、冻结列和批量编辑（除非确认是刚需）；
- 多用户、权限和云端同步。

## 5. 实施顺序

### PoC-0：先打通一条纵向链路

1. 建一个最小的单 HTML；
2. 放入 `project-data` 和 3 个示例任务；
3. 完成解析、schema 校验、图校验；
4. 渲染任务列表和 Kanban；
5. 接入 Gantt，显示任务条、里程碑和一条依赖；
6. 用 `file://` 打开并完成新增、拖动、导出、重新打开。

PoC-0 的目标不是做完整 UI，而是尽早暴露：

- 单文件构建是否真的成立；
- DHTMLX 在 `file://` 下是否正常；
- 三个视图是否能共享同一个 Store；
- 保存/导出是否可行。

### 正式 MVP 顺序

1. 数据模型与校验；
2. Store 与命令；
3. 任务列表；
4. Kanban；
5. Gantt；
6. 保存与导出；
7. 离线与跨浏览器验收；
8. 性能与可访问性补强。

## 6. 验收标准

MVP 完成需要同时满足：

- 单个 HTML 可双击运行；
- 无运行时网络请求；
- 数据块可被 Agent 单独修改；
- 三个视图数据一致；
- 非法 parent/dependency 图会被拒绝；
- 关闭再打开后数据完整；
- 保存/下载后的文件可再次打开；
- 主要操作可用键盘完成；
- 移动端布局不阻断核心操作；
- 没有未处理的 console error。

## 7. 风险与缓解

| 风险 | 等级 | 缓解 |
| --- | --- | --- |
| DHTMLX CE 许可证与分发义务 | 高 | 落地前核验 LICENSE；必要时换组件或购买授权 |
| File System Access API 兼容性 | 中 | 下载回退 + 明确提示 |
| `file://` 加载差异 | 中 | 每个候选浏览器都做 smoke test |
| 单 HTML 体积过大 | 中 | 设体积预算；PoC 先测量 |
| 三视图状态不同步 | 高 | 唯一 Store + adapter + 集成测试 |
| 保存时数据损坏 | 高 | 先校验、完整写入、保留副本 |
| Gantt 可访问性不足 | 中 | 单独实测，提供列表替代操作 |
| summary 汇总规则不清 | 中 | 先确定派生规则并写测试 |

## 8. 编码前必须确认

1. `end` 是否包含当天；
2. `durationDays` 是自然日还是工作日；
3. `summary` 的日期/进度是否存储；
4. `lagDays` 的日历规则；
5. 同一对任务是否允许多条依赖；
6. DHTMLX CE 的许可证是否可用于目标分发方式；
7. 目标浏览器矩阵与最低版本；
8. 单 HTML 体积预算和最大任务量。

## 9. 最终判断

从方案 A 开始。它把最复杂的排期可视化交给成熟组件，把 Kanban 控制权留给项目自己，把任务树保持在原生可控范围，并用唯一 canonical JSON 解决跨视图同步和 Agent 编辑问题。

只有确认任务表必须达到 Excel 级高级筛选、冻结列和批量编辑后，才引入 Tabulator；只有确认自动排期、关键路径或资源管理是刚需后，才评估商业 Gantt 能力。


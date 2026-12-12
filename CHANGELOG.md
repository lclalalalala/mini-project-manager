# 更新日志

本项目采用语义化版本号。每次发布都会在此记录版本号、日期和主要变更。

## [1.1.0] - 2026-12-12

### 新增

- 甘特图新增“添加依赖关系”模式，可从起点任务拖到终点任务创建依赖。
- 支持 `FS / SS / FF / SF` 四类依赖，并在创建时编辑自然日或工作日 lag。
- 依赖关系模式下可 hover 已有连线并单击删除，删除前显示确认信息。

### 改进

- 工期输入改为工作日，保存时继续换算为自然日，并在表单和甘特提示中同步显示两种口径。
- 完善任务表单的产物字段文案和间距。

### 兼容性

- 项目数据格式仍为 `schemaVersion: 1.0.0`，已有 JSON 文件无需迁移。

## [1.0.1] - 2026-12-11

### 新增

- 任务支持产物链接和产物说明，并可在任务列表与已完成看板卡片中快速打开。

### 改进

- 完善 skill 文档、数据模型说明和产物字段导出。

## [1.0.0] - 2026-12-11

### 新增

- 首个正式版本：任务树、Kanban、Gantt、里程碑、依赖关系、进度和负责人管理。
- 支持完全离线运行、单文件 HTML 构建、JSON 数据读写和浏览器校验。
- 支持 CSV 与 Excel `.xlsx` 导出，Excel 包含彩色甘特图工作表。

[1.1.0]: https://github.com/lclalalalala/mini-project-manager/compare/v1.0.1...v1.1.0
[1.0.1]: https://github.com/lclalalalala/mini-project-manager/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/lclalalalala/mini-project-manager/releases/tag/v1.0.0

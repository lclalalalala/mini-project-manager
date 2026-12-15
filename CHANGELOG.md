# 更新日志

本项目采用语义化版本号。每次发布都会在此记录版本号、日期和主要变更。

## [1.3.2] - 2026-12-15

### 改进

- WorkBuddy 完成项目编辑并通过校验后，自动启动 Server Mode 并打开系统浏览器。
- 系统浏览器不可用时回退到 WorkBuddy 内置浏览器；已有服务直接复用。

## [1.3.1] - 2026-12-15

### 改进

- 更新 skill 描述，覆盖 File Mode 与 Server Mode 的完整使用场景。
- 增加 WorkBuddy 中使用 Server Mode 的说明。
- 从 skill 包中移除冗余 README，只保留 `SKILL.md` 作为 Agent 入口。

## [1.3.0] - 2026-12-15

### 新增

- 新增零依赖 Node 服务脚本 `serve-project.mjs`，自动发现同目录项目 JSON，并通过 `POST` 校验后原子写回。
- HTML 启动时探测服务端，自动切换服务模式或本地文件模式。
- 服务模式单项目直接进入甘特图，多项目显示项目列表供选择。

### 改进

- 本地文件模式继续使用手动选择 JSON 和 Chromium File System Access API。
- 服务模式保存带 revision 冲突检测，并在保存前执行内置校验器。

## [1.2.2] - 2026-12-14

### 变更

- 初始化项目只生成 `project-manager.html` 和 `project-data.json`。
- 第三方声明和完整许可证文本改为内嵌在 HTML 中，不再生成独立文件。

### 修复

- skill 明确禁止 agent 读取或修改 HTML、使用浏览器或做视觉检查。
- 初始化输出不再包含 `open` 命令，避免 agent 打开 HTML。
- 发布脚本增加 skill 包文件白名单，拒绝测试和额外文件。

## [1.2.1] - 2026-12-14

### 修复

- skill 发布包不再包含开发构建、校验器和测试命令，只保留使用说明。
- skill 发布包移除构建期依赖声明，并修正许可证路径。
- skill 包内 manifest 不再记录源提交信息，校验器不再暴露源文件路径。
- 发布脚本会拒绝测试、spec、smoke、E2E 文件及开发命令。
- 清理校验器中的构建注解，发布 manifest 不再记录提交信息。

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

# CSV / Excel 导出方案（已记录，未实现）

> 状态：已实现。canonical 数据是 JSON；CSV 和 Excel 是**导出视图**，不是数据源，也不保证无损 round-trip。

## 1. 目标

- 从当前 `ProjectStore` 快照导出，不修改 canonical JSON；
- 支持 `tasks.csv` 和真正的 Excel `.xlsx`；
- 包含任务、层级、依赖、进度、日期、优先级、标签、产物和备注；
- 中文、逗号、引号、换行、公式样文本不破坏文件；
- 导出前执行 schema 和图校验；
- 导出文件带上 `revision` / `updatedAt`，便于识别快照版本。

## 2. CSV 方案

### 2.1 单文件扁平导出

建议文件名：

```text
<project-title>-<YYYYMMDD-HHmm>.csv
```

列：

```text
id
key
title
type
parentId
order
status
progress
start
end
durationDays
priority
assignee
tags
artifactUrl
artifactNote
notes
dependsOn
schemaVersion
revision
updatedAt
```

其中：

- `tags` 用 `|` 连接；产物拆成 `artifactUrl` 和 `artifactNote` 两列；
- `dependsOn` 用 `taskId:type[:lagDays[:lagUnit]]` 连接，例如 `t-req:FS;t-api:SS:2:working`；
- `notes` 保留换行；
- 日期与版本号按字符串输出。

这是**展平导出**。它适合在表格软件里查看和筛选，但重新导入时不能假设无损；特别是 `dependsOn`、`tags`、`extensions` 需要专门解析。

### 2.2 CSV 规范

- UTF-8 编码；
- 建议带 BOM，避免 Windows Excel 打开中文乱码；
- RFC 4180 风格的双引号转义；
- 字段内包含逗号、引号、换行时加引号；
- 使用 CRLF 或 LF 均可，但同一文件保持一致；
- 不用 `sep=,` 等非标准扩展；
- 不在 CSV 中写注释行。

### 2.3 公式注入

CSV 被 Excel 打开时，以 `=`, `+`, `-`, `@`, Tab, CR 开头的单元格可能被当作公式。

导出时应对这类文本做转义（例如前置单引号 `'`），或明确提示用户“CSV 仅用于查看”。这会改变显示值，因此不能把导出的 CSV 当作无损数据源。

## 3. Excel 方案

### 3.1 工作簿结构

`.xlsx` 包含五个 sheet，首个 sheet 为甘特视图：

| Sheet | 内容 |
| --- | --- |
| `Gantt` | 任务信息 + 按自然日展开的日期轴；合并单元格和填充色表示任务条、汇总条、里程碑 |
| `Project` | schemaVersion、revision、updatedAt、project.id、title、timezone |
| `Tasks` | 任务主表，不重复存储依赖 |
| `Dependencies` | taskId、dependsOnTaskId、type、lagDays、lagUnit |
| `Field Guide` | 字段说明、导出时间、导出工具版本 |

`Gantt` sheet 使用以下视觉规则：

- 每个日期占一列，首行按月份分组，第二行显示日与星期；
- 普通任务条从 `start` 合并到 `end`，`end` 包含当天；
- 填充色按状态区分：待办灰、进行中蓝、受阻红、已完成绿；
- 汇总任务使用独立深灰；里程碑使用独立琥珀色并显示 `◆`；
- 周末单元格浅灰、今天列浅红；
- 完整字段仍保留在 `Tasks` sheet，甘特 sheet 只承担可视化职责。

`Tasks` 列：

```text
id, key, title, type, parentId, order, status, progress,
start, end, durationDays, priority, assignee, tags, artifactUrl, artifactNote, notes
```

`Dependencies` 列：

```text
taskId, dependsOnTaskId, type, lagDays, lagUnit
```

这样依赖不会挤在一个编码列里，Excel 用户可以直接筛选和透视。

### 3.2 格式细节

- 表头加粗、冻结首行、开启自动筛选；
- 日期导出为 ISO 字符串，避免 Excel 区域设置改变日期；
- 数字列保持数字类型（`order`、`progress`、`lagDays`）；
- 文本列显式按字符串写入，避免 `=...` 被解释为公式；
- 列宽适中，备注列允许换行；
- 不写宏、不写外部链接、不写公式。

### 3.3 实现库

可选：

| 库 | 说明 |
| --- | --- |
| xlsx-js-style `1.2.0` | 已采用；SheetJS CE + cell styles，Apache-2.0，支持合并单元格与填充色 |
| ExcelJS | 工作簿模型更完整，但包体明显更大 |

引入 `.xlsx` 库会增加单 HTML 体积。SheetJS Community Edition 本身会写入合并单元格但会丢弃填充色，因此彩色甘特图需要 `xlsx-js-style`。CSV 导出仍不需要额外库。

## 4. 导出流程

1. 用户点击“导出 CSV”或“导出 Excel”；
2. 校验当前文档；
3. 从 Store 取只读快照；
4. 生成文件内容；
5. Chromium 用 `showSaveFilePicker()`，其他浏览器用下载；
6. 显示“已导出，不代表已保存回 JSON”的状态。

导出是用户主动操作，不需要后台静默写文件；但仍需要一次点击/保存位置选择。

## 5. 明确不承诺

- 不承诺 CSV round-trip；
- 不提供 CSV 导入；
- 不承诺 Excel 能保留 `extensions` 和未知字段；
- 不把 CSV/XLSX 当作 canonical；
- 不自动同步回 JSON；
- 不把 Spreadsheet 公式或宏写入导出文件。

## 6. 验收清单

- [ ] 空项目可导出；
- [ ] 中文标题、备注正常；
- [ ] 备注包含逗号、引号、换行时仍可打开；
- [ ] 以 `= + - @` 开头的文本不会变成公式；
- [ ] 树层级和依赖关系可读；
- [ ] `Project` sheet 包含 revision/updatedAt；
- [ ] Excel 打开无损坏提示；
- [ ] 依赖行数与 JSON 一致；
- [ ] 依赖 lag 的自然日/工作日单位保留；
- [ ] 1000 条任务导出不阻塞明显；
- [ ] 导出不会修改 canonical JSON。


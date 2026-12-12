# 数据模型与校验（JSON）

## 1. 设计原则

1. **单一 canonical 数据源。** 项目数据只存在于同目录的 `project-data.json` 中。
2. **视图是派生结果。** 任务树、Kanban、Gantt 从 `ProjectStore` 生成，不反向成为数据源。
3. **ID 稳定。** ID 永不复用，不从标题、数组下标或当前排序生成。
4. **组件格式不是项目格式。** DHTMLX、SortableJS、Tabulator 的数据结构只能出现在 adapter 层。
5. **新增字段优先 optional。** 未知扩展进入 `extensions`，避免破坏旧文件。
6. **先校验，再保存。** 结构、日期、图关系和 revision 全部通过后才允许写回 JSON。
7. **JSON 面向稳定机器编辑。** 使用 2 空格缩进、固定字段顺序和稳定 ID，降低 AI/脚本修改的歧义。

## 2. TypeScript 接口

```ts
type TaskStatus = "todo" | "doing" | "blocked" | "done";
type TaskType = "task" | "summary" | "milestone";
type DependencyType = "FS" | "SS" | "FF" | "SF";

interface Dependency {
  taskId: string;
  type: DependencyType;
  lagDays?: number;
  lagUnit?: "calendar" | "working";
}

interface TaskArtifact {
  url: string;
  note?: string;
}

interface ProjectTask {
  id: string;
  key?: string;
  title: string;
  type: TaskType;
  parentId: string | null;
  order: number;
  status: TaskStatus;
  progress: number;
  start?: string;
  end?: string;
  durationDays?: number;
  dependsOn: Dependency[];
  priority?: "P0" | "P1" | "P2" | "P3";
  assignee?: string;
  notes?: string;
  tags?: string[];
  artifact?: TaskArtifact;
}

interface ProjectDocument {
  schemaVersion: "1.0.0";
  revision: number;
  updatedAt: string;
  project: {
    id: string;
    title: string;
    timezone: string;
  };
  tasks: ProjectTask[];
  extensions?: Record<string, unknown>;
}
```

### 2.1 关键字段

| 字段 | 说明 |
| --- | --- |
| `schemaVersion` | 数据结构版本，迁移时才会改变 |
| `revision` | 每次保存递增，用于检测外部并发修改 |
| `updatedAt` | 最近一次修改时间，ISO 8601 带时区 |
| `id` | 永久稳定 ID，建议 UUID/ULID |
| `key` | 可读短键，如 `DESIGN`；可选，但存在时应唯一 |
| `parentId` | 父任务 ID；根任务为 `null` |
| `order` | 同一父级下的排序值 |
| `type` | `task`、`summary` 或 `milestone` |
| `status` | 看板状态，固定为四个值 |
| `progress` | 0—100 的整数 |
| `start` / `end` | 日期字符串，格式 `YYYY-MM-DD` |
| `durationDays` | 与 `start` 配合使用的工期 |
| `dependsOn` | 当前任务依赖的前置任务 |
| `dependsOn[].lagDays` | 依赖延迟量 |
| `dependsOn[].lagUnit` | `calendar`（自然日，默认）或 `working`（工作日） |
| `assignee` | 负责人姓名或团队名，自由文本；可选 |
| `artifact` | 产物链接与产物说明；可选 |
| `artifact.url` | `https://…`、OneDrive 等在线文档、`file://` 本地文件、相对路径或 Windows 本地路径 |
| `artifact.note` | 产物说明，最多 240 字符；可选 |
| `extensions` | 未知或实验性字段的隔离区 |

`workingDays` 是 UI 派生值，默认排除周六/周日，不写入 canonical JSON。任务表单的工期输入按工作日填写；保存时会根据 `start` / `end` 换算为自然日 `durationDays`，并在提示行同时显示自然日和工作日。

## 3. JSON 示例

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
  "tasks": [
    {
      "id": "t-req",
      "key": "REQ",
      "title": "需求确认",
      "type": "task",
      "parentId": null,
      "order": 1,
      "status": "done",
      "progress": 100,
      "start": "2026-12-01",
      "end": "2026-12-02",
      "dependsOn": [],
      "artifact": {
        "url": "https://1drv.ms/example-requirements",
        "note": "需求规格说明"
      }
    },
    {
      "id": "t-plan",
      "key": "PLAN",
      "title": "设计阶段",
      "type": "summary",
      "parentId": null,
      "order": 2,
      "status": "doing",
      "progress": 60,
  "start": "2026-12-03",
  "end": "2026-12-05",
      "dependsOn": [
        { "taskId": "t-req", "type": "FS" }
      ]
    },
    {
      "id": "t-design",
      "key": "DESIGN",
      "title": "完成视觉稿",
      "type": "task",
      "parentId": "t-plan",
      "order": 1,
      "status": "doing",
      "progress": 60,
      "start": "2026-12-03",
      "durationDays": 3,
      "dependsOn": [
        { "taskId": "t-req", "type": "FS" }
      ],
      "priority": "P1"
    },
    {
      "id": "t-launch",
      "key": "LAUNCH",
      "title": "上线",
      "type": "milestone",
      "parentId": null,
      "order": 3,
      "status": "todo",
      "progress": 0,
      "start": "2026-12-12",
      "end": "2026-12-12",
      "dependsOn": [
        { "taskId": "t-design", "type": "FS", "lagDays": 1, "lagUnit": "working" }
      ]
    }
  ]
}
```

### 3.1 书写约定

- 使用 2 空格缩进；
- 字符串使用双引号；
- 不允许注释和尾随逗号；
- 日期、版本号、时间保持字符串；
- 布尔值、数字、`null` 使用 JSON 原生类型；
- 字段顺序稳定，`tasks` 数组顺序稳定；
- 文件末尾保留一个换行；
- 空数组写 `[]`，空值写 `null`。

JSON 不支持注释。需要解释时：

- 使用 `notes` 字段（它是业务数据）；
- 或在 `docs/` 中写说明；
- 不要使用 JSONC/JSON5，浏览器原生 `JSON.parse` 不接受注释和尾随逗号。

## 4. 数据约束

### 4.1 文档与标识

- `schemaVersion` 必须存在且受支持；
- `revision` 必须是递增的非负整数；
- `updatedAt` 必须是 ISO 8601 字符串；
- `project.id`、`project.title`、`project.timezone` 必须有效；
- 任务 `id` 全局唯一，永不复用；
- 任务 `id` 不能使用 `"0"`，该值是 Gantt 渲染器的根节点保留值；
- `key` 若存在，应全局唯一；
- `title` 去除首尾空白后不能为空；
- `type`、`status`、`priority` 必须属于枚举值；
- `progress` 必须是 0—100 的整数；
- `order` 必须是有限数字；
- 建议同一 `parentId` 下的 `order` 唯一，加载时可自动规范化。

### 4.2 日期与工期

- 日期统一为 `YYYY-MM-DD` 字符串；
- `end` **包含当天**；
- `durationDays` 是自然日；有 `start` + `end` 时 `durationDays = end - start + 1`；只有 `start` + `durationDays` 时 `end = start + durationDays - 1`；
- 普通任务必须满足以下之一：
  - `start` + `end`；
  - `start` + `durationDays`；
- `milestone` 必须有 `start`，规范化后 `end = start`；
- `summary` 的日期和进度必须由 children 自动派生；若为了渲染性能而存储，必须视为派生缓存，并在加载、保存时重算；
- `end` 不能早于 `start`；
- `durationDays` 不能小于 1；
- 工作日数是派生展示值，默认排除周六/周日，不写入 canonical JSON。

### 4.3 层级关系

- `parentId` 必须指向已存在的任务，或为 `null`；
- 不能指向自身；
- 不能形成循环；
- 任务不能成为自己的祖先；
- 删除父任务时，级联删除所有后代任务；
- 同时清理所有指向被删除任务的依赖，避免 dangling reference；
- 删除确认框应显示受影响的任务数量。

### 4.4 依赖关系

- `dependsOn[].taskId` 必须指向已存在的任务；
- `artifact.url` 不得使用 `javascript:`、`data:` 等危险 scheme；允许 `http(s)`、`file://`、`mailto:`、相对路径和 Windows 本地路径；
- `artifact.note` 最多 240 字符，且填写说明时应同时提供链接；
- 不能依赖自身；
- 同一对任务允许多种依赖类型（例如同时存在 FS 和 SS）；
- 完全相同的 `taskId + type` 不允许重复；
- `lagUnit` 只能是 `calendar` 或 `working`，缺省为 `calendar`；
- `working` 计算默认排除周六/周日，法定节假日是否排除待定；
- 不能形成依赖环；
- `lagDays` 使用有限数字；
- 依赖类型只能是 `FS`、`SS`、`FF`、`SF`。

### 4.5 禁止写回的数据

- DHTMLX 的 `data[]`、`links[]`；
- Kanban 的列、卡片或拖拽排序内部对象；
- Tabulator 的 `_children` 或其他内部行结构；
- Gantt 渲染后的 DOM 状态、展开状态或临时样式。

这些数据可以存在于内存和 adapter 中，但不能进入 canonical JSON。

### 4.6 summary 自动汇总规则

- `summary.start` = 所有子任务 `start` 的最小值；
- `summary.end` = 所有子任务 `end` 的最大值；
- `summary.progress` = 按子任务工期加权的进度平均值；
- 权重优先使用 `durationDays`；没有工期时使用 `end - start + 1`；都没有时按 1 天计；
- 嵌套 summary 使用其已汇总的日期范围和进度作为权重；
- 没有子任务或没有有效日期时，省略 `start` / `end` 字段，进度为 0；
- summary 的 `start` / `end` / `progress` 不提供手工编辑，UI 显示为派生值。

## 5. JSON 解析与序列化

### 5.1 解析

```ts
const parsed: unknown = JSON.parse(text);
```

注意：

- `JSON.parse` 是浏览器原生能力，不需要额外解析库；
- 严格 JSON 不接受注释、尾随逗号和单引号；
- 解析后立即交给 Zod 和图校验；
- 不要相信 `unknown` 的类型，先校验再构造 Store；
- 对超大文件做大小限制，避免一次性解析阻塞 UI；
- 如有必要，检测重复 key（标准 JSON 语义不建议依赖 last-wins）。

### 5.2 序列化

```ts
const text = JSON.stringify(project, null, 2) + "\n";
```

目标：

- 2 空格缩进；
- 字段顺序稳定；
- 保留文件末尾换行；
- 只写 `project-data.json`，不写 HTML；
- 写入前再次校验；
- 写入前检查 revision。

避免把 JSON 压成一行，降低人类审查和 Agent diff 的可读性。

## 6. 加载顺序

```text
用户选择 JSON / 恢复 handle
  → File.text()
  → JSON.parse
  → 检查 schemaVersion
  → migration
  → Zod 结构校验
  → 图校验（parent + dependency）
  → ProjectStore
```

建议将错误分为三类：

| 类型 | 处理 |
| --- | --- |
| 可自动修复 | 规范化日期、补齐可选数组、重排 order |
| 可迁移 | 按 `schemaVersion` 执行 migration |
| 不可接受 | 阻止加载和保存，显示具体任务/字段 |

## 7. Agent 编辑协议

Agent 可以直接编辑 `project-data.json`，不需要触碰 HTML。

### 7.1 必须遵守

1. 保持合法 JSON，使用 2 空格缩进，不使用注释或尾随逗号；
2. 不修改已有 `id`；
3. 新依赖只能引用已存在的任务 ID；
4. 日期统一为 `YYYY-MM-DD` 字符串；
5. `schemaVersion`、`updatedAt`、日期保持字符串；
6. `progress` 限制在 0—100；
7. 修改后必须通过 schema 校验和图校验；
8. 除非执行 migration，否则不改变 `schemaVersion`；
9. 每次修改递增 `revision`，并更新 `updatedAt`；
10. 保留未知字段，不擅自删除 `extensions`；
11. 尽量保持字段顺序和列表顺序稳定，减少无意义 diff。

### 7.2 推荐修改方式

- Agent 有工具时，优先用 `jq` 或脚本解析、修改、序列化，而不是裸写整份 JSON；
- 只改相关节点，保持字段顺序；
- 修改后运行与浏览器相同的 Zod + 图校验；
- 不要用 JSON5/JSONC 语法“方便一下”，因为浏览器会直接解析失败。

## 8. revision 与冲突检测

JSON 是外部文件，人类和 Agent 可能在浏览器打开期间直接修改它。

- 加载时记录 `revision`；
- 浏览器保存前重新读取 JSON，比较文件中的 `revision`；
- 如果文件 revision 大于本地 revision，说明外部已修改，阻止覆盖；
- 用户可以选择重新加载外部版本，或先导出本地版本再处理冲突；
- 浏览器保存成功后，将 `revision` 加 1 并更新 `updatedAt`；
- 如果担心 revision 被遗漏，可再比较文件 `lastModified` 或内容 hash。

## 9. 格式选择：JSON / YAML / CSV

浏览器不限制数据文件格式。File System Access API 可以读写用户选中的任意文件；扩展名和 MIME 类型只是选择器提示，不是权限边界。

| 格式 | 树/依赖表达 | 人类编辑 | AI 直接编辑 | Excel 友好 | 单文件 | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| JSON | 好 | 好 | 最好 | 差 | 是 | canonical |
| YAML | 好 | 最好（支持注释） | 中（缩进/类型敏感） | 差 | 是 | 可选导入/导出 |
| CSV | 差（扁平表） | 好（表格工具） | 差 | 最好 | 需要编码或拆文件 | 导出视图 |

### 9.1 AI 直接编辑时怎么选

JSON 更适合 Agent 直接修改：

- 语法严格，`JSON.parse` 是浏览器原生能力；
- 结构校验、JSON Schema、Zod、`jq` 等工具链更统一；
- 2 空格缩进 + 固定字段顺序时，diff 稳定，容易只改一个任务；
- 没有隐式类型、缩进层级和 alias 展开问题。

YAML 的优势是注释和多行文本，但缩进、隐式类型和注释保留都更麻烦。CSV 只适合表格视图。

### 9.2 如果未来需要 YAML

- 只作为导入/导出格式；
- 使用 `yaml` 库并限制 alias；
- 不作为 canonical，不承担 revision 和主保存职责。

## 10. CSV / Excel 导出

导出是用户主动触发的只读快照，不改变 canonical JSON：

- CSV：单个扁平 `tasks.csv`，依赖用编码列；
- Excel：`.xlsx`，包含 `Gantt`、`Project`、`Tasks`、`Dependencies`、`Field Guide`；
- 导出前校验；
- 带 `revision` / `updatedAt`；
- 处理中文、逗号、换行、公式注入；
- 不承诺 CSV round-trip。

详细方案见 [CSV / Excel 导出方案](./export-formats.md)。

## 11. 待确认的建模决策

1. 工作日是否只排除周末，还是要支持法定节假日；
2. summary 进度加权时，没有工期的子任务按 1 天计是否符合预期；
3. `order` 是否要求同一父级下绝对唯一，重排时如何重编号；
4. `timezone` 只用于显示，还是参与日期计算；
5. revision 是否足够，还是需要 hash/lastModified 一起参与冲突检测；
6. 文件体积上限与附件策略；
7. ~~Excel 导出使用 SheetJS 还是 ExcelJS，以及体积/许可证取舍。~~ 已采用 xlsx-js-style 1.2.0（Apache-2.0），以支持彩色甘特图。

建议在开始编码前先确定 1—2，并写入测试用例。


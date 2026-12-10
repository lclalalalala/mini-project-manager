# 数据模型与校验

## 1. 设计原则

1. **单一 canonical 数据源。** 项目数据只存在于 HTML 的 `#project-data` 中。
2. **视图是派生结果。** 任务树、Kanban、Gantt 从 `ProjectStore` 生成，不反向成为数据源。
3. **ID 稳定。** ID 永不复用，不从标题、数组下标或当前排序生成。
4. **组件格式不是项目格式。** DHTMLX、SortableJS、Tabulator 的数据结构只能出现在 adapter 层。
5. **新增字段优先 optional。** 未知扩展进入 `extensions`，避免破坏旧文件。
6. **先校验，再保存。** 结构、日期和图关系全部通过后才允许落盘。

## 2. TypeScript 接口

```ts
type TaskStatus = "todo" | "doing" | "blocked" | "done";
type TaskType = "task" | "summary" | "milestone";
type DependencyType = "FS" | "SS" | "FF" | "SF";

interface Dependency {
  taskId: string;
  type: DependencyType;
  lagDays?: number;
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
  notes?: string;
  tags?: string[];
}

interface ProjectDocument {
  schemaVersion: "1.0.0";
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
| `extensions` | 未知或实验性字段的隔离区 |

## 3. 示例数据

```json
{
  "schemaVersion": "1.0.0",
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
      "dependsOn": []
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
      "end": "2026-12-06",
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
        { "taskId": "t-design", "type": "FS" }
      ]
    }
  ]
}
```

## 4. 数据约束

### 4.1 标识与结构

- `schemaVersion` 必须存在且受支持；
- `project.id`、`project.title`、`project.timezone` 必须有效；
- 任务 `id` 全局唯一，永不复用；
- `key` 若存在，应全局唯一；
- `title` 去除首尾空白后不能为空；
- `type`、`status`、`priority` 必须属于枚举值；
- `progress` 必须是 0—100 的整数；
- `order` 必须是有限数字；
- 建议同一 `parentId` 下的 `order` 唯一，加载时可自动规范化。

### 4.2 日期与工期

- 日期统一为 `YYYY-MM-DD`；
- 普通任务必须满足以下之一：
  - `start` + `end`；
  - `start` + `durationDays`；
- `milestone` 必须有 `start`，规范化后 `end = start`；
- `summary` 的日期和进度应尽量由 children 派生；若为了渲染性能而存储，必须视为派生缓存，并在加载时校验或重算；
- `end` 不能早于 `start`；
- `durationDays` 不能为负数。

### 4.3 层级关系

- `parentId` 必须指向已存在的任务，或为 `null`；
- 不能指向自身；
- 不能形成循环；
- 任务不能成为自己的祖先；
- 删除父任务时，必须明确选择：级联删除、提升子任务或阻止删除。

### 4.4 依赖关系

- `dependsOn[].taskId` 必须指向已存在的任务；
- 不能依赖自身；
- MVP 中同一任务对同一前置任务只允许一条依赖；如未来需要多类型并存，再扩展规范化规则；
- 不能形成依赖环；
- `lagDays` 使用有限数字；
- 依赖类型只能是 `FS`、`SS`、`FF`、`SF`。

### 4.5 禁止写回的数据

- DHTMLX 的 `data[]`、`links[]`；
- Kanban 的列、卡片或拖拽排序内部对象；
- Tabulator 的 `_children` 或其他内部行结构；
- Gantt 渲染后的 DOM 状态、展开状态或临时样式。

这些数据可以存在于内存和 adapter 中，但不能进入 canonical JSON。

## 5. 加载顺序

```text
JSON.parse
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

## 6. Agent 编辑协议

Agent 只允许修改 `PROJECT_DATA_BEGIN` / `PROJECT_DATA_END` 之间的 JSON。

### 6.1 必须遵守

1. 保持合法 JSON，不添加注释或尾随逗号；
2. 不修改已有 `id`；
3. 新依赖只能引用已存在的任务 ID；
4. 日期统一为 `YYYY-MM-DD`；
5. `progress` 限制在 0—100；
6. 修改后必须通过 schema 校验和图校验；
7. 除非执行 migration，否则不改变 `schemaVersion`；
8. 不触碰 UI 代码、样式、事件绑定和 marker 本身；
9. 保留未知字段，不擅自删除 `extensions`；
10. 尽量保持 tasks 数组顺序稳定，减少无意义 diff。

### 6.2 文本转义

序列化时，将 JSON 字符串中的 `<` 写成 `\u003c`，避免 `notes` 等字段中的 `</script>` 提前结束数据块。

```ts
const safeJson = JSON.stringify(project, null, 2).replaceAll("<", "\\u003c");
```

Agent 直接编辑原始 HTML 时，也必须遵守同样的转义规则。

## 7. 序列化与文件形态

推荐格式：

- 2 空格缩进；
- 固定字段顺序（可按 `ProjectDocument` 定义输出）；
- 保留 marker；
- 只替换数据区，不把运行时 DOM 写回；
- 写入前再次校验。

不建议直接 clone 正在运行的 DOM 作为导出模板，因为可能把 Gantt 生成的节点、展开状态、临时 class 或内联样式一起写回。更稳妥的做法是维护一份干净的 HTML 模板，只替换数据块。

## 8. 待确认的建模决策

这些问题不解决就实现，后面会产生兼容性债务：

1. `end` 是否包含当天；
2. `durationDays` 是自然日还是工作日；
3. `summary` 的日期和进度是存储值还是纯派生值；
4. `lagDays` 按自然日还是工作日计算；
5. 同一对任务之间是否允许多条不同类型的依赖；
6. `order` 是否要求同一父级下绝对唯一，重排时如何重编号；
7. `timezone` 只用于显示，还是参与日期计算；
8. 文件体积上限与附件策略；
9. schemaMigration 的兼容窗口与保留版本数。

建议在 MVP 编码前先确定 1—4，并写入测试用例。


# 数据模型与校验（YAML）

> 当前纯浏览器方案使用 YAML。若改为本地 Go helper/桌面壳，推荐使用 JSON；字段模型保持不变，只替换序列化层。

## 1. 设计原则

1. **单一 canonical 数据源。** 项目数据只存在于同目录的 `project-data.yaml` 中。
2. **视图是派生结果。** 任务树、Kanban、Gantt 从 `ProjectStore` 生成，不反向成为数据源。
3. **ID 稳定。** ID 永不复用，不从标题、数组下标或当前排序生成。
4. **组件格式不是项目格式。** DHTMLX、SortableJS、Tabulator 的数据结构只能出现在 adapter 层。
5. **新增字段优先 optional。** 未知扩展进入 `extensions`，避免破坏旧文件。
6. **先校验，再保存。** 结构、日期、图关系和 revision 全部通过后才允许写回 YAML。
7. **YAML 面向人类和 Agent。** 保持可读缩进、稳定字段顺序和最小 diff；不要让应用把 YAML 重排成不可读的一行。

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
| `extensions` | 未知或实验性字段的隔离区 |

## 3. YAML 示例

```yaml
schemaVersion: "1.0.0"
revision: 1
updatedAt: "2026-12-10T09:30:00+08:00"
project:
  id: proj-demo
  title: 示例项目
  timezone: Asia/Shanghai
tasks:
  - id: t-req
    key: REQ
    title: 需求确认
    type: task
    parentId: null
    order: 1
    status: done
    progress: 100
    start: "2026-12-01"
    end: "2026-12-02"
    dependsOn: []
  - id: t-plan
    key: PLAN
    title: 设计阶段
    type: summary
    parentId: null
    order: 2
    status: doing
    progress: 60
    start: "2026-12-03"
    end: "2026-12-06"
    dependsOn:
      - taskId: t-req
        type: FS
  - id: t-design
    key: DESIGN
    title: 完成视觉稿
    type: task
    parentId: t-plan
    order: 1
    status: doing
    progress: 60
    start: "2026-12-03"
    durationDays: 3
    dependsOn:
      - taskId: t-req
        type: FS
    priority: P1
  - id: t-launch
    key: LAUNCH
    title: 上线
    type: milestone
    parentId: null
    order: 3
    status: todo
    progress: 0
    start: "2026-12-12"
    end: "2026-12-12"
    dependsOn:
      - taskId: t-design
        type: FS
```

### 3.1 书写约定

- 版本号、日期、时间统一加引号，避免 YAML 类型推断改变值；
- 使用 2 空格缩进，不使用 Tab；
- 列表缩进保持一致；
- 不在 canonical 数据中使用锚点/别名和 merge key（`<<`）；
- 空数组写成 `[]`，空值写成 `null`；
- 字符串中包含 `:`、`#`、`{}` 等特殊字符时加引号；
- 注释可以保留，但浏览器保存是否保留取决于解析/序列化策略。

## 4. 数据约束

### 4.1 文档与标识

- `schemaVersion` 必须存在且受支持；
- `revision` 必须是递增的非负整数；
- `updatedAt` 必须是 ISO 8601 字符串；
- `project.id`、`project.title`、`project.timezone` 必须有效；
- 任务 `id` 全局唯一，永不复用；
- `key` 若存在，应全局唯一；
- `title` 去除首尾空白后不能为空；
- `type`、`status`、`priority` 必须属于枚举值；
- `progress` 必须是 0—100 的整数；
- `order` 必须是有限数字；
- 建议同一 `parentId` 下的 `order` 唯一，加载时可自动规范化。

### 4.2 日期与工期

- 日期统一为 `YYYY-MM-DD` 字符串；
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

这些数据可以存在于内存和 adapter 中，但不能进入 canonical YAML。

## 5. YAML 解析与序列化

### 5.1 解析库

| 库 | 特点 | 建议 |
| --- | --- | --- |
| `yaml` | YAML 1.2，API 清晰，提供 Document/CST 能力 | 首选 |
| `js-yaml` | 体积较小、使用广 | 备选；显式使用 JSON/CORE schema，避免日期被转成 Date |

无论使用哪个库，都必须在解析后转换成**普通 JavaScript 对象**，再交给 Zod 和图校验。不要把 YAML 库的节点对象、锚点引用或 Date 实例直接传给 Store。

### 5.2 类型安全

- YAML 允许日期、布尔、数字等隐式类型，容易与 JSON/TypeScript 的类型不一致；
- 对 `schemaVersion`、日期、时间字段使用引号；
- 解析时尽量使用 YAML 1.2 core/JSON schema；
- 所有字段仍以 Zod 校验结果为准，不信任解析器的隐式转换；
- 重复 key、非法缩进、Tab 缩进应直接报错，而不是静默接受。

### 5.3 注释与格式

- `yaml.parse` + `yaml.stringify` 会规范化格式，通常不保留注释和原始排版；
- 如果注释必须保留，使用 `parseDocument` / Document API 修改节点；
- MVP 可以先接受“浏览器保存后 YAML 被规范化”，但必须在文档中明确告知用户；
- 如果人类需要长期维护注释，建议把注释限制在顶部说明区，或采用 Document API。

### 5.4 锚点与别名

- canonical 数据中不使用锚点、别名和 merge key；
- 解析外部 YAML 时限制 alias 数量和嵌套深度，避免资源耗尽；
- 如果必须支持，先在 adapter 层展开成普通对象，再校验和保存。

## 6. 加载顺序

```text
用户选择 YAML / 恢复 handle
  → File.text()
  → YAML.parse
  → 转换为普通对象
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

Agent 可以直接编辑 `project-data.yaml`，不需要触碰 HTML。

### 7.1 必须遵守

1. 保持合法 YAML，使用 2 空格缩进，不使用 Tab；
2. 不修改已有 `id`；
3. 新依赖只能引用已存在的任务 ID；
4. 日期统一为带引号的 `YYYY-MM-DD`；
5. `schemaVersion`、`updatedAt` 加引号；
6. `progress` 限制在 0—100；
7. 修改后必须通过 schema 校验和图校验；
8. 除非执行 migration，否则不改变 `schemaVersion`；
9. 每次修改递增 `revision`，并更新 `updatedAt`；
10. 保留未知字段，不擅自删除 `extensions`；
11. 尽量保持字段顺序和列表顺序稳定，减少无意义 diff；
12. 不引入锚点/别名，不删除他人注释（除非明确要求）。

### 7.2 为什么需要 revision

YAML 是外部文件，人类和 Agent 可能在浏览器打开期间直接修改它。仅有 `updatedAt` 不足以可靠检测并发修改，因此：

- 加载时记录 `revision`；
- 浏览器保存前重新读取 YAML，比较文件中的 `revision`；
- 如果文件 revision 大于本地 revision，说明外部已修改，阻止覆盖；
- 用户可以选择重新加载外部版本，或先导出本地版本再处理冲突；
- 浏览器保存成功后，将 `revision` 加 1 并更新 `updatedAt`。

## 8. 序列化与冲突

推荐格式：

- 2 空格缩进；
- 稳定字段顺序；
- 版本、日期、时间加引号；
- 保留文件末尾换行；
- 只写 `project-data.yaml`，不写 HTML；
- 写入前再次校验；
- 写入前检查 revision。

不建议把 YAML 序列化成单行或压缩格式，这会破坏人类可读性和 diff 质量。

## 9. 待确认的建模决策

1. `end` 是否包含当天；
2. `durationDays` 是自然日还是工作日；
3. `summary` 的日期和进度是存储值还是纯派生值；
4. `lagDays` 按自然日还是工作日计算；
5. 同一对任务之间是否允许多条不同类型的依赖；
6. `order` 是否要求同一父级下绝对唯一，重排时如何重编号；
7. `timezone` 只用于显示，还是参与日期计算；
8. 浏览器保存是否必须保留 YAML 注释；
9. revision 是否足够，还是需要文件 hash/最后修改时间一起参与冲突检测；
10. 文件体积上限与附件策略。

建议在 MVP 编码前先确定 1—4，并写入测试用例。

## 10. 格式选择：JSON / YAML / CSV

浏览器不限制数据文件格式。File System Access API 可以读写用户选中的任意文件；扩展名和 MIME 类型只是选择器提示，不是权限边界。

真正的问题是：格式能不能表达任务树、依赖图、元数据和人类编辑需求。

| 格式 | 树/依赖表达 | 人类编辑 | AI 直接编辑 | Excel 友好 | 单文件 | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| JSON | 好 | 好 | 最好 | 差 | 是 | 最适合 canonical 数据 |
| YAML | 好 | 最好（支持注释） | 中（缩进/类型敏感） | 差 | 是 | 适合人类维护的 canonical 数据 |
| CSV | 差（扁平表） | 好（表格工具） | 差 | 最好 | 需要编码或拆文件 | 更适合导入/导出 |

### 10.1 CSV 作为 canonical 的两种形态

**单文件 + 编码列**：

```csv
id,key,title,type,parentId,order,status,progress,start,end,durationDays,dependsOn,priority,tags,notes
t-req,REQ,需求确认,task,,1,done,100,2026-12-01,2026-12-02,,,,P1,,
t-design,DESIGN,完成视觉稿,task,t-plan,1,doing,60,2026-12-03,,3,t-req:FS,P1,design|web,
```

这种写法能跑，但 `dependsOn`、`tags` 等字段需要自定义编码，解析和校验逻辑会变复杂。

**多文件**：

```text
project.csv       # schemaVersion / revision / updatedAt / project 元数据
tasks.csv         # 任务
dependencies.csv  # taskId / dependsOnTaskId / type / lagDays
```

这种结构更干净，但需要用户授权文件夹、读写多个文件，并处理多文件原子写入和冲突。它已经不再是“一个数据文件”。

### 10.2 CSV 的主要风险

- 所有值都是字符串，日期、数字、布尔值和进度都要自行解析和校验；
- 逗号、引号、换行、BOM 和不同区域的分隔符容易破坏 round-trip；
- 在 Excel 中打开时可能出现公式注入（以 `= + - @` 开头的单元格）；
- 没有标准的位置放 `schemaVersion`、`revision`、`updatedAt` 和注释；
- 任务树和多对多依赖只能靠编码列或多个文件表达；
- 人类和 Agent 修改时，错误比 JSON/YAML 更难被结构校验提前发现。

### 10.3 建议

- **canonical 数据用 JSON 或 YAML**；
- **CSV 作为 Excel 导入/导出格式**，而不是唯一数据源；
- 如果 CSV 编辑是核心需求，单独定义严格的扁平 schema，并接受“树/依赖需要编码列或多文件”的代价；
- 不建议为了 CSV 而把完整 Gantt 数据模型降级成一张宽表。

### 10.4 AI 直接编辑时怎么选

如果 Agent 是直接生成/修改文件文本，**JSON 通常更稳**：

- 语法严格，`JSON.parse` 是浏览器原生能力；
- 结构校验、JSON Schema、Zod、`jq` 等工具链更统一；
- 2 空格缩进 + 固定字段顺序时，diff 稳定，容易只改一个任务；
- 没有隐式类型、缩进层级和 alias 展开问题。

YAML 的优势是：

- 支持注释，适合人类写说明；
- 多行备注可以用 `|` / `>`，比 JSON 的 `\n` 更好读；
- 文件更短，长篇数据更省 token。

但 YAML 对 AI 直接编辑更危险：

- 缩进错一层，语义就变了；
- 日期、版本号、布尔值可能被隐式转换；
- 注释和格式只有在使用 Document/CST API 时才可能保留；
- 复杂层级和长列表更容易产生“看起来对、解析错”的结果。

建议：

1. **canonical 用 JSON**；
2. 需要人类注释时，提供 YAML/Markdown 导出，或让 Agent 通过 `jq`/脚本修改，而不是裸写文本；
3. 如果人类手动编辑频率远高于 AI，且注释是刚需，再选 YAML；
4. 不推荐 JSON5/JSONC 作为 canonical，因为浏览器原生 `JSON.parse` 不接受注释和尾随逗号。


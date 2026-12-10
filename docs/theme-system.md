# 配色系统

> 目标：颜色只在一处定义，组件只消费语义变量；状态、类型、优先级互不抢色。

## 1. 文件分工

| 文件 | 职责 |
| --- | --- |
| `src/theme.css` | 所有配色 token、浅色/深色、海蓝/森林/日落三套方案 |
| `src/styles.css` | 布局、组件样式和 DHTMLX 映射，只引用语义变量，不写具体色值 |
| `src/main.ts` | 切换 `data-palette`、持久化到 `localStorage` |

颜色不直接写在 `styles.css` 的组件规则里。新增组件时使用 `var(--status-doing)` 这类语义变量，而不是 `#2563eb`。

## 2. 两个 HTML 属性

```html
<html lang="zh-CN" data-theme="dark" data-palette="forest">
```

- `data-theme`：`light` 或 `dark`。
- `data-palette`：`ocean`、`forest` 或 `sunset`。

两套属性组合由 `theme.css` 解析：

```text
ocean  + light
ocean  + dark
forest + light
forest + dark
sunset + light
sunset + dark
```

## 3. 语义 token

### 状态

| Token | 用途 |
| --- | --- |
| `--status-todo` | 甘特条填充、图例色块 |
| `--status-todo-ink` | 状态徽标文字 |
| `--status-todo-soft` | 状态徽标背景 |
| `--status-doing` / `--status-blocked` / `--status-done` | 同上 |

### 类型

| Token | 用途 |
| --- | --- |
| `--type-summary` | 汇总条填充、汇总图例 |
| `--type-summary-ink` | 汇总 badge 文字 |
| `--type-summary-soft` | 汇总 badge / 行背景 |
| `--type-milestone` | 里程碑菱形填充 |
| `--type-milestone-ink` | 里程碑 badge 文字 |
| `--type-milestone-soft` | 里程碑 badge 背景 |

### 优先级

`--priority-p0` 到 `--priority-p3`，以及对应的 `--priority-p*-soft`。优先级只用于徽标，不参与甘特条填充。

### 界面

`--bg`、`--surface`、`--surface-2`、`--surface-3`、`--text`、`--muted`、`--border`、`--accent`、`--danger`、`--success`、`--warning` 等。

## 4. 类型与状态的分工

```text
普通任务：状态色实心条
汇总任务：type-summary 结构色 + 左侧状态色圆点
里程碑：type-milestone 菱形 + 状态色描边
```

这样汇总条不会和“进行中”任务共用蓝色；状态圆点保留状态信息，但不会让整条汇总条变成状态色。里程碑仍能通过描边看出受阻/完成等状态。

## 5. 三套方案

| ID | 名称 | 进行中 | 受阻 | 已完成 | 汇总 | 里程碑 |
| --- | --- | --- | --- | --- | --- | --- |
| `ocean` | 海蓝 | 蓝 | 红 | 绿 | 深灰蓝 | 琥珀 |
| `forest` | 森林 | 青绿 | 玫红 | 森林绿 | 深灰 | 黄褐 |
| `sunset` | 日落 | 暖橙 | 玫红 | 橄榄绿 | 暖灰 | 紫 |

每套都有独立的浅色和深色版本，包括背景、表面、边框、强调色、状态、类型和优先级。

## 6. 切换与持久化

- 入口：顶部“更多”→“配色方案”。
- 保存在 `localStorage` 的 `mpm-palette`。
- 切换只改 `data-palette`，所有视图通过 CSS 变量即时更新。
- DHTMLX 甘特通过 `styles.css` 里的 `--dhx-gantt-*` 映射使用同一套 token。

## 7. 新增一套配色

1. 在 `src/theme.css` 增加 `:root[data-palette="new-id"]` 浅色块；
2. 增加 `:root[data-palette="new-id"][data-theme="dark"]` 深色块；
3. 在 `src/main.ts` 的 `PaletteId` 加入新 ID；
4. 在 `index.html` 的配色菜单加入按钮；
5. 在 `styles.css` 的 `.palette-dot` 增加预览渐变色；
6. 跑 `npm run build` 和 `npm run test:smoke`。

## 8. 可访问性

- 状态不只靠颜色：看板有文字列名，列表有状态选择器，甘特有图例和网格文字。
- 汇总用结构和底边，里程碑用菱形和描边，避免只靠颜色区分类型。
- 深色模式下状态条使用更深的填充，保证白字对比度；徽标文字使用独立的 `*-ink` token。
- 后续可给受阻条增加斜纹、给已完成条增加完成标记，进一步降低色觉依赖。

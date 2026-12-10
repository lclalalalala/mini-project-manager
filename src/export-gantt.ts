import XLSX from "xlsx-js-style";
import type { CellStyle, Range, WorkSheet } from "xlsx-js-style";
import type { ProjectDocument, ProjectTask, TaskStatus, TaskType } from "./types";
import { STATUS_LABELS, TYPE_LABELS } from "./types";
import { addDays, daysInclusive, parseISODate, todayISO, workingDaysInclusive } from "./model/date";
import { effectiveDuration } from "./model/summary";

const INFO_HEADERS = ["任务", "负责人", "类型", "状态", "开始", "结束", "自然日", "工作日", "进度"];
const DATE_COL_START = INFO_HEADERS.length;
const FONT_NAME = "Microsoft YaHei";
const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

const COLORS = {
  text: "FF172033",
  muted: "FF6B7488",
  border: "FFDDE4EE",
  surface: "FFFFFFFF",
  surfaceAlt: "FFF8FAFC",
  header: "FFF1F5F9",
  weekend: "FFF1F5F9",
  today: "FFFEF2F2",
  todayHeader: "FFFECACA",
  todayInk: "FFB91C1C",
  title: "FF1D4ED8",
  legendNote: "FF475569"
};

const STATUS_THEMES: Record<TaskStatus, { fill: string; soft: string; ink: string }> = {
  todo: { fill: "FF64748B", soft: "FFF1F5F9", ink: "FF475569" },
  doing: { fill: "FF2563EB", soft: "FFE8EFFF", ink: "FF1D4ED8" },
  blocked: { fill: "FFDC2626", soft: "FFFEF2F2", ink: "FFB91C1C" },
  done: { fill: "FF15803D", soft: "FFECFDF3", ink: "FF15803D" }
};

const TYPE_THEMES: Record<Exclude<TaskType, "task">, { fill: string; soft: string; ink: string }> = {
  summary: { fill: "FF475569", soft: "FFE2E8F0", ink: "FF334155" },
  milestone: { fill: "FFB45309", soft: "FFFEF3C7", ink: "FF92400E" }
};

const BORDER = {
  top: { style: "thin" as const, color: { rgb: COLORS.border } },
  right: { style: "thin" as const, color: { rgb: COLORS.border } },
  bottom: { style: "thin" as const, color: { rgb: COLORS.border } },
  left: { style: "thin" as const, color: { rgb: COLORS.border } }
};

const BASE_FONT = {
  name: FONT_NAME,
  sz: 10,
  color: { rgb: COLORS.text }
};

const INFO_CELL: CellStyle = {
  font: BASE_FONT,
  alignment: { vertical: "center" },
  border: BORDER
};

const HEADER_CELL: CellStyle = {
  font: { ...BASE_FONT, bold: true, color: { rgb: COLORS.legendNote } },
  fill: { patternType: "solid", fgColor: { rgb: COLORS.header } },
  alignment: { horizontal: "center", vertical: "center" },
  border: BORDER
};

const TITLE_CELL: CellStyle = {
  font: { name: FONT_NAME, sz: 16, bold: true, color: { rgb: "FFFFFFFF" } },
  fill: { patternType: "solid", fgColor: { rgb: COLORS.title } },
  alignment: { horizontal: "left", vertical: "center" }
};

const META_CELL: CellStyle = {
  font: { name: FONT_NAME, sz: 9, color: { rgb: COLORS.muted } },
  fill: { patternType: "solid", fgColor: { rgb: COLORS.surfaceAlt } },
  alignment: { horizontal: "left", vertical: "center" }
};

const LEGEND_LABEL: CellStyle = {
  font: { ...BASE_FONT, bold: true },
  alignment: { horizontal: "center", vertical: "center" },
  border: BORDER
};

const LEGEND_NOTE: CellStyle = {
  font: { ...BASE_FONT, sz: 9, color: { rgb: COLORS.muted } },
  alignment: { horizontal: "left", vertical: "center" },
  border: BORDER
};

interface GanttLayout {
  start: string;
  end: string;
  days: string[];
  totalColumns: number;
}

export function buildGanttSheet(document: ProjectDocument): WorkSheet {
  const layout = buildLayout(document.tasks);
  if (!layout) return buildEmptySheet(document);

  const sheet: WorkSheet = {};
  const merges: Range[] = [];
  const lastColumn = layout.totalColumns - 1;
  const title = `${document.project.title} · 甘特图`;
  const meta = `更新于 ${document.updatedAt}  ·  日期范围 ${layout.start} 至 ${layout.end}  ·  按自然日展开`;

  setCell(sheet, 0, 0, title, TITLE_CELL);
  merges.push(range(0, 0, 0, lastColumn));

  setCell(sheet, 1, 0, meta, META_CELL);
  merges.push(range(1, 0, 1, lastColumn));

  setCell(sheet, 2, 0, "图例", LEGEND_LABEL);
  const legendItems: Array<[string, string]> = [
    ["待办", STATUS_THEMES.todo.fill],
    ["进行中", STATUS_THEMES.doing.fill],
    ["受阻", STATUS_THEMES.blocked.fill],
    ["已完成", STATUS_THEMES.done.fill],
    ["汇总", TYPE_THEMES.summary.fill],
    ["里程碑", TYPE_THEMES.milestone.fill]
  ];
  legendItems.forEach(([label, fill], index) => {
    setCell(sheet, 2, index + 1, label, legendCell(fill));
  });
  setCell(sheet, 2, 7, "单元格颜色对应任务状态；汇总与里程碑使用独立类型色。", LEGEND_NOTE);
  merges.push(range(2, 7, 2, lastColumn));

  INFO_HEADERS.forEach((header, column) => {
    setCell(sheet, 3, column, header, HEADER_CELL);
    merges.push(range(3, column, 4, column));
  });

  const monthGroups = groupMonths(layout.days);
  for (const group of monthGroups) {
    const startColumn = DATE_COL_START + group.startIndex;
    setCell(sheet, 3, startColumn, group.label, HEADER_CELL);
    if (group.endIndex > group.startIndex) {
      merges.push(range(3, startColumn, 3, DATE_COL_START + group.endIndex));
    }
  }

  layout.days.forEach((iso, index) => {
    setCell(sheet, 4, DATE_COL_START + index, dayLabel(iso), dayHeaderStyle(iso));
  });

  const depths = taskDepths(document.tasks);
  const rowStyles = layout.days.map((iso) => calendarStyle(iso));

  document.tasks.forEach((task, taskIndex) => {
    const row = 5 + taskIndex;
    const depth = depths.get(task.id) ?? 0;
    const indent = "  ".repeat(depth);
    const titlePrefix = task.type === "milestone" ? "◆ " : "";
    const titleStyle = task.type === "summary" ? { ...INFO_CELL, font: { ...BASE_FONT, bold: true } } : INFO_CELL;

    setCell(sheet, row, 0, `${indent}${titlePrefix}${task.title}`, titleStyle);
    setCell(sheet, row, 1, task.assignee ?? "", INFO_CELL);
    setCell(sheet, row, 2, TYPE_LABELS[task.type], typeStyle(task));
    setCell(sheet, row, 3, STATUS_LABELS[task.status], statusStyle(task.status));
    setCell(sheet, row, 4, task.start ?? "", INFO_CELL);
    setCell(sheet, row, 5, task.end ?? "", INFO_CELL);
    setCell(sheet, row, 6, durationCell(task), numericInfoStyle());
    setCell(sheet, row, 7, workingDaysCell(task), numericInfoStyle());
    setCell(sheet, row, 8, task.progress / 100, { ...INFO_CELL, numFmt: "0%" });

    layout.days.forEach((iso, index) => {
      setCell(sheet, row, DATE_COL_START + index, "", rowStyles[index] ?? calendarStyle(iso));
    });

    const bar = taskBar(task, layout);
    if (!bar) return;

    const barRange = range(row, bar.startColumn, row, bar.endColumn);
    if (bar.endColumn > bar.startColumn) merges.push(barRange);
    const style = barStyle(barFill(task));
    for (let column = bar.startColumn; column <= bar.endColumn; column += 1) {
      setCell(sheet, row, column, task.type === "milestone" && column === bar.startColumn ? "◆" : "", style);
    }
  });

  const lastRow = 4 + document.tasks.length;
  sheet["!ref"] = XLSX.utils.encode_range(range(0, 0, lastRow, lastColumn));
  sheet["!merges"] = merges;
  sheet["!cols"] = [
    { wch: 34 },
    { wch: 12 },
    { wch: 9 },
    { wch: 10 },
    { wch: 11 },
    { wch: 11 },
    { wch: 8 },
    { wch: 8 },
    { wch: 8 },
    ...layout.days.map(() => ({ wch: 5 }))
  ];
  sheet["!rows"] = [
    { hpt: 30 },
    { hpt: 20 },
    { hpt: 22 },
    { hpt: 22 },
    { hpt: 24 },
    ...document.tasks.map(() => ({ hpt: 22 }))
  ];
  sheet["!margins"] = { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 };

  return sheet;
}

function buildEmptySheet(document: ProjectDocument): WorkSheet {
  const sheet: WorkSheet = {};
  setCell(sheet, 0, 0, `${document.project.title} · 甘特图`, TITLE_CELL);
  setCell(sheet, 1, 0, "当前没有带开始和结束日期的任务，暂时无法生成日期轴。", META_CELL);
  sheet["!ref"] = "A1:A2";
  sheet["!merges"] = [];
  sheet["!cols"] = [{ wch: 48 }];
  sheet["!rows"] = [{ hpt: 30 }, { hpt: 22 }];
  return sheet;
}

function buildLayout(tasks: ProjectTask[]): GanttLayout | null {
  const starts: string[] = [];
  const ends: string[] = [];

  for (const task of tasks) {
    const start = validDate(task.start);
    if (!start) continue;
    const end = validDate(task.end) ?? start;
    starts.push(start);
    ends.push(end);
  }

  if (!starts.length || !ends.length) return null;

  const start = starts.sort()[0];
  const end = ends.sort().at(-1);
  if (!start || !end) return null;

  const dayCount = daysInclusive(start, end);
  const days: string[] = [];
  for (let index = 0; index < dayCount; index += 1) {
    days.push(addDays(start, index));
  }

  return { start, end, days, totalColumns: DATE_COL_START + days.length };
}

function taskBar(task: ProjectTask, layout: GanttLayout): { startColumn: number; endColumn: number } | null {
  const start = validDate(task.start);
  if (!start) return null;
  const rawEnd = task.type === "milestone" ? start : validDate(task.end) ?? start;
  const end = rawEnd < start ? start : rawEnd;
  const startOffset = daysInclusive(layout.start, start) - 1;
  const endOffset = daysInclusive(layout.start, end) - 1;
  if (startOffset < 0 || endOffset < 0 || startOffset >= layout.days.length) return null;

  return {
    startColumn: DATE_COL_START + startOffset,
    endColumn: DATE_COL_START + Math.min(endOffset, layout.days.length - 1)
  };
}

function taskDepths(tasks: ProjectTask[]): Map<string, number> {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const depths = new Map<string, number>();
  for (const task of tasks) {
    let depth = 0;
    let parentId = task.parentId;
    const seen = new Set<string>();
    while (parentId && !seen.has(parentId)) {
      seen.add(parentId);
      const parent = byId.get(parentId);
      if (!parent) break;
      depth += 1;
      parentId = parent.parentId;
    }
    depths.set(task.id, depth);
  }
  return depths;
}

function groupMonths(days: string[]): Array<{ startIndex: number; endIndex: number; label: string }> {
  const groups: Array<{ startIndex: number; endIndex: number; label: string }> = [];
  days.forEach((iso, index) => {
    const date = parseISODate(iso);
    if (!date) return;
    const key = `${date.getFullYear()}-${date.getMonth()}`;
    const label = `${date.getFullYear()}年${date.getMonth() + 1}月`;
    const last = groups.at(-1);
    const lastDate = last ? parseISODate(days[last.startIndex]) : null;
    if (last && lastDate && `${lastDate.getFullYear()}-${lastDate.getMonth()}` === key) {
      last.endIndex = index;
    } else {
      groups.push({ startIndex: index, endIndex: index, label });
    }
  });
  return groups;
}

function dayLabel(iso: string): string {
  const date = parseISODate(iso);
  return date ? `${date.getDate()} ${WEEKDAYS[date.getDay()]}` : "";
}

function dayHeaderStyle(iso: string): CellStyle {
  const date = parseISODate(iso);
  const weekend = date?.getDay() === 0 || date?.getDay() === 6;
  const today = iso === todayISO();
  return {
    font: {
      name: FONT_NAME,
      sz: 8,
      bold: today,
      color: { rgb: today ? COLORS.todayInk : COLORS.muted }
    },
    fill: {
      patternType: "solid",
      fgColor: { rgb: today ? COLORS.todayHeader : weekend ? COLORS.weekend : COLORS.header }
    },
    alignment: { horizontal: "center", vertical: "center" },
    border: BORDER
  };
}

function calendarStyle(iso: string): CellStyle {
  const date = parseISODate(iso);
  const weekend = date?.getDay() === 0 || date?.getDay() === 6;
  const today = iso === todayISO();
  return {
    fill: {
      patternType: "solid",
      fgColor: { rgb: today ? COLORS.today : weekend ? COLORS.surfaceAlt : COLORS.surface }
    },
    border: BORDER,
    alignment: { vertical: "center" }
  };
}

function barFill(task: ProjectTask): string {
  if (task.type === "summary") return TYPE_THEMES.summary.fill;
  if (task.type === "milestone") return TYPE_THEMES.milestone.fill;
  return STATUS_THEMES[task.status].fill;
}

function barStyle(fill: string): CellStyle {
  return {
    fill: { patternType: "solid", fgColor: { rgb: fill } },
    font: { name: FONT_NAME, sz: 10, bold: true, color: { rgb: "FFFFFFFF" } },
    alignment: { horizontal: "center", vertical: "center" }
  };
}

function legendCell(fill: string): CellStyle {
  return {
    font: { ...BASE_FONT, bold: true, color: { rgb: "FFFFFFFF" } },
    fill: { patternType: "solid", fgColor: { rgb: fill } },
    alignment: { horizontal: "center", vertical: "center" },
    border: BORDER
  };
}

function statusStyle(status: TaskStatus): CellStyle {
  const theme = STATUS_THEMES[status];
  return {
    font: { ...BASE_FONT, bold: true, color: { rgb: theme.ink } },
    fill: { patternType: "solid", fgColor: { rgb: theme.soft } },
    alignment: { vertical: "center" },
    border: BORDER
  };
}

function typeStyle(task: ProjectTask): CellStyle {
  if (task.type === "task") return INFO_CELL;
  const theme = TYPE_THEMES[task.type];
  return {
    font: { ...BASE_FONT, bold: true, color: { rgb: theme.ink } },
    fill: { patternType: "solid", fgColor: { rgb: theme.soft } },
    alignment: { vertical: "center" },
    border: BORDER
  };
}

function numericInfoStyle(): CellStyle {
  return { ...INFO_CELL, alignment: { horizontal: "center", vertical: "center" } };
}

function durationCell(task: ProjectTask): number | string {
  if (!task.start && !task.end) return "";
  return effectiveDuration(task);
}

function workingDaysCell(task: ProjectTask): number | string {
  if (!task.start || !task.end) return "";
  return workingDaysInclusive(task.start, task.end);
}

function validDate(value: string | undefined): string | null {
  return value && parseISODate(value) ? value : null;
}

function range(startRow: number, startColumn: number, endRow: number, endColumn: number): Range {
  return {
    s: { r: startRow, c: startColumn },
    e: { r: endRow, c: endColumn }
  };
}

function setCell(sheet: WorkSheet, row: number, column: number, value: string | number, style: CellStyle): void {
  const address = XLSX.utils.encode_cell({ r: row, c: column });
  if (typeof value === "number") {
    sheet[address] = { t: "n", v: value, s: style };
  } else {
    sheet[address] = { t: "s", v: safeText(value), s: style };
  }
}

function safeText(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

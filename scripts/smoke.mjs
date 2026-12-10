import { chromium } from "playwright";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const appUrl = pathToFileURL(fileURLToPath(new URL("../dist/project-manager.html", import.meta.url))).href;
const samplePath = fileURLToPath(new URL("../examples/demo-project.json", import.meta.url));
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 960 },
  acceptDownloads: true
});
await context.addInitScript(() => {
  Object.defineProperty(window, "showSaveFilePicker", { value: undefined, configurable: true });
});
const page = await context.newPage();
const requests = [];
const errors = [];
const downloads = await mkdtemp(join(tmpdir(), "mpm-smoke-"));

page.on("request", (request) => requests.push(request.url()));
page.on("console", (message) => {
  if (message.type() === "error") errors.push(`console: ${message.text()}`);
});
page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));

try {
  await page.goto(appUrl, { waitUntil: "load" });
  await page.locator("#welcome").waitFor({ state: "visible" });
  await page.locator("#welcome-demo").click();
  await page.locator("#workspace").waitFor({ state: "visible" });
  await page.waitForFunction(() => document.querySelectorAll(".task-table tbody tr").length >= 7);

  const projectTitle = await page.locator("#project-title").textContent();
  if (!projectTitle?.includes("官网改版")) throw new Error("demo project title missing");
  const workingText = await page.locator(".task-table").textContent();
  if (!workingText?.includes("工作日")) throw new Error("working-day annotation missing");
  if (!workingText.includes("项目组")) throw new Error("assignee missing from task list");

  await page.locator("tr[data-row-id='demo-design'] .task-title-button").click();
  const assigneeValue = await page.locator("#task-assignee-input").inputValue();
  if (assigneeValue !== "设计组") throw new Error(`assignee not loaded in task form: ${assigneeValue}`);
  await page.locator("#task-dialog [data-close-dialog]").click();

  await page.locator("#add-task-button").click();
  await page.locator("#task-title-input").fill("Smoke 新任务");
  await page.locator("#task-form button[type='submit']").click();
  await page.waitForFunction(() => document.body.textContent?.includes("Smoke 新任务"));

  await page.locator("[data-view='board']").click();
  await page.locator(".board-column").first().waitFor({ state: "visible" });
  const columns = await page.locator(".board-column").count();
  if (columns !== 4) throw new Error(`expected 4 board columns, got ${columns}`);
  await page.locator(".task-card").first().locator("select[data-action='status']").selectOption("done");
  await page.waitForTimeout(200);

  await page.locator("[data-view='gantt']").click();
  await page.locator(".gantt_container").waitFor({ state: "visible" });
  await page.waitForFunction(() => document.querySelectorAll(".gantt_task_line").length >= 7);
  const links = await page.locator(".gantt_task_link").count();
  if (links < 1) throw new Error("gantt dependency links missing");
  for (const status of ["todo", "doing", "blocked", "done"]) {
    const count = await page.locator(`.gantt_task_line.mpm-status-${status}`).count();
    if (!count) throw new Error(`gantt status color class missing: ${status}`);
  }
  const barColors = await page.evaluate(() => {
    const summary = document.querySelector(".gantt_task_line.gantt_project");
    const doing = [...document.querySelectorAll(".gantt_task_line.mpm-status-doing")]
      .find((element) => !element.classList.contains("gantt_project"));
    return {
      summary: summary ? getComputedStyle(summary).backgroundColor : "",
      doing: doing ? getComputedStyle(doing).backgroundColor : ""
    };
  });
  if (!barColors.summary || !barColors.doing) throw new Error("gantt bar color check failed");
  if (barColors.summary === barColors.doing) throw new Error("summary bar shares the doing-task color");
  const todayLine = await page.locator(".mpm-today-line").evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const rows = document.querySelectorAll(".gantt_data_area .gantt_task_row");
    const lastRow = rows[rows.length - 1]?.getBoundingClientRect();
    const todayCell = document.querySelector(".gantt_task_cell.mpm-today-cell")?.getBoundingClientRect();
    return {
      width: rect.width,
      height: rect.height,
      center: rect.left + rect.width / 2,
      bottom: rect.bottom,
      lastRowBottom: lastRow?.bottom ?? 0,
      todayCellCenter: todayCell ? todayCell.left + todayCell.width / 2 : 0,
      background: getComputedStyle(element).backgroundColor
    };
  });
  if (todayLine.width <= 0 || todayLine.height <= 0 || todayLine.background === "rgba(0, 0, 0, 0)") {
    throw new Error("gantt today line is not visible");
  }
  if (Math.abs(todayLine.bottom - todayLine.lastRowBottom) > 2) {
    throw new Error("gantt today line does not end at the last task row");
  }
  if (!todayLine.todayCellCenter || Math.abs(todayLine.center - todayLine.todayCellCenter) > 1) {
    throw new Error("gantt today line is not centered in today's column");
  }
  const ganttText = await page.locator(".gantt_container").textContent();
  if (!ganttText?.includes("设计组")) throw new Error("assignee missing from gantt grid");

  const themeBefore = await page.locator("html").getAttribute("data-theme");
  await page.locator("#theme-button").click();
  const themeAfter = await page.locator("html").getAttribute("data-theme");
  if (themeBefore === themeAfter) throw new Error("theme toggle did not change theme");

  await page.locator("#more-button").click();
  await page.locator("[data-menu-palette='forest']").click();
  if (await page.locator("html").getAttribute("data-palette") !== "forest") throw new Error("palette switch failed");
  await page.locator("#more-button").click();
  await page.locator("[data-menu-palette='ocean']").click();
  if (await page.locator("html").getAttribute("data-palette") !== "ocean") throw new Error("palette reset failed");

  await page.locator("[data-view='list']").click();
  const dateBeforeDrag = await page.locator("tr[data-row-id='demo-design'] .date-cell").textContent();
  await page.locator("[data-view='gantt']").click();
  await page.waitForSelector(".gantt_task_line");
  const dragBar = page.locator(".gantt_task_line", { hasText: "视觉稿与组件规范" });
  const dragBox = await dragBar.boundingBox();
  await dragBar.hover();
  await page.waitForTimeout(200);
  const handles = await dragBar.evaluate((element) =>
    [...element.querySelectorAll(".gantt_task_drag")].map((handle) => ({
      display: getComputedStyle(handle).display,
      opacity: getComputedStyle(handle).opacity
    }))
  );
  if (handles.length !== 2 || handles.some((handle) => handle.display !== "block" || handle.opacity !== "1")) {
    throw new Error("gantt resize handles are not visible on hover");
  }
  await page.mouse.move(dragBox.x + dragBox.width / 2, dragBox.y + dragBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(dragBox.x + dragBox.width / 2 + 40, dragBox.y + dragBox.height / 2, { steps: 8 });
  await page.waitForTimeout(120);
  const dragTooltip = await page.locator(".gantt-drag-tooltip").evaluate((element) => ({
    hidden: element.hidden,
    text: element.textContent ?? ""
  }));
  if (dragTooltip.hidden || !dragTooltip.text.includes("自然日") || !dragTooltip.text.includes("工作日")) {
    throw new Error("gantt drag tooltip missing duration details");
  }
  await page.mouse.up();
  await page.waitForTimeout(400);
  if (!(await page.locator(".gantt-drag-tooltip").evaluate((element) => element.hidden))) {
    throw new Error("gantt drag tooltip did not hide");
  }
  if (await page.locator("#task-dialog[open]").count()) throw new Error("drag opened task dialog");
  await page.locator("[data-view='list']").click();
  const dateAfterDrag = await page.locator("tr[data-row-id='demo-design'] .date-cell").textContent();
  if (dateBeforeDrag === dateAfterDrag) throw new Error("gantt drag did not update task dates");

  await page.locator("#more-button").click();
  const csvDownloadPromise = page.waitForEvent("download");
  await page.locator("[data-menu-action='export-csv']").click();
  const csvDownload = await csvDownloadPromise;
  const csvPath = join(downloads, "export.csv");
  await csvDownload.saveAs(csvPath);
  const csv = await readFile(csvPath, "utf8");
  if (!csv.startsWith("\uFEFF")) throw new Error("CSV missing UTF-8 BOM");
  if (!csv.includes("dependsOn")) throw new Error("CSV missing dependency column");
  if (!csv.includes("assignee")) throw new Error("CSV missing assignee column");
  if (!csv.includes("设计组")) throw new Error("CSV missing assignee value");

  await page.locator("#more-button").click();
  const xlsxDownloadPromise = page.waitForEvent("download");
  await page.locator("[data-menu-action='export-xlsx']").click();
  const xlsxDownload = await xlsxDownloadPromise;
  const xlsxPath = join(downloads, "export.xlsx");
  await xlsxDownload.saveAs(xlsxPath);
  const xlsx = await readFile(xlsxPath);
  if (xlsx.length < 1000) throw new Error("XLSX export is unexpectedly small");

  const fileContext = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    acceptDownloads: true
  });
  await fileContext.addInitScript(() => {
    Object.defineProperty(window, "showOpenFilePicker", { value: undefined, configurable: true });
    Object.defineProperty(window, "showSaveFilePicker", { value: undefined, configurable: true });
  });
  const filePage = await fileContext.newPage();
  filePage.on("request", (request) => requests.push(request.url()));
  filePage.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  filePage.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  await filePage.goto(appUrl, { waitUntil: "load" });
  await filePage.locator("#welcome-open").click();
  await filePage.waitForTimeout(500);
  await filePage.locator("#file-input").setInputFiles(samplePath);
  await filePage.waitForFunction(() => document.querySelector("#file-name")?.textContent?.includes("demo-project.json"));
  await filePage.locator("[data-view='list']").click();
  await filePage.waitForFunction(() => document.querySelectorAll(".task-table tbody tr").length === 7);

  await filePage.locator("tr[data-row-id='demo-website'] [data-action='delete']").click();
  await filePage.locator("#confirm-dialog [data-confirm-ok]").click();
  await filePage.waitForFunction(() => document.querySelectorAll(".task-table tbody tr").length === 1);

  const saveDownloadPromise = filePage.waitForEvent("download");
  await filePage.locator("#save-button").click();
  const saveDownload = await saveDownloadPromise;
  const savedPath = join(downloads, "saved.json");
  await saveDownload.saveAs(savedPath);
  const saved = JSON.parse(await readFile(savedPath, "utf8"));
  if (saved.revision !== 2) throw new Error(`expected saved revision 2, got ${saved.revision}`);
  if (saved.tasks.length !== 1) throw new Error(`cascade delete left ${saved.tasks.length} tasks`);
  if (saved.tasks[0].dependsOn.length !== 0) throw new Error("cascade delete left dangling dependencies");

  const external = requests.filter((url) => /^https?:/i.test(url));
  if (external.length) throw new Error(`external network requests: ${external.join(", ")}`);
  if (errors.length) throw new Error(errors.join("\n"));

  console.log(JSON.stringify({
    ok: true,
    appUrl,
    taskRows: 8,
    cascadeDeleteRemaining: saved.tasks.length,
    ganttLinks: links,
    csvBytes: Buffer.byteLength(csv),
    xlsxBytes: xlsx.length,
    requests: requests.length,
    externalRequests: external.length
  }, null, 2));
} catch (error) {
  await page.screenshot({ path: join(tmpdir(), "mpm-smoke-failure.png"), fullPage: true });
  console.error(error);
  console.error("console/page errors:", errors);
  process.exitCode = 1;
} finally {
  await browser.close();
}

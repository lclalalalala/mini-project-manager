import { chromium } from "playwright";
import XLSX from "xlsx-js-style";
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
  if (await page.locator("html").getAttribute("data-palette") !== "ocean") {
    throw new Error("default palette is not ocean");
  }
  const embeddedLicenses = await page.evaluate(() => {
    const node = document.getElementById("mini-pm-licenses");
    if (!node?.textContent) return null;
    try {
      return JSON.parse(node.textContent);
    } catch {
      return null;
    }
  });
  if (!embeddedLicenses?.notices?.includes("Runtime dependencies")) {
    throw new Error("embedded third-party notices missing");
  }
  if (embeddedLicenses.licenses?.length !== 4) {
    throw new Error(`expected 4 embedded licenses, got ${embeddedLicenses.licenses?.length}`);
  }
  await page.locator("#licenses-button").click();
  await page.locator("#confirm-dialog[open]").waitFor({ state: "visible" });
  const licenseText = await page.locator("#confirm-dialog").textContent();
  if (!licenseText?.includes("完整许可证文本已内嵌")) {
    throw new Error("license dialog does not mention embedded full texts");
  }
  await page.locator("#confirm-dialog [data-confirm-ok]").click();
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

  await page.locator("tr[data-row-id='demo-req'] .task-title-button").click();
  await page.locator("#task-artifact-url-input").fill("javascript:alert(1)");
  await page.locator("#task-form button[type='submit']").click();
  await page.locator("#task-form-errors").waitFor({ state: "visible" });
  if (!(await page.locator("#task-form-errors").textContent())?.includes("产物链接格式")) {
    throw new Error("unsafe artifact URL was not rejected by the task form");
  }
  await page.locator("#task-artifact-url-input").fill("https://1drv.ms/example-requirements");
  await page.locator("#task-artifact-note-input").fill("需求规格说明");
  await page.locator("#task-form button[type='submit']").click();
  await page.waitForFunction(() =>
    document.querySelector("tr[data-row-id='demo-req'] .artifact-link")?.textContent?.includes("需求规格说明"));
  const artifactHref = await page.locator("tr[data-row-id='demo-req'] .artifact-link").getAttribute("href");
  if (artifactHref !== "https://1drv.ms/example-requirements") {
    throw new Error(`artifact link href mismatch: ${artifactHref}`);
  }
  const listHeaders = await page.locator(".task-table thead").textContent();
  if (!listHeaders?.includes("产物") || listHeaders.includes("标签")) {
    throw new Error("task list artifact column was not applied");
  }

  await page.locator("#add-task-button").click();
  await page.locator("#task-start-input").fill("2026-12-12");
  await page.locator("#task-start-input").dispatchEvent("change");
  await page.locator("#task-duration-input").fill("1");
  await page.locator("#task-duration-input").dispatchEvent("change");
  const workingDayEnd = await page.locator("#task-end-input").inputValue();
  const workingDayHint = await page.locator("#duration-hint").textContent();
  if (
    workingDayEnd !== "2026-12-14"
    || !workingDayHint?.includes("自然日 3 天")
    || !workingDayHint.includes("工作日 1 天")
  ) {
    throw new Error(`working-day duration did not sync calendar days: ${workingDayEnd} ${workingDayHint}`);
  }
  await page.locator("#task-dialog [data-close-dialog]").click();

  await page.locator("#add-task-button").click();
  await page.locator("#task-title-input").fill("Smoke 新任务");
  await page.locator("#task-form button[type='submit']").click();
  await page.waitForFunction(() => document.body.textContent?.includes("Smoke 新任务"));

  await page.locator("[data-view='board']").click();
  await page.locator(".board-column").first().waitFor({ state: "visible" });
  const columns = await page.locator(".board-column").count();
  if (columns !== 4) throw new Error(`expected 4 board columns, got ${columns}`);
  const doneArtifact = page.locator(
    ".board-cards[data-status='done'] .task-card[data-id='demo-req'] .artifact-link"
  );
  await doneArtifact.waitFor();
  if (!(await doneArtifact.textContent())?.includes("需求规格说明")) {
    throw new Error("completed board card is missing its artifact quick link");
  }
  await page.locator(".task-card").first().locator("select[data-action='status']").selectOption("done");
  await page.waitForTimeout(200);

  await page.locator("[data-view='gantt']").click();
  await page.locator(".gantt_container").waitFor({ state: "visible" });
  await page.waitForFunction(() => document.querySelectorAll(".gantt_task_line").length >= 7);
  if (await page.locator("[data-gantt-fullscreen]").count()) {
    throw new Error("gantt fullscreen entry should be removed");
  }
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
  const todayHighlight = await page.evaluate(() => {
    const todayCells = [...document.querySelectorAll(".gantt_task_cell.mpm-today-cell")];
    const todayScale = document.querySelector(".gantt_scale_cell.mpm-today-scale");
    return {
      lineCount: document.querySelectorAll(".mpm-today-line").length,
      cellCount: todayCells.length,
      cellBackground: todayCells[0] ? getComputedStyle(todayCells[0]).backgroundColor : "",
      scaleBackground: todayScale ? getComputedStyle(todayScale).backgroundColor : ""
    };
  });
  if (todayHighlight.lineCount !== 0) {
    throw new Error("gantt today line should be removed");
  }
  if (!todayHighlight.cellCount || todayHighlight.cellBackground === "rgba(0, 0, 0, 0)") {
    throw new Error("gantt today column is not highlighted");
  }
  if (!todayHighlight.scaleBackground || todayHighlight.scaleBackground === "rgba(0, 0, 0, 0)") {
    throw new Error("gantt today scale cell is not highlighted");
  }
  const ganttText = await page.locator(".gantt_container").textContent();
  if (!ganttText?.includes("设计组")) throw new Error("assignee missing from gantt grid");
  const hoverBar = page.locator(".gantt_task_line", { hasText: "视觉稿与组件规范" });
  const hoverBox = await hoverBar.boundingBox();
  if (!hoverBox) throw new Error("gantt hover task missing");
  await page.mouse.move(hoverBox.x + hoverBox.width / 2, hoverBox.y - 28, { steps: 4 });
  await page.mouse.move(hoverBox.x + hoverBox.width / 2, hoverBox.y + hoverBox.height / 2, { steps: 8 });
  await page.waitForFunction(() => {
    const tooltip = document.querySelector(".gantt_tooltip");
    return Boolean(
      tooltip
      && getComputedStyle(tooltip).display !== "none"
      && tooltip.textContent?.includes("自然日")
      && tooltip.textContent.includes("负责人")
    );
  });
  const hoverTooltipText = await page.locator(".gantt_tooltip").textContent();
  if (!hoverTooltipText?.includes("视觉稿与组件规范") || !hoverTooltipText.includes("工作日")) {
    throw new Error("gantt hover tooltip content missing");
  }
  await page.mouse.move(5, 5);
  await page.waitForTimeout(80);

  const linkPointerState = await page.evaluate(() => {
    const link = document.querySelector(".gantt_task_link");
    if (!link) return null;
    return {
      link: getComputedStyle(link).pointerEvents,
      descendants: [...link.querySelectorAll("*")].every(
        (element) => getComputedStyle(element).pointerEvents === "none"
      )
    };
  });
  if (!linkPointerState || linkPointerState.link !== "none" || !linkPointerState.descendants) {
    throw new Error("gantt dependency links should not capture pointer events");
  }

  await page.locator("[data-gantt-link-mode]").click();
  if (await page.locator("[data-gantt-link-mode]").getAttribute("aria-pressed") !== "true") {
    throw new Error("gantt link mode did not activate");
  }
  const linkHandle = page.locator('.gantt_task_line[data-task-id="demo-req"] .gantt_link_control.task_right div');
  const linkTarget = page.locator('.gantt_task_line[data-task-id="demo-launch"]');
  const linkHandleBox = await linkHandle.boundingBox();
  const linkTargetBox = await linkTarget.boundingBox();
  if (!linkHandleBox || !linkTargetBox) throw new Error("gantt link drag targets missing");
  await page.mouse.move(linkHandleBox.x + linkHandleBox.width / 2, linkHandleBox.y + linkHandleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(linkTargetBox.x + 8, linkTargetBox.y + linkTargetBox.height / 2, { steps: 24 });
  await page.mouse.up();
  await page.locator(".gantt-link-popover").waitFor({ state: "visible" });
  if (await page.locator("[data-link-type] option").count() !== 4) {
    throw new Error("gantt link popover is missing dependency types");
  }
  if (await page.locator("[data-link-type]").inputValue() !== "FS") {
    throw new Error("gantt link popover did not preselect FS");
  }
  await page.locator("[data-link-lag]").fill("2");
  await page.locator("[data-link-confirm]").click();
  await page.waitForFunction((count) => document.querySelectorAll(".gantt_task_link").length > count, links);
  const addedLink = await page.evaluate(() =>
    window.gantt.getLinks().find((link) =>
      String(link.source) === "demo-req"
      && String(link.target) === "demo-launch"
      && String(link.type) === "0"));
  if (!addedLink || addedLink.lag !== 2) {
    throw new Error(`gantt link mode did not persist the dependency: ${JSON.stringify(addedLink)}`);
  }
  const addedLinkNode = page.locator('.gantt_task_link[link_id="demo-launch::demo-req::FS"]');
  if (await addedLinkNode.evaluate((element) => getComputedStyle(element).cursor) !== "pointer") {
    throw new Error("existing gantt link does not become clickable in link mode");
  }
  const linkPoint = await addedLinkNode.evaluate((element) => {
    for (const wrapper of element.querySelectorAll(".gantt_line_wrapper")) {
      const rect = wrapper.getBoundingClientRect();
      const points = [
        [rect.left + rect.width / 2, rect.top + rect.height / 2],
        [rect.left + rect.width * 0.25, rect.top + rect.height / 2],
        [rect.left + rect.width * 0.75, rect.top + rect.height / 2],
        [rect.left + rect.width / 2, rect.top + rect.height * 0.25],
        [rect.left + rect.width / 2, rect.top + rect.height * 0.75]
      ];
      const match = points.find(([x, y]) =>
        document.elementFromPoint(x, y)?.closest(".gantt_task_link") === element);
      if (match) return { x: match[0], y: match[1] };
    }
    return null;
  });
  if (!linkPoint) throw new Error("no clickable point found on gantt link");
  await page.mouse.move(linkPoint.x, linkPoint.y);
  await page.mouse.click(linkPoint.x, linkPoint.y);
  await page.locator("#confirm-dialog[open]").waitFor({ state: "visible" });
  const removeLinkText = await page.locator("#confirm-dialog").textContent();
  if (!removeLinkText?.includes("删除依赖关系") || !removeLinkText.includes("需求与范围")) {
    throw new Error(`gantt link deletion confirmation is missing context: ${removeLinkText}`);
  }
  await page.locator("#confirm-dialog [data-confirm-ok]").click();
  await page.waitForFunction((count) => document.querySelectorAll(".gantt_task_link").length === count, links);
  await page.keyboard.press("Escape");
  if (await page.locator("[data-gantt-link-mode]").getAttribute("aria-pressed") !== "false") {
    throw new Error("Escape did not exit gantt link mode");
  }

  const milestoneBar = page.locator(".gantt_task_line.gantt_milestone").first();
  const milestoneContent = milestoneBar.locator(".gantt_task_content");
  const milestoneBox = await milestoneContent.boundingBox();
  if (!milestoneBox) throw new Error("gantt milestone content missing");
  await page.mouse.move(milestoneBox.x + milestoneBox.width / 2, milestoneBox.y + milestoneBox.height / 2);
  await page.waitForTimeout(220);
  const milestoneHover = await milestoneBar.evaluate((element) => {
    const content = element.querySelector(".gantt_task_content");
    const before = getComputedStyle(element, "::before");
    const after = getComputedStyle(element, "::after");
    return {
      cursor: content ? getComputedStyle(content).cursor : "",
      beforeOpacity: before.opacity,
      beforeVisibility: before.visibility,
      afterOpacity: after.opacity,
      afterVisibility: after.visibility
    };
  });
  if (milestoneHover.cursor !== "ew-resize") throw new Error("gantt milestone cursor is not ew-resize");
  if (
    milestoneHover.beforeOpacity !== "1"
    || milestoneHover.afterOpacity !== "1"
    || milestoneHover.beforeVisibility !== "visible"
    || milestoneHover.afterVisibility !== "visible"
  ) {
    throw new Error("gantt milestone hover handles are not visible");
  }
  const taskCursor = await page.locator(".gantt_bar_task .gantt_task_content", { hasText: "视觉稿与组件规范" })
    .evaluate((element) => getComputedStyle(element).cursor);
  if (taskCursor !== "ew-resize") throw new Error("gantt task cursor is not ew-resize");

  const themeBefore = await page.locator("html").getAttribute("data-theme");
  await page.locator("#theme-button").click();
  const themeAfter = await page.locator("html").getAttribute("data-theme");
  if (themeBefore === themeAfter) throw new Error("theme toggle did not change theme");
  if (themeAfter !== "dark") {
    await page.locator("#theme-button").click();
    await page.waitForTimeout(300);
  }
  if (await page.locator("html").getAttribute("data-theme") !== "dark") {
    throw new Error("dark theme did not activate");
  }
  await page.waitForTimeout(300);
  await page.locator("#more-button").click();
  await page.locator("[data-menu-palette='forest']").click();
  if (await page.locator("html").getAttribute("data-palette") !== "forest") throw new Error("palette switch failed");
  await page.locator("#more-button").click();
  await page.locator("[data-menu-palette='ocean']").click();
  if (await page.locator("html").getAttribute("data-palette") !== "ocean") throw new Error("palette reset failed");

  await page.locator("[data-view='list']").click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(100);
  const mobileScrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  if (mobileScrollWidth > 390) throw new Error(`task table leaks mobile horizontal overflow: ${mobileScrollWidth}`);
  await page.setViewportSize({ width: 1440, height: 960 });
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
  const hoverTooltipDuringDrag = await page.evaluate(() => {
    const tooltip = document.querySelector(".gantt_tooltip");
    return Boolean(
      tooltip
      && getComputedStyle(tooltip).display !== "none"
      && getComputedStyle(tooltip).visibility !== "hidden"
    );
  });
  if (hoverTooltipDuringDrag) throw new Error("gantt hover tooltip should hide during drag");
  await page.mouse.up();
  await page.waitForTimeout(400);
  if (!(await page.locator(".gantt-drag-tooltip").evaluate((element) => element.hidden))) {
    throw new Error("gantt drag tooltip did not hide");
  }
  if (await page.locator("#task-dialog[open]").count()) throw new Error("drag opened task dialog");
  await page.locator("[data-view='list']").click();
  const dateAfterDrag = await page.locator("tr[data-row-id='demo-design'] .date-cell").textContent();
  if (dateBeforeDrag === dateAfterDrag) throw new Error("gantt drag did not update task dates");

  await page.locator("[data-view='gantt']").click();
  await page.waitForSelector(".gantt_row[task_id='demo-design']");
  await page.waitForTimeout(150);
  const orderBeforeMove = await page.evaluate(() => window.gantt.getChildren("demo-website").map(String));
  if (orderBeforeMove[0] !== "demo-req" || orderBeforeMove[1] !== "demo-design") {
    throw new Error(`unexpected gantt order before row drag: ${orderBeforeMove.join(",")}`);
  }
  const sourceRow = await page.locator(".gantt_row[task_id='demo-design']").boundingBox();
  const targetRow = await page.locator(".gantt_row[task_id='demo-req']").boundingBox();
  if (!sourceRow || !targetRow) throw new Error("gantt rows for vertical reorder missing");
  await page.mouse.move(sourceRow.x + 120, sourceRow.y + sourceRow.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetRow.x + 120, targetRow.y + 4, { steps: 15 });
  await page.waitForTimeout(220);
  await page.mouse.up();
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".toast")].some((element) => element.textContent?.includes("已调整")));
  await page.waitForFunction(() => window.gantt.getChildren("demo-website").map(String)[0] === "demo-design");
  const orderAfterMove = await page.evaluate(() => window.gantt.getChildren("demo-website").map(String));
  if (orderAfterMove[0] !== "demo-design" || orderAfterMove[1] !== "demo-req") {
    throw new Error(`gantt vertical reorder failed: ${orderAfterMove.join(",")}`);
  }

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
  if (!csv.includes("artifactUrl") || !csv.includes("artifactNote")) {
    throw new Error("CSV missing artifact columns");
  }
  if (!csv.includes("需求规格说明")) throw new Error("CSV missing artifact note");
  if (!csv.includes("设计组")) throw new Error("CSV missing assignee value");

  await page.locator("#more-button").click();
  const xlsxDownloadPromise = page.waitForEvent("download");
  await page.locator("[data-menu-action='export-xlsx']").click();
  const xlsxDownload = await xlsxDownloadPromise;
  const xlsxPath = join(downloads, "export.xlsx");
  await xlsxDownload.saveAs(xlsxPath);
  const xlsx = await readFile(xlsxPath);
  if (xlsx.length < 1000) throw new Error("XLSX export is unexpectedly small");
  const workbook = XLSX.read(xlsx, { type: "buffer", cellStyles: true });
  if (workbook.SheetNames[0] !== "Gantt") throw new Error("Gantt sheet is not first");
  for (const sheetName of ["Gantt", "Project", "Tasks", "Dependencies", "Field Guide"]) {
    if (!workbook.SheetNames.includes(sheetName)) throw new Error(`XLSX sheet missing: ${sheetName}`);
  }
  const taskSheetHeader = Object.values(workbook.Sheets.Tasks ?? {}).map((cell) => cell?.v).join(" ");
  if (!taskSheetHeader.includes("artifactUrl") || !taskSheetHeader.includes("artifactNote")) {
    throw new Error("XLSX Tasks sheet missing artifact columns");
  }
  const ganttSheet = workbook.Sheets.Gantt;
  const merges = ganttSheet?.["!merges"] ?? [];
  if (merges.length < 10) throw new Error("Gantt sheet does not contain task bar merges");
  const findTaskRow = (title) => {
    const entry = Object.entries(ganttSheet ?? {}).find(([address, cell]) => {
      if (!/^A\d+$/.test(address) || Number(address.slice(1)) < 6) return false;
      return String(cell?.v ?? "").includes(title);
    });
    return entry ? Number(entry[0].slice(1)) - 1 : -1;
  };
  const fillAt = (rowIndex, columnIndex) => {
    const cell = ganttSheet?.[XLSX.utils.encode_cell({ r: rowIndex, c: columnIndex })];
    return String(cell?.s?.fgColor?.rgb ?? "").replace(/^FF/i, "").toUpperCase();
  };
  const findBar = (title) => {
    const rowIndex = findTaskRow(title);
    const merge = merges.find((item) => item.s.r === rowIndex && item.e.c > item.s.c);
    if (rowIndex < 0 || !merge) throw new Error(`Gantt task bar missing: ${title}`);
    return { rowIndex, merge, fill: fillAt(merge.s.r, merge.s.c) };
  };
  if (findBar("官网改版").fill !== "475569") throw new Error("summary bar color missing");
  if (findBar("需求与范围").fill !== "15803D") throw new Error("done task bar color missing");
  if (findBar("视觉稿与组件规范").fill !== "2563EB") throw new Error("doing task bar color missing");
  if (findBar("内容迁移与校对").fill !== "DC2626") throw new Error("blocked task bar color missing");
  const milestoneRow = findTaskRow("上线检查");
  const milestoneCell = Object.entries(ganttSheet ?? {}).find(([address, cell]) => (
    /^[A-Z]+\d+$/.test(address)
    && Number(address.match(/\d+$/)?.[0]) === milestoneRow + 1
    && cell?.v === "◆"
  ));
  if (!milestoneCell) throw new Error("Gantt milestone cell missing");
  const milestoneColumn = XLSX.utils.decode_cell(milestoneCell[0]).c;
  if (fillAt(milestoneRow, milestoneColumn) !== "B45309") throw new Error("milestone color missing");

  await page.locator("[data-view='list']").click();
  await page.locator("#add-task-button").click();
  await page.locator("#task-title-input").fill('XSS <img src=x onerror="window.__mpmXss=(window.__mpmXss||0)+1">');
  await page.locator("#task-form button[type='submit']").click();
  await page.locator("[data-view='gantt']").click();
  await page.waitForFunction(() => document.querySelectorAll(".gantt_tree_content").length > 0);
  await page.waitForTimeout(300);
  const xss = await page.evaluate(() => ({
    count: window.__mpmXss ?? 0,
    images: document.querySelectorAll(".gantt_tree_content img").length,
    text: document.body.textContent ?? ""
  }));
  if (xss.count || xss.images) {
    throw new Error(`stored XSS executed in Gantt grid: ${JSON.stringify(xss)}`);
  }
  if (!xss.text.includes("XSS")) {
    throw new Error("Gantt grid did not render the task title");
  }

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

  const dropContext = await browser.newContext({
    viewport: { width: 1280, height: 900 }
  });
  const dropPage = await dropContext.newPage();
  dropPage.on("request", (request) => requests.push(request.url()));
  dropPage.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  dropPage.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  await dropPage.goto(appUrl, { waitUntil: "load" });
  await dropPage.locator("#welcome-drop-target").waitFor({ state: "visible" });
  const welcomeDropText = await dropPage.locator("#welcome-drop-target").textContent();
  if (!welcomeDropText?.includes("将项目 JSON 拖到这里")) {
    throw new Error("welcome drop target hint missing");
  }

  const demoText = await readFile(samplePath, "utf8");
  await dropPage.evaluate((text) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([text], "demo-project.json", { type: "" }));
    window.dispatchEvent(new DragEvent("dragenter", {
      bubbles: true,
      cancelable: true,
      dataTransfer
    }));
    window.dispatchEvent(new DragEvent("dragover", {
      bubbles: true,
      cancelable: true,
      dataTransfer
    }));
  }, demoText);
  await dropPage.waitForFunction(() =>
    document.getElementById("file-drop-overlay")?.classList.contains("is-visible"));
  const readyOverlay = await dropPage.evaluate(() => ({
    state: document.getElementById("file-drop-overlay")?.dataset.state,
    title: document.getElementById("file-drop-title")?.textContent
  }));
  if (readyOverlay.state !== "ready" || readyOverlay.title !== "松开即可打开 JSON") {
    throw new Error(`drop overlay ready state mismatch: ${JSON.stringify(readyOverlay)}`);
  }
  await dropPage.evaluate(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(["{}"], "demo-project.json", { type: "application/json" }));
    window.dispatchEvent(new DragEvent("dragleave", {
      bubbles: true,
      cancelable: true,
      dataTransfer
    }));
  });
  await dropPage.waitForFunction(() =>
    !document.getElementById("file-drop-overlay")?.classList.contains("is-visible"));

  await dropPage.evaluate(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(["notes"], "notes.txt", { type: "text/plain" }));
    window.dispatchEvent(new DragEvent("drop", {
      bubbles: true,
      cancelable: true,
      dataTransfer
    }));
  });
  await dropPage.waitForFunction(() =>
    document.getElementById("toast")?.textContent?.includes("只能打开 .json"));

  await dropPage.evaluate((text) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([text], "one.json", { type: "application/json" }));
    dataTransfer.items.add(new File([text], "two.json", { type: "application/json" }));
    window.dispatchEvent(new DragEvent("drop", {
      bubbles: true,
      cancelable: true,
      dataTransfer
    }));
  }, demoText);
  await dropPage.waitForFunction(() =>
    document.getElementById("toast")?.textContent?.includes("一次只能打开一个"));

  await dropPage.evaluate((text) => {
    const file = new File([text], "dropped-project.json", { type: "" });
    const handle = {
      kind: "file",
      name: file.name,
      __mpmFakeHandle: true,
      getFile: async () => file
    };
    const originalPut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, ...args) {
      return originalPut.call(
        this,
        value && value.__mpmFakeHandle ? "fake-drop-handle" : value,
        ...args
      );
    };
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);
    Object.defineProperty(DataTransferItem.prototype, "getAsFileSystemHandle", {
      configurable: true,
      value: async () => handle
    });
    window.dispatchEvent(new DragEvent("drop", {
      bubbles: true,
      cancelable: true,
      dataTransfer
    }));
  }, demoText);
  await dropPage.locator("#workspace").waitFor({ state: "visible" });
  await dropPage.waitForFunction(() =>
    document.getElementById("toast")?.textContent?.includes("已打开 dropped-project.json"));
  if (!(await dropPage.locator("#file-name").textContent())?.includes("dropped-project.json")) {
    throw new Error("dropped file handle was not activated");
  }

  await dropPage.evaluate((text) => {
    const file = new File([text], "fallback-project.json", { type: "" });
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);
    Object.defineProperty(DataTransferItem.prototype, "getAsFileSystemHandle", {
      configurable: true,
      value: async () => null
    });
    window.dispatchEvent(new DragEvent("drop", {
      bubbles: true,
      cancelable: true,
      dataTransfer
    }));
  }, demoText);
  await dropPage.waitForFunction(() =>
    document.getElementById("toast")?.textContent?.includes("当前浏览器不支持就地写回"));
  if (!(await dropPage.locator("#file-name").textContent())?.includes("fallback-project.json")) {
    throw new Error("fallback dropped file was not activated");
  }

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
    ganttMerges: merges.length,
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

#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("..", import.meta.url));
const appUrl = pathToFileURL(join(root, "dist", "project-manager.html")).href;
const demoText = await readFile(join(root, "examples", "demo-project.json"), "utf8");
const browser = await chromium.launch({ headless: true });

try {
  await testSwitchDuringSave();
  await testEditDuringSave();
  await testAutosaveAfterSwitch();
  await testWriteFailureDoesNotLoop();
  await testReloadCancelsPendingAutosave();
  await testStaleDeleteDialogClosedOnReload();
  await testStaleProjectDialogClosedOnReload();
  await testConflictReloadKeepsEditsMadeDuringRead();
  await testRestoreDoesNotOverrideUserOpen();
  await testRestoreDoesNotOverrideUserNew();
  await testOpenKeepsEditsMadeWhilePicking();
  await testNewKeepsEditsMadeWhilePicking();
  await testBoardDragSurvivesAutosaveCommit();
  await testConfirmDialogQueuesAsyncError();
  await testSaveCommitDoesNotCancelOpen();
  await testBoardDragPreservesSiblingOrder();
  console.log(JSON.stringify({ ok: true }, null, 2));
} finally {
  await browser.close();
}

async function testSwitchDuringSave() {
  const { context, page } = await openApp(demoText);
  try {
    await page.locator("#welcome-open").click();
    await page.locator("#workspace").waitFor({ state: "visible" });
    await waitForTaskRows(page, 7);

    await page.keyboard.press("Control+s");
    await page.waitForFunction(() => window.__saveStarted === true);
    await page.locator("#new-button").click();
    await page.waitForFunction(() => document.querySelector("#file-name")?.textContent?.includes("project-B.json"));

    await page.waitForTimeout(2600);
    const state = await page.evaluate(() => ({
      title: document.querySelector("#project-title")?.textContent ?? "",
      fileName: document.querySelector("#file-name")?.textContent ?? "",
      rows: document.querySelectorAll(".task-table tbody tr").length
    }));
    if (state.title.includes("官网改版")) {
      throw new Error(`in-flight save replaced the new project: ${JSON.stringify(state)}`);
    }
    if (state.rows !== 0) {
      throw new Error(`new project received old tasks: ${JSON.stringify(state)}`);
    }
    if (!state.fileName.includes("project-B.json")) {
      throw new Error(`new project lost its file name: ${JSON.stringify(state)}`);
    }
  } finally {
    await context.close();
  }
}

async function testEditDuringSave() {
  const { context, page } = await openApp(demoText);
  try {
    await page.locator("#welcome-open").click();
    await page.locator("#workspace").waitFor({ state: "visible" });
    await waitForTaskRows(page, 7);

    await page.keyboard.press("Control+s");
    await page.waitForFunction(() => window.__saveStarted === true);

    await page.locator("[data-view='list']").click();
    await page.locator("tr[data-row-id='demo-design'] [data-action='edit']").first().click();
    await page.locator("#task-progress-input").evaluate((element) => {
      element.value = "99";
      element.dispatchEvent(new Event("input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.locator("#task-form button[type='submit']").click();
    await page.waitForFunction(() => !document.querySelector("#task-dialog")?.hasAttribute("open"));

    await page.waitForFunction(() => window.__writeLog.length >= 2, null, { timeout: 12_000 });
    const last = JSON.parse(await page.evaluate(() => window.__writeLog.at(-1).text));
    const design = last.tasks.find((task) => task.id === "demo-design");
    if (!design || design.progress !== 99) {
      throw new Error(`edit made during save was lost: ${JSON.stringify(design)}`);
    }
    if (last.revision !== 3) {
      throw new Error(`expected follow-up save revision 3, got ${last.revision}`);
    }
    const progressText = await page.locator("tr[data-row-id='demo-design'] output").textContent();
    if (!progressText?.includes("99")) {
      throw new Error(`UI did not keep the edit made during save: ${progressText}`);
    }
  } finally {
    await context.close();
  }
}

async function testAutosaveAfterSwitch() {
  const { context, page } = await openApp(demoText);
  try {
    await page.locator("#welcome-open").click();
    await page.locator("#workspace").waitFor({ state: "visible" });
    await waitForTaskRows(page, 7);

    await page.keyboard.press("Control+s");
    await page.waitForFunction(() => window.__saveStarted === true);
    await page.locator("#new-button").click();
    await page.waitForFunction(() => document.querySelector("#file-name")?.textContent?.includes("project-B.json"));

    await page.locator("#add-task-button").click();
    await page.locator("#task-title-input").fill("After Switch");
    await page.locator("#task-form button[type='submit']").click();

    await page.waitForFunction(
      () => window.__writeLog.filter((entry) => entry.source === "B").length >= 2,
      null,
      { timeout: 12_000 }
    );
    const lastB = await page.evaluate(() => {
      const entries = window.__writeLog.filter((entry) => entry.source === "B");
      return JSON.parse(entries.at(-1).text);
    });
    if (lastB.tasks.length !== 1 || lastB.tasks[0].title !== "After Switch") {
      throw new Error(`new project autosave was skipped: ${JSON.stringify(lastB.tasks)}`);
    }
  } finally {
    await context.close();
  }
}

async function testWriteFailureDoesNotLoop() {
  const { context, page } = await openApp(demoText, { failWrites: true });
  try {
    await page.locator("#welcome-open").click();
    await page.locator("#workspace").waitFor({ state: "visible" });
    await waitForTaskRows(page, 7);

    await page.locator("[data-view='list']").click();
    await page.locator("tr[data-row-id='demo-design'] [data-action='edit']").first().click();
    await page.locator("#task-progress-input").evaluate((element) => {
      element.value = "99";
      element.dispatchEvent(new Event("input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.locator("#task-form button[type='submit']").click();
    await page.waitForTimeout(5_000);

    const attempts = await page.evaluate(() => window.__writeAttempts ?? 0);
    if (attempts > 2) {
      throw new Error(`write failure caused an autosave loop: ${attempts} attempts`);
    }
  } finally {
    await context.close();
  }
}

async function testStaleDeleteDialogClosedOnReload() {
  const { context, page } = await openApp(demoText);
  try {
    await loadProject(page);
    await editProgress(page, "demo-design", "98");
    await page.evaluate(() => window.__bumpExternalRevision());

    await page.locator("[data-view='list']").click();
    await page.locator("tr[data-row-id='demo-design'] [data-action='delete']").click();
    await page.locator("#confirm-dialog[open]").waitFor();
    await page.locator("#conflict-dialog[open]").waitFor({ timeout: 5_000 });
    await page.locator("[data-conflict-choice='reload']").click();
    await page.waitForFunction(() => !document.querySelector("#conflict-dialog")?.open);
    await page.waitForTimeout(500);

    const state = await page.evaluate(() => ({
      confirmOpen: Boolean(document.querySelector("#confirm-dialog")?.open),
      taskVisible: Boolean(document.querySelector("tr[data-row-id='demo-design']"))
    }));
    if (state.confirmOpen) {
      throw new Error("delete confirmation survived a project reload");
    }
    if (!state.taskVisible) {
      throw new Error("stale delete confirmation removed a task after reload");
    }
  } finally {
    await context.close();
  }
}

async function testStaleProjectDialogClosedOnReload() {
  const { context, page } = await openApp(demoText);
  try {
    await loadProject(page);
    await editProgress(page, "demo-design", "98");
    await page.evaluate(() => window.__bumpExternalRevision());

    await page.locator("#more-button").click();
    await page.locator("[data-menu-action='project-settings']").click();
    await page.locator("#project-dialog[open]").waitFor();
    await page.locator("#conflict-dialog[open]").waitFor({ timeout: 5_000 });
    await page.locator("[data-conflict-choice='reload']").click();
    await page.waitForFunction(() => !document.querySelector("#conflict-dialog")?.open);
    await page.waitForTimeout(500);

    const projectDialogOpen = await page.evaluate(
      () => Boolean(document.querySelector("#project-dialog")?.open)
    );
    if (projectDialogOpen) {
      throw new Error("project settings survived a project reload");
    }
  } finally {
    await context.close();
  }
}

async function testConflictReloadKeepsEditsMadeDuringRead() {
  const { context, page } = await openApp(demoText);
  try {
    await loadProject(page);
    await editProgress(page, "demo-design", "98");
    await page.evaluate(() => window.__bumpExternalRevision());
    await page.locator("#conflict-dialog[open]").waitFor({ timeout: 5_000 });

    await page.evaluate(() => window.__setReadDelay(1_200));
    await page.locator("[data-conflict-choice='reload']").click();
    await page.locator("#add-task-button").click();
    await page.locator("#task-title-input").fill("During Reload");
    await page.locator("#task-form button[type='submit']").click();
    await page.waitForTimeout(1_800);

    const visible = await page.evaluate(
      () => document.body.textContent?.includes("During Reload") ?? false
    );
    if (!visible) {
      throw new Error("edit made while reload was reading was discarded");
    }
  } finally {
    await context.close();
  }
}

async function testRestoreDoesNotOverrideUserOpen() {
  const restored = demoWithTitle(demoText, "Restored Project");
  const { context, page } = await openApp(demoText, {
    restoreText: restored,
    restoreReadDelay: 700,
    openPickerDelay: 1_200
  });
  try {
    await page.locator("#welcome-open").click();
    await page.waitForTimeout(1_900);

    const title = await page.locator("#project-title").textContent();
    if (title?.includes("Restored Project")) {
      throw new Error(`startup restore overrode the user's open action: ${title}`);
    }
    if (!title?.includes("官网改版")) {
      throw new Error(`user's open action did not activate the selected project: ${title}`);
    }
  } finally {
    await context.close();
  }
}

async function testRestoreDoesNotOverrideUserNew() {
  const restored = demoWithTitle(demoText, "Restored Project");
  const { context, page } = await openApp(demoText, {
    restoreText: restored,
    restoreReadDelay: 700,
    savePickerDelay: 1_200
  });
  try {
    await page.locator("#welcome-new").click();
    await page.waitForTimeout(1_900);

    const title = await page.locator("#project-title").textContent();
    if (title?.includes("Restored Project")) {
      throw new Error(`startup restore overrode the user's new-project action: ${title}`);
    }
    if (!title?.includes("未命名项目")) {
      throw new Error(`new-project action did not activate the empty project: ${title}`);
    }
  } finally {
    await context.close();
  }
}

async function testOpenKeepsEditsMadeWhilePicking() {
  const { context, page } = await openApp(demoText);
  try {
    await loadProject(page);
    await page.evaluate(() => window.__setOpenPickerDelay(800));
    await page.locator("#open-button").click();
    await page.locator("#add-task-button").click();
    await page.locator("#task-title-input").fill("During Open");
    await page.locator("#task-form button[type='submit']").click();
    await page.waitForTimeout(1_200);

    const visible = await page.evaluate(
      () => document.body.textContent?.includes("During Open") ?? false
    );
    if (!visible) {
      throw new Error("edit made while the open picker was active was discarded");
    }
  } finally {
    await context.close();
  }
}

async function testNewKeepsEditsMadeWhilePicking() {
  const { context, page } = await openApp(demoText);
  try {
    await loadProject(page);
    await page.evaluate(() => window.__setSavePickerDelay(800));
    await page.locator("#new-button").click();
    await page.locator("#add-task-button").click();
    await page.locator("#task-title-input").fill("During New");
    await page.locator("#task-form button[type='submit']").click();
    await page.waitForTimeout(1_200);

    const visible = await page.evaluate(
      () => document.body.textContent?.includes("During New") ?? false
    );
    if (!visible) {
      throw new Error("edit made while the new-project picker was active was discarded");
    }
  } finally {
    await context.close();
  }
}

async function testBoardDragSurvivesAutosaveCommit() {
  const { context, page } = await openApp(demoText);
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  try {
    await loadProject(page);
    await editProgress(page, "demo-design", "70");
    await page.locator("[data-view='board']").click();
    await page.keyboard.press("Control+s");
    await page.waitForFunction(() => window.__saveStarted === true);

    const source = page.locator(".board-cards[data-status='doing'] .task-card[data-id='demo-design']");
    const target = page.locator(".board-cards[data-status='todo']");
    const sourceBox = await source.boundingBox();
    const targetBox = await target.boundingBox();
    if (!sourceBox || !targetBox) throw new Error("board drag targets are not visible");

    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(sourceBox.x + sourceBox.width / 2 + 8, sourceBox.y + sourceBox.height / 2 + 8, { steps: 5 });
    await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + 80, { steps: 20 });
    await page.waitForFunction(() => window.__writeLog.length >= 1, null, { timeout: 8_000 });
    await page.waitForTimeout(250);
    await page.mouse.up();
    await page.waitForTimeout(500);

    const moved = await page.locator(
      ".board-cards[data-status='todo'] .task-card[data-id='demo-design']"
    ).count();
    if (moved !== 1) {
      throw new Error("board drag was lost when autosave re-rendered the view");
    }
    if (pageErrors.length) {
      throw new Error(`board drag raised page errors: ${pageErrors.join(" | ")}`);
    }
  } finally {
    await context.close();
  }
}

async function testConfirmDialogQueuesAsyncError() {
  const { context, page } = await openApp(demoText, { failCreateWrites: true });
  try {
    await loadProject(page);
    await editProgress(page, "demo-design", "72");
    await page.locator("#new-button").click();
    await page.locator("#confirm-dialog [data-confirm-ok]").click();
    await page.waitForFunction(() => window.__createBStarted === true);

    await page.locator("[data-view='list']").click();
    await page.locator("tr[data-row-id='demo-design'] [data-action='delete']").click();
    await page.locator("#confirm-dialog[open]").waitFor();
    await page.waitForTimeout(1_100);

    const activeTitle = await page.locator("#confirm-dialog h1").textContent();
    if (activeTitle !== "删除任务") {
      throw new Error(`async error replaced the pending confirmation: ${activeTitle}`);
    }
    await page.locator("[data-confirm-cancel]").click();
    await page.waitForFunction(
      () => document.querySelector("#confirm-dialog h1")?.textContent === "无法新建项目"
    );
  } finally {
    await context.close();
  }
}

async function testSaveCommitDoesNotCancelOpen() {
  const chosen = demoWithTitle(demoText, "Chosen Project");
  const { context, page } = await openApp(demoText, { openText: chosen });
  try {
    await loadProject(page);
    await editProgress(page, "demo-design", "68");
    await page.keyboard.press("Control+s");
    await page.waitForFunction(() => window.__saveStarted === true);
    await page.evaluate(() => {
      window.__setOpenTarget("C");
      window.__setOpenPickerDelay(2_600);
    });
    await page.locator("#open-button").click();
    await page.locator("#confirm-dialog [data-confirm-ok]").click();
    await page.waitForFunction(
      () => document.querySelector("#project-title")?.textContent === "Chosen Project",
      null,
      { timeout: 8_000 }
    );
  } finally {
    await context.close();
  }
}

async function testBoardDragPreservesSiblingOrder() {
  const { context, page } = await openApp(demoText);
  try {
    await loadProject(page);
    const before = await page.locator("tr[data-row-id]").evaluateAll(
      (rows) => rows.map((row) => row.getAttribute("data-row-id"))
    );
    await page.locator("[data-view='board']").click();

    const source = page.locator(".board-cards[data-status='doing'] .task-card[data-id='demo-build']");
    const target = page.locator(".board-cards[data-status='doing']");
    const sourceBox = await source.boundingBox();
    const targetBox = await target.boundingBox();
    if (!sourceBox || !targetBox) throw new Error("board drag targets are not visible");

    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + 5, { steps: 5 });
    await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + 30, { steps: 20 });
    await page.mouse.up();
    await page.waitForTimeout(400);

    await page.locator("[data-view='list']").click();
    await waitForTaskRows(page, 7);
    const after = await page.locator("tr[data-row-id]").evaluateAll(
      (rows) => rows.map((row) => row.getAttribute("data-row-id"))
    );
    if (JSON.stringify(after) !== JSON.stringify(before)) {
      throw new Error(`board drag changed canonical sibling order: ${JSON.stringify({ before, after })}`);
    }
  } finally {
    await context.close();
  }
}

async function testReloadCancelsPendingAutosave() {
  const { context, page } = await openApp(demoText);
  try {
    await page.locator("#welcome-open").click();
    await page.locator("#workspace").waitFor({ state: "visible" });
    await waitForTaskRows(page, 7);

    await page.locator("[data-view='list']").click();
    await page.locator("tr[data-row-id='demo-design'] [data-action='edit']").first().click();
    await page.locator("#task-progress-input").evaluate((element) => {
      element.value = "99";
      element.dispatchEvent(new Event("input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.locator("#task-form button[type='submit']").click();

    await page.locator("#more-button").click();
    await page.locator("[data-menu-action='reload']").click();
    await page.locator("#confirm-dialog [data-confirm-ok]").click();
    await page.waitForTimeout(2_000);

    const attempts = await page.evaluate(() => window.__writeAttempts ?? 0);
    if (attempts !== 0) {
      throw new Error(`reload allowed a pending autosave to start: ${attempts} attempts`);
    }
    const progressText = await page.locator("tr[data-row-id='demo-design'] output").textContent();
    if (!progressText?.includes("65")) {
      throw new Error(`reload did not restore the disk version: ${progressText}`);
    }
  } finally {
    await context.close();
  }
}

async function loadProject(page) {
  await page.locator("#welcome-open").click();
  await page.locator("#workspace").waitFor({ state: "visible" });
  await waitForTaskRows(page, 7);
}

async function editProgress(page, taskId, value) {
  await page.locator("[data-view='list']").click();
  await page.locator(`tr[data-row-id='${taskId}'] [data-action='edit']`).first().click();
  await page.locator("#task-progress-input").evaluate((element, nextValue) => {
    element.value = String(nextValue);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
  await page.locator("#task-form button[type='submit']").click();
  await page.waitForFunction(() => !document.querySelector("#task-dialog")?.hasAttribute("open"));
}

function demoWithTitle(text, title) {
  const document = JSON.parse(text);
  document.project.title = title;
  document.revision += 1;
  document.updatedAt = new Date().toISOString();
  return JSON.stringify(document, null, 2);
}

async function openApp(demo, options = {}) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    acceptDownloads: true
  });
  await context.addInitScript(({ demoText: source, settings }) => {
    const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
    window.__writeLog = [];
    window.__saveStarted = false;
    window.__writeAttempts = 0;
    let currentA = source;
    let currentB = "{}";
    let currentC = settings.openText ?? source;
    let openTarget = "A";
    let readDelay = 0;
    let pickerDelay = settings.openPickerDelay ?? 0;
    let savePickerDelay = settings.savePickerDelay ?? 0;
    const handleA = {
      name: "project-A.json",
      getFile: async () => {
        if (readDelay) await sleep(readDelay);
        return new File([currentA], "project-A.json", { type: "application/json" });
      },
      queryPermission: async () => "granted",
      requestPermission: async () => "granted",
      createWritable: async () => {
        window.__writeAttempts += 1;
        if (settings.failWrites) {
          throw new DOMException("write denied", "NotAllowedError");
        }
        window.__saveStarted = true;
        return {
          write: async (text) => {
            await sleep(2000);
            currentA = text;
            window.__writeLog.push({ source: "A", text });
          },
          close: async () => {}
        };
      }
    };
    const handleB = {
      name: "project-B.json",
      getFile: async () => new File([currentB], "project-B.json", { type: "application/json" }),
      queryPermission: async () => "granted",
      requestPermission: async () => "granted",
      createWritable: async () => {
        window.__createBStarted = true;
        if (settings.failCreateWrites) {
          await sleep(900);
          throw new DOMException("write denied", "NotAllowedError");
        }
        return {
          write: async (text) => {
            await sleep(50);
            currentB = text;
            window.__writeLog.push({ source: "B", text });
          },
          close: async () => {}
        };
      }
    };
    const handleC = {
      name: "project-C.json",
      getFile: async () => new File([currentC], "project-C.json", { type: "application/json" }),
      queryPermission: async () => "granted",
      requestPermission: async () => "granted",
      createWritable: async () => ({
        write: async (text) => {
          currentC = text;
        },
        close: async () => {}
      })
    };
    window.__bumpExternalRevision = () => {
      const document = JSON.parse(currentA);
      document.revision += 1;
      document.updatedAt = new Date().toISOString();
      currentA = JSON.stringify(document, null, 2);
    };
    window.__setReadDelay = (milliseconds) => {
      readDelay = milliseconds;
    };
    window.__setOpenPickerDelay = (milliseconds) => {
      pickerDelay = milliseconds;
    };
    window.__setSavePickerDelay = (milliseconds) => {
      savePickerDelay = milliseconds;
    };
    window.__setOpenTarget = (target) => {
      openTarget = target;
    };
    window.showOpenFilePicker = async () => {
      if (pickerDelay) await sleep(pickerDelay);
      return [openTarget === "C" ? handleC : handleA];
    };
    window.showSaveFilePicker = async () => {
      if (savePickerDelay) await sleep(savePickerDelay);
      return handleB;
    };

    if (settings.restoreText) {
      const restoreText = settings.restoreText;
      const restoreHandle = {
        name: "restored.json",
        getFile: async () => {
          if (settings.restoreReadDelay) await sleep(settings.restoreReadDelay);
          return new File([restoreText], "restored.json", { type: "application/json" });
        },
        queryPermission: async () => "granted",
        requestPermission: async () => "granted",
        createWritable: async () => ({
          write: async () => {},
          close: async () => {}
        })
      };
      const db = {
        objectStoreNames: { contains: () => true },
        close: () => {},
        transaction: () => {
          const transaction = {
            oncomplete: null,
            onerror: null,
            error: null,
            objectStore: () => ({
              get: () => {
                const request = {};
                setTimeout(() => {
                  request.result = restoreHandle;
                  request.onsuccess?.();
                }, 0);
                return request;
              },
              put: () => {
                setTimeout(() => transaction.oncomplete?.(), 0);
              },
              delete: () => {
                setTimeout(() => transaction.oncomplete?.(), 0);
              }
            })
          };
          return transaction;
        }
      };
      Object.defineProperty(window, "indexedDB", {
        configurable: true,
        value: {
          open: () => {
            const request = {};
            setTimeout(() => {
              request.result = db;
              request.onupgradeneeded?.();
              request.onsuccess?.();
            }, 0);
            return request;
          }
        }
      });
    }
  }, {
    demoText: demo,
    settings: {
      failWrites: Boolean(options.failWrites),
      restoreText: options.restoreText ?? null,
      restoreReadDelay: options.restoreReadDelay ?? 0,
      openText: options.openText ?? null,
      openPickerDelay: options.openPickerDelay ?? 0,
      savePickerDelay: options.savePickerDelay ?? 0,
      failCreateWrites: Boolean(options.failCreateWrites)
    }
  });
  const page = await context.newPage();
  await page.goto(appUrl, { waitUntil: "load" });
  return { context, page };
}

async function waitForTaskRows(page, count) {
  await page.waitForFunction(
    (expected) => document.querySelectorAll(".task-table tbody tr").length === expected,
    count
  );
}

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

async function openApp(demo) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    acceptDownloads: true
  });
  await context.addInitScript(({ demoText: source }) => {
    window.__writeLog = [];
    window.__saveStarted = false;
    let currentA = source;
    let currentB = "{}";
    const handleA = {
      name: "project-A.json",
      getFile: async () => new File([currentA], "project-A.json", { type: "application/json" }),
      queryPermission: async () => "granted",
      requestPermission: async () => "granted",
      createWritable: async () => {
        window.__saveStarted = true;
        return {
          write: async (text) => {
            await new Promise((resolve) => setTimeout(resolve, 2000));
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
      createWritable: async () => ({
        write: async (text) => {
          await new Promise((resolve) => setTimeout(resolve, 50));
          currentB = text;
          window.__writeLog.push({ source: "B", text });
        },
        close: async () => {}
      })
    };
    window.showOpenFilePicker = async () => [handleA];
    window.showSaveFilePicker = async () => handleB;
  }, { demoText: demo });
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

import { access, copyFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { join } from "node:path";

const dist = new URL("../dist/", import.meta.url).pathname;
const source = join(dist, "index.html");
const target = join(dist, "project-manager.html");

await rename(source, target);

const html = await readFile(target, "utf8");
const offlineHtml = html.replace(/@font-face\{font-family:Inter;[^}]*\}/g, "");
if (offlineHtml.includes("fonts.gstatic.com")) {
  throw new Error("remote font references remain in the built HTML");
}
await writeFile(target, offlineHtml);

const licenseDir = join(dist, "licenses");
await mkdir(licenseDir, { recursive: true });
for (const [sourceName, targetName] of [
  ["dhtmlx-gantt/LICENSE.md", "dhtmlx-gantt-LICENSE.md"],
  ["sortablejs/LICENSE", "sortablejs-LICENSE.md"],
  ["xlsx-js-style/LICENSE", "xlsx-js-style-LICENSE.md"],
  ["zod/LICENSE", "zod-LICENSE.md"]
]) {
  await copyFile(join(process.cwd(), "node_modules", sourceName), join(licenseDir, targetName));
}
await copyFile(join(process.cwd(), "THIRD_PARTY_NOTICES.md"), join(dist, "THIRD_PARTY_NOTICES.md"));

try {
  await access(join(process.cwd(), "examples", "demo-project.json"), constants.R_OK);
  await copyFile(
    join(process.cwd(), "examples", "demo-project.json"),
    join(dist, "project-data.json")
  );
} catch {
  // The sample is optional.
}

console.log(`built ${target}`);

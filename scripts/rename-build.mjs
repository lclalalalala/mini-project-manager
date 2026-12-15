import { access, copyFile, readFile, rename, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const dist = join(root, "dist");
const source = join(dist, "index.html");
const target = join(dist, "project-manager.html");

await rename(source, target);

const html = await readFile(target, "utf8");
const offlineHtml = html
  .replace(/@font-face\{font-family:Inter;[^}]*\}/g, "")
  .replace(/\/\*\$vite\$:\d+\*\//g, "");
if (offlineHtml.includes("fonts.gstatic.com")) {
  throw new Error("remote font references remain in the built HTML");
}

const licenseBundle = {
  notices: trimNotices(await readFile(join(root, "THIRD_PARTY_NOTICES.md"), "utf8")),
  licenses: []
};
for (const [name, file] of [
  ["dhtmlx-gantt", "node_modules/dhtmlx-gantt/LICENSE.md"],
  ["sortablejs", "node_modules/sortablejs/LICENSE"],
  ["xlsx-js-style", "node_modules/xlsx-js-style/LICENSE"],
  ["zod", "node_modules/zod/LICENSE"]
]) {
  licenseBundle.licenses.push({
    name,
    text: await readFile(join(root, file), "utf8")
  });
}

const licenseJson = JSON.stringify(licenseBundle).replace(/</g, "\\u003c");
const licenseScript = `<script type="application/json" id="mini-pm-licenses">${licenseJson}</script>`;
const bodyClose = offlineHtml.lastIndexOf("</body>");
if (bodyClose === -1) {
  throw new Error("Built HTML has no closing body tag.");
}
await writeFile(
  target,
  `${offlineHtml.slice(0, bodyClose)}${licenseScript}\n${offlineHtml.slice(bodyClose)}`,
  "utf8"
);

try {
  await access(join(root, "examples", "demo-project.json"), constants.R_OK);
  await copyFile(
    join(root, "examples", "demo-project.json"),
    join(dist, "project-data.json")
  );
} catch {
  // The sample is optional.
}

console.log(`built ${target}`);

function trimNotices(text) {
  const trimmed = text
    .replace(/\n## Build-time dependencies\n[\s\S]*?(?=\n## |$)/, "")
    .replace(
      "The build copies the full license texts into `dist/licenses/`.",
      "The full license texts are embedded in this HTML file."
    )
    .replace("single-file\nHTML build.", "single-file\nHTML file.")
    .replace(
      "included in each package license file copied by the build.",
      "included in the embedded license texts."
    )
    .replace(
      "to `dist/licenses/xlsx-js-style-LICENSE.md`.",
      "in the embedded license texts."
    )
    .replace("stripped from the production build.", "removed from the app.");
  if (/\b(?:vite|typescript)\b|dist\//i.test(trimmed)) {
    throw new Error("Embedded notices still contain build-time or development references.");
  }
  return trimmed;
}

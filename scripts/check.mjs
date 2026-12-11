// Checks every example: each apps/<dir>/app.json (if present) is valid JSON with a valid id.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ID = /^[a-z][a-z0-9-]{2,39}$/;
let failed = 0;
const fail = (msg) => {
  console.error(`✗ ${msg}`);
  failed++;
};

const appsDir = "apps";
for (const name of existsSync(appsDir) ? readdirSync(appsDir) : []) {
  const dir = join(appsDir, name);
  if (!statSync(dir).isDirectory()) continue;
  const manifest = join(dir, "app.json");
  let id = name;
  if (existsSync(manifest)) {
    let m;
    try {
      m = JSON.parse(readFileSync(manifest, "utf8"));
    } catch (e) {
      fail(`${manifest}: not valid JSON (${e.message})`);
      continue;
    }
    if (m.id !== undefined) id = m.id;
    const entry = m.entry ?? "index.html";
    if (!existsSync(join(dir, entry))) fail(`${manifest}: entry ${entry} is missing`);
  } else if (!existsSync(join(dir, "index.html"))) {
    fail(`${dir}: no app.json and no index.html`);
  }
  if (typeof id !== "string" || !ID.test(id)) fail(`${dir}: bad app id ${JSON.stringify(id)}`);
  else console.log(`✓ ${dir}`);
}
if (failed) process.exit(1);
console.log("all examples ok");

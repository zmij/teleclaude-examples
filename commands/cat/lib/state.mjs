// The cat's state directory: state.json (what is ready, what was used, search cursors) and
// files/ (downloaded pictures). One process owns a state directory at a time (owner.lock).

import { mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync, closeSync } from "node:fs";
import { join } from "node:path";

const VERSION = 1;

export function emptyState() {
  return { version: VERSION, cursors: {}, ready: [], used: {}, hashes: {}, rejected: {}, recent: [] };
}

export function loadState(dir) {
  mkdirSync(join(dir, "files"), { recursive: true, mode: 0o700 });
  let raw;
  try {
    raw = readFileSync(join(dir, "state.json"), "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return emptyState();
    throw e;
  }
  const s = JSON.parse(raw);
  if (s?.version !== VERSION) throw new Error(`state.json has version ${s?.version}, expected ${VERSION}`);
  return { ...emptyState(), ...s };
}

/** Writes state.json atomically (temp file, then rename). */
export function saveState(dir, state) {
  const tmp = join(dir, `state.json.${process.pid}.tmp`);
  writeFileSync(tmp, `${JSON.stringify(state, null, 1)}\n`, { mode: 0o600 });
  renameSync(tmp, join(dir, "state.json"));
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

/** Takes the directory's owner lock; a lock left by a dead process is taken over. Returns a release function. */
export function lockDir(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, "owner.lock");
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(path, "wx", 0o600);
      writeFileSync(fd, String(process.pid));
      closeSync(fd);
      return () => rmSync(path, { force: true });
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      const pid = Number(readFileSync(path, "utf8"));
      if (pid && alive(pid)) {
        throw new Error(`state directory ${dir} is in use by process ${pid}`);
      }
      rmSync(path, { force: true });
    }
  }
  throw new Error(`could not lock ${dir}`);
}

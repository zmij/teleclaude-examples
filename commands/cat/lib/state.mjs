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
  return lockFile(join(dir, "owner.lock"), `state directory ${dir}`);
}

/** Takes a pid lock file (taken over from a dead process); throws "... is in use by process N" when held. */
export function lockFile(path, what = path) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(path, "wx", 0o600);
      writeFileSync(fd, String(process.pid));
      closeSync(fd);
      return () => rmSync(path, { force: true });
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      let pid = 0;
      try {
        pid = Number(readFileSync(path, "utf8"));
      } catch {
        // Gone meanwhile: try again.
      }
      if (pid && alive(pid)) {
        throw new Error(`${what} is in use by process ${pid}`);
      }
      rmSync(path, { force: true });
    }
  }
  throw new Error(`could not lock ${path}`);
}

/**
 * Runs `fn` holding a small lock file (for short updates of one file shared by runs), waiting up
 * to `waitMs` for it. Synchronous: the critical sections are a read and a write.
 */
export function withLock(path, fn, waitMs = 3000) {
  const until = Date.now() + waitMs;
  for (;;) {
    let release;
    try {
      release = lockFile(path);
    } catch (e) {
      if (!/is in use by process/.test(e?.message ?? "") || Date.now() >= until) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
      continue;
    }
    try {
      return fn();
    } finally {
      release();
    }
  }
}

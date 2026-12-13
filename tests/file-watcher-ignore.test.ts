import { test } from "node:test";
import * as assert from "node:assert";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { watch } from "chokidar";
// file-watcher.ts imports ../utils/fs-safe.js, which type stripping cannot
// resolve to its .ts source, so it is loaded from the build output.
import { isIgnoredWolfPath } from "../dist/src/daemon/file-watcher.js";

const wolf = path.join(os.tmpdir(), "ow-watch-unit", ".wolf");
const at = (...p: string[]) => path.join(wolf, ...p);

test("the dashboard's inputs are watched", () => {
  for (const p of ["cerebrum.md", "memory.md", "anatomy.md", "buglog.json", "token-ledger.json", "cron-manifest.json", path.join("hooks", "_heartbeat.json")]) {
    assert.strictEqual(isIgnoredWolfPath(wolf, at(p)), false, p);
  }
  assert.strictEqual(isIgnoredWolfPath(wolf, wolf), false, "the root itself");
});

test("the daemon's own log, locks, session state and caches are not", () => {
  for (const p of ["daemon.log", "daemon.pid", "memory.md.lock", "x.tmp", path.join("hooks", "_session.json"), path.join("hooks", "sessions", "abc.json"), path.join("cache", "bash", "1.txt"), path.join("usage", "2026.json"), path.join("q.pending", "a")]) {
    assert.strictEqual(isIgnoredWolfPath(wolf, at(p)), true, p);
  }
});

test("a path outside .wolf/ is never ignored by the .wolf/ rules", () => {
  assert.strictEqual(isIgnoredWolfPath(wolf, path.join(path.dirname(wolf), "daemon.log")), false);
});

// The regression itself: chokidar 4 matches string entries in `ignored` as
// literal paths, so a glob list let daemon.log events through and the daemon
// logged about its own log forever. Prove the predicate holds under chokidar.
test("under chokidar, writes to daemon.log raise no event and memory.md does", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ow-watch-"));
  const events: string[] = [];
  const w = watch(dir, { ignoreInitial: true, ignored: (p: string) => isIgnoredWolfPath(dir, p) });
  w.on("all", (_e, p) => events.push(path.relative(dir, p)));
  await new Promise<void>((r) => w.on("ready", () => r()));
  fs.writeFileSync(path.join(dir, "daemon.log"), "line\n");
  fs.appendFileSync(path.join(dir, "daemon.log"), "line\n");
  fs.writeFileSync(path.join(dir, "memory.md"), "| 09:00 | x |\n");
  const deadline = Date.now() + 5000;
  while (!events.includes("memory.md") && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
  await new Promise((r) => setTimeout(r, 300));
  await w.close();
  assert.ok(events.includes("memory.md"), `memory.md seen (${events.join(",")})`);
  assert.ok(!events.includes("daemon.log"), `daemon.log ignored (${events.join(",")})`);
});

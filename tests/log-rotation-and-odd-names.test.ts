import { test } from "node:test";
import * as assert from "node:assert";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
// Loaded from the build output: these modules import ../x.js siblings, which
// type stripping cannot resolve to their .ts sources.
import { Logger } from "../dist/src/utils/logger.js";
import { createIgnoreMatcher } from "../dist/src/scanner/exclusions.js";
import { isIgnoredWolfPath } from "../dist/src/daemon/file-watcher.js";

test("daemon.log rotates to daemon.log.1 past the size cap, one generation kept", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ow-rot-"));
  const file = path.join(dir, "daemon.log");
  const saved = Logger.maxBytes;
  Logger.maxBytes = 2000;
  try {
    const log = new Logger(file, "info");
    for (let i = 0; i < 1000; i++) log.info(`line ${i} ${"x".repeat(40)}`);
    const size = fs.statSync(file).size;
    assert.ok(fs.existsSync(file + ".1"), "a rotated generation exists");
    assert.ok(!fs.existsSync(file + ".2"), "only one generation is kept");
    // Checked every 100 writes, so the live file stays within cap + 100 lines.
    assert.ok(size < 2000 + 100 * 80, `live file bounded (${size})`);
    assert.match(fs.readFileSync(file, "utf8"), /line 999 /, "newest line is in the live file");
  } finally {
    Logger.maxBytes = saved;
  }
});

test("with a log file and no terminal, lines are not echoed to stdout (pm2 kept a second copy)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ow-echo-"));
  const out: string[] = [];
  const orig = console.log, tty = process.stdout.isTTY;
  console.log = (...a: unknown[]) => { out.push(a.join(" ")); };
  try {
    (process.stdout as any).isTTY = false;
    new Logger(path.join(dir, "daemon.log"), "info").info("to the file only");
    (process.stdout as any).isTTY = true;
    new Logger(path.join(dir, "daemon.log"), "info").info("terminal sees this");
    new Logger(null, "info").info("no file: stdout is the log");
  } finally {
    console.log = orig;
    (process.stdout as any).isTTY = tty;
  }
  assert.deepStrictEqual(out.map((l) => l.replace(/^\[[^\]]+\] \[INFO\] /, "")), ["terminal sees this", "no file: stdout is the log"]);
  assert.match(fs.readFileSync(path.join(dir, "daemon.log"), "utf8"), /to the file only/);
});

test("the rotated log is not watched, so a rotation cannot feed the log", () => {
  const wolf = path.join(os.tmpdir(), "ow-w", ".wolf");
  assert.strictEqual(isIgnoredWolfPath(wolf, path.join(wolf, "daemon.log.1")), true);
});

test("a POSIX file name with backslashes neither throws nor aborts the matcher", { skip: path.sep === "\\" }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ow-odd-"));
  fs.writeFileSync(path.join(root, ".gitignore"), "build/\n");
  const ignored = createIgnoreMatcher(root);
  // A socket a test left behind, named after a Windows pipe.
  assert.doesNotThrow(() => ignored("\\\\.\\pipe\\test-pipe", false));
  assert.strictEqual(ignored("src/app.ts", false), false);
  assert.strictEqual(ignored("build", true), true);
});

test("a name gitignore cannot express is left out instead of throwing", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ow-odd2-"));
  const ignored = createIgnoreMatcher(root);
  // `ignore` rejects paths that are not path.relative()-shaped.
  assert.strictEqual(ignored("./x/../y", false), true);
});

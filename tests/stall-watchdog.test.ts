import { test, describe } from "node:test";
import * as assert from "node:assert";
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

// A child starts the watchdog, then either spins synchronously (the opencoti
// daemon, 2026-12-16: three days in ts_parser_parse_wasm) or stays healthy.
const mod = path.resolve("src/daemon/stall-watchdog.ts");
function child(body: string, logFile: string): Promise<{ code: number | null; signal: string | null; ms: number }> {
  const src = `import { startStallWatchdog } from ${JSON.stringify(mod)};
const w = startStallWatchdog({ stallMs: 1500, beatMs: 100, logFile: ${JSON.stringify(logFile)} });
${body}`;
  const t = Date.now();
  const p = spawn(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", src], { stdio: "ignore" });
  return new Promise((resolve) => p.on("exit", (code, signal) => resolve({ code, signal, ms: Date.now() - t })));
}

describe("stall watchdog", () => {
  test("kills a process whose main thread spins, and says why in the log", async () => {
    const log = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "wd-")), "daemon.log");
    const r = await child("for (;;) {}", log);
    assert.strictEqual(r.signal, "SIGKILL");
    assert.ok(r.ms < 15000, `took ${r.ms} ms`);
    assert.match(fs.readFileSync(log, "utf8"), /no progress for \d+ s .*killing pid/);
  });

  test("leaves a healthy process alone, and stop() lets it exit", async () => {
    const log = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "wd-")), "daemon.log");
    const r = await child("setTimeout(() => { w.stop(); }, 4000);", log);
    assert.strictEqual(r.signal, null);
    assert.strictEqual(r.code, 0);
    assert.ok(!fs.existsSync(log), "nothing logged");
  });

  test("0 turns it off", async () => {
    const { startStallWatchdog } = await import(mod);
    assert.strictEqual(startStallWatchdog({ stallMs: 0, logFile: null }), null);
  });
});

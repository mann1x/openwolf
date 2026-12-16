import { Worker } from "node:worker_threads";

/**
 * Kill the daemon when its main thread stops making progress, so the process
 * manager (pm2, the Windows task) restarts it.
 *
 * A timer on the main thread cannot see this: a synchronous spin (opencoti,
 * 2026-12-16: three days inside ts_parser_parse_wasm with a full WASM heap)
 * never returns to the event loop, so no timer fires and nothing is logged.
 * The check therefore runs on its own worker thread. The main thread stamps a
 * shared heartbeat; the worker reads it and, past `stallMs` without a stamp,
 * appends one line to the daemon log and sends SIGKILL to the whole process.
 */
export interface StallWatchdog {
  /** Stop watching (graceful shutdown). */
  stop(): void;
}

export interface StallWatchdogOptions {
  stallMs: number;
  /** How often the main thread stamps and the worker checks. */
  beatMs?: number;
  /** File the worker appends its one line to before killing; null = stderr. */
  logFile: string | null;
}

// Plain JS: run with `eval: true`, so the build needs no extra asset.
const WORKER_SOURCE = `
const { workerData } = require("node:worker_threads");
const fs = require("node:fs");
const { shared, stallMs, beatMs, logFile } = workerData;
const beat = new BigInt64Array(shared, 0, 1);
const ctl = new Int32Array(shared, 8, 1); // 1 = stopped
for (;;) {
  // Sleeps beatMs, or wakes at once on stop().
  Atomics.wait(ctl, 0, 0, beatMs);
  if (Atomics.load(ctl, 0) === 1) break;
  const idle = Date.now() - Number(Atomics.load(beat, 0));
  if (idle > stallMs) {
    const line = "[" + new Date().toISOString() + "] [ERROR] Main thread made no progress for "
      + Math.round(idle / 1000) + " s (limit " + Math.round(stallMs / 1000)
      + " s, openwolf.daemon.stall_restart_seconds); killing pid " + process.pid
      + " so the process manager restarts it\\n";
    try { logFile ? fs.appendFileSync(logFile, line) : process.stderr.write(line); } catch {}
    process.kill(process.pid, "SIGKILL");
    break;
  }
}
`;

export function startStallWatchdog(opts: StallWatchdogOptions): StallWatchdog | null {
  if (!(Number.isFinite(opts.stallMs) && opts.stallMs > 0)) return null;
  const beatMs = Math.max(50, Math.min(opts.beatMs ?? 5000, Math.floor(opts.stallMs / 4)));
  const shared = new SharedArrayBuffer(16);
  const beat = new BigInt64Array(shared, 0, 1);
  const ctl = new Int32Array(shared, 8, 1);
  const stamp = () => Atomics.store(beat, 0, BigInt(Date.now()));
  stamp();
  const timer = setInterval(stamp, beatMs);
  timer.unref();
  const worker = new Worker(WORKER_SOURCE, {
    eval: true,
    // The source is CommonJS; inherited flags such as --input-type=module
    // would parse it as ESM, where `require` is undefined.
    execArgv: [],
    workerData: { shared, stallMs: opts.stallMs, beatMs, logFile: opts.logFile },
  });
  worker.unref();
  // A broken watchdog must never take the daemon down, but must not be silent.
  worker.on("error", (err) => {
    process.stderr.write(`[openwolf] stall watchdog failed: ${err?.message ?? err}\n`);
  });
  return {
    stop() {
      clearInterval(timer);
      Atomics.store(ctl, 0, 1);
      Atomics.notify(ctl, 0);
    },
  };
}

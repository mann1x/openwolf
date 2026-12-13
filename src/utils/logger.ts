import * as fs from "node:fs";
import * as path from "node:path";

export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

export class Logger {
  private logFile: string | null;
  private level: LogLevel;

  constructor(logFile: string | null, level: LogLevel = "info") {
    this.logFile = logFile;
    this.level = level;
    if (logFile) {
      const dir = path.dirname(logFile);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }
  }

  private shouldLog(level: LogLevel): boolean {
    return LEVEL_ORDER[level] >= LEVEL_ORDER[this.level];
  }

  private format(level: LogLevel, message: string): string {
    const ts = new Date().toISOString();
    return `[${ts}] [${level.toUpperCase()}] ${message}`;
  }

  /** Rotate past this size to `<file>.1` (one generation kept). */
  static maxBytes = 10 * 1024 * 1024;
  private writes = 0;

  private rotate(): void {
    if (!this.logFile) return;
    try {
      if (fs.statSync(this.logFile).size < Logger.maxBytes) return;
      fs.renameSync(this.logFile, this.logFile + ".1");
    } catch {}
  }

  private write(level: LogLevel, message: string): void {
    if (!this.shouldLog(level)) return;
    const line = this.format(level, message);
    // With a log file and no terminal (pm2, a service), the file is the log:
    // echoing to stdout made pm2 keep a second, never-rotated copy of every
    // line (3.2 GB beside 2.3 GB of daemon.log on one host).
    if (!this.logFile || process.stdout.isTTY) {
      if (level === "error") {
        console.error(line);
      } else {
        console.log(line);
      }
    }
    if (this.logFile) {
      // There was no rotation at all: a log loop grew one file to 152 MB.
      if (this.writes++ % 100 === 0) this.rotate();
      fs.appendFileSync(this.logFile, line + "\n", "utf-8");
    }
  }

  debug(msg: string): void { this.write("debug", msg); }
  info(msg: string): void { this.write("info", msg); }
  warn(msg: string): void { this.write("warn", msg); }
  error(msg: string): void { this.write("error", msg); }
}

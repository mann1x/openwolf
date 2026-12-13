import { test } from "node:test";
import * as assert from "node:assert";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
// memory-migrate.ts imports ../hooks/trusted-memory.js, which type stripping
// cannot resolve to its .ts source, so it is loaded from the build output.
import {
  claudeMemoryDir,
  syncCerebrumToClaudeMemory,
  syncClaudeMemoryIndexToCerebrum,
} from "../dist/src/cli/memory-migrate.js";

const CEREBRUM = "# Cerebrum\n\n## User Preferences\n\n- prefers tabs\n\n## Do-Not-Repeat\n\n- 2026-12-01 never force-push main\n";
const PRIVATE_INDEX = "# Memory\n\n- [LAN host](reference_lan.md) — inference box at 192.0.2.7:11434\n";

function project(config: object) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "ow-bridge-home-"));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ow-bridge-root-"));
  const wolf = path.join(root, ".wolf");
  fs.mkdirSync(wolf);
  fs.writeFileSync(path.join(wolf, "cerebrum.md"), CEREBRUM);
  fs.writeFileSync(path.join(wolf, "config.json"), JSON.stringify(config));
  const mem = claudeMemoryDir(root, home);
  fs.mkdirSync(mem, { recursive: true });
  fs.writeFileSync(path.join(mem, "MEMORY.md"), PRIVATE_INDEX);
  return { home, root, wolf, mem };
}

test("by default the native memory index never reaches cerebrum.md", () => {
  const p = project({ openwolf: {} });
  assert.strictEqual(syncClaudeMemoryIndexToCerebrum(p.root, p.wolf, p.home), false);
  const cerebrum = fs.readFileSync(path.join(p.wolf, "cerebrum.md"), "utf-8");
  assert.strictEqual(cerebrum, CEREBRUM);
  assert.ok(!cerebrum.includes("192.0.2.7"));
});

test("by default cerebrum is not written into Claude's MEMORY.md", () => {
  const p = project({ openwolf: {} });
  const r = syncCerebrumToClaudeMemory(p.root, p.wolf, p.home);
  assert.deepStrictEqual(r.synced, []);
  assert.strictEqual(fs.readFileSync(path.join(p.mem, "MEMORY.md"), "utf-8"), PRIVATE_INDEX);
  assert.deepStrictEqual(fs.readdirSync(p.mem), ["MEMORY.md"]);
});

test("a block left by an earlier mirror is removed when the bridge is off", () => {
  const p = project({ openwolf: { memory_bridge: true } });
  assert.strictEqual(syncClaudeMemoryIndexToCerebrum(p.root, p.wolf, p.home), true);
  assert.ok(fs.readFileSync(path.join(p.wolf, "cerebrum.md"), "utf-8").includes("192.0.2.7"));
  fs.writeFileSync(path.join(p.wolf, "config.json"), JSON.stringify({ openwolf: {} }));
  syncClaudeMemoryIndexToCerebrum(p.root, p.wolf, p.home);
  assert.strictEqual(fs.readFileSync(path.join(p.wolf, "cerebrum.md"), "utf-8"), CEREBRUM);
});

test("an unreadable config keeps the bridge off", () => {
  const p = project({});
  fs.writeFileSync(path.join(p.wolf, "config.json"), "{not json");
  assert.strictEqual(syncClaudeMemoryIndexToCerebrum(p.root, p.wolf, p.home), false);
  assert.strictEqual(fs.readFileSync(path.join(p.wolf, "cerebrum.md"), "utf-8"), CEREBRUM);
});

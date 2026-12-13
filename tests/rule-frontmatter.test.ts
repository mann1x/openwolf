import { test } from "node:test";
import * as assert from "node:assert";
import * as fs from "node:fs";

// The Claude rule template: the file, and the copies init/update inline.
// `globs: **/*` was invalid YAML (an unquoted `*` opens an alias) and is a
// Cursor key; Claude Code reads `paths:`, and a rule without one applies to
// every file already.
function frontmatters(): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  out.push(["template", fs.readFileSync("src/templates/claude-rules-openwolf.md", "utf8")]);
  for (const f of ["src/cli/init.ts", "src/cli/update.ts"]) {
    const m = fs.readFileSync(f, "utf8").match(/"claude-rules-openwolf\.md": `([^`]*)/);
    assert.ok(m, `${f} inlines the rule template`);
    out.push([f, m![1].replace(/\\n/g, "\n")]);
  }
  return out;
}

test("the Claude rule frontmatter is plain YAML with no Cursor globs key", () => {
  for (const [where, text] of frontmatters()) {
    const fm = text.match(/^---\n([\s\S]*?)\n---\n/);
    assert.ok(fm, `${where} opens with frontmatter`);
    for (const line of fm![1].split("\n")) {
      const [, key, value] = line.match(/^([A-Za-z_]+):\s*(.*)$/) ?? [];
      assert.ok(key, `${where}: "${line}" is a key: value line`);
      assert.notStrictEqual(key, "globs", `${where} carries no globs key`);
      assert.ok(!/^[*&!%@`|>{[]/.test(value), `${where}: ${key} value needs quoting in YAML`);
    }
  }
});

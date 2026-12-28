import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const vendor = fileURLToPath(new URL("../../../vendor/sfinder-wasm/", import.meta.url));
const upstream = path.join(vendor, "upstream");
const manifest = JSON.parse(readFileSync(path.join(vendor, "release-manifest.json"), "utf8")) as {
  version: string;
  retainedLegacy: string[];
  files: { path: string; role: string; bytes: number; sha256: string }[];
};

function filesUnder(dir: string): string[] {
  return readdirSync(path.join(upstream, dir), { withFileTypes: true }).flatMap((entry) => {
    const relative = path.posix.join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(relative) : [relative];
  });
}

describe("Curated SFinder product boundary", () => {
  it("retains only manifest-bound runtime/legal payload and untouched legacy ignore files", () => {
    expect(manifest.version).toBe("4.2.1");
    expect(JSON.parse(readFileSync(path.join(upstream, "package.json"), "utf8")).version).toBe(manifest.version);
    expect(filesUnder("").sort()).toEqual([...manifest.files.map((row) => row.path), ...manifest.retainedLegacy].sort());
    for (const row of manifest.files) {
      const bytes = readFileSync(path.join(upstream, row.path));
      expect(bytes.byteLength, row.path).toBe(row.bytes);
      expect(createHash("sha256").update(bytes).digest("hex"), row.path).toBe(row.sha256);
      expect(row.path).not.toMatch(/^(?:tests|docs|scripts|rust)\//);
    }
    for (const legal of ["LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md", "third_party/ORTools/Eigen/SOURCE.md", "third_party/source/Eigen-3.4.0/Eigen/Core", "third_party/source/HiGHS-1.15.1.zip"]) {
      expect(manifest.files.some((row) => row.path === legal && row.role === "legal"), legal).toBe(true);
    }
  });

  it("closes static modules, asset URLs and known dynamic Node dependencies", () => {
    const pending = ["src/pc-worker-runtime.mjs", "src/pc-wasm-backend.mjs", "src/batch-wasm-backend.mjs", "src/batch-worker-runtime.mjs", "src/worker-bridge.mjs"];
    const visited = new Set<string>();
    while (pending.length) {
      const relative = pending.pop()!;
      if (visited.has(relative)) continue;
      const file = path.join(upstream, relative);
      expect(existsSync(file), relative).toBe(true);
      if (statSync(file).isDirectory()) continue;
      visited.add(relative);
      if (!/\.[cm]?js$/.test(relative)) continue;
      const text = readFileSync(file, "utf8");
      const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
      const references: string[] = [];
      const visit = (node: ts.Node): void => {
        if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
          if (node.moduleSpecifier.text.startsWith(".")) references.push(node.moduleSpecifier.text);
        }
        if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) {
          if (node.arguments[0].text.startsWith(".")) references.push(node.arguments[0].text);
        }
        if (ts.isNewExpression(node) && node.expression.getText(source) === "URL" && node.arguments?.length === 2
          && node.arguments[1]!.getText(source) === "import.meta.url" && ts.isStringLiteral(node.arguments[0]!)) {
          references.push(node.arguments[0]!.text);
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
      for (const reference of references) {
        // The release omits ORTools' generic executor, which SFinder never uses.
        if (relative === "src/vendor/ortools/node/cp-sat.js" && reference === "./cp_sat/worker.js") continue;
        pending.push(path.posix.normalize(path.posix.join(path.posix.dirname(relative), reference)));
      }
      if (["src/cpsat-size.worker.mjs", "src/quality-worker-task.mjs"].includes(relative)) {
        pending.push("src/vendor/ortools/node/cp-sat.js");
      }
      // Node loads its own CP-SAT glue but shares the browser CP-SAT binary.
      if (relative === "src/vendor/ortools/node/runtime_loader.js") {
        pending.push("src/vendor/ortools/node-wasm/cp_sat_runtime_node.js", "src/vendor/ortools/wasm/cp_sat_runtime.wasm");
      }
    }
    expect([...visited].sort()).toEqual(manifest.files.filter((row) => row.role === "runtime").map((row) => row.path).sort());
    for (const module of ["src/cpsat-size.worker.mjs", "src/cpsat-quality-model.mjs"]) {
      expect(readFileSync(path.join(upstream, module), "utf8")).toMatch(/executor:\s*['"]direct['"]/);
    }
  // Parsing the OR-Tools glue (~20k lines per file) takes several seconds under full-suite load.
  }, 30_000);
});

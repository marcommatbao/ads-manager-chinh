import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Source guards: runtime behavior remains covered by credential tests. These
// checks prevent accidentally restoring project-wide dynamic filesystem tracing.
const source = readFileSync(resolve(process.cwd(), "lib/settings/google-credentials.ts"), "utf8");
const config = readFileSync(resolve(process.cwd(), "next.config.ts"), "utf8");

describe("runtime credential tracing boundary", () => {
  it("marks every credential read/existence path without replacing custom paths", () => {
    const accesses = [...source.matchAll(/fs\.(readFileSync|existsSync)\(([^)]*)\)/g)];
    expect(accesses).toHaveLength(4);
    for (const [, method, args] of accesses) {
      expect(args).toBe(method === "readFileSync"
        ? '/* turbopackIgnore: true */ file, "utf8"'
        : "/* turbopackIgnore: true */ file");
    }
    expect(source).toContain('file = path.resolve(process.cwd(), "data/google-settings.json")');
    expect(source).toContain("decodeGoogleCredentials(JSON.parse(raw))");
    expect(source).toContain('if ((e as NodeJS.ErrnoException).code === "ENOENT") return {}');
  });

  it("retains runtime-data exclusions without excluding application modules", () => {
    const exclusions = config.match(/outputFileTracingExcludes:\s*\{([\s\S]*?)\n  \}/)?.[1];
    expect(exclusions).toBeDefined();
    const paths = [...exclusions!.matchAll(/"(\.\/[^"\n]+)"/g)].map((match) => match[1]);
    expect(paths).toEqual(["./.claude/**/*", "./tests/**/*", "./docs/**/*", "./data/**/*"]);
    expect(config).not.toMatch(/ignoreBuildErrors\s*:\s*true/);
    expect(config).toContain("outputFileTracingIncludes:");
    expect(config).toContain("serverExternalPackages:");
  });
});

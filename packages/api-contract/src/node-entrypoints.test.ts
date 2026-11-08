import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const packageDirectory = fileURLToPath(new URL("..", import.meta.url));
const entrypoints = [
  "runtime",
  "color-basis",
  "wechat-auth",
  "outfit-library",
  "outfit-library-schema",
];

describe("API contract native Node entrypoints", () => {
  it.each(["require", "import"] as const)("loads runtime exports with native Node %s", (loader) => {
    // Vitest transforms TS imports and can hide failures in the compiled backend's native loader.
    const load = loader === "require" ? "Promise.resolve(require(name))" : "import(name)";
    const source = `
      (async () => {
        const modules = {};
        for (const entry of ${JSON.stringify(entrypoints)}) {
          const name = '@five/api-contract/' + entry;
          modules[entry] = await ${load};
        }
        if (typeof modules.runtime.isPublicColorBasis !== 'function'
          || typeof modules['color-basis'].isPublicColorBasis !== 'function'
          || !modules['wechat-auth'].isWechatLoginRequest({code:'test-code'})
          || modules['wechat-auth'].isWechatLoginRequest({code:'test-code',openid:'untrusted'})
          || !modules['outfit-library-schema'].OUTFIT_LIBRARY_SCHEMA) {
          throw new Error('Runtime exports are incomplete');
        }
        process.stdout.write('runtime entrypoints loaded');
      })().catch(error => { process.stderr.write(String(error)); process.exitCode = 1; });
    `;
    const result = spawnSync(process.execPath, ["-e", source], {
      cwd: packageDirectory,
      encoding: "utf8",
      env: { ...process.env, NODE_OPTIONS: "" },
      timeout: 10_000,
    });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe("runtime entrypoints loaded");
  });
});

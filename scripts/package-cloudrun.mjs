import { createHash } from "node:crypto";
import { cp, lstat, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { resolve, relative, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = fileURLToPath(new URL("../", import.meta.url));
const destination = resolve(root, process.argv[2] ?? "output/deployment/five-cloudrun-source");
await mkdir(destination, { recursive: false }); // Refuse overwriting an existing delivery.
const files = [];
const roots = [
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "apps/backend/package.json",
  "apps/backend/tsconfig.json",
  "apps/backend/tsconfig.build.json",
  "apps/backend/src",
  "apps/backend/migrations",
  "apps/backend/scripts/admin-credentials.ts",
  "packages/api-contract/package.json",
  "packages/api-contract/src",
  "deploy/wechat-cloudrun",
];
async function copy(path) {
  const info = await lstat(path);
  const name = relative(root, path);
  if (info.isSymbolicLink()) throw new Error(`Source bundle rejects symlink: ${name}`);
  if (info.isDirectory()) {
    for (const child of await readdir(path)) await copy(join(path, child));
    return;
  }
  if (/\.(?:test|test-support)\.ts$/u.test(name)) return;
  // Allow source/config only. Never recurse over the repository root or copy runtime data.
  if (
    !/\.(?:ts|mts|mjs|json|yaml|md)$/u.test(name) &&
    !name.endsWith("/Dockerfile") &&
    !name.endsWith("/environment.example")
  ) {
    throw new Error(`Unexpected file in source allowlist: ${name}`);
  }
  await mkdir(resolve(destination, name, ".."), { recursive: true });
  await cp(path, resolve(destination, name));
  files.push(name);
}
for (const path of roots) await copy(resolve(root, path));
await cp(resolve(root, ".dockerignore"), resolve(destination, ".dockerignore"));
files.push(".dockerignore");
const manifest = [];
for (const path of files.sort())
  manifest.push(
    `${createHash("sha256")
      .update(await readFile(resolve(destination, path)))
      .digest("hex")}  ${path}`,
  );
await writeFile(resolve(destination, "SHA256SUMS"), manifest.join("\n") + "\n");
execFileSync("tar", ["-czf", `${destination}.tar.gz`, "-C", destination, "."], {
  env: { ...process.env, COPYFILE_DISABLE: "1" },
});
console.log(
  `Source directory: ${destination}\nArchive: ${destination}.tar.gz\nFiles: ${files.length}`,
);

import { describe, expect, it } from "vitest";
import { checkPackageSizes } from "./package-size.mjs";

const MiB = 1024 * 1024;

describe("小程序分包体积预算", () => {
  it("主包和分包各自计量，合计超过2MiB仍可构建", () => {
    expect(
      checkPackageSizes(
        [
          { name: "app.js", bytes: MiB },
          { name: "jido/assets/scapes/creek.jpg", bytes: MiB },
          { name: "jido/lib/runtime.js", bytes: 500 },
          { name: "jidother/index.js", bytes: 100 },
        ],
        ["jido/"],
      ),
    ).toEqual({
      mainBytes: MiB + 100,
      subPackages: [{ root: "jido", bytes: MiB + 500 }],
      totalBytes: 2 * MiB + 600,
    });
  });

  it("只允许显式预览开关跳过单包预算", () => {
    const files = [{ name: "app.js", bytes: 2 * MiB + 1 }];
    expect(() => checkPackageSizes(files, [])).toThrow();
    expect(checkPackageSizes(files, [], { allowOversize: true }).mainBytes).toBe(2 * MiB + 1);
  });

  it.each([
    ["主包", "app.js"],
    ["jido", "jido/assets/audio/rain.m4a"],
  ])("阻止 %s 超出单包预算", (label, name) => {
    expect(() => checkPackageSizes([{ name, bytes: 2 * MiB + 1 }], ["jido"])).toThrow(label);
  });

  it("单包恰好处于预算边界时通过", () => {
    expect(checkPackageSizes([{ name: "app.js", bytes: 2 * MiB }], []).mainBytes).toBe(2 * MiB);
  });

  it("每个分包均未超限仍检查总量", () => {
    const roots = Array.from({ length: 11 }, (_, index) => `package-${index}`);
    expect(() =>
      checkPackageSizes(
        roots.map((root) => ({ name: `${root}/asset.jpg`, bytes: 2 * MiB })),
        roots,
      ),
    ).toThrow("总包超过本地20MiB");
  });
});

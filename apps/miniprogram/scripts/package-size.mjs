// 本地按源码产物保守检查；微信工具还会编译、压缩并处理共享样式，上传体积以工具结果为准。
const PACKAGE_BUDGET_BYTES = 2 * 1024 * 1024;
const TOTAL_BUDGET_BYTES = 20 * 1024 * 1024;

export function checkPackageSizes(files, subpackageRoots, options = {}) {
  const allowOversize = options.allowOversize === true;
  const roots = subpackageRoots.map((root) => root.replace(/\/$/, ""));
  const subPackages = roots.map((root) => ({ root, bytes: 0 }));
  let mainBytes = 0;
  let totalBytes = 0;
  for (const { name, bytes } of files) {
    const subPackage = subPackages.find(({ root }) => name.startsWith(`${root}/`));
    if (subPackage) subPackage.bytes += bytes;
    else mainBytes += bytes;
    totalBytes += bytes;
  }
  for (const entry of [{ root: "主包", bytes: mainBytes }, ...subPackages]) {
    if (entry.bytes > PACKAGE_BUDGET_BYTES && !allowOversize) {
      throw new Error(
        `小程序${entry.root}超过本地2MiB体积预算：${entry.bytes}字节，请先优化素材。`,
      );
    }
  }
  if (totalBytes > TOTAL_BUDGET_BYTES) {
    throw new Error(`小程序总包超过本地20MiB体积预算：${totalBytes}字节，请先优化素材。`);
  }
  return { mainBytes, subPackages, totalBytes };
}

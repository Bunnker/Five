// 微信预览版展示请求失败原因，正式版仍使用用户可读的通用提示。
export function previewNetworkDiagnostics(): boolean {
  try {
    const version = wx.getAccountInfoSync().miniProgram.envVersion;
    return version === "develop" || version === "trial";
  } catch {
    return false;
  }
}

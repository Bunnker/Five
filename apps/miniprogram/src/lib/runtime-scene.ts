export function isTimelineSinglePage(): boolean {
  return (
    typeof wx !== "undefined" &&
    typeof wx.getLaunchOptionsSync === "function" &&
    wx.getLaunchOptionsSync().scene === 1154
  );
}

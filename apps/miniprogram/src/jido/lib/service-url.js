// HTTP 仅供开发者工具连接同一台电脑；手机上的 localhost 指向手机自己。
function isServiceUrl(platform, value) {
  if (typeof value !== "string") return false;
  if (/^https:\/\/[^\s/?#@]+(?:\/[^\s?#]*)?$/.test(value)) return true;
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(?::([0-9]{1,5}))?\/?$/.exec(value);
  if (!local || (local[2] && (+local[2] < 1 || +local[2] > 65535))) return false;
  try {
    return (
      platform.getDeviceInfo().platform === "devtools" &&
      platform.getAccountInfoSync().miniProgram.envVersion === "develop"
    );
  } catch {
    return false;
  }
}
module.exports = { isServiceUrl };

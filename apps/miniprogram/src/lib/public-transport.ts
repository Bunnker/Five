import type { Transport } from "./content";
import { apiOrigin } from "../config";

const REQUEST_TIMEOUT_MS = 8_000;
const WATCHDOG_MARGIN_MS = 1_000;

/** 微信原生请求偶尔不回调时也要结束加载态；内容日期仍完全由服务端决定。 */
export const publicTransport: Transport = (endpoint) =>
  new Promise((resolve, reject) => {
    const started = Date.now();
    let finished = false;
    let task: ReturnType<typeof wx.request> | undefined;
    const watchdog = setTimeout(() => {
      if (finished) return;
      finished = true;
      reject(new Error("内容请求超时"));
      try {
        if (task && typeof task.abort === "function") task.abort();
      } catch {
        // 超时结果已交给调用方；取消失败不能让页面再次卡住。
      }
    }, REQUEST_TIMEOUT_MS + WATCHDOG_MARGIN_MS);
    const fail = (error: unknown) => {
      if (finished) return;
      finished = true;
      clearTimeout(watchdog);
      reject(error);
    };
    try {
      task = wx.request({
        url: `${apiOrigin}${endpoint}`,
        timeout: REQUEST_TIMEOUT_MS,
        method: "GET",
        success: (response) => {
          if (finished) return;
          finished = true;
          clearTimeout(watchdog);
          resolve({
            status: response.statusCode,
            data: response.data,
            headers: response.header,
            elapsedMs: Math.abs(Date.now() - started),
          });
        },
        fail,
      });
    } catch (error) {
      fail(error);
    }
  });

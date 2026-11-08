import { describe, expect, it, vi } from "vitest";
import {
  WechatAuthSession,
  type StoredWechatSession,
  type WechatAuthPorts,
  type WechatAuthResponse,
  type WechatAuthState,
} from "./wechat-auth";

const now = Date.parse("2026-09-11T04:00:00Z");
const token = "a".repeat(43);
const expiresAt = "2026-09-18T04:00:00Z";
const identity = { expiresAt, user: { id: "user-test" } };
const loginData = { ...identity, accessToken: token, tokenType: "Bearer" };
const saved: StoredWechatSession = { accessToken: token, expiresAt };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function harness(initial: unknown = null, configured = true) {
  let storage = initial;
  let currentNow = now;
  const login = vi.fn<WechatAuthPorts["login"]>().mockResolvedValue("wechat-once-code");
  const request = vi
    .fn<WechatAuthPorts["request"]>()
    .mockResolvedValue({ status: 200, data: loginData });
  const write = vi.fn((session: StoredWechatSession) => {
    storage = { ...session };
  });
  const clear = vi.fn(() => {
    storage = null;
  });
  const ports: WechatAuthPorts = {
    configured,
    login,
    request,
    read: () => storage,
    write,
    clear,
    now: () => currentNow,
  };
  const session = new WechatAuthSession(ports);
  return {
    session,
    login,
    request,
    write,
    clear,
    ports,
    stored: () => storage,
    setNow: (value: number) => {
      currentNow = value;
    },
  };
}

describe("可选微信登录会话", () => {
  it("匿名恢复不调用微信或后端；点击后只提交code，token不进入状态", async () => {
    const h = harness();
    const states: WechatAuthState[] = [];
    h.session.subscribe((state) => states.push(state));
    await h.session.restore();
    expect(h.login).not.toHaveBeenCalled();
    expect(h.request).not.toHaveBeenCalled();
    await h.session.login();
    expect(h.request).toHaveBeenCalledExactlyOnceWith({
      method: "POST",
      path: "/api/v1/auth/wechat/sessions",
      data: { code: "wechat-once-code" },
    });
    expect(h.stored()).toEqual(saved);
    expect(h.session.state.phase).toBe("authenticated");
    expect(JSON.stringify(states)).not.toContain(token);
    expect(JSON.stringify(states)).not.toContain("wechat-once-code");
    expect(JSON.stringify(h.stored())).not.toContain("user-test");
  });

  it("重复点击共享一次登录，不重复获取code或签发会话", async () => {
    const h = harness();
    const code = deferred<string>();
    h.login.mockReturnValue(code.promise);
    const first = h.session.login();
    const second = h.session.login();
    expect(first).toBe(second);
    code.resolve("once");
    await Promise.all([first, second]);
    expect(h.login).toHaveBeenCalledOnce();
    expect(h.request).toHaveBeenCalledOnce();
  });

  it.each([
    [401, "AUTHENTICATION_FAILED"],
    [400, "INVALID_ARGUMENT"],
    [429, "RATE_LIMITED"],
    [503, "WECHAT_AUTH_UNAVAILABLE"],
  ])("登录失败%s/%s保持匿名并可以重新发起", async (status, code) => {
    const h = harness();
    h.request.mockResolvedValueOnce({ status, data: { error: { code, message: token } } });
    await h.session.login();
    expect(h.session.state.phase).not.toBe("authenticated");
    expect(h.session.state.message).toBeTruthy();
    expect(h.session.state.message).not.toContain(token);
    expect(h.stored()).toBeNull();
    await h.session.login();
    expect(h.session.state.phase).toBe("authenticated");
    expect(h.login).toHaveBeenCalledTimes(2);
  });

  it("微信失败与网络失败不保存身份，后续可重试", async () => {
    const h = harness();
    h.login.mockRejectedValueOnce(new Error("微信失败"));
    await h.session.login();
    expect(h.request).not.toHaveBeenCalled();
    h.request.mockRejectedValueOnce(new Error("network"));
    await h.session.login();
    expect(h.session.state.phase).toBe("anonymous");
    expect(h.stored()).toBeNull();
    await h.session.login();
    expect(h.session.state.phase).toBe("authenticated");
  });

  it("未配置服务时显示不可用，错误响应的额外身份字段也不接受", async () => {
    const unavailable = harness(null, false);
    await unavailable.session.restore();
    await unavailable.session.login();
    expect(unavailable.session.state.phase).toBe("unavailable");
    expect(unavailable.login).not.toHaveBeenCalled();
    expect(unavailable.request).not.toHaveBeenCalled();
    const h = harness();
    h.request.mockResolvedValue({
      status: 200,
      data: { ...loginData, session_key: "not-allowed" },
    });
    await h.session.login();
    expect(h.stored()).toBeNull();
    expect(h.session.state.phase).not.toBe("authenticated");
  });

  it("恢复先GET验证，成功后保持服务端绝对有效期，不续期7天", async () => {
    const h = harness(saved);
    const response = deferred<WechatAuthResponse>();
    h.request.mockReturnValue(response.promise);
    const restoring = h.session.restore();
    expect(h.session.state.phase).toBe("restoring");
    response.resolve({ status: 200, data: identity });
    await restoring;
    expect(h.request).toHaveBeenCalledExactlyOnceWith({
      method: "GET",
      path: "/api/v1/auth/session",
      accessToken: token,
    });
    expect(h.login).not.toHaveBeenCalled();
    expect(h.stored()).toEqual(saved);
    expect(h.session.state.phase).toBe("authenticated");
  });

  it("本地过期或服务端401清理会话", async () => {
    const expired = harness({ ...saved, expiresAt: "2026-09-11T04:00:00Z" });
    await expired.session.restore();
    expect(expired.request).not.toHaveBeenCalled();
    expect(expired.stored()).toBeNull();
    const revoked = harness(saved);
    revoked.request.mockResolvedValue({ status: 401 });
    await revoked.session.restore();
    expect(revoked.stored()).toBeNull();
    expect(revoked.session.state.phase).toBe("anonymous");
  });

  it("恢复网络失败保留尚有效token，不假装已登录；重试仍用GET", async () => {
    const h = harness(saved);
    h.request
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ status: 200, data: identity });
    await h.session.restore();
    expect(h.session.state.phase).toBe("unverified");
    expect(h.stored()).toEqual(saved);
    await h.session.login();
    expect(h.session.state.phase).toBe("authenticated");
    expect(h.login).not.toHaveBeenCalled();
    expect(h.request.mock.calls.every(([request]) => request.method === "GET")).toBe(true);
  });

  it("已建立会话再次回到页面时遇到网络抖动仍保持登录状态", async () => {
    const h = harness(saved);
    h.request
      .mockResolvedValueOnce({ status: 200, data: identity })
      .mockRejectedValueOnce(new Error("offline"));
    await h.session.restore();
    expect(h.session.state.phase).toBe("authenticated");
    h.setNow(now + 60_000);
    await h.session.restore();
    expect(h.session.state.phase).toBe("authenticated");
    expect(h.stored()).toEqual(saved);
  });

  it("已验证会话在短时间内回到页面不重复请求认证接口", async () => {
    const h = harness(saved);
    h.request.mockResolvedValue({ status: 200, data: identity });
    await h.session.restore();
    await h.session.restore();
    expect(h.request).toHaveBeenCalledOnce();
    h.setNow(now + 60_000);
    h.request.mockResolvedValueOnce({ status: 200, data: identity });
    await h.session.restore();
    expect(h.request).toHaveBeenCalledTimes(2);
  });

  it.each([204, 401])("退出等待服务端%s后才清理本地", async (status) => {
    const h = harness(saved);
    const response = deferred<WechatAuthResponse>();
    h.request.mockReturnValue(response.promise);
    const exiting = h.session.logout();
    expect(h.stored()).toEqual({ ...saved, pendingLogout: true });
    expect(h.session.state.phase).toBe("signing-out");
    expect(h.clear).not.toHaveBeenCalled();
    response.resolve({ status });
    await exiting;
    expect(h.stored()).toBeNull();
    expect(h.session.state.phase).toBe("anonymous");
  });

  it("退出网络失败保留可重试token与退出意图，重新进入先退出而不恢复身份", async () => {
    const h = harness(saved);
    h.request.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ status: 204 });
    await h.session.logout();
    expect(h.session.state.phase).toBe("logout-failed");
    expect(h.stored()).toEqual({ ...saved, pendingLogout: true });
    const reopened = new WechatAuthSession(h.ports);
    await reopened.restore();
    expect(reopened.state.phase).toBe("anonymous");
    expect(h.stored()).toBeNull();
    expect(h.request.mock.calls.every(([request]) => request.method === "DELETE")).toBe(true);
  });

  it("较晚返回的恢复结果不能复活已退出身份", async () => {
    const h = harness(saved);
    const response = deferred<WechatAuthResponse>();
    h.request.mockImplementation((request) =>
      request.method === "GET" ? response.promise : Promise.resolve({ status: 204 }),
    );
    const restoring = h.session.restore();
    await Promise.resolve();
    await h.session.logout();
    response.resolve({ status: 200, data: identity });
    await restoring;
    expect(h.stored()).toBeNull();
    expect(h.session.state.phase).toBe("anonymous");
  });

  it("登录途中退出会等待签发并撤销新token，不发布已登录状态", async () => {
    const h = harness();
    const code = deferred<string>();
    const states: WechatAuthState[] = [];
    h.session.subscribe((state) => states.push(state));
    h.login.mockReturnValue(code.promise);
    h.request.mockImplementation((request) =>
      Promise.resolve(
        request.method === "POST" ? { status: 200, data: loginData } : { status: 204 },
      ),
    );
    const entering = h.session.login();
    const exiting = h.session.logout();
    const redundantRestore = h.session.restore();
    expect(redundantRestore).toBe(exiting);
    code.resolve("one-code");
    await Promise.all([entering, exiting]);
    expect(h.request.mock.calls.map(([request]) => request.method)).toEqual(["POST", "DELETE"]);
    expect(states.some((state) => state.phase === "authenticated")).toBe(false);
    expect(h.stored()).toBeNull();
    expect(h.session.state.phase).toBe("anonymous");
  });

  it("取消订阅后不再触发页面更新，重订阅取得当前身份", async () => {
    const h = harness();
    const listener = vi.fn();
    const unsubscribe = h.session.subscribe(listener);
    unsubscribe();
    await h.session.login();
    expect(listener).toHaveBeenCalledTimes(1);
    h.session.subscribe(listener);
    expect(listener).toHaveBeenLastCalledWith({ phase: "authenticated", message: "" });
  });
});

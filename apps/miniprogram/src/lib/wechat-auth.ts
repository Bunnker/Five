import type { components } from "@five/api-contract";
import {
  isWechatAccessToken,
  isWechatLoginRequest,
  isWechatLoginResponse,
  isWechatSession,
  type WechatLoginResponse,
} from "@five/api-contract/wechat-auth";

type LoginRequest = components["schemas"]["WechatLoginRequest"];
type AuthErrorCode = components["schemas"]["ErrorCode"];

export type StoredWechatSession = Pick<WechatLoginResponse, "accessToken" | "expiresAt"> & {
  pendingLogout?: boolean;
};
export type WechatAuthState = {
  phase:
    | "anonymous"
    | "restoring"
    | "authenticating"
    | "authenticated"
    | "signing-out"
    | "unverified"
    | "logout-failed"
    | "unavailable";
  message: string;
};
export type WechatAuthRequest = {
  method: "POST" | "GET" | "DELETE" | "PUT";
  path: "/api/v1/auth/wechat/sessions" | "/api/v1/auth/session" | `/api/v1/me/${string}`;
  accessToken?: string;
  data?:
    | LoginRequest
    | components["schemas"]["SaveOutfitFavorite"]
    | components["schemas"]["UserProfileUpdate"]
    | components["schemas"]["UserAccountRequest"]
    | components["schemas"]["UserFeedbackCreate"]
    | components["schemas"]["UserPointEventCreate"];
  idempotencyKey?: string;
};
export type WechatAuthResponse = { status: number; data?: unknown };
export type WechatAuthPorts = {
  configured: boolean;
  login: () => Promise<string>;
  request: (request: WechatAuthRequest) => Promise<WechatAuthResponse>;
  read: () => unknown;
  write: (session: StoredWechatSession) => void;
  clear: () => void;
  now: () => number;
};
type LoginResult =
  { ok: true; session: StoredWechatSession; userId: string } | { ok: false; message: string };
type Operation = {
  kind: "restore" | "login" | "logout";
  revision: number;
  promise: Promise<void>;
  acquired?: Promise<LoginResult>;
};

const NETWORK_MESSAGE = "网络暂时不稳定，请稍后重试。穿衣内容仍可正常查看。";
const UNAVAILABLE_MESSAGE = "微信登录暂不可用，请稍后重试。";
const SESSION_REVALIDATION_INTERVAL_MILLISECONDS = 60_000;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function validExpiry(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}
function storedSession(value: unknown): value is StoredWechatSession {
  return (
    record(value) &&
    isWechatAccessToken(value.accessToken) &&
    validExpiry(value.expiresAt) &&
    (value.pendingLogout === undefined || typeof value.pendingLogout === "boolean")
  );
}
function responseMessage(response: WechatAuthResponse): string {
  const value = response.data;
  const code: AuthErrorCode | undefined =
    record(value) && record(value.error) && typeof value.error.code === "string"
      ? (value.error.code as AuthErrorCode)
      : undefined;
  switch (code) {
    case "AUTHENTICATION_FAILED":
    case "INVALID_ARGUMENT":
      return "微信登录未完成，请重新点击登录。";
    case "USER_ACCOUNT_RESTRICTED":
      return "账号已停用，请联系管理员；公共穿衣内容仍可浏览。";
    case "RATE_LIMITED":
      return "操作有些频繁，请稍后再试。";
    case "WECHAT_AUTH_UNAVAILABLE":
      return UNAVAILABLE_MESSAGE;
    default:
      return response.status === 429 ? "操作有些频繁，请稍后再试。" : NETWORK_MESSAGE;
  }
}

/** 只管理可选身份。令牌不进入订阅状态，也不参与穿衣内容或会员演示权限。 */
export class WechatAuthSession {
  private stateValue: WechatAuthState = { phase: "anonymous", message: "" };
  private listeners = new Set<(state: WechatAuthState) => void>();
  private session: StoredWechatSession | null = null;
  private userId?: string;
  private loaded = false;
  private revision = 0;
  private operation?: Operation;
  private lastVerifiedAt: number | null = null;

  constructor(private readonly ports: WechatAuthPorts) {}

  get state(): WechatAuthState {
    return { ...this.stateValue };
  }

  get accountId(): string | undefined {
    return this.stateValue.phase === "authenticated" ? this.userId : undefined;
  }

  subscribe(listener: (state: WechatAuthState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  private update(phase: WechatAuthState["phase"], message = ""): void {
    this.stateValue = { phase, message };
    for (const listener of this.listeners) listener(this.state);
  }

  private load(): boolean {
    if (this.loaded) return true;
    try {
      const saved = this.ports.read();
      if (storedSession(saved)) {
        this.session = {
          accessToken: saved.accessToken,
          expiresAt: saved.expiresAt,
          ...(saved.pendingLogout ? { pendingLogout: true } : {}),
        };
      } else if (saved) {
        this.ports.clear();
      }
      this.loaded = true;
      return true;
    } catch {
      this.update("unverified", "暂时无法读取登录信息，请重试。");
      return false;
    }
  }

  private save(session: StoredWechatSession): boolean {
    this.session = session;
    try {
      this.ports.write({ ...session });
      return true;
    } catch {
      return false;
    }
  }

  private clear(): void {
    this.session = null;
    this.userId = undefined;
    this.lastVerifiedAt = null;
    try {
      this.ports.clear();
    } catch {
      // 服务端已确认失效；即使本地清理失败，下次也必须重新向服务端验证。
    }
  }

  private start(
    kind: Operation["kind"],
    work: (revision: number) => Promise<void>,
    acquired?: Promise<LoginResult>,
  ): Promise<void> {
    const revision = ++this.revision;
    const promise = Promise.resolve()
      .then(() => work(revision))
      .catch(() => {
        if (revision === this.revision)
          this.update(kind === "logout" ? "logout-failed" : "unverified", NETWORK_MESSAGE);
      })
      .finally(() => {
        if (this.operation?.revision === revision) this.operation = undefined;
      });
    this.operation = { kind, revision, promise, acquired };
    return promise;
  }

  restore(): Promise<void> {
    if (this.operation) return this.operation.promise;
    if (!this.ports.configured) {
      this.update("unavailable", UNAVAILABLE_MESSAGE);
      return Promise.resolve();
    }
    if (!this.load()) return Promise.resolve();
    const saved = this.session;
    if (!saved) {
      this.update("anonymous");
      return Promise.resolve();
    }
    if (saved.pendingLogout) return this.logout();
    if (Date.parse(saved.expiresAt) <= this.ports.now()) {
      this.clear();
      this.update("anonymous", "登录已过期，可重新微信登录。");
      return Promise.resolve();
    }
    if (
      this.stateValue.phase === "authenticated" &&
      this.lastVerifiedAt !== null &&
      this.ports.now() - this.lastVerifiedAt < SESSION_REVALIDATION_INTERVAL_MILLISECONDS
    ) {
      return Promise.resolve();
    }
    const wasAuthenticated = this.stateValue.phase === "authenticated";
    this.update("restoring");
    return this.start("restore", async (revision) => {
      const response = await this.ports
        .request({
          method: "GET",
          path: "/api/v1/auth/session",
          accessToken: saved.accessToken,
        })
        .catch(() => ({ status: 0, data: undefined }));
      if (revision !== this.revision) return;
      if (response.status === 401) {
        this.clear();
        this.update("anonymous", "登录已失效，可重新微信登录。");
      } else if (response.status === 200 && isWechatSession(response.data)) {
        if (Date.parse(response.data.expiresAt) <= this.ports.now()) {
          this.clear();
          this.update("anonymous", "登录已过期，可重新微信登录。");
          return;
        }
        const persisted = this.save({
          accessToken: saved.accessToken,
          expiresAt: response.data.expiresAt,
        });
        this.userId = response.data.user.id;
        if (persisted) this.lastVerifiedAt = this.ports.now();
        this.update(
          persisted ? "authenticated" : "unverified",
          persisted ? "" : "登录信息未能保存，请重试。",
        );
      } else {
        // A valid local token must survive a transient network/backend failure.
        // Keep the authenticated UI when this is a revalidation of an already
        // established session; a fresh app instance still reports unverified.
        this.update(wasAuthenticated ? "authenticated" : "unverified", responseMessage(response));
      }
    });
  }

  async authorizedRequest(
    request: Omit<WechatAuthRequest, "accessToken" | "path"> & {
      path: `/api/v1/me/${string}`;
    },
  ): Promise<WechatAuthResponse> {
    if (this.operation) await this.operation.promise;
    const saved = this.session;
    if (!saved || saved.pendingLogout || this.stateValue.phase !== "authenticated")
      return { status: 401 };
    if (Date.parse(saved.expiresAt) <= this.ports.now()) {
      this.clear();
      this.update("anonymous", "登录已过期，请重新登录。");
      return { status: 401 };
    }
    const revision = this.revision;
    const response = await this.ports.request({ ...request, accessToken: saved.accessToken });
    // Never release account data to an old screen after logout or a different login.
    if (revision !== this.revision || this.session?.accessToken !== saved.accessToken)
      return { status: 401 };
    if (response.status === 401) {
      this.clear();
      this.update("anonymous", "登录已失效，请重新登录。");
    }
    return response;
  }

  private async acquire(): Promise<LoginResult> {
    let code: string;
    try {
      code = await this.ports.login();
    } catch {
      return { ok: false, message: "未能完成微信登录，请重试。" };
    }
    if (!isWechatLoginRequest({ code })) return { ok: false, message: "微信登录未完成，请重试。" };
    try {
      const response = await this.ports.request({
        method: "POST",
        path: "/api/v1/auth/wechat/sessions",
        data: { code },
      });
      if (
        response.status !== 200 ||
        !isWechatLoginResponse(response.data) ||
        Date.parse(response.data.expiresAt) <= this.ports.now()
      ) {
        return { ok: false, message: responseMessage(response) };
      }
      return {
        ok: true,
        session: { accessToken: response.data.accessToken, expiresAt: response.data.expiresAt },
        userId: response.data.user.id,
      };
    } catch {
      return { ok: false, message: NETWORK_MESSAGE };
    }
  }

  login(): Promise<void> {
    if (this.operation) return this.operation.promise;
    if (!this.ports.configured) {
      this.update("unavailable", UNAVAILABLE_MESSAGE);
      return Promise.resolve();
    }
    if (!this.load()) return Promise.resolve();
    if (this.session) return this.restore();
    this.update("authenticating");
    const acquired = Promise.resolve().then(() => this.acquire());
    return this.start(
      "login",
      async (revision) => {
        const result = await acquired;
        if (revision !== this.revision) return;
        if (!result.ok) {
          this.update(
            result.message === UNAVAILABLE_MESSAGE ? "unavailable" : "anonymous",
            result.message,
          );
          return;
        }
        const persisted = this.save(result.session);
        this.userId = result.userId;
        if (persisted) this.lastVerifiedAt = this.ports.now();
        this.update(
          persisted ? "authenticated" : "unverified",
          persisted ? "" : "登录信息未能保存，请重试。",
        );
      },
      acquired,
    );
  }

  logout(): Promise<void> {
    if (this.operation?.kind === "logout") return this.operation.promise;
    if (!this.load()) return Promise.resolve();
    const acquired = this.operation?.kind === "login" ? this.operation.acquired : undefined;
    if (this.session) this.save({ ...this.session, pendingLogout: true });
    this.update("signing-out");
    // 显式退出使旧恢复/登录回调失效；仍等待正在签发的令牌并将其一并撤销。
    return this.start("logout", async (revision) => {
      const result = acquired ? await acquired : undefined;
      if (revision !== this.revision) return;
      if (result?.ok) this.save({ ...result.session, pendingLogout: true });
      const saved = this.session;
      if (!saved) {
        this.update("anonymous");
        return;
      }
      const response = await this.ports.request({
        method: "DELETE",
        path: "/api/v1/auth/session",
        accessToken: saved.accessToken,
      });
      if (revision !== this.revision) return;
      if (response.status === 204 || response.status === 401) {
        this.clear();
        this.lastVerifiedAt = null;
        this.update("anonymous");
      } else {
        this.update("logout-failed", "退出未完成，请重试。登录信息已保留以便安全退出。");
      }
    });
  }
}

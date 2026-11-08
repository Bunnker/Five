import { createHmac, randomBytes } from "node:crypto";

import type { Clock } from "../request-context/request-context-resolver";
import { resolveHttpRequestId } from "../http/request-id";
import {
  WECHAT_LOGIN_PATH,
  WECHAT_SESSION_PATH,
  wechatError,
  type WechatErrorEnvelope,
} from "./wechat-auth.http";

interface AuthRequest {
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
  url?: string;
  method?: string;
}
interface AuthReply {
  header(name: string, value: string | number): AuthReply;
  status(code: number): AuthReply;
  send(body: WechatErrorEnvelope): unknown;
}
interface AuthFastifyInstance {
  addHook(
    name: "onRequest",
    hook: (request: AuthRequest, reply: AuthReply, done: () => void) => void,
  ): void;
  addHook(
    name: "onError",
    hook: (request: AuthRequest, reply: AuthReply, error: unknown, done: () => void) => void,
  ): void;
  addHook(
    name: "onSend",
    hook: (
      request: AuthRequest,
      reply: AuthReply,
      payload: unknown,
      done: (error: Error | null, payload?: unknown) => void,
    ) => void,
  ): void;
  addHook(name: "onClose", hook: (instance: unknown, done: () => void) => void): void;
}

const WINDOW_MILLISECONDS = 60_000;
const SOURCE_CAPACITY = 30;
// A restored session performs a small burst of profile, points and favorites
// reads. Keep those requests bounded, but do not make normal navigation share
// the low anonymous/login bucket.
const SESSION_CAPACITY = 120;
const MAX_SOURCE_BUCKETS = 4_096;
const PARSER_ERROR_CODES = new Set([
  "FST_ERR_CTP_BODY_TOO_LARGE",
  "FST_ERR_CTP_INVALID_JSON_BODY",
  "FST_ERR_CTP_EMPTY_JSON_BODY",
  "FST_ERR_CTP_INVALID_MEDIA_TYPE",
]);

/** Installed during module construction, before route registration or request body parsing. */
export function installWechatAuthProtection(instance: AuthFastifyInstance, clock: Clock): void {
  const secret = randomBytes(32);
  const buckets = new Map<string, { count: number; resetAt: number }>();
  const parserErrors = new WeakMap<AuthRequest, WechatErrorEnvelope>();
  const isAuth = (request: AuthRequest) =>
    [WECHAT_LOGIN_PATH, WECHAT_SESSION_PATH].includes(request.url?.split("?", 1)[0] ?? "") ||
    /^\/api\/v1\/me\//.test(request.url ?? "");
  const rateLimit = (request: AuthRequest) => {
    const path = request.url?.split("?", 1)[0] ?? "";
    const source = createHmac("sha256", secret)
      .update(request.ip ?? "unknown")
      .digest("hex");
    // The login and session-verification endpoints keep the strict source
    // bucket. Authenticated account reads are still bounded by source, but
    // have room for the profile, points and favorites requests made together
    // when the user opens the personal page. This avoids trusting an
    // unverified bearer token as a rate-limit identity.
    if (path.startsWith("/api/v1/me/")) {
      return {
        key: `account:${source}`,
        capacity: SESSION_CAPACITY,
      };
    }
    return {
      key: `auth:${source}`,
      capacity: SOURCE_CAPACITY,
    };
  };
  const requestId = (request: AuthRequest) =>
    resolveHttpRequestId(
      typeof request.headers["x-request-id"] === "string"
        ? request.headers["x-request-id"]
        : undefined,
    );

  instance.addHook("onRequest", (request, reply, done) => {
    if (!isAuth(request)) return done();
    const id = requestId(request);
    request.headers["x-request-id"] = id;
    reply.header("Cache-Control", "no-store").header("X-Request-Id", id);
    const now = clock.now().getTime();
    const { key, capacity } = rateLimit(request);
    let bucket = buckets.get(key);
    if (bucket === undefined || bucket.resetAt <= now) {
      if (buckets.size >= MAX_SOURCE_BUCKETS) {
        for (const [oldKey, value] of buckets) if (value.resetAt <= now) buckets.delete(oldKey);
      }
      // Reject new sources while full rather than evicting active buckets and permitting bypass.
      if (!buckets.has(key) && buckets.size >= MAX_SOURCE_BUCKETS) {
        reply.header("Retry-After", 60).status(429).send(wechatError("RATE_LIMITED", id));
        return;
      }
      bucket = { count: 0, resetAt: now + WINDOW_MILLISECONDS };
      buckets.set(key, bucket);
    }
    if (bucket.count >= capacity) {
      reply
        .header("Retry-After", Math.max(1, Math.ceil((bucket.resetAt - now) / 1_000)))
        .status(429)
        .send(wechatError("RATE_LIMITED", id));
      return;
    }
    bucket.count += 1;
    done();
  });
  instance.addHook("onError", (request, _reply, error, done) => {
    if (isAuth(request) && typeof error === "object" && error !== null) {
      const code = (error as { code?: unknown }).code;
      if (typeof code === "string" && PARSER_ERROR_CODES.has(code)) {
        parserErrors.set(request, wechatError("INVALID_ARGUMENT", requestId(request)));
      }
    }
    done();
  });
  instance.addHook("onSend", (request, reply, payload, done) => {
    if (!isAuth(request)) return done(null, payload);
    reply.header("Cache-Control", "no-store").header("X-Request-Id", requestId(request));
    const error = parserErrors.get(request);
    if (error === undefined) return done(null, payload);
    parserErrors.delete(request);
    reply.header("Content-Type", "application/json; charset=utf-8").status(400);
    done(null, JSON.stringify(error));
  });
  instance.addHook("onClose", (_instance, done) => {
    buckets.clear();
    done();
  });
}

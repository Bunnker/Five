import "reflect-metadata";

import { Module } from "@nestjs/common";
import { APP_FILTER, NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isContractSchema } from "@five/api-contract/outfit-library";
import type { AdminAuthService, SessionPrincipal } from "../admin-auth/admin-auth.service";
import type { OutfitLibraryRepository } from "../outfit-library/outfit-library.repository";
import {
  OutfitLibraryService,
  parseOutfitLibraryFilters,
} from "../outfit-library/outfit-library.service";
import { RequestContextResolver } from "../request-context/request-context-resolver";
import { formatDayCorrectionEtag } from "./admin-content.validation";
import { AdminHttpExceptionFilter } from "./admin-http-exception.filter";
import { ADMIN_AUTH_SERVICE, OUTFIT_LIBRARY_SERVICE } from "./admin-http.providers";
import { AdminOutfitLibraryController } from "./admin-outfit-library.controller";
import { installAdminRequestProtection } from "./admin-request-protection";

const now = "2026-08-01T08:00:00.000Z";
const women = { code: "adult_women", label: "成年女性" } as const;
const men = { code: "adult_men", label: "成年男性" } as const;
const principal: SessionPrincipal = {
  absoluteExpiresAt: new Date("2026-08-01T20:00:00.000Z"),
  accountId: "admin-1",
  credentialRevision: 4,
  csrfToken: "c".repeat(43),
  idleExpiresAt: new Date("2026-08-01T08:30:00.000Z"),
  issuedAt: new Date(now),
  sessionTokenDigest: Buffer.alloc(32, 2),
  username: "operator",
};
const auth = {
  authenticateSession: vi.fn(),
  preflight: vi.fn(),
  recordCsrfRejected: vi.fn(),
} as unknown as AdminAuthService;
const repository = {
  getSelection: vi.fn(),
  selectDayOutfit: vi.fn(),
} as unknown as OutfitLibraryRepository;
const revision = { correctionRevision: 2, draftRevision: 3 };
const path = "/admin/api/v1/day-corrections/correction-1/outfits/required_primary";
const headers = {
  cookie: `five_admin_session=${"s".repeat(43)}`,
  origin: "http://127.0.0.1:3000",
  "x-csrf-token": "c".repeat(43),
  "if-match": formatDayCorrectionEtag(revision),
  "idempotency-key": "outfit-channel-selection",
};

@Module({
  controllers: [AdminOutfitLibraryController],
  providers: [
    { provide: ADMIN_AUTH_SERVICE, useValue: auth },
    { provide: OUTFIT_LIBRARY_SERVICE, useValue: new OutfitLibraryService(repository) },
    {
      provide: RequestContextResolver,
      useValue: new RequestContextResolver({ now: () => new Date(now) }),
    },
    { provide: APP_FILTER, useClass: AdminHttpExceptionFilter },
  ],
})
class OutfitChannelHttpModule {}

describe("admin outfit channel HTTP selection", () => {
  let app: NestFastifyApplication;
  beforeAll(async () => {
    app = await NestFactory.create<NestFastifyApplication>(
      OutfitChannelHttpModule,
      new FastifyAdapter({ logger: false }),
      { logger: false },
    );
    installAdminRequestProtection(
      app.getHttpAdapter().getInstance(),
      auth,
      new Set([headers.origin]),
    );
    await app.init();
  });
  afterAll(async () => app.close());
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(auth.authenticateSession).mockResolvedValue(principal);
  });

  it.each([{ audience: undefined }, { audience: women }, { audience: men }])(
    "passes GET's explicit audience $audience to the repository and preserves legacy omission",
    async ({ audience }) => {
      const selected = audience === undefined ? {} : { audience };
      const selection = {
        correctionId: "correction-1",
        draftId: "draft-1",
        fortuneDate: "2026-08-02",
        imageSlot: "required_primary" as const,
        currentUse: null,
        candidates: [],
        nextCursor: null,
        ...selected,
      };
      vi.mocked(repository.getSelection).mockResolvedValue({
        kind: "ok",
        created: false,
        etag: null,
        value: { selection, revision },
      });
      const response = await app.inject({
        method: "GET",
        headers,
        url: audience === undefined ? path : `${path}?audience=${audience.code}`,
      });
      expect(response.statusCode).toBe(200);
      expect(repository.getSelection).toHaveBeenCalledWith("correction-1", "required_primary", {
        limit: 20,
        ...(audience === undefined ? {} : { audience: audience.code }),
      });
      expect(response.headers.etag).toBe(formatDayCorrectionEtag(revision));
      expect(response.json()).toEqual(selection);
      expect(isContractSchema("DayOutfitSelection", response.json())).toBe(true);
    },
  );

  it.each(["unknown", "men", "women", "all", "adult_unisex", "adult_general", ""])(
    "rejects unsupported GET audience %s before repository access",
    async (audience) => {
      const response = await app.inject({
        method: "GET",
        headers,
        url: `${path}?audience=${audience}`,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { code: "INVALID_ARGUMENT" } });
      expect(repository.getSelection).not.toHaveBeenCalled();
    },
  );

  it.each([{ audience: undefined }, { audience: women }, { audience: men }])(
    "passes PUT's explicit audience $audience through the shared request schema",
    async ({ audience }) => {
      const selected = audience === undefined ? {} : { audience };
      const body = {
        planVersion: "plan-1",
        assetId: "asset-1",
        allowRecentReuse: false,
        reason: "为所选频道更换搭配",
        ...selected,
      };
      vi.mocked(repository.selectDayOutfit).mockResolvedValue({ kind: "idempotency_conflict" });
      const response = await app.inject({
        method: "PUT",
        headers: { ...headers, "x-request-id": "outfit-channel-write" },
        url: path,
        payload: body,
      });
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ error: { code: "IDEMPOTENCY_KEY_REUSED" } });
      expect(repository.selectDayOutfit).toHaveBeenCalledWith(
        "correction-1",
        "required_primary",
        body,
        revision,
        expect.objectContaining({
          actorId: "admin-1",
          requestId: "outfit-channel-write",
          idempotencyKey: headers["idempotency-key"],
          ifMatch: headers["if-match"],
        }),
      );
    },
  );

  it.each(["unknown", "men", "all", "adult_unisex", "adult_general"])(
    "rejects unsupported PUT audience %s before repository access",
    async (code) => {
      const response = await app.inject({
        method: "PUT",
        headers,
        url: path,
        payload: {
          planVersion: "plan-1",
          assetId: "asset-1",
          allowRecentReuse: false,
          reason: "更换搭配",
          audience: { code, label: "请求频道" },
        },
      });
      expect(response.statusCode).toBe(400);
      expect(repository.selectDayOutfit).not.toHaveBeenCalled();
    },
  );

  it("keeps channel filters scoped to date selection", () => {
    expect(
      parseOutfitLibraryFilters("selection", {
        audience: "adult_men",
        limit: "10",
        cursor: "channel-bound-cursor",
      }),
    ).toEqual({ audience: "adult_men", limit: 10, cursor: "channel-bound-cursor" });
    expect(parseOutfitLibraryFilters("images", { audience: "adult_men" })).toBeNull();
    expect(
      parseOutfitLibraryFilters("selection", { audience: ["adult_women", "adult_men"] }),
    ).toBeNull();
  });

  it("preserves the repository's explicit missing-channel conflict", async () => {
    vi.mocked(repository.getSelection).mockResolvedValue({
      kind: "invalid_state",
      message: "此草稿没有所选频道，请明确选择已有频道。",
    });
    const response = await app.inject({
      method: "GET",
      headers,
      url: `${path}?audience=adult_men`,
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: "INVALID_STATE_TRANSITION" } });
  });
});

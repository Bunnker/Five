import { describe, expect, it, vi } from "vitest";

import { InMemoryContentProductionStore } from "./in-memory-content-production.store";
import { AutomaticContentProductionService } from "./content-production.service";

describe("automatic content production", () => {
  it("returns the same generated draft when a date is ensured more than once", async () => {
    const store = new InMemoryContentProductionStore();
    const service = new AutomaticContentProductionService(
      store,
      { now: () => new Date("2026-08-01T08:00:00.000Z") },
      {
        nextDraftId: () => "auto-draft-1",
        nextImageJobId: (slot) => `image-job-${slot}`,
      },
    );

    const first = await service.ensureDay({
      actorId: "admin-1",
      fortuneDate: "2026-08-02",
      idempotencyKey: "generate-2026-08-02-once",
      requestId: "production-request-1",
    });
    const repeated = await service.ensureDay({
      actorId: "system-worker",
      fortuneDate: "2026-08-02",
      idempotencyKey: "generate-2026-08-02-retry",
      requestId: "production-request-2",
    });

    expect(first).toMatchObject({
      kind: "accepted",
      production: {
        completedImageSlots: 0,
        draftId: "auto-draft-1",
        imageSlots: [
          { imageSlot: "required_primary", status: "pending" },
          { imageSlot: "required_alternative", status: "pending" },
          { imageSlot: "optional", status: "pending" },
        ],
        optionalImageStatus: "pending",
        pendingImageSlots: 2,
        requiredGenerationComplete: false,
      },
    });
    expect(repeated).toEqual({
      kind: "existing",
      production: first.kind === "accepted" ? first.production : undefined,
    });
    expect(await service.list()).toEqual({
      items: [first.kind === "accepted" ? first.production : undefined],
    });
  });

  it("rejects a new image generation cycle after the production draft is submitted", async () => {
    const store = new InMemoryContentProductionStore();
    const service = new AutomaticContentProductionService(
      store,
      { now: () => new Date("2026-08-01T08:00:00.000Z") },
      {
        nextDraftId: () => "auto-draft-submitted",
        nextImageJobId: (slot) => `image-job-submitted-${slot}`,
      },
    );
    await service.ensureDay({
      actorId: "admin-1",
      fortuneDate: "2026-08-02",
      idempotencyKey: "generate-2026-08-02-before-submit", // gitleaks:allow -- deterministic test fixture
      requestId: "production-before-submit",
    });
    store.markDraftSubmitted("auto-draft-submitted");

    await expect(
      service.requestImageSlotGeneration({
        actorId: "admin-1",
        draftId: "auto-draft-submitted",
        expectedDraftRevision: 1,
        fortuneDate: "2026-08-02",
        idempotencyKey: "generate-optional-after-submit-0001",
        imageSlot: "optional",
        reason: "已提交的 production 草稿不能再生图。",
        requestId: "production-after-submit",
      }),
    ).resolves.toEqual({ kind: "invalid_state" });
  });

  it("keeps same-slot generation jobs independent for audience channels", async () => {
    const store = new InMemoryContentProductionStore();
    const persist = vi.spyOn(store, "ensureGeneratedDay");
    const service = new AutomaticContentProductionService(
      store,
      { now: () => new Date("2026-08-01T08:00:00.000Z") },
      {
        nextDraftId: () => "auto-draft-audience",
        nextImageJobId: (slot, audience) => `image-job-${audience?.code ?? "legacy"}-${slot}`,
      },
    );
    const women = { code: "adult_women", label: "成年女性" } as const;
    const men = { code: "adult_men", label: "成年男性" } as const;

    const result = await service.ensureDay({
      actorId: "admin-1",
      audiences: [women, men],
      fortuneDate: "2026-08-02",
      idempotencyKey: "generate-audience-channels-0001",
      requestId: "production-audience-request-1",
    });

    expect(result).toMatchObject({
      kind: "accepted",
      production: {
        imageSlots: [
          { audience: women, imageSlot: "required_primary" },
          { audience: women, imageSlot: "required_alternative" },
          { audience: women, imageSlot: "optional" },
          { audience: men, imageSlot: "required_primary" },
          { audience: men, imageSlot: "required_alternative" },
          { audience: men, imageSlot: "optional" },
        ],
        pendingImageSlots: 4,
      },
    });
    const modules = persist.mock.calls[0]![0].draft.modules;
    expect(modules.audience_channels?.map((channel) => channel.audience)).toEqual([women, men]);
    expect(
      modules.audience_channels?.[1]?.copy_and_formula.outfitFormulas.every(
        (formula) => formula.audience.code === men.code,
      ),
    ).toBe(true);

    const first = await store.claimNextImageJob({
      attemptToken: "claim-audience-primary-women",
      claimedAt: "2026-08-02T08:00:00.000Z",
      leaseExpiresAt: "2026-08-02T08:05:00.000Z",
      workerId: "worker-1",
    });
    const second = await store.claimNextImageJob({
      attemptToken: "claim-audience-primary-men",
      claimedAt: "2026-08-02T08:00:00.000Z",
      leaseExpiresAt: "2026-08-02T08:05:00.000Z",
      workerId: "worker-1",
    });
    expect(first).toMatchObject({ audience: women, imageSlot: "required_primary" });
    expect(second).toMatchObject({ audience: men, imageSlot: "required_primary" });
  });

  it("normalizes duplicate audiences for draft, jobs and idempotent retries together", async () => {
    const store = new InMemoryContentProductionStore();
    const persist = vi.spyOn(store, "ensureGeneratedDay");
    const service = new AutomaticContentProductionService(store);
    const women = { code: "adult_women", label: "成年女性" };
    const men = { code: "adult_men", label: "成年男性" };
    const input = {
      actorId: "admin-1",
      fortuneDate: "2026-08-03",
      idempotencyKey: "deduplicate-audiences-0001",
      requestId: "audience-normalization",
    };
    expect(await service.ensureDay({ ...input, audiences: [women, men, women] })).toMatchObject({
      kind: "accepted",
      production: { pendingImageSlots: 4 },
    });
    expect(await service.ensureDay({ ...input, audiences: [women, men] })).toMatchObject({
      kind: "existing",
    });
    const first = persist.mock.calls[0]![0];
    expect(first.imageJobs).toHaveLength(6);
    expect(first.draft.modules.audience_channels).toHaveLength(2);
    expect(persist.mock.calls[1]![0].requestHash).toBe(first.requestHash);
  });

  it.each([{ audiences: [] }, { audiences: [{ code: "adult_men", label: " " }] }])(
    "rejects invalid audience input without persisting jobs: $audiences",
    async ({ audiences }) => {
      const store = new InMemoryContentProductionStore();
      const persist = vi.spyOn(store, "ensureGeneratedDay");
      const service = new AutomaticContentProductionService(store);
      expect(
        await service.ensureDay({
          actorId: "admin-1",
          fortuneDate: "2026-08-03",
          audiences,
          idempotencyKey: "invalid-audiences-0001",
          requestId: "invalid-audience",
        }),
      ).toEqual({ kind: "invalid_argument" });
      expect(persist).not.toHaveBeenCalled();
      expect(await service.list()).toEqual({ items: [] });
    },
  );
  it("requires both explicit channels for library reuse and creates no image jobs", async () => {
    const store = new InMemoryContentProductionStore();
    const persist = vi.spyOn(store, "ensureGeneratedDay");
    const service = new AutomaticContentProductionService(store);
    const input = {
      actorId: "admin-1",
      fortuneDate: "2026-10-13",
      imagePreparationMode: "library_reuse" as const,
      idempotencyKey: "library-reuse-mode-test",
      requestId: "library-reuse-mode-test",
    };
    const women = { code: "adult_women", label: "成年女性" };
    const men = { code: "adult_men", label: "成年男性" };
    expect(await service.ensureDay(input)).toEqual({ kind: "invalid_argument" });
    expect(await service.ensureDay({ ...input, audiences: [men] })).toEqual({
      kind: "invalid_argument",
    });
    expect(persist).not.toHaveBeenCalled();
    expect(await service.ensureDay({ ...input, audiences: [women, men] })).toMatchObject({
      kind: "accepted",
      production: {
        imagePreparationMode: "library_reuse",
        pendingImageSlots: 0,
        completedImageSlots: 0,
        requiredGenerationComplete: false,
      },
    });
    expect(persist.mock.calls[0]![0].imageJobs).toEqual([]);
    expect(persist.mock.calls[0]![0].production.imageSlots).toHaveLength(6);
  });
});

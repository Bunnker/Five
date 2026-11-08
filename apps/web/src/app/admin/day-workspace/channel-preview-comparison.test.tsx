import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  adminApi,
  type AdminApiResult,
  type AdminDayDetail,
  type AdminContentVersion,
  type AdminDailyImageSet,
  type ContentDraft,
} from "../admin-api";
import { ChannelPreviewComparison } from "./channel-preview-comparison";
import type { OutfitAudience } from "../library/outfit-library-api";

const women = { code: "adult_women", label: "成年女性" } as const;
const men = { code: "adult_men", label: "成年男性" } as const;
const fixture = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/admin-draft-preview.json"), "utf8"),
) as { draft: ContentDraft };
const basis = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/admin-calendar-basis.json"), "utf8"),
) as { detail: AdminDayDetail };
const ok = <T,>(data: T): Extract<AdminApiResult<T>, { ok: true }> => ({
  ok: true,
  data,
  response: new Response(null, { status: 200 }),
});
const unavailable = {
  ok: false,
  error: { kind: "api-error", status: 503, requestId: null, retryAfterSeconds: null },
} as const;
function facts() {
  const detail = structuredClone(basis.detail);
  detail.summary.fortuneDate = fixture.draft.fortuneDate;
  const contentVersion = detail.preview!.versions.contentVersion;
  const snapshot = structuredClone(fixture.draft.modules);
  snapshot.audience_channels = [women, men].map((audience) => {
    const visual = structuredClone(snapshot.visual_and_rights!);
    for (const asset of visual.assets) asset.assetId = `${asset.assetId}-${audience.code}`;
    for (const look of visual.looks) {
      look.audience = audience;
      look.lookId = `${look.lookId}-${audience.code}`;
      look.formulaId = `${look.formulaId}-${audience.code}`;
      look.coverAssetId = `${look.coverAssetId}-${audience.code}`;
      if (look.fallbackAssetId !== null)
        look.fallbackAssetId = `${look.fallbackAssetId}-${audience.code}`;
      look.detailAssetIds = look.detailAssetIds.map((id) => `${id}-${audience.code}`);
    }
    return {
      audience,
      copy_and_formula: {
        ...structuredClone(snapshot.copy_and_formula!),
        outfitFormulas: snapshot.copy_and_formula!.outfitFormulas.map((formula) => ({
          ...structuredClone(formula),
          audience,
          title: `${audience.label}线上穿法 ${formula.title}`,
          formulaId: `${formula.formulaId}-${audience.code}`,
          lookIds: formula.lookIds.map((id) => `${id}-${audience.code}`),
        })),
      },
      visual_and_rights: visual,
    };
  });
  const version: AdminContentVersion = {
    activeContentVersion: contentVersion,
    contentVersion,
    fortuneDate: detail.summary.fortuneDate,
    lifecycleRevision: 3,
    masterReviewEvidence: [],
    preflightChecks: [],
    snapshot,
    state: "published",
  };
  const imageSet: AdminDailyImageSet = {
    contentVersion,
    fortuneDate: version.fortuneDate,
    lifecycleRevision: 3,
    withdrawalEvents: [],
    assets: snapshot.audience_channels.flatMap((channel) => channel.visual_and_rights.assets),
    slots: snapshot.audience_channels.flatMap((channel) =>
      channel.visual_and_rights.looks.map((look): AdminDailyImageSet["slots"][number] => ({
        audience: channel.audience,
        lookId: look.lookId,
        imageSlot: look.imageSlot,
        coverAssetId: look.coverAssetId,
        fallbackAssetId: look.fallbackAssetId!,
        detailAssetIds: look.detailAssetIds,
        servedCoverAssetId: look.coverAssetId,
        servedDetailAssetIds: look.detailAssetIds,
        deliveryStatus: "active" as const,
      })),
    ),
  };
  return { detail, version, imageSet };
}
function comparison(detail: AdminDayDetail, audience: OutfitAudience = men) {
  return (
    <ChannelPreviewComparison
      detail={detail}
      audience={audience}
      surface="mini-program"
      displaySource={detail.previewSource}
      display={<p>默认女装公开图</p>}
      editing={<p>本次修改</p>}
      editingLabel="当前选中的编辑频道"
    />
  );
}
afterEach(() => vi.restoreAllMocks());

it.each(["looks", "outfitFormulas"] as const)(
  "keeps older partial previews readable when %s is absent",
  (missing) => {
    const data = facts();
    const partial: Partial<NonNullable<AdminDayDetail["preview"]>> = structuredClone(
      data.detail.preview!,
    );
    delete partial[missing];
    const detail = { ...data.detail, preview: partial as NonNullable<AdminDayDetail["preview"]> };
    const read = vi.spyOn(adminApi, "getContentVersion");
    render(comparison(detail, women));
    fireEvent.click(screen.getByRole("button", { name: "当前展示 · 女装" }));
    expect(screen.getByText("默认女装公开图")).toBeInTheDocument();
    expect(read).not.toHaveBeenCalled();
  },
);

it("does not guess a gender for an older preview that only contains its version", () => {
  const data = facts();
  const partial = { versions: data.detail.preview!.versions } as NonNullable<
    AdminDayDetail["preview"]
  >;
  vi.spyOn(adminApi, "getContentVersion").mockResolvedValue(unavailable);
  vi.spyOn(adminApi, "getDailyImageSet").mockResolvedValue(unavailable);
  render(comparison({ ...data.detail, preview: partial }));
  fireEvent.click(
    screen.getByRole("button", { name: "当前展示 · 默认频道，未区分男女（默认预览）" }),
  );
  expect(screen.getByRole("status")).toHaveTextContent("这份预览不代表男装");
  expect(screen.queryByRole("button", { name: "当前展示 · 男装" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "当前展示 · 女装" })).not.toBeInTheDocument();
});

it("reads the same published version's men's snapshot and served images for an exact comparison", async () => {
  const data = facts();
  const primary = data.imageSet.slots.find((slot) => slot.audience?.code === men.code)!;
  primary.deliveryStatus = "fallback";
  primary.servedCoverAssetId = primary.fallbackAssetId;
  vi.spyOn(adminApi, "getContentVersion").mockResolvedValue(ok(data.version));
  vi.spyOn(adminApi, "getDailyImageSet").mockResolvedValue(ok(data.imageSet));
  render(comparison(data.detail));
  const button = await screen.findByRole("button", { name: "当前展示 · 男装" });
  fireEvent.click(button);
  expect(screen.queryByText("默认女装公开图")).not.toBeInTheDocument();
  expect(screen.getAllByText(/成年男性线上穿法/u).length).toBeGreaterThan(0);
  const images = screen.getAllByRole("img");
  expect(
    images.some(
      (image) =>
        image.getAttribute("src") ===
        `/admin/api/v1/image-assets/${primary.servedCoverAssetId}/preview`,
    ),
  ).toBe(true);
  expect(images.some((image) => image.getAttribute("src")?.includes(primary.coverAssetId))).toBe(
    false,
  );
  expect(adminApi.getContentVersion).toHaveBeenCalledWith(data.version.contentVersion);
  expect(adminApi.getDailyImageSet).toHaveBeenCalledWith(data.version.contentVersion);
});

it("labels a default women's preview explicitly when the men's current channel cannot be read", async () => {
  const data = facts();
  vi.spyOn(adminApi, "getContentVersion").mockResolvedValue(unavailable);
  vi.spyOn(adminApi, "getDailyImageSet").mockResolvedValue(unavailable);
  render(comparison(data.detail));
  fireEvent.click(screen.getByRole("button", { name: "当前展示 · 女装（默认预览）" }));
  expect(screen.getByRole("status")).toHaveTextContent("这份预览不代表男装");
  expect(screen.getByText("默认女装公开图")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "当前展示 · 男装" })).not.toBeInTheDocument();
});

it("rejects a version and image set read from different lifecycle revisions", async () => {
  const data = facts();
  vi.spyOn(adminApi, "getContentVersion").mockResolvedValue(ok(data.version));
  vi.spyOn(adminApi, "getDailyImageSet").mockResolvedValue(
    ok({ ...data.imageSet, lifecycleRevision: 4 }),
  );
  render(comparison(data.detail));
  await act(async () => {
    await Promise.resolve();
  });
  expect(screen.getByRole("button", { name: "当前展示 · 女装（默认预览）" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "当前展示 · 男装" })).not.toBeInTheDocument();
});

it("ignores a late men's response after the comparison switches back to women", async () => {
  const data = facts();
  let resolveVersion!: (value: ReturnType<typeof ok<AdminContentVersion>>) => void;
  vi.spyOn(adminApi, "getContentVersion").mockReturnValue(
    new Promise((resolve) => {
      resolveVersion = resolve;
    }),
  );
  vi.spyOn(adminApi, "getDailyImageSet").mockResolvedValue(ok(data.imageSet));
  const view = render(comparison(data.detail));
  view.rerender(comparison(data.detail, women));
  await act(async () => resolveVersion(ok(data.version)));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "当前展示 · 女装" })).toBeInTheDocument(),
  );
  expect(screen.queryByRole("button", { name: "当前展示 · 男装" })).not.toBeInTheDocument();
});

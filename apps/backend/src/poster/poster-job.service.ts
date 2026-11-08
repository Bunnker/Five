import { createHash, randomUUID } from "node:crypto";

import type { components } from "@five/api-contract";

import { RequestContextResolver } from "../request-context/request-context-resolver";
import { isPublicOutfitDate } from "../today/public-outfit-visibility";
import type { PublishedContentReader } from "../today/today-content.service";
import type { PosterJobRecord, PosterJobRepository } from "./poster-job.repository";
import { projectDailyContentAudience } from "../today/daily-content.service";
import { posterContentIdentity } from "./poster-content-identity";

type CreatePosterJobRequest = components["schemas"]["CreatePosterJobRequest"];
type PosterJob = components["schemas"]["PosterJob"];

export type CreatePosterJobResult =
  | { job: PosterJob; kind: "accepted" | "existing" }
  | {
      currentActiveContentVersion: string | null;
      kind: "version_changed";
    }
  | { kind: "idempotency_conflict" }
  | { kind: "not_open" }
  | { kind: "rate_limited"; queueCapacity: number; retryAfterSeconds: number }
  | { kind: "unavailable" };

const QUEUE_RETRY_AFTER_SECONDS = 30;

function canonicalRequestHash(input: CreatePosterJobRequest): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        channelId: input.channelId,
        expectedContentVersion: input.expectedContentVersion,
        fortuneDate: input.fortuneDate,
        ...(input.audience === undefined ? {} : { audience: input.audience }),
      }),
      "utf8",
    )
    .digest("hex");
}

function publicJob(record: PosterJobRecord): PosterJob {
  return {
    ...(record.audience === undefined ? {} : { audience: record.audience }),
    assetUrl: record.assetUrl,
    channelId: record.channelId,
    currentActiveContentVersion: record.currentActiveContentVersion,
    entry: record.entry,
    jobId: record.jobId,
    posterInstanceId: record.posterInstanceId,
    posterTemplateVersion: record.posterTemplateVersion,
    sourceContentVersion: record.sourceContentVersion,
    status: record.status,
  };
}

function createLandingUrl(
  webOrigin: string,
  { audience, channelId, expectedContentVersion, fortuneDate }: CreatePosterJobRequest,
  referralId: string,
): string {
  const url = new URL(`/daily/${fortuneDate}`, webOrigin);
  url.searchParams.set("channelId", channelId);
  url.searchParams.set("expectedContentVersion", expectedContentVersion);
  url.searchParams.set("referralId", referralId);
  url.searchParams.set("referralKind", "poster");
  if (audience !== undefined) url.searchParams.set("audience", audience);
  return url.toString();
}

export class PosterJobService {
  constructor(
    private readonly repository: PosterJobRepository,
    private readonly publishedContentReader: PublishedContentReader,
    private readonly requestContextResolver: RequestContextResolver,
    private readonly createJobId: () => string = randomUUID,
    private readonly publicWebOrigin = "http://127.0.0.1:3000",
  ) {}

  async create(
    input: CreatePosterJobRequest,
    idempotencyKey: string,
  ): Promise<CreatePosterJobResult> {
    if (!isPublicOutfitDate(input.fortuneDate, this.requestContextResolver.resolve())) {
      return { kind: "not_open" };
    }
    const requestHash = canonicalRequestHash(input);
    try {
      const replay = await this.repository.findByIdempotency(idempotencyKey, requestHash, true);
      if (replay.kind === "existing") {
        return { job: publicJob(replay.record), kind: "existing" };
      }
      if (replay.kind === "idempotency_conflict") {
        return replay;
      }
    } catch {
      return { kind: "unavailable" };
    }

    let content;
    try {
      content = await this.publishedContentReader.findActiveByFortuneDate(
        input.fortuneDate,
        input.audience,
      );
      if (content !== null) content = projectDailyContentAudience(content, input.audience);
      if (input.audience !== undefined && content?.looks.length === 0) content = null;
    } catch {
      return { kind: "unavailable" };
    }

    const currentActiveContentVersion = content?.versions.contentVersion ?? null;
    if (
      content === null ||
      content.fortuneDate !== input.fortuneDate ||
      currentActiveContentVersion !== input.expectedContentVersion
    ) {
      return { currentActiveContentVersion, kind: "version_changed" };
    }

    const posterTemplateVersion = content.versions.posterTemplateVersion;
    if (
      posterTemplateVersion.length === 0 ||
      content.share.posterTemplateVersion !== posterTemplateVersion
    ) {
      return { kind: "unavailable" };
    }

    try {
      const jobId = this.createJobId();
      const result = await this.repository.createOrReuse({
        ...input,
        deliveryIdentity: posterContentIdentity(content),
        currentActiveContentVersion,
        idempotencyKey,
        jobId,
        landingUrl: createLandingUrl(this.publicWebOrigin, input, jobId),
        posterTemplateVersion,
        requestHash,
      });
      if (result.kind === "idempotency_conflict") {
        return result;
      }
      if (result.kind === "rate_limited") {
        return { ...result, retryAfterSeconds: QUEUE_RETRY_AFTER_SECONDS };
      }
      return {
        job: publicJob(result.record),
        kind: result.kind === "created" ? "accepted" : "existing",
      };
    } catch {
      return { kind: "unavailable" };
    }
  }

  async get(jobId: string): Promise<PosterJob | null> {
    const record = await this.repository.findById(jobId);
    if (
      record === null ||
      !isPublicOutfitDate(record.fortuneDate, this.requestContextResolver.resolve())
    ) {
      return null;
    }
    if (
      record.status === "ready" &&
      (record.assetKey === null || !(await this.assetIsCurrent(record.assetKey)))
    ) {
      const current = await this.publishedContentReader.findActiveByFortuneDate(
        record.fortuneDate,
        record.audience,
      );
      return {
        ...publicJob(record),
        status: "version_changed",
        assetUrl: null,
        entry: null,
        posterInstanceId: null,
        currentActiveContentVersion: current?.versions.contentVersion ?? null,
      };
    }
    return publicJob(record);
  }

  async assetIsCurrent(assetKey: string): Promise<boolean> {
    const record = await this.repository.findByAssetKey(assetKey);
    if (
      record === null ||
      !isPublicOutfitDate(record.fortuneDate, this.requestContextResolver.resolve())
    )
      return false;
    const current = await this.publishedContentReader.findActiveByFortuneDate(
      record.fortuneDate,
      record.audience,
    );
    if (current === null || current.versions.contentVersion !== record.sourceContentVersion)
      return false;
    const projected = projectDailyContentAudience(current, record.audience);
    return (
      (record.audience === undefined || projected.looks.length > 0) &&
      record.deliveryIdentity === posterContentIdentity(projected)
    );
  }
}

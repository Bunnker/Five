import { randomUUID } from "node:crypto";
import { resolveDayColorBasis } from "../calendar/day-color-basis";

import type { GeneratedImageUploader } from "../content-production/content-image-production.worker";
import { buildDailyOutfitImagePrompt } from "../content-production/daily-outfit-image-prompt";
import type { GeneratedImage, ImageGenerator } from "../content-production/openai-image.generator";
import type { DayCorrectionImageJobStore } from "./day-correction-image-job.store";
import type { ClaimedDayCorrectionImageJob } from "./day-correction-image-job.store";
import type { OutfitGenerationCheckpoints } from "../outfit-library/outfit-generation-checkpoint";
import {
  buildOutfitPlanImagePrompt,
  OUTFIT_PLAN_PROMPT_VERSION,
} from "../outfit-library/outfit-image-prompt";

interface DayCorrectionImageWorkerClock {
  now(): Date;
}

const SYSTEM_CLOCK: DayCorrectionImageWorkerClock = { now: () => new Date() };
const WORKER_ID = `day-correction-image-${process.pid}`;

export type DayCorrectionImageWorkerRunResult =
  "failed" | "generated" | "generated_stale" | "idle" | "not_configured" | "retrying" | "stale";

export class DayCorrectionImageWorker {
  constructor(
    private readonly store: DayCorrectionImageJobStore,
    private readonly generator: ImageGenerator | null,
    private readonly uploader: GeneratedImageUploader,
    private readonly clock: DayCorrectionImageWorkerClock = SYSTEM_CLOCK,
    private readonly outfitCheckpoints: OutfitGenerationCheckpoints | null = null,
  ) {}

  async runOne(): Promise<DayCorrectionImageWorkerRunResult> {
    if (this.generator === null) return "not_configured";
    const claimedAt = this.clock.now();
    const attemptToken = randomUUID();
    const job = await this.store.claimNext({
      attemptToken,
      claimedAt: claimedAt.toISOString(),
      leaseExpiresAt: new Date(claimedAt.getTime() + 10 * 60_000).toISOString(),
      workerId: WORKER_ID,
    });
    if (job === null) return "idle";
    if (job.outfitUseId !== undefined) return this.runOutfitJob(job, attemptToken);
    try {
      const prompt = buildDailyOutfitImagePrompt({
        ...(job.audience === undefined ? {} : { audience: job.audience }),
        imageSlot: job.imageSlot,
        modules: job.modules,
      });
      const image: GeneratedImage = await this.generator.generate({ prompt });
      const uploaded = await this.uploader.upload({
        bytes: image.bytes,
        ...(job.audience === undefined ? {} : { audience: job.audience }),
        declaredMediaType: image.declaredMediaType,
        draftId: job.draftId,
        expectedDraftRevision: job.draftRevision,
        fortuneDate: job.fortuneDate,
        imageSlot: job.imageSlot,
        jobId: job.jobId,
        model: image.model,
        origin: "day_correction",
        prompt,
        promptVersion: job.promptVersion,
        reproductionReference: image.reproductionReference,
      });
      const completed = await this.store.complete({
        assetId: uploaded.assetId,
        attemptToken,
        completedAt: this.clock.now().toISOString(),
        jobId: job.jobId,
        workerId: WORKER_ID,
      });
      return completed === "completed" ? "generated" : "generated_stale";
    } catch (error) {
      const failedAt = this.clock.now();
      const message = error instanceof Error ? error.message : "未知图片生成错误";
      const failure = await this.store.recordFailure({
        attemptToken,
        error: message.slice(0, 2_000),
        failedAt: failedAt.toISOString(),
        jobId: job.jobId,
        retryAt: new Date(failedAt.getTime() + 60_000).toISOString(),
        workerId: WORKER_ID,
      });
      return failure === "exhausted"
        ? "failed"
        : failure === "retry_scheduled"
          ? "retrying"
          : "stale";
    }
  }

  private async runOutfitJob(
    job: ClaimedDayCorrectionImageJob,
    attemptToken: string,
  ): Promise<DayCorrectionImageWorkerRunResult> {
    const useId = job.outfitUseId!;
    const checkpoints = this.outfitCheckpoints;
    let resultUncertain = false;
    let terminal = false;
    let promptForRecovery: string | null = null;
    try {
      if (checkpoints === null || job.promptVersion !== OUTFIT_PLAN_PROMPT_VERSION) {
        terminal = true;
        throw new Error("固定方案图片任务尚未配置，不能改用通用提示词。");
      }
      const plan = await checkpoints.plan(useId);
      if (plan === null) {
        terminal = true;
        throw new Error("搭配预留已失效，图片任务停止。");
      }
      if (job.audience !== undefined && job.audience.code !== plan.definition.audience.code) {
        terminal = true;
        throw new Error("固定方案与图片任务的人群不一致，图片任务停止。");
      }
      const colorBasis = resolveDayColorBasis(
        job.fortuneDate,
        job.modules.calendar_algorithm?.colorBasis,
      );
      if (colorBasis === null) {
        terminal = true;
        throw new Error("本日配色依据与任务日期不一致，图片任务停止。");
      }
      const prompt = buildOutfitPlanImagePrompt({
        plan,
        fortuneDate: job.fortuneDate,
        imageSlot: job.imageSlot,
        colorBasisElement: colorBasis.element,
      });
      promptForRecovery = prompt;
      const checkpoint = await checkpoints.begin({
        useId,
        jobId: job.jobId,
        prompt,
        startedAt: this.clock.now().toISOString(),
      });
      if (checkpoint.kind === "stale" || checkpoint.kind === "unknown") {
        terminal = true;
        throw new Error(
          checkpoint.kind === "unknown"
            ? "生成结果待核对，已停止自动重复生成。"
            : "搭配预留已失效，图片任务停止。",
        );
      }
      let assetId: string;
      if (checkpoint.kind === "stored") assetId = checkpoint.assetId;
      else {
        let image: GeneratedImage;
        let generatedAt: string;
        if (checkpoint.kind === "ready") {
          image = checkpoint.image;
          generatedAt = checkpoint.generatedAt;
        } else {
          resultUncertain = true;
          image = await this.generator!.generate({ prompt });
          generatedAt = this.clock.now().toISOString();
          await checkpoints.save({ useId, jobId: job.jobId, prompt, image, generatedAt });
          resultUncertain = false;
        }
        const uploaded = await this.uploader.upload({
          bytes: image.bytes,
          ...(job.audience === undefined ? {} : { audience: plan.definition.audience }),
          declaredMediaType: image.declaredMediaType,
          draftId: job.draftId,
          expectedDraftRevision: job.draftRevision,
          fortuneDate: job.fortuneDate,
          generatedAt,
          imageSlot: job.imageSlot,
          jobId: job.jobId,
          model: image.model,
          origin: "day_correction",
          prompt,
          promptVersion: job.promptVersion,
          reproductionReference: image.reproductionReference,
        });
        assetId = uploaded.assetId;
        await checkpoints.stored({ useId, jobId: job.jobId, assetId });
      }
      const completed = await this.store.complete({
        assetId,
        attemptToken,
        completedAt: this.clock.now().toISOString(),
        jobId: job.jobId,
        workerId: WORKER_ID,
      });
      return completed === "completed" ? "generated" : "generated_stale";
    } catch (error) {
      // A lost database acknowledgement is not proof that the image was lost.
      // Re-read its durable receipt before deciding to stop automatic recovery.
      if (resultUncertain && checkpoints !== null && promptForRecovery !== null) {
        const recovered = await checkpoints
          .begin({
            useId,
            jobId: job.jobId,
            prompt: promptForRecovery,
            startedAt: this.clock.now().toISOString(),
          })
          .catch(() => null);
        if (recovered?.kind === "ready" || recovered?.kind === "stored") resultUncertain = false;
      }
      if (resultUncertain)
        await checkpoints?.unknown({ useId, jobId: job.jobId }).catch(() => undefined);
      const failedAt = this.clock.now();
      const failure = await this.store.recordFailure({
        attemptToken,
        terminal: terminal || resultUncertain,
        error: resultUncertain
          ? "生成结果待核对，已停止自动重复生成。"
          : (error instanceof Error ? error.message : "图片任务失败").slice(0, 2000),
        failedAt: failedAt.toISOString(),
        jobId: job.jobId,
        retryAt: new Date(failedAt.getTime() + 60_000).toISOString(),
        workerId: WORKER_ID,
      });
      return failure === "exhausted"
        ? "failed"
        : failure === "retry_scheduled"
          ? "retrying"
          : "stale";
    }
  }
}

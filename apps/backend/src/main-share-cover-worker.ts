import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { ShareCoverModule } from "./share-cover/share-cover.module";
import { ShareCoverWorker } from "./share-cover/share-cover.worker";

/** Local preview can prepare covers without starting publication or paid image workers. */
async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(ShareCoverModule, {
    logger: ["warn", "error"],
  });
  const worker = app.get(ShareCoverWorker);
  let stopped = false;
  let wake: (() => void) | undefined;
  const stop = () => {
    stopped = true;
    wake?.();
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    do {
      try {
        const result = await worker.runOne();
        console.log(JSON.stringify({ worker: "share-covers", ...result }));
      } catch {
        Logger.error("Share cover cycle failed; will retry", "ShareCoverWorker");
        if (process.env.WORKER_ONCE === "1") process.exitCode = 1;
      }
      if (stopped || process.env.WORKER_ONCE === "1") break;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 30_000);
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    } while (!stopped);
  } finally {
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
    await app.close();
  }
}

void bootstrap().catch(() => {
  Logger.error("Share cover worker failed to start", "ShareCoverWorker");
  process.exitCode = 1;
});

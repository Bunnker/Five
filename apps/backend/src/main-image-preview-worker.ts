import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { ImagePreviewModule } from "./daily-images/image-preview.module";
import { ImagePreviewWorker } from "./daily-images/image-preview.worker";

/** Standalone compression only: never runs publication or paid image-generation work. */
async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(ImagePreviewModule, {
    logger: ["warn", "error"],
  });
  const worker = app.get(ImagePreviewWorker);
  try {
    const result = await worker.runOne();
    console.log(JSON.stringify({ worker: "image-previews", ...result }));
    if (result.failed) process.exitCode = 1;
  } finally {
    await app.close();
  }
}
void bootstrap().catch(() => {
  console.error("Image preview preparation failed");
  process.exitCode = 1;
});

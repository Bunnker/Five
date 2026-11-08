import multipart from "@fastify/multipart";
import type { components } from "@five/api-contract";

type ImageAudience = components["schemas"]["Audience"];

const IMAGE_AUDIENCE_FIELDS: Readonly<Record<string, ImageAudience>> = {
  adult_general: { code: "adult_general", label: "成年通用" },
  adult_men: { code: "adult_men", label: "成年男性" },
  adult_unisex: { code: "adult_unisex", label: "成人通用" },
  adult_women: { code: "adult_women", label: "成年女性" },
  all: { code: "adult_general", label: "成年通用" },
  men: { code: "adult_men", label: "成年男性" },
  women: { code: "adult_women", label: "成年女性" },
};

/**
 * Multipart fields are strings, while the domain uses the shared Audience object.
 * An omitted field keeps legacy single-channel behavior; an unknown value is invalid.
 */
export function parseImageAudienceField(value: unknown): ImageAudience | null | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") return null;
  return IMAGE_AUDIENCE_FIELDS[value] ?? null;
}

interface AdminImageMultipartFastifyInstance {
  register(plugin: unknown, options: unknown): PromiseLike<unknown>;
}

export const ADMIN_IMAGE_MAXIMUM_BYTES = 8 * 1024 * 1024;
export const ADMIN_IMAGE_METADATA_MAXIMUM_BYTES = 64 * 1024;

export async function installAdminImageMultipart(instance: unknown): Promise<void> {
  if (
    typeof instance !== "object" ||
    instance === null ||
    !("register" in instance) ||
    typeof instance.register !== "function"
  ) {
    throw new Error("Fastify multipart registration requires a Fastify instance");
  }
  const registrar = instance as AdminImageMultipartFastifyInstance;
  await registrar.register(multipart, {
    limits: {
      fieldSize: ADMIN_IMAGE_METADATA_MAXIMUM_BYTES,
      fields: 3,
      fileSize: ADMIN_IMAGE_MAXIMUM_BYTES,
      files: 1,
      parts: 4,
    },
  });
}

export interface AdminImageMultipartRequest {
  parts(): AsyncIterable<
    | { type: "file"; fieldname: string; mimetype: string; toBuffer(): Promise<Buffer> }
    | {
        type: "field";
        fieldname: string;
        mimetype?: string;
        value: unknown;
        valueTruncated?: boolean;
      }
  >;
}

/** Shared wire parsing for metadata-based uploads. Slot binding remains the caller's policy. */
export async function readImageUpload(
  request: AdminImageMultipartRequest,
  withSlot: boolean,
): Promise<
  | {
      ok: true;
      bytes: Buffer;
      mediaType: string;
      metadata: unknown;
      imageSlot: unknown;
      audience: unknown;
    }
  | { ok: false; tooLarge: boolean }
> {
  let bytes: Buffer | null = null;
  let mediaType: string | null = null;
  let metadata: unknown;
  let imageSlot: unknown;
  let audience: unknown;
  const seen = new Set<string>();
  try {
    for await (const part of request.parts()) {
      if (seen.has(part.fieldname)) return { ok: false, tooLarge: false };
      seen.add(part.fieldname);
      if (part.type === "file" && part.fieldname === "file") {
        bytes = await part.toBuffer();
        mediaType = part.mimetype;
      } else if (
        part.type === "field" &&
        part.valueTruncated !== true &&
        part.fieldname === "metadata" &&
        (part.mimetype === undefined ||
          part.mimetype === "text/plain" ||
          part.mimetype.startsWith("application/json"))
      ) {
        metadata =
          typeof part.value === "string" ? (JSON.parse(part.value) as unknown) : part.value;
      } else if (
        withSlot &&
        part.type === "field" &&
        part.fieldname === "imageSlot" &&
        part.valueTruncated !== true &&
        typeof part.value === "string"
      ) {
        imageSlot = part.value;
      } else if (
        withSlot &&
        part.type === "field" &&
        part.fieldname === "audience" &&
        part.valueTruncated !== true &&
        typeof part.value === "string"
      ) {
        audience = part.value;
      } else return { ok: false, tooLarge: false };
    }
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? error.code : null;
    return { ok: false, tooLarge: code === "FST_REQ_FILE_TOO_LARGE" };
  }
  return bytes !== null && mediaType !== null && seen.has("metadata")
    ? { ok: true, bytes, mediaType, metadata, imageSlot, audience }
    : { ok: false, tooLarge: false };
}

// Uploads for the composer, the way T3 web does them: attachments.createUploadUrl signs a one-use upload
// route, then the bytes are POSTed to baseUrl + relativeUrl with the file's content type. The panel never
// sees the token; it hands the bytes to the host. Limits are T3's (chatAttachment.ts).
import * as Effect from "effect/Effect";
import {
  PROVIDER_SEND_TURN_MAX_ATTACHMENTS,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
  PROVIDER_SEND_TURN_MAX_IMAGE_BYTES,
  PROVIDER_SEND_TURN_SUPPORTED_IMAGE_MIME_TYPES,
  type AttachmentCreateUploadUrlInput,
} from "@t3tools/contracts";
import { CommandRejected, NotConnected, ServerUnreachable, describeError } from "../errors.ts";
import { Connection } from "./connection.ts";

type ImageMimeType = (typeof PROVIDER_SEND_TURN_SUPPORTED_IMAGE_MIME_TYPES)[number];
const IMAGE_TYPES: ReadonlySet<string> = new Set(PROVIDER_SEND_TURN_SUPPORTED_IMAGE_MIME_TYPES);
const isImageMimeType = (mimeType: string): mimeType is ImageMimeType => IMAGE_TYPES.has(mimeType);

const UPLOAD_TIMEOUT_MS = 120_000;
const CHUNK_BYTES = 256 * 1024;

export const MAX_ATTACHMENTS = PROVIDER_SEND_TURN_MAX_ATTACHMENTS;

/** Why T3 would refuse this image, or null when it's fine. */
export function imageProblem(mimeType: string, sizeBytes: number): string | null {
  if (!isImageMimeType(mimeType)) return "Only PNG, JPEG, GIF and WebP images can be attached";
  if (sizeBytes < 1) return "The image is empty";
  if (sizeBytes > PROVIDER_SEND_TURN_MAX_IMAGE_BYTES) return "Images can be up to 10 MB";
  return null;
}

export interface Upload {
  readonly kind: "image" | "file";
  readonly name: string;
  readonly mimeType: string;
  readonly bytes: Uint8Array;
}

/** The createUploadUrl payload, or the reason T3 would refuse it. */
export function uploadRequest(upload: Upload): AttachmentCreateUploadUrlInput | string {
  const name = upload.name.trim().slice(0, 255) || (upload.kind === "image" ? "image" : "file");
  const sizeBytes = upload.bytes.byteLength;
  if (upload.kind === "image") {
    const problem = imageProblem(upload.mimeType, sizeBytes);
    if (problem !== null || !isImageMimeType(upload.mimeType)) return problem ?? "Unsupported image";
    return { type: "image", name, mimeType: upload.mimeType, sizeBytes };
  }
  if (sizeBytes < 1) return "The file is empty";
  if (sizeBytes > PROVIDER_SEND_TURN_MAX_FILE_BYTES) return "Files can be up to 50 MB";
  return { type: "file", name, mimeType: upload.mimeType.slice(0, 100) || "application/octet-stream", sizeBytes };
}

/** The body, streamed in chunks so progress can be reported (20 steps at most). */
function progressBody(bytes: Uint8Array, onProgress: (fraction: number) => void): ReadableStream<Uint8Array> {
  let offset = 0;
  let lastStep = -1;
  return new ReadableStream({
    pull(controller) {
      if (offset >= bytes.byteLength) return controller.close();
      const chunk = bytes.subarray(offset, offset + CHUNK_BYTES);
      offset += chunk.byteLength;
      controller.enqueue(chunk);
      const step = Math.floor((offset / bytes.byteLength) * 20);
      if (step !== lastStep) {
        lastStep = step;
        onProgress(offset / bytes.byteLength);
      }
    },
  });
}

/**
 * Uploads one attachment; resolves with its T3 attachment id. A failed POST deletes the signed slot.
 * `onProgress` gets fractions from 0 to 1.
 */
export const uploadAttachment = (upload: Upload, onProgress: (fraction: number) => void) =>
  Effect.gen(function* () {
    const connection = yield* Connection;
    const request = uploadRequest(upload);
    if (typeof request === "string") return yield* new CommandRejected({ command: "upload", detail: request });
    const signed = yield* connection
      .call((rpc) => rpc["attachments.createUploadUrl"](request))
      .pipe(Effect.mapError((e) => (e instanceof NotConnected ? e : new CommandRejected({ command: "attachments.createUploadUrl", detail: describeError(e) }))));
    const token = yield* connection.token;
    const baseUrl = connection.baseUrl();
    const posted = yield* Effect.tryPromise({
      try: (signal) =>
        fetch(new URL(signed.relativeUrl, baseUrl), {
          method: "POST",
          headers: { "content-type": request.mimeType, "content-length": String(upload.bytes.byteLength), ...(token ? { authorization: `Bearer ${token}` } : {}) },
          body: progressBody(upload.bytes, onProgress),
          duplex: "half",
          signal: AbortSignal.any([signal, AbortSignal.timeout(UPLOAD_TIMEOUT_MS)]),
        }),
      catch: (cause) => new ServerUnreachable({ baseUrl, cause }),
    }).pipe(
      Effect.flatMap((res) => (res.ok ? Effect.void : Effect.fail(new CommandRejected({ command: "upload", detail: `HTTP ${res.status}` })))),
      Effect.result,
    );
    if (posted._tag === "Failure") {
      yield* discardAttachment(signed.attachmentId).pipe(Effect.ignore);
      return yield* Effect.fail(posted.failure);
    }
    yield* Effect.logDebug("Uploaded attachment", { kind: upload.kind, sizeBytes: upload.bytes.byteLength });
    return signed.attachmentId;
  });

/** Deletes an uploaded attachment that won't be sent (the user removed its thumbnail). */
export const discardAttachment = (attachmentId: string) =>
  Effect.gen(function* () {
    const connection = yield* Connection;
    yield* connection.call((rpc) => rpc["attachments.delete"]({ attachmentId }));
  });

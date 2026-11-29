// Image attachments for one composer, uploaded the way T3 web's lib/attachmentUploadQueue.ts does:
// attachments.createUploadUrl -> XHR POST of the raw bytes (Content-Type only; the signed URL is
// the credential) -> the send carries {type:"image", id: attachmentId, name, mimeType, sizeBytes}.
// T3 also compresses oversize images and converts HEIC first; this client rejects those instead.
import { useEffect, useRef, useState, useLayoutEffect } from "react";
import {
  PROVIDER_SEND_TURN_MAX_ATTACHMENTS,
  PROVIDER_SEND_TURN_MAX_IMAGE_BYTES,
  PROVIDER_SEND_TURN_SUPPORTED_IMAGE_MIME_TYPES,
  type ChatImageAttachment,
} from "@t3tools/contracts";
import { t3, t3Store } from "../t3/client.ts";

const UPLOAD_TIMEOUT_MS = 5 * 60_000;

export type ImageUpload =
  | { readonly status: "uploading"; readonly progress: number }
  | { readonly status: "ready"; readonly attachmentId: string }
  | { readonly status: "failed"; readonly reason: string };

export interface ComposerImage {
  /** Local id, stable for the tile; the server's id arrives with the upload. */
  readonly id: string;
  readonly file: File;
  readonly name: string;
  readonly mimeType: (typeof PROVIDER_SEND_TURN_SUPPORTED_IMAGE_MIME_TYPES)[number];
  readonly sizeBytes: number;
  readonly previewUrl: string;
  readonly upload: ImageUpload;
}

function uploadBytes(input: { url: string; file: File; mimeType: string; signal: AbortSignal; onProgress: (progress: number) => void }) {
  const xhr = new XMLHttpRequest();
  return new Promise<void>((resolve, reject) => {
    xhr.open("POST", input.url, true);
    xhr.timeout = UPLOAD_TIMEOUT_MS;
    xhr.setRequestHeader("Content-Type", input.mimeType);
    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable && event.total > 0) input.onProgress(event.loaded / event.total);
    });
    xhr.addEventListener("load", () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Upload rejected (${xhr.status})`))));
    xhr.addEventListener("error", () => reject(new Error("Upload failed")));
    xhr.addEventListener("timeout", () => reject(new Error("Upload timed out")));
    xhr.addEventListener("abort", () => reject(new Error("Upload cancelled")));
    input.signal.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(input.file);
  });
}

/** attachmentUploadState.ts formatAttachmentUploadProgress */
export function formatUploadProgress(progress: number): string {
  const bounded = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  return `${Math.floor(bounded * 100)}%`;
}

export function useComposerImages() {
  const [images, setImages] = useState<ReadonlyArray<ComposerImage>>([]);
  const [error, setError] = useState<string | null>(null);
  const aborts = useRef(new Map<string, AbortController>());
  const imagesRef = useRef(images);
  useLayoutEffect(() => {
    imagesRef.current = images;
  });

  useEffect(
    () => () => {
      for (const controller of aborts.current.values()) controller.abort();
      for (const image of imagesRef.current) URL.revokeObjectURL(image.previewUrl);
    },
    [],
  );

  const patch = (id: string, upload: ImageUpload) =>
    setImages((current) => current.map((image) => (image.id === id ? { ...image, upload } : image)));

  const startUpload = async (image: ComposerImage) => {
    const controller = new AbortController();
    aborts.current.set(image.id, controller);
    patch(image.id, { status: "uploading", progress: 0 });
    try {
      const { attachmentId, relativeUrl } = await t3.call((rpc) =>
        rpc["attachments.createUploadUrl"]({ type: "image", name: image.name, mimeType: image.mimeType, sizeBytes: image.sizeBytes }),
      );
      const url = new URL(relativeUrl, t3Store.getState().baseUrl).toString();
      let lastStep = -1;
      await uploadBytes({
        url,
        file: image.file,
        mimeType: image.mimeType,
        signal: controller.signal,
        onProgress: (progress) => {
          const step = Math.floor(progress * 20);
          if (step === lastStep || controller.signal.aborted) return;
          lastStep = step;
          patch(image.id, { status: "uploading", progress });
        },
      });
      if (!controller.signal.aborted) patch(image.id, { status: "ready", attachmentId });
    } catch (cause) {
      if (!controller.signal.aborted) patch(image.id, { status: "failed", reason: cause instanceof Error ? cause.message : "Upload failed" });
    } finally {
      aborts.current.delete(image.id);
    }
  };

  /** Adds files from paste, drop or the file button. Returns false when none could be added. */
  const add = (files: ReadonlyArray<File>): boolean => {
    let nextError: string | null = null;
    const accepted: ComposerImage[] = [];
    for (const file of files) {
      if (imagesRef.current.length + accepted.length >= PROVIDER_SEND_TURN_MAX_ATTACHMENTS) {
        nextError = `You can attach up to ${PROVIDER_SEND_TURN_MAX_ATTACHMENTS} files per message.`;
        break;
      }
      const mimeType = PROVIDER_SEND_TURN_SUPPORTED_IMAGE_MIME_TYPES.find((type) => type === file.type.toLowerCase());
      if (!mimeType) {
        nextError = `'${file.name}' is not a supported image type. Attach GIF, JPEG, PNG, or WebP images.`;
        continue;
      }
      if (file.size <= 0) {
        nextError = `'${file.name}' is empty or could not be read.`;
        continue;
      }
      if (file.size > PROVIDER_SEND_TURN_MAX_IMAGE_BYTES) {
        nextError = `'${file.name}' is too large to attach, even after compression.`;
        continue;
      }
      accepted.push({
        id: crypto.randomUUID(),
        file,
        name: file.name.trim().slice(0, 255) || "image",
        mimeType,
        sizeBytes: file.size,
        previewUrl: URL.createObjectURL(file),
        upload: { status: "uploading", progress: 0 },
      });
    }
    setError(nextError);
    if (accepted.length === 0) return false;
    setImages((current) => [...current, ...accepted]);
    for (const image of accepted) void startUpload(image);
    return true;
  };

  const remove = (id: string) => {
    const image = imagesRef.current.find((entry) => entry.id === id);
    if (!image) return;
    aborts.current.get(id)?.abort();
    URL.revokeObjectURL(image.previewUrl);
    // Like T3's release path: an uploaded but unsent file is deleted on the server.
    if (image.upload.status === "ready") {
      const attachmentId = image.upload.attachmentId;
      void t3.call((rpc) => rpc["attachments.delete"]({ attachmentId })).catch(() => {});
    }
    setImages((current) => current.filter((entry) => entry.id !== id));
  };

  const retry = (id: string) => {
    const image = imagesRef.current.find((entry) => entry.id === id);
    if (image) void startUpload(image);
  };

  /** The attachments a send carries, or why it must wait. Clears the tray once taken. */
  const uploaded = (): { attachments: ChatImageAttachment[] } | { blocked: string } => {
    const current = imagesRef.current;
    if (current.some((image) => image.upload.status === "uploading")) {
      return { blocked: current.length === 1 ? "Attachment still uploading" : "Attachments still uploading" };
    }
    const failed = current.find((image) => image.upload.status === "failed");
    if (failed) return { blocked: `Attachment '${failed.name}' failed to upload.` };
    return {
      attachments: current.flatMap((image) =>
        image.upload.status === "ready"
          ? [{ type: "image" as const, id: image.upload.attachmentId, name: image.name, mimeType: image.mimeType, sizeBytes: image.sizeBytes }]
          : [],
      ),
    };
  };

  /** Empties the tray after a send; the server owns the uploads now. */
  const clear = () => {
    for (const image of imagesRef.current) URL.revokeObjectURL(image.previewUrl);
    setImages([]);
  };

  /** Puts a failed send's images back (their uploads are still valid). */
  const restore = (previous: ReadonlyArray<ComposerImage>) =>
    setImages((current) => [...previous.map((image) => ({ ...image, previewUrl: URL.createObjectURL(image.file) })), ...current]);

  return { images, error, setError, add, remove, retry, uploaded, clear, restore };
}

export type ComposerImages = ReturnType<typeof useComposerImages>;

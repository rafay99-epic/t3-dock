import { useRef, useState } from "react";
import type { ComposerContext, ComposerImage, PanelIntent } from "../../../src/panel/protocol.ts";
import { send } from "../../bridge.ts";
import { useComposerEvents } from "./events.ts";
import { imageProblem } from "./logic.ts";

export interface LocalImage {
  readonly localId: string;
  readonly name: string;
  readonly size: number;
  readonly previewUrl: string;
  readonly status: "uploading" | "ready" | "failed";
  readonly progress: number;
  readonly image: ComposerImage | null;
  readonly error: string | null;
}

export interface DraftPayload {
  readonly clientId: string;
  readonly text: string;
  readonly images: readonly ComposerImage[];
  readonly contexts: readonly ComposerContext[];
}

const sameContext = (a: ComposerContext, b: ComposerContext) => JSON.stringify(a) === JSON.stringify(b);

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === "string" ? resolve(reader.result.slice(reader.result.indexOf(",") + 1)) : reject(new Error("Couldn't read the image")));
    reader.onerror = () => reject(reader.error ?? new Error("Couldn't read the image"));
    reader.readAsDataURL(file);
  });
}

const imageName = (file: File) => (file.name && file.name !== "image.png" ? file.name : `Screenshot ${new Date().toLocaleTimeString()}.${file.type.split("/")[1] ?? "png"}`);

export function useDraft() {
  const [text, setText] = useState("");
  const [images, setImages] = useState<readonly LocalImage[]>([]);
  const [contexts, setContexts] = useState<readonly ComposerContext[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const removed = useRef(new Set<string>());

  const addContext = (context: ComposerContext) => setContexts((list) => (list.some((c) => sameContext(c, context)) ? list : [...list, context]));

  useComposerEvents((event) => {
    if (event.kind === "context") return addContext(event.context);
    if (event.kind === "result") {
      if (event.clientId !== pending) return;
      setPending(null);
      if (event.error !== null) return setError(event.error);
      setText("");
      setImages([]);
      setContexts([]);
      setError(null);
      return;
    }
    if (event.kind !== "upload") return;
    if (removed.current.has(event.localId)) {
      if (event.status === "ready") send({ type: "discardImage", attachmentId: event.image.attachmentId });
      if (event.status !== "uploading") removed.current.delete(event.localId);
      return;
    }
    setImages((list) =>
      list.map((i) => {
        if (i.localId !== event.localId) return i;
        if (event.status === "uploading") return { ...i, progress: event.progress };
        if (event.status === "ready") return { ...i, status: "ready", progress: 1, image: event.image };
        return { ...i, status: "failed", error: event.error };
      }),
    );
  });

  const addFiles = (files: Iterable<File>) => {
    const held = images.map((i) => i.size);
    for (const file of files) {
      const problem = imageProblem(file.type, file.size, held);
      if (problem) {
        setError(problem);
        continue;
      }
      held.push(file.size);
      const localId = crypto.randomUUID();
      const name = imageName(file);
      readBase64(file).then(
        (dataBase64) => {
          const previewUrl = `data:${file.type};base64,${dataBase64}`;
          setImages((list) => [...list, { localId, name, size: file.size, previewUrl, status: "uploading", progress: 0, image: null, error: null }]);
          send({ type: "uploadImage", localId, name, mimeType: file.type, dataBase64 });
        },
        (e: unknown) => setError(e instanceof Error ? e.message : "Couldn't read the image"),
      );
    }
  };

  const removeImage = (localId: string) => {
    const image = images.find((i) => i.localId === localId);
    if (!image) return;
    if (image.status === "uploading") removed.current.add(localId);
    if (image.image) send({ type: "discardImage", attachmentId: image.image.attachmentId });
    setImages((list) => list.filter((i) => i.localId !== localId));
  };

  const removeContext = (context: ComposerContext) => setContexts((list) => list.filter((c) => !sameContext(c, context)));

  const uploading = images.some((i) => i.status === "uploading");
  const ready = images.flatMap((i) => (i.image ? [i.image] : []));
  const hasContent = text.trim().length > 0 || ready.length > 0 || contexts.length > 0;

  const submit = (build: (payload: DraftPayload) => PanelIntent) => {
    if (pending !== null || !hasContent) return;
    if (uploading) return setError("Images are still uploading.");
    const clientId = crypto.randomUUID();
    setPending(clientId);
    setError(null);
    send(build({ clientId, text, images: ready, contexts }));
  };

  return {
    text,
    setText,
    images,
    contexts,
    error,
    dismissError: () => setError(null),
    busy: pending !== null,
    uploading,
    hasContent,
    addFiles,
    removeImage,
    addContext,
    removeContext,
    submit,
  };
}

export type Draft = ReturnType<typeof useDraft>;

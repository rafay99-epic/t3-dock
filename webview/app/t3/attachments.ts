// Display URLs for chat attachments. Messages carry only attachment ids; T3 web signs a short-lived URL
// per id with assets.createUrl (apps/web/src/assets/assetUrls.ts). Here: one cache per server, one
// mint per id shared by every viewer, re-minted a minute before it expires while anything shows it,
// and retried once the socket is back online.
import { useEffect, useSyncExternalStore } from "react";
import { t3, t3Store } from "./client.ts";

/** Re-mint this long before a URL expires. */
const REFRESH_LEAD_MS = 60_000;
/** Never re-mint more often than this, whatever expiresAt says. */
const MIN_REFRESH_MS = 5_000;

export type AttachmentUrlState =
  | { readonly status: "loading" }
  | { readonly status: "failed" }
  | { readonly status: "ready"; readonly url: string };

const LOADING: AttachmentUrlState = { status: "loading" };
const FAILED: AttachmentUrlState = { status: "failed" };

interface Entry {
  url: string | undefined;
  failed: boolean;
  /** The hook's snapshot, replaced only when url or failed change. */
  state: AttachmentUrlState;
  loading: boolean;
  viewers: number;
  timer: ReturnType<typeof setTimeout> | undefined;
}

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

function entryFor(attachmentId: string): Entry {
  let entry = entries.get(attachmentId);
  if (!entry) {
    entry = { url: undefined, failed: false, state: LOADING, loading: false, viewers: 0, timer: undefined };
    entries.set(attachmentId, entry);
  }
  return entry;
}

async function mint(attachmentId: string): Promise<void> {
  const entry = entryFor(attachmentId);
  if (entry.loading) return;
  entry.loading = true;
  try {
    const result = await t3.call((rpc) => rpc["assets.createUrl"]({ resource: { _tag: "attachment", attachmentId } }));
    const url = new URL(result.relativeUrl, t3Store.getState().baseUrl).toString();
    if (url !== entry.url) Object.assign(entry, { url, failed: false, state: { status: "ready", url } });
    clearTimeout(entry.timer);
    entry.timer =
      entry.viewers > 0
        ? setTimeout(() => void mint(attachmentId), Math.max(MIN_REFRESH_MS, result.expiresAt - Date.now() - REFRESH_LEAD_MS))
        : undefined;
  } catch {
    // Keep a URL already shown; an image that loaded stays on screen. Offline is not a failure yet:
    // the mint is retried once the socket is back.
    entry.failed = entry.url === undefined;
    if (entry.failed && t3Store.getState().connection.kind === "online") entry.state = FAILED;
  } finally {
    entry.loading = false;
    notify();
  }
}

function retain(attachmentId: string): () => void {
  const entry = entryFor(attachmentId);
  entry.viewers++;
  if (entry.url === undefined || entry.timer === undefined) void mint(attachmentId);
  return () => {
    if (--entry.viewers > 0) return;
    clearTimeout(entry.timer);
    entry.timer = undefined;
  };
}

// A new server (re-pair or init) invalidates every URL; coming back online retries failed mints.
t3Store.subscribe((state, previous) => {
  if (state.baseUrl !== previous.baseUrl) {
    for (const entry of entries.values()) clearTimeout(entry.timer);
    entries.clear();
    notify();
  } else if (state.connection.kind === "online" && previous.connection.kind !== "online") {
    for (const [attachmentId, entry] of entries) if (entry.viewers > 0 && (entry.failed || entry.url === undefined)) void mint(attachmentId);
  }
});

function stateOf(attachmentId: string | null): AttachmentUrlState {
  return (attachmentId === null ? undefined : entries.get(attachmentId)?.state) ?? LOADING;
}

/** The display URL of an attachment, minted on first use and kept fresh while mounted. */
export function useAttachmentUrlState(attachmentId: string | null): AttachmentUrlState {
  useEffect(() => (attachmentId === null ? undefined : retain(attachmentId)), [attachmentId]);
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => stateOf(attachmentId),
  );
}

/** The display URL of an attachment, or undefined until it is minted. */
export function useAttachmentUrl(attachmentId: string | null): string | undefined {
  const state = useAttachmentUrlState(attachmentId);
  return state.status === "ready" ? state.url : undefined;
}

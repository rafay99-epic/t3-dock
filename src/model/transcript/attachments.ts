// Signed display URLs for message attachments (T3's assets.createUrl). The panel asks for the ones it
// shows (signAttachments); the reading handler signs them and stores them here; the builder reads them
// into AttachmentView.url. URLs expire, so an entry is used only until shortly before its expiry.

/** How the builder looks up an attachment's display URL. */
export interface AttachmentUrls {
  readonly get: (attachmentId: string) => string | null;
}

export const noAttachmentUrls: AttachmentUrls = { get: () => null };

/** Treat a URL as expired this long before T3 says it does, so a row never carries a dead link. */
const EXPIRY_MARGIN_MS = 60_000;

/** A small expiring cache of signed URLs. */
export class AttachmentUrlCache implements AttachmentUrls {
  private readonly urls = new Map<string, { readonly url: string; readonly expiresAt: number }>();
  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  readonly get = (attachmentId: string): string | null => {
    const entry = this.urls.get(attachmentId);
    if (!entry) return null;
    if (entry.expiresAt - EXPIRY_MARGIN_MS > this.now()) return entry.url;
    this.urls.delete(attachmentId);
    return null;
  };

  set(attachmentId: string, url: string, expiresAt: number): void {
    this.urls.set(attachmentId, { url, expiresAt });
  }

  /** Drops an entry (the panel saw it fail to load), so the next request signs it again. */
  forget(attachmentId: string): void {
    this.urls.delete(attachmentId);
  }
}

/** The host's one cache: filled by the reading handler, read by `transcriptRows`. */
export const attachmentUrls = new AttachmentUrlCache();

export interface AttachmentUrls {
  readonly get: (attachmentId: string) => string | null;
}

export const noAttachmentUrls: AttachmentUrls = { get: () => null };

const EXPIRY_MARGIN_MS = 60_000;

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

  forget(attachmentId: string): void {
    this.urls.delete(attachmentId);
  }
}

export const attachmentUrls = new AttachmentUrlCache();

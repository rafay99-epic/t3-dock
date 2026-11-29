// Connection chrome: offline banner, static loading skeleton, unpaired empty state, error notice.

import { useEffect, useState } from "react";
import { Icon } from "./icons.tsx";
import { post } from "./vscode.ts";

/** Counts down locally from the host's `retryInSec`; remount (key) on each new offline state. */
export function OfflineBanner({ message, retryInSec }: { readonly message: string; readonly retryInSec: number }) {
  const [left, setLeft] = useState(retryInSec);
  useEffect(() => {
    if (left <= 0) return;
    const timer = setTimeout(() => setLeft((l) => l - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);

  return (
    <div className="banner" role="status">
      <Icon name="wifi-slash" />
      <span className="banner-text">
        {message} {left > 0 ? `Retrying in ${left}s` : "Retrying"}
      </span>
      <button type="button" className="text-button" onClick={() => post({ type: "retryConnection" })}>
        Retry now
      </button>
    </div>
  );
}

/** Static placeholder bars (width in %, 0 = paragraph gap); deliberately not animated. */
export function Skeleton({ rows }: { readonly rows: readonly number[] }) {
  return (
    <div className="skeleton" aria-label="Loading" role="status">
      {rows.map((width, index) =>
        width === 0 ? <span key={index} className="gap" /> : <span key={index} className="bar" style={{ width: `${width}%` }} />,
      )}
    </div>
  );
}

export const TRANSCRIPT_SKELETON = [70, 90, 55, 0, 80, 40, 0, 85, 60, 75];

export function Unpaired() {
  return (
    <div className="empty">
      <Icon name="plugs" className="empty-icon" />
      <p>Connect to T3 from the Threads view</p>
    </div>
  );
}

export function ErrorNotice({ message, onDismiss }: { readonly message: string; readonly onDismiss: () => void }) {
  return (
    <div className="error-notice" role="alert">
      <Icon name="warning-circle" />
      <span className="truncate" title={message}>
        {message}
      </span>
      <button type="button" className="icon-button" aria-label="Dismiss error" title="Dismiss" onClick={onDismiss}>
        <Icon name="x" />
      </button>
    </div>
  );
}

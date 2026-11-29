import { useEffect, useRef, useState } from "react";
import type { PullRequestView } from "../../../src/panel/protocol.ts";
import { send } from "../../bridge.ts";

export function PullRequestMenu({ pullRequest: pr, threadId, onClose }: { pullRequest: PullRequestView | null; threadId: string; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const [linking, setLinking] = useState(pr === null);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !root.current?.parentElement?.contains(e.target)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    root.current?.querySelector<HTMLElement>("button, input")?.focus();
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return (
    <div className="pr-menu" ref={root} role={pr ? "menu" : "dialog"} aria-label="Pull request">
      {pr ? <Actions pr={pr} threadId={threadId} linking={linking} onLink={() => setLinking(true)} onDone={onClose} /> : null}
      {linking ? <LinkForm threadId={threadId} onDone={onClose} /> : null}
    </div>
  );
}

function Actions({ pr, threadId, linking, onLink, onDone }: { pr: PullRequestView; threadId: string; linking: boolean; onLink: () => void; onDone: () => void }) {
  const act = (run: () => void) => () => {
    run();
    onDone();
  };
  const canWatch = pr.watching || pr.state === "open" || pr.state === "draft";
  return (
    <>
      <button type="button" role="menuitem" onClick={act(() => send({ type: "openUrl", url: pr.url }))}>
        <i className="codicon codicon-link-external" aria-hidden />
        Open in browser
      </button>
      {canWatch ? (
        <button type="button" role="menuitem" onClick={act(() => send({ type: "watchPullRequest", threadId, watching: !pr.watching }))}>
          <i className={`codicon codicon-${pr.watching ? "eye-closed" : "eye"}`} aria-hidden />
          {pr.watching ? "Stop watching checks" : "Watch checks"}
        </button>
      ) : null}
      <button type="button" role="menuitem" onClick={act(() => send({ type: "syncPullRequest", threadId }))}>
        <i className="codicon codicon-sync" aria-hidden />
        Sync now
      </button>
      {linking ? null : (
        <button type="button" role="menuitem" onClick={onLink}>
          <i className="codicon codicon-link" aria-hidden />
          Link another PR
        </button>
      )}
    </>
  );
}

function LinkForm({ threadId, onDone }: { threadId: string; onDone: () => void }) {
  const [reference, setReference] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const value = reference.trim();
  useEffect(() => input.current?.focus(), []);
  return (
    <form
      className="pr-link"
      onSubmit={(e) => {
        e.preventDefault();
        if (!value) return;
        send({ type: "linkPullRequest", threadId, reference: value });
        onDone();
      }}
    >
      <label htmlFor={`pr-link-${threadId}`}>Link a pull request</label>
      <div>
        <input ref={input} id={`pr-link-${threadId}`} type="text" placeholder="URL, 123 or #123" value={reference} onChange={(e) => setReference(e.target.value)} autoComplete="off" spellCheck={false} />
        <button type="submit" className="primary" disabled={!value}>
          Link
        </button>
      </div>
    </form>
  );
}

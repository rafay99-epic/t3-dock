// Chat header: thread title, project and branch, and a ticking timer while a turn runs.

import { useEffect, useState } from "react";
import type { ThreadView } from "../src/protocol.ts";
import { formatElapsed } from "./format.ts";
import { Icon } from "./icons.tsx";

export function ThreadHeader({ view }: { readonly view: ThreadView }) {
  const startedAt = view.state === "running" ? view.runStartedAt : null;
  return (
    <header className="header">
      <h1 className="title truncate">{view.title}</h1>
      <div className="meta">
        <span className="meta-part">
          <Icon name="folder-simple" />
          <span className="truncate">{view.project}</span>
        </span>
        {view.branch !== null && (
          <span className="meta-part mono">
            <Icon name="git-branch" />
            <span className="truncate">{view.branch}</span>
          </span>
        )}
        {startedAt !== null && <Elapsed startedAt={startedAt} />}
      </div>
    </header>
  );
}

/** Text timer; the interval only exists while this is mounted (i.e. while running). */
function Elapsed({ startedAt }: { readonly startedAt: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <span className="meta-part elapsed info">
      <Icon name="play-circle" />
      running {formatElapsed(now - startedAt)}
    </span>
  );
}

export function PlainHeader({ title }: { readonly title: string }) {
  return (
    <header className="header">
      <h1 className="title truncate">{title}</h1>
    </header>
  );
}

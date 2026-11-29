import { useCallback, useRef, useState } from "react";
import type { PullRequestView } from "../../../src/panel/protocol.ts";
import { useStore } from "../../store.ts";
import { PullRequestMenu } from "../editor/PullRequestMenu.tsx";

const STATE: Record<PullRequestView["state"], { icon: string; word: string }> = {
  open: { icon: "git-pull-request", word: "open" },
  draft: { icon: "git-pull-request-draft", word: "draft" },
  merged: { icon: "git-merge", word: "merged" },
  closed: { icon: "git-pull-request-closed", word: "closed" },
};

const CHECKS: Record<Exclude<PullRequestView["checks"], "none">, { icon: string; word: string }> = {
  passing: { icon: "pass", word: "passing" },
  failing: { icon: "error", word: "failing" },
  running: { icon: "circle-filled", word: "pending" },
};

export function describePullRequest(pr: PullRequestView): string {
  const checks = pr.checks === "none" ? "No checks yet." : `Checks ${CHECKS[pr.checks].word}.`;
  return `PR #${pr.number} ${STATE[pr.state].word}: ${pr.title}. ${checks}${pr.watching ? " Watching checks." : ""}`;
}

export function PullRequestChip({ pullRequest: pr, threadId }: { pullRequest: PullRequestView | null; threadId: string }) {
  const inHeader = useStore((s) => s.header?.id === threadId);
  const [menu, setMenu] = useState(false);
  const chip = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setMenu(false);
    chip.current?.focus();
  }, []);
  if (!inHeader) return pr ? <RowChip pr={pr} /> : null;

  return (
    <div className="pr">
      {pr ? (
        <button ref={chip} type="button" className={`pr-chip ${pr.state} checks-${pr.checks}`} title={describePullRequest(pr)} aria-label={describePullRequest(pr)} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
          <i className={`codicon codicon-${STATE[pr.state].icon}`} aria-hidden />
          <span>
            #{pr.number}
            {pr.state !== "open" ? <span className="pr-word"> {STATE[pr.state].word}</span> : null}
          </span>
          {pr.checks !== "none" ? (
            <span className="checks">
              <i className={`codicon codicon-${CHECKS[pr.checks].icon}`} aria-hidden />
              <span className="pr-word">{CHECKS[pr.checks].word}</span>
            </span>
          ) : null}
        </button>
      ) : (
        <button ref={chip} type="button" className="icon" aria-label="Link a pull request" title="Link a pull request" aria-haspopup="dialog" aria-expanded={menu} onClick={() => setMenu(!menu)}>
          <i className="codicon codicon-git-pull-request-create" />
        </button>
      )}
      {menu ? <PullRequestMenu pullRequest={pr} threadId={threadId} onClose={close} /> : null}
    </div>
  );
}

function RowChip({ pr }: { pr: PullRequestView }) {
  const live = pr.state === "open" || pr.state === "draft";
  return (
    <span className={`pr-chip ${pr.state} checks-${pr.checks}`} title={describePullRequest(pr)}>
      <i className={`codicon codicon-${STATE[pr.state].icon}`} aria-hidden />
      <span className="pr-number" aria-hidden>
        #{pr.number}
      </span>
      <span className="sr-only">
        PR #{pr.number} {STATE[pr.state].word}
        {live && pr.checks !== "none" ? `, checks ${CHECKS[pr.checks].word}` : ""}
      </span>
      <span className="checks">{live && pr.checks !== "none" ? <i className={`codicon codicon-${CHECKS[pr.checks].icon}`} aria-hidden /> : null}</span>
    </span>
  );
}

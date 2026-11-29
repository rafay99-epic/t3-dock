// Items that wait on the user: approvals and structured questions.

import { useState } from "react";
import type { ApprovalDecision } from "../../src/protocol.ts";
import { Icon } from "../icons.tsx";
import { post } from "../vscode.ts";
import type { ItemOf } from "./rows.tsx";

/** Pending approval is the only warning-bordered item; resolved ones collapse to one line. */
export function ApprovalItem({ item }: { readonly item: ItemOf<"approval"> }) {
  // Disable after one click; the host flips the status once the server confirms.
  const [sent, setSent] = useState(false);
  const respond = (decision: ApprovalDecision) => {
    setSent(true);
    post({ type: "respond", requestId: item.requestId, decision });
  };

  switch (item.status) {
    case "pending":
      return (
        <section className="box approval" aria-label="Approval needed">
          <div className="box-title">
            <Icon name="shield-check" className="warning" />
            {item.title}
          </div>
          <pre className="detail">{item.detail}</pre>
          <div className="actions">
            <button type="button" className="btn btn-primary" disabled={sent} onClick={() => respond("accept")}>
              Approve
            </button>
            <button type="button" className="btn btn-secondary" disabled={sent} onClick={() => respond("decline")}>
              Deny
            </button>
            <span className="spacer" />
            <button type="button" className="text-button" disabled={sent} onClick={() => respond("acceptAlways")}>
              Always allow
            </button>
          </div>
        </section>
      );
    case "approved":
      return <Resolved icon="check-circle" tone="success" word="Approved" detail={item.detail} />;
    case "denied":
      return <Resolved icon="x-circle" tone="error" word="Denied" detail={item.detail} />;
    case "expired":
      return <Resolved icon="x-circle" tone="error" word="Expired" detail={item.detail} />;
    default: {
      const unreachable: never = item.status;
      return unreachable;
    }
  }
}

interface ResolvedProps {
  readonly icon: "check-circle" | "x-circle";
  readonly tone: "success" | "error";
  readonly word: string;
  readonly detail: string;
}

function Resolved({ icon, tone, word, detail }: ResolvedProps) {
  return (
    <div className="row">
      <Icon name={icon} className={tone} />
      <span className="row-label">
        <span className={tone}>{word}</span> <span className="mono muted">{detail}</span>
      </span>
    </div>
  );
}

/** Agent questions. Answers post once every question has a pick; one question posts on click. */
export function InputItem({ item }: { readonly item: ItemOf<"input"> }) {
  const [picks, setPicks] = useState<Readonly<Record<string, string>>>({});
  const [sent, setSent] = useState(false);

  if (item.status !== "pending") {
    const word = item.status === "answered" ? "Answered" : "Dismissed";
    return (
      <div className="row muted">
        <Icon name={item.status === "answered" ? "check-circle" : "x-circle"} />
        <span className="row-label">
          {word} {item.questions[0]?.prompt}
        </span>
      </div>
    );
  }

  const pick = (questionId: string, option: string) => {
    const next = { ...picks, [questionId]: option };
    setPicks(next);
    if (item.questions.every((question) => next[question.id] !== undefined)) {
      setSent(true);
      post({ type: "answer", requestId: item.requestId, answers: next });
    }
  };

  return (
    <section className="box input" aria-label="Agent question">
      <div className="caption info">
        <Icon name="chat-circle" />
        Agent is asking
      </div>
      {item.questions.map((question) => (
        <div key={question.id} className="question">
          <p>{question.prompt}</p>
          <div className="actions wrap">
            {question.options.map((option) => (
              <button
                key={option}
                type="button"
                className="btn btn-secondary"
                aria-pressed={picks[question.id] === option}
                disabled={sent}
                onClick={() => pick(question.id, option)}
              >
                {picks[question.id] === option && <Icon name="check" />}
                {option}
              </button>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}

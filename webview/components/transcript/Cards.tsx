// Cards for things that need the user: approvals, questions, secret requests, and plans. They send the
// existing intents (respondApproval, answerQuestion, answerSecret); keys 1 to 9 pick an option.
import { useState, type KeyboardEvent } from "react";
import type { ApprovalOptionView, QuestionView, TranscriptRow } from "../../../src/panel/protocol.ts";
import { send } from "../../bridge.ts";
import { Markdown } from "../markdown/Markdown.tsx";

type Row<K extends TranscriptRow["kind"]> = Extract<TranscriptRow, { kind: K }>;

/** The digit key pressed (1 to 9) as an index, or null. Ignored while typing in a field. */
function digitIndex(e: KeyboardEvent): number | null {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return null;
  if (e.metaKey || e.ctrlKey || e.altKey || !/^[1-9]$/.test(e.key)) return null;
  return Number(e.key) - 1;
}

const APPROVAL_STATUS: Record<Exclude<Row<"approval">["status"], "pending">, { icon: string; text: string }> = {
  approved: { icon: "check", text: "Allowed" },
  denied: { icon: "circle-slash", text: "Denied" },
  expired: { icon: "clock", text: "Expired" },
};

export function ApprovalCard({ row }: { row: Row<"approval"> }) {
  const options: readonly ApprovalOptionView[] = row.options ?? [
    { decision: "accept", label: "Allow" },
    { decision: "decline", label: "Deny" },
  ];
  const [sent, setSent] = useState(false);
  const pending = row.status === "pending" && !sent;
  const respond = (option: ApprovalOptionView) => {
    setSent(true);
    send({ type: "respondApproval", requestId: row.requestId, decision: option.decision });
  };
  return (
    <div
      className={`card approval${pending ? " pending" : ""}`}
      role="group"
      aria-label={row.title}
      tabIndex={pending ? 0 : -1}
      onKeyDown={(e) => {
        const index = pending ? digitIndex(e) : null;
        const option = index === null ? undefined : options[index];
        if (option) respond(option);
      }}
    >
      <div className="card-title">
        <i className="codicon codicon-shield" aria-hidden />
        <span>{row.title}</span>
      </div>
      {row.detail ? <pre className="card-detail">{row.detail}</pre> : null}
      {pending ? (
        <div className="card-actions">
          {options.map((option, i) => (
            <button key={option.decision} type="button" className={option.decision === "decline" ? "secondary" : "primary"} title={`Press ${i + 1}`} onClick={() => respond(option)}>
              {option.label}
            </button>
          ))}
        </div>
      ) : row.status === "pending" ? (
        <div className="card-status">Sending...</div>
      ) : (
        <div className="card-status">
          <i className={`codicon codicon-${APPROVAL_STATUS[row.status].icon}`} aria-hidden /> {APPROVAL_STATUS[row.status].text}
        </div>
      )}
    </div>
  );
}

/** One question: option buttons (one or several), plus a typed answer when the agent allows it. */
function QuestionBlock({ question, value, onChange, onPick }: { question: QuestionView; value: readonly string[]; onChange: (next: readonly string[]) => void; onPick: (label: string) => void }) {
  const [custom, setCustom] = useState("");
  const chosen = new Set(value);
  return (
    <div className="question">
      <div className="question-header">{question.header}</div>
      <div className="question-text">{question.question}</div>
      <div className="question-options">
        {question.options.map((option, i) => {
          const picked = chosen.has(option.label);
          return (
            <button key={option.label} type="button" className={`option${picked ? " picked" : ""}`} aria-pressed={picked} onClick={() => onPick(option.label)}>
              <span className="option-key">{i + 1}</span>
              <span className="option-body">
                <span className="option-label">{option.label}</span>
                {option.description ? <span className="option-description">{option.description}</span> : null}
              </span>
            </button>
          );
        })}
      </div>
      {question.allowCustom ? (
        <input
          className="field"
          placeholder="Or type an answer"
          aria-label={`Your answer to: ${question.header}`}
          value={custom}
          onChange={(e) => {
            setCustom(e.target.value);
            onChange(e.target.value ? [e.target.value] : []);
          }}
        />
      ) : null}
    </div>
  );
}

export function QuestionCard({ row }: { row: Row<"question"> }) {
  const [picks, setPicks] = useState<Readonly<Record<string, readonly string[]>>>({});
  const [sent, setSent] = useState(false);
  const pending = row.status === "pending" && !sent;
  const pick = (question: QuestionView, label: string) => {
    const current = picks[question.id] ?? [];
    const next = question.multiSelect ? (current.includes(label) ? current.filter((l) => l !== label) : [...current, label]) : [label];
    setPicks({ ...picks, [question.id]: next });
  };
  const complete = row.questions.every((q) => (picks[q.id]?.length ?? 0) > 0);
  const submit = () => {
    if (!complete) return;
    setSent(true);
    // Multi-select questions answer with a list, single-select with one label (T3's answer shape).
    send({ type: "answerQuestion", requestId: row.requestId, answers: Object.fromEntries(row.questions.map((q) => [q.id, q.multiSelect ? [...(picks[q.id] ?? [])] : (picks[q.id]?.[0] ?? "")])) });
  };
  if (!pending) {
    return (
      <div className="card question-card done">
        {row.questions.map((q) => (
          <div key={q.id} className="question">
            <div className="question-header">{q.header}</div>
            <div className="question-text">{q.question}</div>
            <div className="question-answer">
              {row.status === "answered" || sent ? (
                <>
                  <i className="codicon codicon-check" aria-hidden /> {row.answers?.[q.id] ?? row.answers?.[q.question] ?? (sent ? (picks[q.id] ?? []).join(", ") : "Answered")}
                </>
              ) : (
                <>
                  <i className="codicon codicon-clock" aria-hidden /> No longer waiting for an answer
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    );
  }
  const first = row.questions.find((q) => (picks[q.id]?.length ?? 0) === 0) ?? row.questions[0];
  return (
    <div
      className="card question-card pending"
      role="group"
      aria-label="Questions from the agent"
      tabIndex={0}
      onKeyDown={(e) => {
        const index = digitIndex(e);
        const option = index === null || !first ? undefined : first.options[index];
        if (first && option) pick(first, option.label);
        else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) submit();
      }}
    >
      {row.questions.map((q) => (
        <QuestionBlock key={q.id} question={q} value={picks[q.id] ?? []} onChange={(next) => setPicks({ ...picks, [q.id]: next })} onPick={(label) => pick(q, label)} />
      ))}
      <div className="card-actions">
        <button type="button" className="primary" disabled={!complete} onClick={submit}>
          Answer
        </button>
      </div>
    </div>
  );
}

function hostOf(link: string): string {
  try {
    return new URL(link).hostname || link;
  } catch {
    return link;
  }
}

/** A secret request: masked fields sent straight to T3. Values live only in this card until sent. */
export function SecretCard({ row }: { row: Row<"secret"> }) {
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const [sent, setSent] = useState<"saved" | "declined" | null>(null);
  const pending = row.status === "pending" && sent === null;
  const complete = row.fields.every((f) => (values[f.name] ?? "").trim() !== "");
  const answer = (decline: boolean) => {
    setSent(decline ? "declined" : "saved");
    send({ type: "answerSecret", requestId: row.requestId, values: decline ? {} : values });
    setValues({});
  };
  const status = sent === "saved" || row.status === "answered" ? "Saved" : sent === "declined" ? "Declined" : "Closed";
  return (
    <div className={`card secret${pending ? " pending" : ""}`}>
      <div className="card-title">
        <i className="codicon codicon-key" aria-hidden />
        <span>{row.title}</span>
      </div>
      {row.reason ? <Markdown text={row.reason} className="card-reason" /> : null}
      {row.link && pending ? (
        <a className="card-link" href={row.link}>
          <i className="codicon codicon-link-external" aria-hidden /> Open {hostOf(row.link)}
        </a>
      ) : null}
      {pending ? (
        <form
          className="secret-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (complete) answer(false);
          }}
        >
          {row.fields.map((field) => (
            <label key={field.name} className="secret-field">
              {row.fields.length > 1 || field.label !== row.title ? <span>{field.label}</span> : null}
              <input
                className="field"
                type={field.secret ? "password" : "text"}
                autoComplete="off"
                spellCheck={false}
                aria-label={field.label}
                value={values[field.name] ?? ""}
                onChange={(e) => setValues({ ...values, [field.name]: e.target.value })}
              />
            </label>
          ))}
          <div className="card-actions">
            <button type="submit" className="primary" disabled={!complete}>
              Save
            </button>
            <button type="button" className="secondary" onClick={() => answer(true)}>
              Decline
            </button>
          </div>
        </form>
      ) : (
        <div className="card-status">
          <i className={`codicon codicon-${status === "Saved" ? "check" : "circle-slash"}`} aria-hidden /> {status}
        </div>
      )}
    </div>
  );
}

const STEP_ICON = { pending: "circle-large-outline", running: "loading codicon-modifier-spin", completed: "pass-filled" } as const;

/** A proposed plan (markdown) or a to-do list (steps). */
export function PlanCard({ row }: { row: Row<"plan"> }) {
  return (
    <div className="card plan">
      <div className="card-title">
        <i className={`codicon codicon-${row.steps ? "checklist" : "notebook"}`} aria-hidden />
        <span>{row.title}</span>
        {row.accepted ? <span className="card-badge">Accepted</span> : null}
      </div>
      {row.steps ? (
        <ul className="plan-steps">
          {row.steps.map((step) => (
            <li key={step.text} className={step.status}>
              <i className={`codicon codicon-${STEP_ICON[step.status]}`} aria-hidden />
              <span>{step.text}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {row.markdown ? <Markdown text={row.markdown} /> : null}
      {!row.accepted && !row.steps && !row.streaming && row.markdown ? (
        <div className="card-actions">
          <button type="button" className="primary" onClick={() => send({ type: "acceptPlan", planId: row.planId, markdown: row.markdown })}>
            Implement plan
          </button>
        </div>
      ) : null}
    </div>
  );
}

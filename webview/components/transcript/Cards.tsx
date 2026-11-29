// Cards for things that need the user: approvals, questions, secret requests, and plans. They send the
// existing intents (respondApproval, answerQuestion, answerSecret); keys 1 to 9 pick an option.
// Pending cards are labelled groups (the transcript's status line announces them once); resolved ones go
// quiet: muted title, clamped detail, a tinted status icon.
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

/**
 * A resolved card's status line: icon (with its tint class) and word. Expired and closed share the muted
 * circle-slash (both mean no longer answerable); declined keeps an untinted one.
 */
type Resolution = { readonly icon: string; readonly text: string };
const EXPIRED: Resolution = { icon: "circle-slash muted", text: "Expired" };

function ResolvedStatus({ status }: { status: Resolution }) {
  return (
    <div className="card-status">
      <i className={`codicon codicon-${status.icon}`} aria-hidden /> {status.text}
    </div>
  );
}

const APPROVAL_STATUS: Record<Exclude<Row<"approval">["status"], "pending">, Resolution> = {
  approved: { icon: "check status-done", text: "Allowed" },
  denied: { icon: "close status-failed", text: "Denied" },
  expired: EXPIRED,
};

const DEFAULT_APPROVAL_OPTIONS: readonly ApprovalOptionView[] = [
  { decision: "accept", label: "Allow" },
  { decision: "decline", label: "Deny" },
];

/** Approve options first (the first one is the primary button), Deny last. Digit keys follow this order. */
const approvalOrder = (options: readonly ApprovalOptionView[]) => [...options.filter((o) => o.decision !== "decline"), ...options.filter((o) => o.decision === "decline")];

export function ApprovalCard({ row }: { row: Row<"approval"> }) {
  const options = approvalOrder(row.options ?? DEFAULT_APPROVAL_OPTIONS);
  const [sent, setSent] = useState(false);
  const pending = row.status === "pending" && !sent;
  const respond = (option: ApprovalOptionView) => {
    setSent(true);
    send({ type: "respondApproval", requestId: row.requestId, decision: option.decision });
  };
  return (
    <div
      className={`card approval${pending ? " pending" : row.status === "pending" ? "" : " resolved"}`}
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
            <button key={option.decision} type="button" className={i === 0 ? "primary" : option.decision === "decline" ? "secondary deny" : "secondary"} title={`Press ${i + 1}`} onClick={() => respond(option)}>
              {option.label}
            </button>
          ))}
        </div>
      ) : row.status === "pending" ? (
        <div className="card-status">Sending...</div>
      ) : (
        <ResolvedStatus status={APPROVAL_STATUS[row.status]} />
      )}
    </div>
  );
}

/** Single-select marks, unpicked then picked. Multi select draws its own box (codicons have no empty checkbox). */
const RADIO_ICON = ["circle-large-outline", "pass-filled"] as const;

/** Arrow keys in a single-select group: focus the next or previous option (wrapping) and pick it. */
function moveRadio(e: KeyboardEvent<HTMLDivElement>, onPick: (label: string) => void, labels: readonly string[]) {
  const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
  if (step === 0) return;
  const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button.option")];
  const from = buttons.findIndex((b) => b === document.activeElement);
  const to = (Math.max(from, 0) + step + buttons.length) % buttons.length;
  const label = labels[to];
  if (label === undefined) return;
  e.preventDefault();
  buttons[to]?.focus();
  onPick(label);
}

/**
 * One question: options as radios (single select) or checkboxes (multi), plus a typed answer when the
 * agent allows it. `keyed`: this is the question digit keys pick for, so its options show their key.
 */
function QuestionBlock({ question, value, keyed, onChange, onPick }: { question: QuestionView; value: readonly string[]; keyed: boolean; onChange: (next: readonly string[]) => void; onPick: (label: string) => void }) {
  const [custom, setCustom] = useState("");
  const chosen = new Set(value);
  const [unpickedIcon, pickedIcon] = RADIO_ICON;
  // Single select uses a roving tab stop: the picked option (or the first) is the one Tab lands on.
  const tabStop = Math.max(question.options.findIndex((o) => chosen.has(o.label)), 0);
  return (
    <div className="question">
      <div className="question-header">{question.header}</div>
      <div className="question-text">
        {question.question}
        {question.multiSelect ? <span className="question-note"> Pick any</span> : null}
      </div>
      <div
        className="question-options"
        role={question.multiSelect ? "group" : "radiogroup"}
        aria-label={question.header}
        onKeyDown={question.multiSelect ? undefined : (e) => moveRadio(e, onPick, question.options.map((o) => o.label))}
      >
        {question.options.map((option, i) => {
          const picked = chosen.has(option.label);
          return (
            <button
              key={option.label}
              type="button"
              className={`option${picked ? " picked" : ""}`}
              role={question.multiSelect ? "checkbox" : "radio"}
              aria-checked={picked}
              tabIndex={question.multiSelect || i === tabStop ? 0 : -1}
              onClick={() => onPick(option.label)}
            >
              {question.multiSelect ? (
                <span className="option-mark box" aria-hidden>
                  {picked ? <i className="codicon codicon-check" /> : null}
                </span>
              ) : (
                <i className={`codicon codicon-${picked ? pickedIcon : unpickedIcon} option-mark`} aria-hidden />
              )}
              <span className="option-body">
                <span className="option-label">{option.label}</span>
                {option.description ? <span className="option-description">{option.description}</span> : null}
              </span>
              {keyed && i < 9 ? (
                <span className="option-key" aria-hidden>
                  {i + 1}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      {question.allowCustom ? (
        <input
          className="field"
          placeholder="Or type your own answer"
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

/** Why a card's primary button is disabled, shown beside it (the button also carries it as its title). */
const CardHint = ({ hint }: { hint: string | null }) => (hint ? <span className="card-hint">{hint}</span> : null);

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
    const answered = row.status === "answered" || sent;
    return (
      <div className="card question-card resolved">
        {row.questions.map((q) => (
          <div key={q.id} className="question">
            <div className="question-header">{q.header}</div>
            <div className="question-text">{q.question}</div>
            {answered ? (
              <div className="question-answer">
                <i className="codicon codicon-check" aria-hidden /> {row.answers?.[q.id] ?? row.answers?.[q.question] ?? (sent ? (picks[q.id] ?? []).join(", ") : "Answered")}
              </div>
            ) : null}
          </div>
        ))}
        {answered ? null : <ResolvedStatus status={EXPIRED} />}
      </div>
    );
  }
  const first = row.questions.find((q) => (picks[q.id]?.length ?? 0) === 0) ?? row.questions[0];
  const keys = Math.min(first?.options.length ?? 0, 9);
  const hint = complete ? null : keys === 0 ? "Answer every question" : `Pick an option or press ${keys === 1 ? "1" : `1 to ${keys}`}`;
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
        <QuestionBlock key={q.id} question={q} value={picks[q.id] ?? []} keyed={q.id === first?.id} onChange={(next) => setPicks({ ...picks, [q.id]: next })} onPick={(label) => pick(q, label)} />
      ))}
      <div className="card-actions">
        <button type="button" className="primary" disabled={!complete} title={hint ?? undefined} onClick={submit}>
          Answer
        </button>
        <CardHint hint={hint} />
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

const SECRET_STATUS: Record<"saved" | "declined" | "closed", Resolution> = {
  saved: { icon: "check status-done", text: "Saved" },
  declined: { icon: "circle-slash", text: "Declined" },
  closed: { icon: "circle-slash muted", text: "Closed" },
};

/** A secret request: masked fields sent straight to T3. Values live only in this card until sent. */
export function SecretCard({ row }: { row: Row<"secret"> }) {
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const [sent, setSent] = useState<"saved" | "declined" | null>(null);
  const pending = row.status === "pending" && sent === null;
  const answer = (decline: boolean) => {
    setSent(decline ? "declined" : "saved");
    send({ type: "answerSecret", requestId: row.requestId, values: decline ? {} : values });
    setValues({});
  };
  const status = SECRET_STATUS[sent === "saved" || row.status === "answered" ? "saved" : sent === "declined" ? "declined" : "closed"];
  const empty = row.fields.filter((f) => (values[f.name] ?? "").trim() === "");
  const hint = empty.length === 0 ? null : empty.length === 1 ? `Fill in ${empty[0]?.label ?? "the field"}` : `Fill in ${empty.length} fields`;
  return (
    <div className={`card secret${pending ? " pending" : " resolved"}`} role={pending ? "group" : undefined} aria-label={pending ? row.title : undefined}>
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
            if (hint === null) answer(false);
          }}
        >
          {row.fields.map((field) => (
            <label key={field.name} className="secret-field">
              {row.fields.length > 1 || field.label !== row.title ? <span className="secret-label">{field.label}</span> : null}
              <input
                className="field"
                type={field.secret ? "password" : "text"}
                placeholder="Paste value"
                autoComplete="off"
                spellCheck={false}
                aria-label={field.label}
                value={values[field.name] ?? ""}
                onChange={(e) => setValues({ ...values, [field.name]: e.target.value })}
              />
            </label>
          ))}
          <div className="card-note">Sent straight to T3. Not stored in this thread.</div>
          <div className="card-actions">
            <button type="submit" className="primary" disabled={hint !== null} title={hint ?? undefined}>
              Save
            </button>
            <button type="button" className="secondary" onClick={() => answer(true)}>
              Decline
            </button>
            <CardHint hint={hint} />
          </div>
        </form>
      ) : (
        <ResolvedStatus status={status} />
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
        {row.accepted ? (
          <span className="card-badge accepted">Accepted</span>
        ) : row.streaming ? (
          <span className="card-badge">
            <i className="codicon codicon-loading codicon-modifier-spin status-running" aria-hidden /> Writing
          </span>
        ) : null}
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

// Multi-line items: user message, assistant text, file edits, todo list, proposed plan.

import { COMPOSER_INPUT_ID } from "../Composer.tsx";
import { Markdown } from "../Markdown.tsx";
import { plural } from "../format.ts";
import { Icon, type IconName } from "../icons.tsx";
import { post } from "../vscode.ts";
import { Row } from "./Row.tsx";
import type { ItemOf } from "./rows.tsx";

export function UserItem({ item }: { readonly item: ItemOf<"user"> }) {
  return (
    <div className="user">
      {item.files.map((file) => (
        <div key={file} className="user-file mono info">
          <Icon name="file-text" />
          <span className="truncate">{file}</span>
        </div>
      ))}
      {item.text !== "" && <p>{item.text}</p>}
    </div>
  );
}

export function AssistantItem({ item }: { readonly item: ItemOf<"assistant"> }) {
  return <Markdown text={item.markdown} />;
}

/** Grouped file edits; each row opens that file's diff, the footer opens the whole thread diff. */
export function FilesItem({ item }: { readonly item: ItemOf<"files"> }) {
  const added = item.files.reduce((sum, file) => sum + file.additions, 0);
  const deleted = item.files.reduce((sum, file) => sum + file.deletions, 0);
  return (
    <div className="stack-2">
      <Row icon={<Icon name="git-diff" />} meta={<Counts added={added} deleted={deleted} />}>
        Edited {plural(item.files.length, "file")}
      </Row>
      {item.files.map((file) => (
        <button key={file.itemId} type="button" className="row row-button file-row" onClick={() => post({ type: "openFileDiff", itemId: file.itemId })}>
          <Icon name="file-text" />
          <span className="row-label mono">{file.path}</span>
          <span className="row-meta">
            <Counts added={file.additions} deleted={file.deletions} />
          </span>
        </button>
      ))}
      <button type="button" className="text-button" onClick={() => post({ type: "openThreadDiff" })}>
        <Icon name="arrow-square-out" />
        Review in diff editor
      </button>
    </div>
  );
}

function Counts({ added, deleted }: { readonly added: number; readonly deleted: number }) {
  return (
    <span className="counts mono">
      <span className="added">+{added}</span> <span className="deleted">&minus;{deleted}</span>
    </span>
  );
}

const STEP_ICONS: Record<ItemOf<"todo">["steps"][number]["state"], IconName> = {
  done: "check-circle",
  active: "play-circle",
  pending: "circle",
};

export function TodoItem({ item }: { readonly item: ItemOf<"todo"> }) {
  const done = item.steps.filter((step) => step.state === "done").length;
  return (
    <div className="stack-2">
      <Row icon={<Icon name="list-checks" />} meta={`${done} of ${item.steps.length}`}>
        Plan
      </Row>
      <ol className="steps">
        {item.steps.map((step) => (
          <li key={step.id} className={`step ${step.state}`}>
            <Icon name={STEP_ICONS[step.state]} />
            <span>{step.text}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Proposed plan; Implement sends the canned prompt, Revise hands focus to the composer. */
export function PlanItem({ item }: { readonly item: ItemOf<"plan"> }) {
  return (
    <section className="box plan" aria-label="Proposed plan">
      <div className="box-title">
        <Icon name="clipboard-text" />
        Proposed plan
      </div>
      <Markdown text={item.markdown} />
      {!item.streaming && (
        <div className="actions">
          <button type="button" className="btn btn-primary" onClick={() => post({ type: "send", text: "Implement the plan.", mode: "auto" })}>
            Implement
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => document.getElementById(COMPOSER_INPUT_ID)?.focus()}>
            Revise
          </button>
        </div>
      )}
    </section>
  );
}

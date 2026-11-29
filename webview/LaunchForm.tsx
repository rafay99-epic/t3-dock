// New thread form: project, workspace, model and runtime mode, then the first prompt.

import { useId, useState, type ReactNode } from "react";
import type { LaunchOptions, RuntimeModeOption } from "../src/protocol.ts";
import { Composer } from "./Composer.tsx";
import { Skeleton } from "./connection.tsx";
import { runtimeLabel } from "./format.ts";
import { Icon } from "./icons.tsx";
import { post } from "./vscode.ts";

/** Keep the user's pick while it is still offered, else fall back to the default, then the first. */
function pickValid<T>(choice: T | null, valid: readonly T[], fallback: T | null): T | null {
  if (choice !== null && valid.includes(choice)) return choice;
  if (fallback !== null && valid.includes(fallback)) return fallback;
  return valid[0] ?? null;
}

const DEFAULT_RUNTIME: RuntimeModeOption = "full-access";

export function LaunchForm({ options, online }: { readonly options: LaunchOptions; readonly online: boolean }) {
  const [projectChoice, setProject] = useState<string | null>(null);
  const [modelChoice, setModel] = useState<string | null>(null);
  const [runtimeChoice, setRuntime] = useState<RuntimeModeOption | null>(null);
  const [worktree, setWorktree] = useState(false);

  const projectId = pickValid(projectChoice, options.projects.map((p) => p.id), options.defaultProjectId);
  const modelKey = pickValid(modelChoice, options.models.map((m) => m.key), options.defaultModelKey);
  const runtimeMode = pickValid(runtimeChoice, options.runtimeModes, DEFAULT_RUNTIME);
  const modelLabel = options.models.find((m) => m.key === modelKey)?.label ?? "No model";

  const launch = (text: string) => {
    if (projectId === null || modelKey === null || runtimeMode === null) return;
    post({ type: "launch", projectId, worktree, modelKey, runtimeMode, text });
  };

  return (
    <>
      <div className="scroll">
        <form className="launch" onSubmit={(event) => event.preventDefault()}>
          <Field label="Project">
            {(id) => (
              <select id={id} value={projectId ?? ""} onChange={(event) => setProject(event.target.value)}>
                {options.projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.title}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <fieldset className="field">
            <legend className="field-label">Workspace</legend>
            <div role="radiogroup" aria-label="Workspace" className="stack-4">
              <WorkspaceOption selected={!worktree} label="Local checkout" hint="Work in the project folder" onSelect={() => setWorktree(false)} />
              <WorkspaceOption selected={worktree} label="New worktree" hint="Isolated copy on a new branch" onSelect={() => setWorktree(true)} />
            </div>
          </fieldset>
          <Field label="Model">
            {(id) => (
              <select id={id} value={modelKey ?? ""} onChange={(event) => setModel(event.target.value)}>
                {options.models.map((model) => (
                  <option key={model.key} value={model.key}>
                    {model.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Runtime mode">
            {(id) => (
              <select
                id={id}
                value={runtimeMode ?? ""}
                onChange={(event) => setRuntime(options.runtimeModes.find((mode) => mode === event.target.value) ?? null)}
              >
                {options.runtimeModes.map((mode) => (
                  <option key={mode} value={mode}>
                    {runtimeLabel(mode)}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </form>
      </div>
      <Composer
        draftKey="new"
        online={online}
        running={false}
        modelLabel={modelLabel}
        runtimeLabel={runtimeMode === null ? "" : runtimeLabel(runtimeMode)}
        ready={projectId !== null && modelKey !== null && runtimeMode !== null}
        onSend={launch}
      />
    </>
  );
}

/** Labelled control; the render prop receives the id to wire the label to. */
function Field({ label, children }: { readonly label: string; readonly children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {children(id)}
    </div>
  );
}

interface WorkspaceOptionProps {
  readonly selected: boolean;
  readonly label: string;
  readonly hint: string;
  readonly onSelect: () => void;
}

function WorkspaceOption({ selected, label, hint, onSelect }: WorkspaceOptionProps) {
  return (
    <button type="button" role="radio" aria-checked={selected} className="option" onClick={onSelect}>
      <Icon name={selected ? "check-circle" : "circle"} className={selected ? "info" : "muted"} />
      <span>
        <span className="option-label">{label}</span>
        <span className="option-hint">{hint}</span>
      </span>
    </button>
  );
}

const FORM_SKELETON = [20, 100, 0, 25, 100, 100, 0, 18, 100, 0, 30, 100];

export function LaunchFormSkeleton({ online }: { readonly online: boolean }) {
  return (
    <>
      <div className="scroll">
        <Skeleton rows={FORM_SKELETON} />
      </div>
      <Composer draftKey="new" online={online} running={false} modelLabel="" runtimeLabel="" ready={false} onSend={() => {}} />
    </>
  );
}

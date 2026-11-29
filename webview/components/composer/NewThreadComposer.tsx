// The composer on the thread list that starts a new thread in this project: the first message plus
// model, permission mode, plan mode, and Local or New worktree. The host opens the thread once T3 has it.
import { useCallback, useState } from "react";
import type { ComposerModel, ProjectView, RuntimeModeValue } from "../../../src/panel/protocol.ts";
import { useStore } from "../../store.ts";
import { ComposerBox } from "./ComposerBox.tsx";
import { useDefaults, useModelCatalog } from "./events.ts";
import { PlanToggle, RuntimeModeSelect } from "./controls.tsx";
import { effortLabel } from "./logic.ts";
import { ModelPicker } from "./ModelPicker.tsx";
import { ProviderIcon } from "../icons.tsx";
import { useDraft } from "./useDraft.ts";

export function NewThreadComposer({ project }: { project: ProjectView }) {
  useModelCatalog();
  const draft = useDraft();
  const defaults = useDefaults();
  const [model, setModel] = useState<ComposerModel | null>(null);
  const [runtimeMode, setRuntimeMode] = useState<RuntimeModeValue | null>(null);
  const [plan, setPlan] = useState(false);
  const [workspace, setWorkspace] = useState<"local" | "worktree">("local");

  // Nothing picked: show what the host will use (the project's default model, else the server's).
  const fallback = defaults?.projectModels[project.id] ?? defaults?.model ?? null;
  const shown = model ?? (fallback ? { instanceId: fallback.instanceId, model: fallback.model, effort: fallback.effort } : null);
  const mode = runtimeMode ?? defaults?.runtimeMode ?? "full-access";

  const submit = () => {
    if (!draft.text.trim()) return;
    draft.submit(({ clientId, text, images, contexts }) => ({
      type: "launch",
      clientId,
      projectId: project.id,
      text,
      images,
      contexts,
      model,
      runtimeMode,
      interactionMode: plan ? "plan" : "default",
      workspace,
    }));
  };

  return (
    <div className="composer new-thread">
      <ComposerBox
        draft={draft}
        running={false}
        placeholder={`Start a thread in ${project.title}`}
        onSubmit={submit}
        controls={
          <>
            <ModelButton value={shown} fallbackLabel={fallback?.label ?? "Model"} onPick={setModel} />
            <RuntimeModeSelect value={mode} onChange={setRuntimeMode} />
            <PlanToggle on={plan} onToggle={() => setPlan((p) => !p)} />
            <select className="composer-select" aria-label="Workspace" title="Work in the project folder, or in a new git worktree" value={workspace} onChange={(e) => setWorkspace(e.target.value === "worktree" ? "worktree" : "local")}>
              <option value="local">Local</option>
              <option value="worktree">New worktree</option>
            </select>
          </>
        }
        actions={
          <button type="button" className="composer-send" title="Start thread (Enter)" aria-label="Start thread" disabled={!draft.text.trim() || draft.busy || draft.uploading} onClick={submit}>
            <i className="codicon codicon-arrow-up" />
          </button>
        }
      />
    </div>
  );
}

/** The new thread's model: opens the picker; shows the default until the user picks. */
function ModelButton({ value, fallbackLabel, onPick }: { value: ComposerModel | null; fallbackLabel: string; onPick: (model: ComposerModel) => void }) {
  const options = useStore((s) => s.models);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const option = value ? options.find((o) => o.instanceId === value.instanceId && o.model === value.model) : undefined;
  return (
    <span className="model-chip">
      <button type="button" aria-haspopup="listbox" aria-expanded={open} title="Model" onClick={() => setOpen((o) => !o)}>
        {option ? <ProviderIcon provider={option.provider} /> : null}
        <span>{option?.label ?? fallbackLabel}</span>
        {value?.effort ? <span className="effort">{effortLabel(value.effort)}</span> : null}
        <i className="codicon codicon-chevron-down" aria-hidden />
      </button>
      {open ? (
        <ModelPicker
          value={value}
          placement="below"
          onClose={close}
          onPick={(next) => {
            onPick(next);
            setOpen(false);
          }}
        />
      ) : null}
    </span>
  );
}

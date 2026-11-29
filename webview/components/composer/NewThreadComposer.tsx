// The composer on the thread list that starts a new thread in this project: the first message plus
// model, permission mode, plan mode, and Local or Worktree. The host opens the thread once T3 has it.
// While offline the draft stays editable but Start is disabled.
import { useState } from "react";
import type { ComposerModel, ProjectView, RuntimeModeValue } from "../../../src/panel/protocol.ts";
import { useStore } from "../../store.ts";
import { ComposerBox } from "./ComposerBox.tsx";
import { useDefaults, useModelCatalog } from "./events.ts";
import { PlanToggle, RuntimeModeSelect, SelectChevron } from "./controls.tsx";
import { ModelButton } from "./ModelPicker.tsx";
import { useDraft } from "./useDraft.ts";

export function NewThreadComposer({ project }: { project: ProjectView }) {
  useModelCatalog();
  const draft = useDraft();
  const defaults = useDefaults();
  const offline = useStore((s) => s.connection.kind === "offline");
  const [model, setModel] = useState<ComposerModel | null>(null);
  const [runtimeMode, setRuntimeMode] = useState<RuntimeModeValue | null>(null);
  const [plan, setPlan] = useState(false);
  const [workspace, setWorkspace] = useState<"local" | "worktree">("local");

  // Nothing picked: show what the host will use (the project's default model, else the server's).
  const fallback = defaults?.projectModels[project.id] ?? defaults?.model ?? null;
  const shown = model ?? (fallback ? { instanceId: fallback.instanceId, model: fallback.model, effort: fallback.effort } : null);
  const mode = runtimeMode ?? defaults?.runtimeMode ?? "full-access";
  const canStart = draft.text.trim().length > 0 && !draft.busy && !draft.uploading && !offline;
  const startTitle = offline ? "Offline. Reconnect to start a thread." : draft.uploading ? "Waiting for images to upload" : "Start thread (Enter)";

  const submit = () => {
    if (!draft.text.trim() || offline) return;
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
            <ModelButton value={shown} fallback={fallback ?? { label: "Model" }} placement="below" onPick={setModel} />
            <RuntimeModeSelect value={mode} onChange={setRuntimeMode} />
            <SelectChevron>
              <select className="composer-select" aria-label="Workspace" title="Work in the project folder, or in a new git worktree" value={workspace} onChange={(e) => setWorkspace(e.target.value === "worktree" ? "worktree" : "local")}>
                <option value="local">Local</option>
                <option value="worktree">Worktree</option>
              </select>
            </SelectChevron>
            <PlanToggle on={plan} onToggle={() => setPlan((p) => !p)} />
          </>
        }
        actions={
          <button type="button" className="composer-send" title={startTitle} aria-label="Start thread" disabled={!canStart} onClick={submit}>
            <i className="codicon codicon-arrow-up" aria-hidden />
          </button>
        }
      />
    </div>
  );
}

import { useCallback, useEffect, useState } from "react";
import type { FamilyMemberView, ThreadHeaderView } from "../../../src/panel/protocol.ts";
import { onHostMessage, send } from "../../bridge.ts";
import { useStore } from "../../store.ts";
import { FamilyOverlay } from "../agents/FamilyOverlay.tsx";

export function AgentsButton({ header }: { header: ThreadHeaderView }) {
  const [open, setOpen] = useState(false);
  const [family, setFamily] = useState<{ threadId: string; members: readonly FamilyMemberView[] } | null>(null);
  const rootId = header.breadcrumb[0]?.id ?? header.id;
  const rootLiveAgents = useStore((s) => s.threads.find((t) => t.id === rootId)?.liveAgents ?? 0);

  useEffect(
    () =>
      onHostMessage((message) => {
        if (message.type === "family" && message.threadId === header.id) setFamily({ threadId: message.threadId, members: message.members });
      }),
    [header.id],
  );
  const refresh = useCallback(() => send({ type: "openFamily" }), []);
  useEffect(() => refresh(), [refresh, header.id]);
  useEffect(() => {
    if (open) refresh();
  }, [refresh, open, header.running, rootLiveAgents]);
  const close = useCallback(() => setOpen(false), []);

  const members = family?.threadId === header.id ? family.members : null;
  const agents = members ? members.filter((m) => !m.current && m.role !== "orchestrator" && m.role !== "fork").length : 0;
  const running = members?.filter((m) => m.status === "running" || m.status === "queued" || m.status === "waiting").length ?? 0;
  const label = agents > 0 ? `${agents} agents${running > 0 ? `, ${running} running` : ""}` : "Agents and hand-offs";
  return (
    <>
      <button type="button" className={`icon agents-button${running > 0 ? " live" : ""}`} aria-label={label} title={label} onClick={() => setOpen(true)}>
        <i className="codicon codicon-hubot" aria-hidden />
        {agents > 0 ? <span className="agents-count">{agents}</span> : null}
      </button>
      {open ? <FamilyOverlay header={header} members={members} onClose={close} onRefresh={refresh} /> : null}
    </>
  );
}

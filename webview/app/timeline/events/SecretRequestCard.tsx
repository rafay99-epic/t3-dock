// Ports T3 web components/chat/SecretRequestCard.tsx, read-only: an answered request is a work log
// line; a pending one shows T3's card with its inputs disabled, since this tab never answers.
import type { OrchestrationV2ProjectedTurnItem, OrchestrationV2TurnItem } from "@t3tools/contracts";
import { CheckIcon, ExternalLinkIcon, LockIcon, MinusIcon, ShieldCheckIcon } from "lucide-react";
import { buttonClass } from "./ui.ts";
import { WorkLogRow } from "./WorkLogRow.tsx";

type SecretRequestItem = Extract<OrchestrationV2TurnItem, { type: "secret_request" }>;

// client-runtime secretRequest.ts: a link in the request, or the first one in its reason.
const REASON_LINK =
  /`(https?:\/\/[^`\s]+)`|<(https?:\/\/[^>\s]+)>|\]\((https?:\/\/(?:[^()\s]|\([^()\s]*\))+)\)|(https?:\/\/[^\s<>"'`[\]]+)/iu;

function secretRequestLink(item: SecretRequestItem): { readonly href: string; readonly host: string } | null {
  const match = item.url === undefined ? REASON_LINK.exec(item.reason) : null;
  const raw = item.url ?? match?.slice(1).find((group) => group !== undefined)?.replace(/[.,;:!?]+$/u, "");
  if (raw === undefined) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? { href: url.href, host: url.host } : null;
  } catch {
    return null;
  }
}

function secretRequestPrivacyNote(item: SecretRequestItem): string {
  if (item.delivery !== "file") return "Stored securely, never shown to the agent";
  return item.fields === undefined
    ? "Kept out of chat, in a private file this agent's commands can read for 24 hours"
    : "Kept out of chat, in private files this agent's commands can read for 24 hours";
}

function answeredDisplay(item: SecretRequestItem, visibility: OrchestrationV2ProjectedTurnItem["visibility"]) {
  switch (item.secretStatus) {
    case "pending":
      return visibility === "local" ? null : { icon: LockIcon, label: "Waiting for an answer in the original thread" };
    case "saved":
      return { icon: CheckIcon, label: "Saved securely and kept private" };
    case "declined":
      return { icon: MinusIcon, label: "Declined" };
    case "cancelled":
      return { icon: MinusIcon, label: "Request ended" };
  }
}

export function SecretRequestCard({ item, visibility }: { item: SecretRequestItem; visibility: OrchestrationV2ProjectedTurnItem["visibility"] }) {
  const display = answeredDisplay(item, visibility);
  if (display !== null) {
    const Icon = display.icon;
    return (
      <WorkLogRow
        data-v2-item-type={item.type}
        icon={<Icon className="size-3.5 text-icon-muted" aria-hidden />}
        label={
          <>
            {item.label} · {display.label}
          </>
        }
      />
    );
  }
  const link = secretRequestLink(item);
  const inputs = item.fields?.map((field) => ({ key: field.name, label: field.label, placeholder: field.placeholder ?? "" })) ?? [
    { key: "", label: item.label, placeholder: item.placeholder ?? "Paste the secret" },
  ];
  const multiple = item.fields !== undefined;
  return (
    <div data-v2-item-type={item.type} className="flex min-w-0 flex-col gap-3 rounded-xl border border-border/60 bg-card p-4">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-sm font-medium text-foreground">{item.label}</p>
        {item.reason.trim() ? <p className="text-sm wrap-anywhere text-muted-foreground">{item.reason}</p> : null}
      </div>
      {link !== null ? (
        <div className="flex min-w-0 flex-col items-start gap-1.5">
          <a href={link.href} target="_blank" rel="noopener noreferrer" className={buttonClass("sm", "outline")}>
            Open {link.host}
            <ExternalLinkIcon aria-hidden />
          </a>
          {item.url !== undefined ? <p className="font-mono text-xs wrap-anywhere text-muted-foreground">{item.url}</p> : null}
        </div>
      ) : null}
      <div className="flex min-w-0 flex-col gap-2.5">
        {inputs.map((input) => (
          <div key={input.key} className="flex min-w-0 flex-col gap-1">
            {multiple ? <span className="text-xs font-medium text-muted-foreground">{input.label}</span> : null}
            <input
              type="password"
              disabled
              placeholder={input.placeholder}
              aria-label={input.label}
              className="h-8 w-full min-w-0 rounded-[var(--control-radius)] border border-input bg-background px-[calc(--spacing(3)-1px)] text-sm opacity-64 placeholder:text-muted-foreground/72"
            />
          </div>
        ))}
      </div>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <p className="flex min-w-0 grow basis-52 items-center gap-1.5 text-xs text-muted-foreground">
          <ShieldCheckIcon className="size-3.5 shrink-0" aria-hidden />
          {secretRequestPrivacyNote(item)}
        </p>
        <p className="ms-auto shrink-0 text-xs text-muted-foreground">Answer in T3 web</p>
      </div>
    </div>
  );
}

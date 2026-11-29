// T3 web's user message row: TimelineUserMessageRow.tsx (UserMessageContent, UserTimelineRow,
// AutomationMessageRow, FoldedMessageHeader, UserMessageIntentMarker, UserMessageProjectedStatus,
// UserFileCard, CollapsibleUserMessageBody) and useTallEnoughToFold.ts. Same markup and classes.
// Not ported: video and audio players (they list as files), snapshots and preview annotations, guest name styling
// beyond the bubble, "Edit from here", prompt links, context-aware clipboard, FreshSession and
// ModelSwitch lifecycle rows above the message.
import { CalendarClockIcon, ChevronDownIcon, DownloadIcon, EyeIcon, MessagesSquareIcon, Redo2Icon, type LucideIcon } from "lucide-react";
import { memo, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { resolveUserMessagePresentation } from "@t3tools/client-runtime/user-message";
import { replaceComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import { type ChatFileAttachment, type ChatImageAttachment, isFileAttachment, isImageAttachment } from "~/types";
import { cn } from "../../lib/cn.ts";
import { useT3 } from "../../t3/client.ts";
import { useAttachmentUrl, useAttachmentUrlState } from "../../t3/attachments.ts";
import ChatMarkdown, { type ChatMarkdownContextReference } from "../../markdown/ChatMarkdown.tsx";
import { ContextChip, ContextChipLabel, EntryIcon } from "../../markdown/ContextChip.tsx";
import { useTimeline } from "../context.tsx";
import type { RowOf } from "../rows/types.ts";
import { ExpandedImageDialog, type ExpandedImageItem } from "./ExpandedImageDialog.tsx";
import { formatChatTimestampTooltip, formatDayAwareTimestamp } from "./timestamp.ts";
import { Button, MessageCopyButton } from "./ui.tsx";

type MessageRow = RowOf<"message">;

/** TimelineRowParts MESSAGE_HEADING_LEVEL: message headings nest under the row's h3. */
const MESSAGE_HEADING_LEVEL = 3;

// Drawn inside the media so dark screenshots keep an edge on the dark background.
const MEDIA_EDGE_CLASS_NAME =
  "relative after:pointer-events-none after:absolute after:inset-0 after:z-10 after:rounded-[inherit] after:ring-1 after:ring-inset after:ring-black/9 dark:after:ring-white/12";

const BUBBLE_CHIP_CLASS_NAME = "[&_[data-slot=context-chip]]:[--context-chip-message-ink:var(--context-chip-message)]";

const ACTIONS_REVEAL_CLASS_NAME =
  "items-center text-xs tabular-nums opacity-0 transition-opacity duration-200 pointer-coarse:opacity-100 focus-within:opacity-100 group-hover:opacity-100";

/** T3's lib/formatBytes.ts. */
function formatBytes(value: number): string {
  if (Math.round(value) < 1_024) return `${Math.round(value)} B`;
  const units = ["KB", "MB", "GB", "TB"] as const;
  const scaled = (n: number) => n.toFixed(n >= 100 ? 0 : n >= 10 ? 1 : 2);
  let next = value / 1_024;
  let unitIndex = 0;
  while (Number(scaled(next)) >= 1_024 && unitIndex < units.length - 1) {
    next /= 1_024;
    unitIndex += 1;
  }
  return `${scaled(next)} ${units[unitIndex]}`;
}

function userMessageFileLabel(file: Pick<ChatFileAttachment, "name" | "source">): string {
  return file.source?._tag === "pasted-text" ? "Pasted text" : file.name;
}

/** A message's context records (attached images, files, mentions), read from their untyped wire form. */
interface ContextRecordRef {
  readonly contextId: string;
  readonly kind: string;
  readonly attachmentId?: string;
  readonly path?: string;
  readonly name?: string;
  readonly sizeBytes?: number;
}

function readContextRecords(records: ReadonlyArray<unknown> | undefined): ReadonlyMap<string, ContextRecordRef> {
  const byId = new Map<string, ContextRecordRef>();
  for (const record of records ?? []) {
    if (typeof record !== "object" || record === null || "payload" in record) continue;
    const contextId = "contextId" in record ? record.contextId : undefined;
    const kind = "kind" in record ? record.kind : undefined;
    if (typeof contextId !== "string" || typeof kind !== "string") continue;
    const attachmentId = "attachmentId" in record && typeof record.attachmentId === "string" ? record.attachmentId : undefined;
    const path = "path" in record && typeof record.path === "string" ? record.path : undefined;
    const name = "name" in record && typeof record.name === "string" ? record.name : undefined;
    const sizeBytes = "sizeBytes" in record && typeof record.sizeBytes === "number" ? record.sizeBytes : undefined;
    byId.set(contextId, {
      contextId,
      kind,
      ...(attachmentId ? { attachmentId } : {}),
      ...(path ? { path } : {}),
      ...(name ? { name } : {}),
      ...(sizeBytes !== undefined ? { sizeBytes } : {}),
    });
  }
  return byId;
}

/** @t3tools/client-runtime/state/attachments formatAttachmentSize: whole KB, or MB with one decimal. */
function formatAttachmentSize(sizeBytes: number): string {
  const kilobytes = Math.max(1, Math.ceil(sizeBytes / 1024));
  return kilobytes >= 1024 ? `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB` : `${kilobytes} KB`;
}

/** composerInlineChip.ts middleTruncateAttachmentName. */
function middleTruncateAttachmentName(name: string, maxCharacters = 36): string {
  const characters = Array.from(name);
  if (characters.length <= maxCharacters) return name;
  const available = maxCharacters - 1;
  const suffixLength = Math.min(available - 1, available >= 18 ? 14 : Math.ceil(available / 2));
  return `${characters.slice(0, available - suffixLength).join("")}…${characters.slice(-suffixLength).join("")}`;
}

/** contextChipParts ImageChipButton: thumbnail, name and size, opens the image. */
function ImageChipButton({ image, name, size, onClick }: { image: ChatImageAttachment; name: string; size: string; onClick: () => void }) {
  const previewUrl = useAttachmentUrl(image.id);
  return (
    <ContextChip as="button" kind="image" aria-label={`Image attachment, ${name}, ${size}`} onClick={onClick}>
      {previewUrl ? <img src={previewUrl} alt="" className="size-[1em] shrink-0 self-center rounded-sm object-cover" /> : <EntryIcon path={name} kind="image" />}
      <span
        className="flex min-w-0 items-baseline gap-[0.33em] self-baseline overflow-x-clip text-ellipsis whitespace-nowrap underline decoration-transparent decoration-1 underline-offset-[0.2em] transition-colors motion-reduce:transition-none [:is(button:enabled,a):hover>&]:decoration-current"
        data-slot="context-chip-label"
      >
        <span className="min-w-0 max-w-72 overflow-x-clip text-ellipsis whitespace-nowrap">{middleTruncateAttachmentName(name)}</span>
        <span className="shrink-0 text-3xs text-current">{size}</span>
      </span>
    </ContextChip>
  );
}

function TimelineTimestamp({ createdAt }: { createdAt: string }) {
  return (
    <p className="text-muted-foreground text-xs tabular-nums" title={formatChatTimestampTooltip(createdAt)}>
      {formatDayAwareTimestamp(createdAt)}
    </p>
  );
}

export function UserMessageRow({ row }: { row: MessageRow }) {
  return resolveUserMessagePresentation(row.message).attribution === "automation" ? <AutomationMessageRow row={row} /> : <UserTimelineRow row={row} />;
}

function UserMessageIntentMarker({ intent, unread }: { intent: "steer" | "promoted_queued_to_steer"; unread: boolean }) {
  const tooltip = unread
    ? "Waiting for the agent to read this. It reads steers between steps, after a running command finishes."
    : intent === "promoted_queued_to_steer"
      ? "Originally queued, then promoted to steer the active turn"
      : "Steered the active turn";
  return (
    <div className="me-1 flex items-center justify-end gap-1 text-xs leading-none text-muted-foreground" data-user-message-intent={intent} title={tooltip}>
      <Redo2Icon aria-hidden="true" className="size-3" />
      {unread ? "Steer · waiting to be read" : "Steer"}
    </div>
  );
}

function UserMessageProjectedStatus({ row }: { row: MessageRow }) {
  const status = row.projectedItem?.item.status;
  if (status === undefined || status === "completed" || status === "pending" || status === "waiting") return null;
  return (
    <div className="me-1 flex items-center gap-1.5">
      <span className="rounded-full border border-destructive/25 bg-destructive/8 px-1.5 py-0.5 text-3xs font-medium text-destructive">{status}</span>
    </div>
  );
}

function FoldedMessageHeader(props: { icon: LucideIcon; label: string; fitLabel?: boolean; summary: string; expanded: boolean; onToggle: () => void }) {
  const Icon = props.icon;
  return (
    <button
      type="button"
      aria-expanded={props.expanded}
      data-scroll-anchor-ignore
      onClick={props.onToggle}
      className="flex w-full min-w-0 items-center gap-1.5 rounded-2xl px-3 py-2 text-left text-sm focus-visible:outline-2 focus-visible:outline-ring"
    >
      <Icon className="size-4 shrink-0 stroke-2 text-muted-foreground" />
      <span className={cn("shrink-0 text-muted-foreground", props.fitLabel !== true && "max-w-1/2 truncate")}>{props.label}</span>
      <span className="min-w-0 flex-1 truncate">{props.summary.normalize("NFC")}</span>
      <ChevronDownIcon className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", props.expanded && "rotate-180")} />
    </button>
  );
}

/** Automation prompts are long, repeated runbooks; a folded bubble keeps them out of the way. */
function AutomationMessageRow({ row }: { row: MessageRow }) {
  const { workspaceRoot, onOpenFile } = useTimeline();
  const [expanded, setExpanded] = useState(false);
  const { text } = resolveUserMessagePresentation(row.message);
  const summary = text.trim().split(/\r?\n/, 1)[0] ?? "";
  return (
    <div className="group flex flex-col items-end gap-1" data-user-message-attribution="automation">
      {row.message.inputIntent === "steer" || row.message.inputIntent === "promoted_queued_to_steer" ? (
        <UserMessageIntentMarker intent={row.message.inputIntent} unread={row.projectedItem?.item.status === "pending"} />
      ) : null}
      <div className={cn("min-w-0 max-w-[80%] rounded-2xl bg-message text-message-foreground", BUBBLE_CHIP_CLASS_NAME, expanded && "w-full")} data-user-message-bubble="">
        <h3 className="sr-only select-none">Automation</h3>
        <FoldedMessageHeader icon={CalendarClockIcon} label="Automation" fitLabel summary={summary} expanded={expanded} onToggle={() => setExpanded((value) => !value)} />
        {expanded ? (
          <div className="max-h-96 overflow-auto px-3 pb-3">
            <UserMessageBody text={text} cwd={workspaceRoot} onOpenFile={onOpenFile} />
          </div>
        ) : null}
      </div>
      <UserMessageProjectedStatus row={row} />
      {expanded ? (
        <div className="flex w-full max-w-[80%] items-center justify-end pe-1 text-xs tabular-nums opacity-0 transition-opacity duration-200 pointer-coarse:opacity-100 focus-within:opacity-100 group-hover:opacity-100">
          <div className="flex shrink-0 items-center gap-2">
            <TimelineTimestamp createdAt={row.message.createdAt} />
            <div className="flex items-center gap-0.5">
              <MessageCopyButton text={text} />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** One image tile of the message's media block; its URL comes from assets.createUrl. */
function UserImageTile({
  image,
  className,
  imageClassName,
  placeholderClassName,
  onOpen,
}: {
  image: ChatImageAttachment;
  className: string;
  imageClassName: string;
  placeholderClassName: string;
  onOpen: () => void;
}) {
  const src = useAttachmentUrl(image.id);
  return (
    <div className={className}>
      {src ? (
        <button type="button" className="block h-full w-full cursor-zoom-in" aria-label={`Preview ${image.name}`} onClick={onOpen}>
          {/* Isolate the thumbnail raster from nearby activity repaints in Chromium. */}
          <img src={src} alt={image.name} decoding="async" loading="lazy" className={cn("block transform-gpu", imageClassName)} />
        </button>
      ) : (
        <div className={cn("flex min-h-[72px] items-center justify-center px-2 py-3 text-center text-2xs text-muted-foreground/70", placeholderClassName)}>{image.name}</div>
      )}
    </div>
  );
}

/** Opens the attachment's signed URL; T3 downloads it through its own file action. */
function DownloadButton({ file, label }: { file: ChatFileAttachment; label: string }) {
  const state = useAttachmentUrlState(file.id);
  return (
    <a
      href={state.status === "ready" ? state.url : undefined}
      download={file.name}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Download ${label}`}
      title={`Download ${label}`}
      className="inline-flex size-7 shrink-0 items-center justify-center rounded-[var(--control-radius)] text-muted-foreground hover:bg-accent hover:text-foreground sm:size-6"
    >
      <DownloadIcon className="size-4 sm:size-3.5" />
    </a>
  );
}

/** UserFileCard: files sent without words show as cards, not as a bubble around a name chip. */
function UserFileCard({ file }: { file: ChatFileAttachment }) {
  const pastedText = file.source?._tag === "pasted-text";
  const label = userMessageFileLabel(file);
  const extension = /\.([a-z0-9]{1,8})$/i.exec(file.name)?.[1]?.toUpperCase() ?? "File";
  return (
    <div className="flex w-64 max-w-full items-center gap-1 rounded-2xl bg-message py-2 ps-2 pe-1 text-message-foreground">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-background/60">
          <EntryIcon path={file.name} kind="file" className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{label}</span>
          <span className="block text-xs text-muted-foreground tabular-nums">
            {file.downloadable === false ? (
              "Sending…"
            ) : (
              <>
                {!pastedText && `${extension} · `}
                {formatBytes(file.sizeBytes)}
              </>
            )}
          </span>
        </span>
      </div>
      {file.downloadable === false ? null : <DownloadButton file={file} label={label} />}
    </div>
  );
}

function UserFileRow({ file }: { file: ChatFileAttachment }) {
  const pastedText = file.source?._tag === "pasted-text";
  const label = userMessageFileLabel(file);
  const identity = (
    <>
      <EntryIcon path={file.name} kind="file" className="size-4 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {file.downloadable === false || pastedText ? (
          <span className="block text-xs text-muted-foreground tabular-nums">{file.downloadable === false ? "Sending…" : formatBytes(file.sizeBytes)}</span>
        ) : null}
      </span>
    </>
  );
  if (file.downloadable === false) return <div className="flex min-w-0 items-center gap-2 py-1 text-sm">{identity}</div>;
  return (
    <div className="flex min-w-0 items-center gap-1">
      <div className="flex min-w-0 flex-1 items-center gap-2 rounded-md py-1 text-left text-sm">
        {identity}
        <EyeIcon className="size-4 shrink-0" />
      </div>
      <DownloadButton file={file} label={label} />
    </div>
  );
}

function UserTimelineRow({ row }: { row: MessageRow }) {
  const { workspaceRoot, onOpenFile, onOpenThread } = useTimeline();
  const [preview, setPreview] = useState<{ images: ReadonlyArray<ExpandedImageItem>; index: number } | null>(null);
  const attachments = row.message.attachments ?? [];
  const userImages = attachments.filter(isImageAttachment);
  // Videos list as files here: this client has no video player yet.
  const otherUserFiles = attachments.filter(isFileAttachment);
  const unknownAttachments = attachments.filter((attachment) => !isImageAttachment(attachment) && !isFileAttachment(attachment));
  const userMessage = resolveUserMessagePresentation(row.message);
  // Messages from other agents fold to one line so the user's own messages stay easy to find.
  const folded = userMessage.attribution === "agent";
  const [expanded, setExpanded] = useState(false);
  const senderThreadId = row.message.senderThreadId;
  const senderTitle = useT3((s) => (folded && senderThreadId ? s.shell.threads.get(senderThreadId)?.title.trim() : undefined)) || row.message.linkedSender?.title.trim();
  const senderLabel = senderTitle || "Agent";
  const records = readContextRecords(row.message.context?.records);
  const text = userMessage.text;
  const chippedAttachmentIds = new Set([...records.values()].flatMap((record) => (record.kind === "file" && record.attachmentId ? [record.attachmentId] : [])));
  const regularImages = userImages.filter((image) => !image.name.startsWith("preview-annotation-"));
  const unchippedFiles = otherUserFiles.filter((file) => !chippedAttachmentIds.has(file.id));
  // Images sent without words show as media, not as a bubble around them.
  const mediaOnly =
    !folded &&
    userMessage.attribution !== "guest" &&
    text.trim() === "" &&
    unchippedFiles.length === 0 &&
    unknownAttachments.length === 0 &&
    regularImages.length > 0;
  // Media sent with words sits above the bubble as its own shape, like a chat app.
  const mediaAboveText = !folded && userMessage.attribution !== "guest" && !mediaOnly && regularImages.length > 0;
  const standaloneMedia = mediaOnly || mediaAboveText;
  // A lone image keeps its own shape; a 4:3 crop hides most of a wide screenshot.
  const loneImage = standaloneMedia && regularImages.length === 1;
  // Several images share one rounded shape, split by hairlines.
  const collage = standaloneMedia && regularImages.length > 1;
  // Corners that touch the bubble or a neighbouring message tighten, like the bubble's.
  const mediaCornerClassName = cn(row.groupedWithPrevious && "rounded-tr-md", (mediaAboveText || row.groupedWithNext) && "rounded-br-md");
  const fileReferenced = (contextId: string) => {
    const attachmentId = records.get(contextId)?.attachmentId;
    return attachmentId !== undefined && otherUserFiles.some((file) => file.id === attachmentId);
  };
  // Files sent without words show as cards, not as a bubble around a name chip.
  const fileCardsOnly =
    !folded &&
    userMessage.attribution !== "guest" &&
    otherUserFiles.length > 0 &&
    regularImages.length + unknownAttachments.length === 0 &&
    replaceComposerContextReferences(text, (reference) => (fileReferenced(reference.contextId) ? "" : reference.label)).trim() === "";
  const plainText = replaceComposerContextReferences(text, (reference) => reference.label);
  const foldSummary =
    plainText
      .split(/\r?\n/)
      .find((line) => line.trim().length > 0)
      ?.trim() ?? "";

  const openImages = (images: ReadonlyArray<ChatImageAttachment>, id: string) => {
    const index = images.findIndex((image) => image.id === id);
    if (index >= 0) setPreview({ images: images.map((image) => ({ attachmentId: image.id, name: image.name })), index });
  };

  const renderContextReference = (reference: ChatMarkdownContextReference): ReactNode => {
    const record = records.get(reference.contextId);
    const image = record?.attachmentId ? userImages.find((candidate) => candidate.id === record.attachmentId) : undefined;
    if (image) {
      return (
        <span data-thread-find-ignore>
          <ImageChipButton
            image={image}
            name={record?.name ?? image.name}
            size={formatAttachmentSize(record?.sizeBytes ?? image.sizeBytes)}
            onClick={() => openImages(userImages, image.id)}
          />
        </span>
      );
    }
    const file = record?.attachmentId ? otherUserFiles.find((candidate) => candidate.id === record.attachmentId) : undefined;
    if (file) {
      return (
        <span data-thread-find-ignore>
          <ContextChip as="span" kind="file" title={file.name}>
            <EntryIcon path={file.name} kind="file" />
            <ContextChipLabel>
              {middleTruncateAttachmentName(userMessageFileLabel(file))} <span className="text-3xs">{formatAttachmentSize(file.sizeBytes)}</span>
            </ContextChipLabel>
          </ContextChip>
        </span>
      );
    }
    const path = record?.path;
    return (
      <span data-thread-find-ignore>
        {path ? (
          <ContextChip as="button" kind="mention" title={path} onClick={() => onOpenFile(path)}>
            <EntryIcon path={path} />
            <ContextChipLabel>{reference.label}</ContextChipLabel>
          </ContextChip>
        ) : (
          <ContextChip as="span" kind={record?.kind === "file" ? "file" : "neutral"}>
            <EntryIcon path={reference.label} kind="file" />
            <ContextChipLabel>{reference.label}</ContextChipLabel>
          </ContextChip>
        )}
      </span>
    );
  };

  const mediaBlock =
    regularImages.length > 0 ? (
      <div
        className={cn(
          "grid",
          !standaloneMedia
            ? "mb-2 max-w-[210px] grid-cols-2 gap-2"
            : loneImage
              ? "max-w-full"
              : collage
                ? cn(
                    MEDIA_EDGE_CLASS_NAME,
                    "w-80 max-w-full gap-px overflow-hidden rounded-2xl bg-black/9 dark:bg-white/12",
                    mediaCornerClassName,
                    regularImages.length === 2
                      ? "auto-rows-[12rem] grid-cols-2"
                      : regularImages.length === 3
                        ? "auto-rows-[calc(6rem-0.5px)] grid-cols-[3fr_2fr]"
                        : "auto-rows-[6rem] grid-cols-2",
                  )
                : regularImages.length === 1
                  ? "w-80 max-w-full"
                  : "w-80 max-w-full grid-cols-2 gap-2",
        )}
      >
        {regularImages.map((image, index) => (
          <UserImageTile
            key={image.id}
            image={image}
            onOpen={() => openImages(regularImages, image.id)}
            className={cn(
              "bg-background/70",
              loneImage
                ? cn(MEDIA_EDGE_CLASS_NAME, "overflow-hidden rounded-2xl", mediaCornerClassName)
                : collage
                  ? cn(
                      "overflow-hidden bg-background",
                      regularImages.length === 3 && index === 0 && "row-span-2",
                      regularImages.length > 3 && regularImages.length % 2 === 1 && index === regularImages.length - 1 && "col-span-2",
                    )
                  : standaloneMedia
                    ? cn(MEDIA_EDGE_CLASS_NAME, "aspect-[4/3] overflow-hidden rounded-2xl")
                    : "aspect-[4/3] overflow-hidden rounded-lg border border-border/80",
            )}
            imageClassName={loneImage ? "h-48 w-auto min-w-24 max-w-full object-contain" : "size-full object-cover"}
            placeholderClassName={cn(loneImage && "h-48 w-64 max-w-full", collage && "h-full")}
          />
        ))}
      </div>
    ) : null;

  // Narrow lanes have no room beside the bubble, so the actions keep their own line there.
  const floatActions = row.groupedWithNext === true;
  const messageActions = (
    <div className={cn("flex items-center justify-end gap-x-2 gap-y-0.5", floatActions ? "flex-wrap" : "shrink-0")}>
      {folded && senderThreadId ? (
        <button
          type="button"
          onClick={() => onOpenThread(senderThreadId)}
          className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          Open thread
        </button>
      ) : null}
      <TimelineTimestamp createdAt={row.message.createdAt} />
      <div className={cn("flex items-center gap-0.5", floatActions && "flex-wrap justify-end")}>{plainText ? <MessageCopyButton text={plainText} /> : null}</div>
    </div>
  );

  return (
    <div className="group @container flex flex-col items-end gap-1" data-user-message-attribution={folded ? "agent" : undefined}>
      {userMessage.attribution === "t3code" ? (
        <p className="me-1 text-2xs text-muted-foreground/70" data-user-message-attribution="t3code">
          Sent by T3 Code
        </p>
      ) : null}
      {userMessage.guestName !== undefined ? (
        <div aria-hidden>
          <p className="me-1 text-2xs text-guest-foreground">{userMessage.guestName}</p>
        </div>
      ) : null}
      {(row.message.inputIntent === "steer" || row.message.inputIntent === "promoted_queued_to_steer") && !row.continuesSteer ? (
        <UserMessageIntentMarker intent={row.message.inputIntent} unread={row.projectedItem?.item.status === "pending"} />
      ) : null}
      {mediaAboveText ? (
        <div className="flex max-w-[80%] justify-end">
          <h3 className="sr-only select-none">You</h3>
          {mediaBlock}
        </div>
      ) : null}
      <div
        className={cn(
          "relative min-w-0 max-w-[80%] rounded-2xl text-message-foreground",
          (mediaAboveText || row.groupedWithPrevious) && "rounded-tr-md",
          row.groupedWithNext && "rounded-br-md",
          BUBBLE_CHIP_CLASS_NAME,
          userMessage.attribution === "guest" ? "bg-guest-surface" : !mediaOnly && !fileCardsOnly && "bg-message",
          !folded && !mediaOnly && !fileCardsOnly && "p-3",
          folded && expanded && "w-full",
        )}
        data-user-message-bubble=""
      >
        {mediaAboveText ? null : (
          <h3 className="sr-only select-none">{folded ? senderLabel : userMessage.guestName === undefined ? "You" : `${userMessage.guestName} (guest)`}</h3>
        )}
        {folded ? (
          <FoldedMessageHeader icon={MessagesSquareIcon} label={senderLabel} fitLabel={!senderTitle} summary={foldSummary} expanded={expanded} onToggle={() => setExpanded((value) => !value)} />
        ) : null}
        {!folded || expanded ? (
          <div className={cn(folded && "max-h-96 overflow-auto px-3 pb-3")}>
            {!mediaAboveText && mediaBlock}
            {fileCardsOnly ? (
              <div className="flex flex-col items-end gap-1">
                {otherUserFiles.map((file) => (
                  <UserFileCard key={file.id} file={file} />
                ))}
              </div>
            ) : null}
            {!fileCardsOnly && (unchippedFiles.length > 0 || unknownAttachments.length > 0) ? (
              <div className="mb-2 flex flex-col gap-1">
                {unchippedFiles.map((file) => (
                  <UserFileRow key={file.id} file={file} />
                ))}
                {unknownAttachments.map((attachment) => (
                  <div key={attachment.id} className="flex min-w-0 items-center gap-2 py-1 text-sm">
                    <EntryIcon path={attachment.name} kind="file" className="size-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{attachment.name}</span>
                  </div>
                ))}
              </div>
            ) : null}
            {fileCardsOnly ? null : (
              <CollapsibleUserMessageBody text={text} cwd={workspaceRoot} onOpenFile={onOpenFile} renderContextReference={renderContextReference} collapsible={!folded} />
            )}
          </div>
        ) : null}
        {floatActions ? (
          <div className={cn("absolute end-full top-1/2 me-2 hidden w-max max-w-[calc(20cqw-0.5rem)] -translate-y-1/2 @min-[37rem]:flex", ACTIONS_REVEAL_CLASS_NAME)}>
            {messageActions}
          </div>
        ) : null}
      </div>
      <UserMessageProjectedStatus row={row} />
      {!folded || expanded ? (
        <div className={cn("flex w-full max-w-[80%] justify-end pe-1", floatActions && "@min-[37rem]:hidden", ACTIONS_REVEAL_CLASS_NAME)}>{messageActions}</div>
      ) : null}
      {preview ? <ExpandedImageDialog images={preview.images} index={preview.index} onClose={() => setPreview(null)} /> : null}
    </div>
  );
}

// The folds clip with `max-h-44`, which is 11rem.
const FOLDED_HEIGHT_REM = 11;

/** useTallEnoughToFold: fold only content at least twice the folded height. */
function useTallEnoughToFold(enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [tallEnough, setTallEnough] = useState(false);
  useLayoutEffect(() => {
    const content = ref.current;
    if (!enabled || !content) return;
    const measure = () => {
      const remPx = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setTallEnough(content.offsetHeight >= FOLDED_HEIGHT_REM * 2 * remPx);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, [enabled]);
  return { ref, tallEnough: enabled && tallEnough };
}

const COLLAPSED_USER_MESSAGE_FADE_MASK = "linear-gradient(to bottom, black calc(100% - 1.75rem), transparent)";

interface UserMessageBodyProps {
  readonly text: string;
  readonly cwd: string | undefined;
  readonly onOpenFile: (path: string, line?: number) => void;
  readonly renderContextReference?: (reference: ChatMarkdownContextReference) => ReactNode;
}

const CollapsibleUserMessageBody = memo(function CollapsibleUserMessageBody(props: UserMessageBodyProps & { collapsible: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const hasVisibleBody = props.text.trim().length > 0;
  const { ref: contentRef, tallEnough: canCollapse } = useTallEnoughToFold(props.collapsible && hasVisibleBody);
  const isCollapsed = canCollapse && !expanded;
  return (
    <div>
      {hasVisibleBody ? (
        <div
          className={cn("relative", isCollapsed && "max-h-44 overflow-hidden")}
          data-user-message-body="true"
          data-user-message-collapsed={isCollapsed ? "true" : "false"}
          style={isCollapsed ? { WebkitMaskImage: COLLAPSED_USER_MESSAGE_FADE_MASK, maskImage: COLLAPSED_USER_MESSAGE_FADE_MASK } : undefined}
        >
          <div ref={contentRef}>
            <UserMessageBody {...props} />
          </div>
        </div>
      ) : null}
      {canCollapse ? (
        <div className="mt-1.5 flex items-center justify-end gap-2" data-user-message-footer="true">
          <Button size="xs" variant="ghost-muted" aria-expanded={expanded} data-scroll-anchor-ignore onClick={() => setExpanded((value) => !value)} className="-ml-1">
            {expanded ? "Show less" : "Show full message"}
          </Button>
        </div>
      ) : null}
    </div>
  );
});

function UserMessageBody({ text, cwd, onOpenFile, renderContextReference }: UserMessageBodyProps) {
  if (text.length === 0) return null;
  return (
    <ChatMarkdown
      text={text}
      cwd={cwd}
      onOpenFile={onOpenFile}
      className="text-message-foreground user-message-markdown"
      lineBreaks
      headingLevelOffset={MESSAGE_HEADING_LEVEL}
      {...(renderContextReference ? { renderContextReference } : {})}
    />
  );
}

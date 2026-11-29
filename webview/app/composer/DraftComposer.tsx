// T3 web's new-thread screen: the centered composer with the draft hero above it
// (chat/DraftHeroHeadline.tsx, DraftHeroProjectHeading.tsx, DraftProjectName.tsx) and the context
// strip below (BranchToolbar.tsx, BranchToolbarEnvModeSelector.tsx, ComposerContextPermissions.tsx).
// Sending launches the thread like client-runtime operations/commands.ts startThreadTurn's
// bootstrap path (orchestration.launchThread), then opens it.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CommandId, DEFAULT_RUNTIME_MODE, MessageId, ProjectId, type ModelSelection, type RuntimeMode } from "@t3tools/contracts";
import { CheckIcon, FolderGit2Icon, FolderIcon, GitBranchIcon, SearchIcon } from "lucide-react";
import { cn } from "../lib/cn.ts";
import { t3, t3Store, useT3 } from "../t3/client.ts";
import { ChatComposer, type ComposerSendInput } from "./ChatComposer.tsx";
import { ComposerLane } from "./Composer.tsx";
import { ComposerContextLabel, composerControlClassName, ComposerSurface } from "./ComposerSurface.tsx";
import { ComposerContextPermissions, resolveCompatibleRuntimeMode } from "./Permissions.tsx";
import { pickableProviders, useServerConfig } from "./providers.tsx";
import { MENU_ITEM, MENU_LABEL, Popup } from "./ui.tsx";

type EnvMode = "local" | "worktree";

/** threadTitle.ts deriveThreadTitleSeed, for a plain prompt: collapsed whitespace, 50 characters. */
function titleSeed(text: string, imageCount: number): string {
  const normalized = text.trim().replace(/\s+/gu, " ").normalize("NFC");
  if (normalized.length > 0) {
    const characters = Array.from(normalized);
    return characters.length <= 50 ? normalized : `${characters.slice(0, 50).join("")}...`;
  }
  if (imageCount > 0) return imageCount === 1 ? "Attached image" : "Attached images";
  return "New thread";
}

export function DraftComposer({ projectId }: { projectId: string }) {
  const project = useT3((s) => s.shell.projects.get(projectId));
  const online = useT3((s) => s.connection.kind === "online");
  const serverConfig = useServerConfig();
  const [pickedSelection, setPickedSelection] = useState<ModelSelection | null>(null);
  const [pickedRuntimeMode, setPickedRuntimeMode] = useState<RuntimeMode | null>(null);
  const [envMode, setEnvMode] = useState<EnvMode>("local");
  const branch = useCurrentBranch(project?.workspaceRoot ?? null);

  // seedDraftModelSelection: the project's default, else the server's, else the first available model.
  const firstProvider = pickableProviders(serverConfig)[0];
  const firstModel = firstProvider?.models.find((m) => m.isDefault) ?? firstProvider?.models[0];
  const selection: ModelSelection | null =
    pickedSelection ??
    project?.defaultModelSelection ??
    serverConfig?.settings.defaultModelSelection ??
    (firstProvider && firstModel ? { instanceId: firstProvider.instanceId, model: firstModel.slug } : null);
  const provider = serverConfig?.providers.find((p) => p.instanceId === selection?.instanceId);
  const defaultRuntimeMode = serverConfig?.settings.defaultRuntimeMode ?? DEFAULT_RUNTIME_MODE;
  const { modes, mode: runtimeMode } = resolveCompatibleRuntimeMode(pickedRuntimeMode ?? defaultRuntimeMode, provider?.supportedRuntimeModes);

  const onSend = async ({ text, attachments }: ComposerSendInput) => {
    if (!selection) throw new Error("Choose a model first.");
    if (envMode === "worktree" && !branch) throw new Error("Preparing worktree");
    const commandId = CommandId.make(crypto.randomUUID());
    const result = await t3.call((rpc) =>
      rpc["orchestration.launchThread"]({
        commandId,
        creationSource: "web",
        projectId: ProjectId.make(projectId),
        title: titleSeed(text, attachments.length),
        generateTitle: true,
        modelSelection: selection,
        runtimeMode,
        interactionMode: "default",
        workspaceStrategy: envMode === "worktree" && branch ? { type: "worktree", baseRef: branch } : { type: "root" },
        initialMessage: { messageId: MessageId.make(commandId), text, attachments },
      }),
    );
    t3Store.setState({ activeThreadId: result.threadId, draft: null });
  };

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-background">
      <div className="flex min-h-0 flex-1 items-center [@media(max-height:34rem)]:items-end">
        <ComposerLane
          top={
            <div className="absolute inset-x-0 bottom-full">
              <div className="pb-4">
                <div className="mx-auto flex w-full max-w-5xl flex-col items-center">
                  <DraftHeroProjectHeading projectName={project?.title ?? "Choose a project"}>
                    <ProjectPicker projectId={projectId} title={project?.title ?? null} />
                  </DraftHeroProjectHeading>
                </div>
              </div>
            </div>
          }
        >
          <div className="relative">
            <ComposerSurface.Shell contextRow>
              <ComposerSurface.Host>
                <div className="relative z-10">
                  <ChatComposer
                    key={projectId}
                    ariaLabel="Message"
                    serverConfig={serverConfig}
                    selection={selection}
                    onSelectionChange={setPickedSelection}
                    runtimeMode={runtimeMode}
                    runtimeModes={modes}
                    // The strip under a new thread names the permissions, so the footer does not repeat them.
                    showPermissionsChip={false}
                    onRuntimeModeChange={setPickedRuntimeMode}
                    sendDisabledReason={!online ? "Environment disconnected" : envMode === "worktree" && !branch ? "Preparing worktree" : null}
                    autoFocus
                    onSend={onSend}
                  />
                </div>
              </ComposerSurface.Host>
              <div className="min-h-0">
                <div className="relative z-0">
                  <ComposerSurface.ContextStrip className="gap-1 font-normal text-foreground/70 text-xs dark:text-muted-foreground">
                    <div className="flex min-h-7 min-w-10 flex-1 items-center gap-1 sm:min-h-6">
                      <EnvModeSelector envMode={envMode} onEnvModeChange={setEnvMode} />
                    </div>
                    {branch ? (
                      <span className="inline-flex h-7 min-w-0 flex-initial items-center gap-1.5 px-1.75 sm:h-6" data-composer-context-control title={branch}>
                        <GitBranchIcon className="size-3" />
                        <ComposerContextLabel>{branch}</ComposerContextLabel>
                      </span>
                    ) : null}
                    <ComposerContextPermissions runtimeMode={runtimeMode} modes={modes} onRuntimeModeChange={setPickedRuntimeMode} />
                  </ComposerSurface.ContextStrip>
                </div>
              </div>
            </ComposerSurface.Shell>
          </div>
        </ComposerLane>
      </div>
    </div>
  );
}

/** The branch a new worktree starts from: the checkout's current branch, else the default one (vcs.listRefs). */
function useCurrentBranch(cwd: string | null): string | null {
  const [branch, setBranch] = useState<string | null>(null);
  useEffect(() => {
    setBranch(null);
    if (!cwd) return;
    let cancelled = false;
    t3.call((rpc) => rpc["vcs.listRefs"]({ cwd, refKind: "local", limit: 200 }))
      .then((result) => {
        if (cancelled) return;
        const ref = result.refs.find((r) => r.current) ?? result.refs.find((r) => r.isDefault);
        setBranch(ref?.name ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [cwd]);
  return branch;
}

/** BranchToolbarEnvModeSelector: Current checkout or New worktree. */
function EnvModeSelector({ envMode, onEnvModeChange }: { envMode: EnvMode; onEnvModeChange: (mode: EnvMode) => void }) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const items: ReadonlyArray<{ value: EnvMode; label: string; icon: typeof FolderIcon }> = [
    { value: "local", label: "Current checkout", icon: FolderIcon },
    { value: "worktree", label: "New worktree", icon: FolderGit2Icon },
  ];
  const current = items.find((item) => item.value === envMode) ?? items[0]!;
  const CurrentIcon = current.icon;
  return (
    <div ref={anchorRef} className="relative min-w-0 shrink">
      <button
        type="button"
        className={composerControlClassName("xs", "min-w-0 shrink")}
        aria-label="Workspace"
        aria-haspopup="listbox"
        data-composer-context-control
        data-popup-open={open || undefined}
        title={current.label}
        onClick={() => setOpen((value) => !value)}
      >
        <CurrentIcon className="size-3" />
        <ComposerContextLabel>{current.label}</ComposerContextLabel>
      </button>
      <Popup open={open} onClose={() => setOpen(false)} anchorRef={anchorRef} side="bottom" align="start">
        <div role="listbox" aria-label="Workspace" className="w-full min-w-40 p-1">
          <div className={MENU_LABEL}>Workspace</div>
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.value}
                type="button"
                role="option"
                aria-selected={item.value === envMode}
                className={MENU_ITEM}
                onClick={() => {
                  onEnvModeChange(item.value);
                  setOpen(false);
                }}
              >
                <span className="inline-flex min-w-0 flex-1 items-center gap-1.5">
                  <Icon className="size-3" />
                  {item.label}
                </span>
                {item.value === envMode ? <CheckIcon className="size-3.5" /> : null}
              </button>
            );
          })}
        </div>
      </Popup>
    </div>
  );
}

const PROJECT_SLOT = "";

/** DraftHeroProjectHeading: "What should we build in {project}?" inline when it fits, stacked otherwise. */
function DraftHeroProjectHeading({ children, projectName }: { children: ReactNode; projectName: string }) {
  const [before = "", after = ""] = `What should we build in ${PROJECT_SLOT}?`.split(PROJECT_SLOT);
  const buildIn = before.trim();
  const buildInSuffix = after.trimEnd();
  const containerRef = useRef<HTMLDivElement>(null);
  const inlineRef = useRef<HTMLSpanElement>(null);
  const [fitsInline, setFitsInline] = useState(false);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const inline = inlineRef.current;
    if (!container || !inline) return;
    const update = () => setFitsInline(inline.getBoundingClientRect().width <= container.getBoundingClientRect().width);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(container);
    observer.observe(inline);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={containerRef} className="group/draft-hero relative w-full" data-inline={fitsInline}>
      <span aria-hidden="true" className="pointer-events-none invisible absolute inset-x-0 top-0 h-0 overflow-hidden">
        <span ref={inlineRef} className="flex w-max items-baseline gap-2 whitespace-nowrap font-normal text-3xl tracking-tight">
          <span>{buildIn}</span>
          <span>
            <span className="font-medium">{projectName}</span>
            {buildInSuffix}
          </span>
        </span>
      </span>
      <h1 className="flex w-full flex-col items-center justify-center gap-2 text-center font-normal text-2xl text-foreground tracking-tight sm:text-3xl lg:group-data-[inline=true]/draft-hero:flex-row">
        <span className="max-w-full lg:group-data-[inline=true]/draft-hero:shrink-0 [@media(max-height:28rem)]:sr-only">
          <span className="lg:group-data-[inline=true]/draft-hero:hidden">What should we build?</span>
          <span className="hidden lg:group-data-[inline=true]/draft-hero:inline">{buildIn}</span>
        </span>
        <span className="flex min-w-0 max-w-full items-baseline justify-center text-base tracking-normal lg:group-data-[inline=true]/draft-hero:text-3xl lg:group-data-[inline=true]/draft-hero:tracking-tight">
          <span className="min-w-0">{children}</span>
          <span className="hidden shrink-0 whitespace-pre lg:group-data-[inline=true]/draft-hero:inline [@media(max-height:28rem)]:hidden!">{buildInSuffix}</span>
        </span>
      </h1>
    </div>
  );
}

/** DraftHeroHeadline's project combobox: search, then pick the project the new thread starts in. */
function ProjectPicker({ projectId, title }: { projectId: string; title: string | null }) {
  const projects = useT3((s) => s.shell.projects);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const anchorRef = useRef<HTMLDivElement>(null);
  const needle = query.trim().toLowerCase();
  const items = [...projects.values()].filter((p) => needle === "" || p.title.toLowerCase().includes(needle));
  const close = () => {
    setOpen(false);
    setQuery("");
  };
  return (
    <div ref={anchorRef} className="relative inline-block min-w-0 max-w-full align-baseline">
      <button
        type="button"
        data-draft-project-trigger=""
        data-popup-open={open || undefined}
        title={title ?? undefined}
        onClick={() => (open ? close() : setOpen(true))}
        className="pointer-events-auto inline-flex min-w-0 max-w-full shrink-0 cursor-pointer items-center gap-1 align-baseline font-medium text-foreground decoration-from-font underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring data-popup-open:underline"
      >
        <span aria-label={title ?? "Choose a project"} className="block min-w-0 truncate text-left">
          {title ?? "Choose a project"}
        </span>
      </button>
      <Popup open={open} onClose={close} anchorRef={anchorRef} side="bottom" align="center" className="w-72 overflow-hidden font-normal text-base tracking-normal">
        <div className="flex max-h-80 w-full flex-col">
          <label className="block min-w-0 shrink-0 cursor-text px-3 pt-2.5">
            <div className="relative -translate-y-px border-border/70 border-b pb-1.5 transition-colors focus-within:border-ring">
              <SearchIcon aria-hidden="true" className="pointer-events-none absolute top-1.5 left-0 size-4 shrink-0 text-muted-foreground/55" />
              <input
                autoFocus
                value={query}
                aria-label="Search projects"
                placeholder="Search projects..."
                onChange={(event) => setQuery(event.target.value)}
                className="h-6.5 w-full bg-transparent ps-5 font-sans text-sm leading-6.5 text-foreground outline-none placeholder:text-placeholder"
              />
            </div>
          </label>
          <div role="listbox" className="min-h-0 flex-1 overflow-y-auto p-1">
            {items.length === 0 ? <div className="px-2 py-1.5 text-muted-foreground text-sm">No matching projects.</div> : null}
            {items.map((p) => (
              <button
                key={p.id}
                type="button"
                role="option"
                aria-selected={p.id === projectId}
                className={cn(MENU_ITEM, "hover:bg-foreground/[0.09]")}
                onClick={() => {
                  close();
                  if (p.id !== projectId) t3Store.setState({ draft: { projectId: p.id } });
                }}
              >
                <FolderIcon className="size-4 shrink-0" />
                <span className="min-w-0 flex-1 truncate text-sm" title={p.title}>
                  {p.title}
                </span>
                {p.id === projectId ? <CheckIcon className="size-3.5" /> : null}
              </button>
            ))}
          </div>
        </div>
      </Popup>
    </div>
  );
}

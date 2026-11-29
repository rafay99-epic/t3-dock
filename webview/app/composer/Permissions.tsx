// Ports T3 web's chat/runtimeModeConfig.ts, ComposerFooterControls.tsx (ComposerPermissionsSection,
// ComposerFooterModeControls), ComposerModelEffort.tsx (PermissionsMenu) and
// ComposerContextPermissions.tsx: the permission modes and the three places that pick one.
import { useRef, useState } from "react";
import type { RuntimeMode } from "@t3tools/contracts";
import { ChevronUpIcon, LockIcon, PenLineIcon, ShieldCheckIcon, ShieldOffIcon, type LucideIcon } from "lucide-react";
import { ComposerContextLabel, ComposerControlIcon, composerControlClassName, type ComposerControlSize } from "./ComposerSurface.tsx";
import { Popup } from "./ui.tsx";

export const runtimeModeConfig: Record<RuntimeMode, { label: string; description: string; icon: LucideIcon }> = {
  "approval-required": { label: "Supervised", description: "Ask before commands and file changes.", icon: LockIcon },
  "auto-accept-edits": { label: "Auto-accept edits", description: "Auto-approve edits, ask before other actions.", icon: PenLineIcon },
  auto: { label: "Auto", description: "Supported providers approve routine actions; others still ask.", icon: ShieldCheckIcon },
  "full-access": { label: "Full access", description: "Allow commands and edits without prompts.", icon: ShieldOffIcon },
};

const ALL_MODES = Object.keys(runtimeModeConfig) as RuntimeMode[];

/** The modes a provider supports (all when it reports none) and the mode a thread really runs in. */
export function resolveCompatibleRuntimeMode(runtimeMode: RuntimeMode, supported: ReadonlyArray<RuntimeMode> | undefined) {
  const modes = supported && supported.length > 0 ? ALL_MODES.filter((mode) => supported.includes(mode)) : ALL_MODES;
  return { modes, mode: modes.includes(runtimeMode) ? runtimeMode : (modes[0] ?? runtimeMode) };
}

interface ModeProps {
  readonly runtimeMode: RuntimeMode;
  readonly modes: ReadonlyArray<RuntimeMode>;
  readonly onRuntimeModeChange: (mode: RuntimeMode) => void;
}

/** Permission modes as one horizontal toggle, with the shown mode named below. */
export function ComposerPermissionsSection(props: ModeProps & { onPicked?: () => void }) {
  const [previewMode, setPreviewMode] = useState<RuntimeMode | null>(null);
  const shownMode = previewMode ?? props.runtimeMode;
  const shown = runtimeModeConfig[shownMode];
  return (
    <div data-composer-permissions className="grid w-72 gap-1.5 px-2 py-1.5">
      <div className="font-medium text-muted-foreground text-xs">Permissions</div>
      <div role="radiogroup" aria-label="Permissions" className="flex rounded-lg bg-input/40 p-0.5">
        {props.modes.map((mode) => {
          const Icon = runtimeModeConfig[mode].icon;
          const checked = mode === props.runtimeMode;
          return (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-label={runtimeModeConfig[mode].label}
              data-checked={checked || undefined}
              onPointerEnter={() => setPreviewMode(mode)}
              onPointerLeave={() => setPreviewMode(null)}
              onFocus={() => setPreviewMode(mode)}
              onBlur={() => setPreviewMode(null)}
              onClick={() => {
                if (mode !== props.runtimeMode) props.onRuntimeModeChange(mode);
                props.onPicked?.();
              }}
              className="flex h-6 flex-1 cursor-pointer items-center justify-center text-muted-foreground outline-none first:rounded-l-md last:rounded-r-md hover:text-foreground not-data-checked:hover:bg-accent data-checked:bg-input/72 data-checked:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <Icon aria-hidden="true" className="size-3.5" />
            </button>
          );
        })}
      </div>
      <div className="grid gap-0.5" aria-hidden="true">
        <span className={shownMode === props.runtimeMode ? "text-foreground text-sm" : "text-muted-foreground text-sm"}>{shown.label}</span>
        <span className="min-h-8 text-muted-foreground text-xs leading-4">{shown.description}</span>
      </div>
    </div>
  );
}

/** The permissions chip in the composer footer; T3 shows it only while the mode differs from the default. */
export function ComposerFooterModeControls(props: ModeProps & { size?: ComposerControlSize; emphasized?: boolean }) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const size = props.size ?? "sm";
  const option = runtimeModeConfig[props.runtimeMode];
  return (
    <div ref={anchorRef} className="relative flex w-max min-w-max shrink-0 items-center gap-1">
      <button
        type="button"
        className={composerControlClassName(size, "ps-1.5")}
        aria-label={`Permissions: ${option.label}`}
        title={`Permissions: ${option.label}. ${option.description}`}
        aria-haspopup="menu"
        data-popup-open={open || undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <ComposerControlIcon icon={option.icon} size={size} {...(props.emphasized ? { className: "text-current" } : {})} />
        <span data-composer-control-label>{option.label}</span>
      </button>
      <Popup open={open} onClose={() => setOpen(false)} anchorRef={anchorRef} align="start">
        <div className="w-full p-1">
          <ComposerPermissionsSection {...props} onPicked={() => setOpen(false)} />
        </div>
      </Popup>
    </div>
  );
}

/** The model picker footer's Permissions button; the choice sits one menu deeper. */
export function PermissionsMenu(props: ModeProps) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const current = runtimeModeConfig[props.runtimeMode];
  const CurrentIcon = current.icon;
  return (
    <div ref={anchorRef} className="relative ms-auto">
      <button
        type="button"
        data-composer-permissions-trigger
        aria-label={`Permissions: ${current.label}`}
        aria-haspopup="menu"
        data-popup-open={open || undefined}
        onClick={() => setOpen((value) => !value)}
        className="flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2 text-muted-foreground text-xs outline-none hover:bg-foreground/[0.09] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-popup-open:bg-foreground/[0.09] data-popup-open:text-foreground"
      >
        <CurrentIcon aria-hidden="true" className="size-3.5" />
        {current.label}
        <ChevronUpIcon aria-hidden="true" className="size-3" />
      </button>
      <Popup open={open} onClose={() => setOpen(false)} anchorRef={anchorRef} align="end">
        <div className="w-full p-1">
          <ComposerPermissionsSection {...props} onPicked={() => setOpen(false)} />
        </div>
      </Popup>
    </div>
  );
}

/** The new-thread strip's permissions control (ComposerContextPermissions). */
export function ComposerContextPermissions(props: ModeProps) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const { icon: Icon, label } = runtimeModeConfig[props.runtimeMode];
  return (
    <div ref={anchorRef} className="relative ms-auto min-w-0 shrink-0">
      <button
        type="button"
        className={composerControlClassName("xs", "min-w-0")}
        aria-label={`Permissions: ${label}`}
        title="Permissions"
        aria-haspopup="menu"
        data-composer-context-control
        data-popup-open={open || undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon aria-hidden="true" className="size-3" />
        <ComposerContextLabel>{label}</ComposerContextLabel>
      </button>
      <Popup open={open} onClose={() => setOpen(false)} anchorRef={anchorRef} align="end">
        <div className="w-full p-1">
          <ComposerPermissionsSection {...props} onPicked={() => setOpen(false)} />
        </div>
      </Popup>
    </div>
  );
}

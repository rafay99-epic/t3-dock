// Ports T3 web's composer model picker: chat/ProviderModelPicker.tsx (trigger), ModelPickerContent.tsx
// and ModelListRow.tsx (searchable list), ComposerModelEffort.tsx (effort column, speed and the
// permissions footer, describeComposerEffort for the trigger suffix) and EffortGlyph.tsx (FastBolt).
import { useMemo, useRef, useState } from "react";
import type { ModelSelection, ProviderOptionDescriptor, RuntimeMode, ServerConfig } from "@t3tools/contracts";
import { isReasoningControl, replaceDescriptorCurrentValue, selectableProviderOptionChoices } from "@t3tools/client-runtime/model-traits";
import { buildProviderOptionSelectionsFromDescriptors, createModelSelection, getProviderOptionCurrentLabel, getProviderOptionCurrentValue, pickModelSelection } from "@t3tools/shared/model";
import { CheckIcon, SearchIcon, ZapIcon } from "lucide-react";
import { cn } from "../lib/cn.ts";
import { composerControlClassName, type ComposerControlSize } from "./ComposerSurface.tsx";
import { PermissionsMenu } from "./Permissions.tsx";
import {
  displayModelName,
  modelOptionDescriptors,
  pickableProviders,
  providerDisplayName,
  ProviderIcon,
  resolveSelectedModel,
  triggerModelName,
  type ProviderModel,
} from "./providers.tsx";
import { Popup } from "./ui.tsx";

type SelectDescriptor = Extract<ProviderOptionDescriptor, { type: "select" }>;
type BooleanDescriptor = Extract<ProviderOptionDescriptor, { type: "boolean" }>;

/** splitSpeed: service tiers and Claude's Fast mode sit in the footer, not the effort column. */
function splitDescriptors(descriptors: ReadonlyArray<ProviderOptionDescriptor>) {
  const speedSelect = descriptors.find((d): d is SelectDescriptor => d.type === "select" && d.id === "serviceTier") ?? null;
  const fastToggle = descriptors.find((d): d is BooleanDescriptor => d.type === "boolean" && d.id === "fastMode") ?? null;
  const effort = descriptors.find((d) => d !== speedSelect && d !== fastToggle && isReasoningControl(d)) ?? null;
  return { speedSelect, fastToggle, effort };
}

function FastBolt() {
  return <ZapIcon aria-hidden="true" data-composer-control-icon className="size-3 fill-current" />;
}

const COLUMN_ROW =
  "flex h-8 w-full shrink-0 cursor-pointer items-center gap-2 rounded-sm px-2 text-left text-sm text-foreground outline-none hover:bg-foreground/[0.09] focus-visible:bg-foreground/[0.09] disabled:cursor-not-allowed disabled:opacity-64";
const FOOTER_SEGMENT =
  "flex h-6 cursor-pointer items-center justify-center gap-1 px-2 text-muted-foreground text-xs outline-none first:rounded-l-md last:rounded-r-md hover:text-foreground data-checked:bg-input/72 data-checked:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
const ROW =
  "group relative flex min-h-8 w-full min-w-0 max-w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1 text-left text-base outline-none hover:bg-foreground/[0.09] data-highlighted:bg-foreground/[0.09] sm:min-h-7 sm:text-sm";

interface Row {
  readonly instanceId: ModelSelection["instanceId"];
  readonly driver: string;
  readonly providerName: string;
  readonly model: ProviderModel;
}

export function ModelPicker(props: {
  serverConfig: ServerConfig | null;
  selection: ModelSelection | null;
  onSelectionChange: (selection: ModelSelection) => void;
  runtimeMode: RuntimeMode;
  runtimeModes: ReadonlyArray<RuntimeMode>;
  onRuntimeModeChange: (mode: RuntimeMode) => void;
  disabled?: boolean;
  size?: ComposerControlSize;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const anchorRef = useRef<HTMLDivElement>(null);
  const size = props.size ?? "sm";
  const { selection } = props;
  const { provider, model } = resolveSelectedModel(props.serverConfig, selection);
  const descriptors = modelOptionDescriptors(model, selection);
  const { speedSelect, fastToggle, effort } = splitDescriptors(descriptors);

  const triggerName = model ? triggerModelName(model, provider?.driver ?? null) : (selection?.model ?? "Choose model");
  const effortWord = effort ? getProviderOptionCurrentLabel(effort, selection) : undefined;
  const fast =
    (fastToggle !== null && fastToggle.currentValue === true) ||
    (speedSelect !== null && ["Fast", "Ultrafast"].includes(getProviderOptionCurrentLabel(speedSelect, selection) ?? ""));

  const rows = useMemo<ReadonlyArray<Row>>(() => {
    const needle = query.trim().toLowerCase();
    // T3 opens on the selected provider's tab; here its models lead the list.
    const providers = pickableProviders(props.serverConfig).toSorted(
      (a, b) => Number(b.instanceId === selection?.instanceId) - Number(a.instanceId === selection?.instanceId),
    );
    return providers.flatMap((p) =>
      p.models
        .filter((m) => !m.isLegacy || (p.instanceId === selection?.instanceId && m.slug === selection.model))
        .filter((m) => needle === "" || `${m.name} ${m.slug} ${providerDisplayName(p)}`.toLowerCase().includes(needle))
        .map((m) => ({ instanceId: p.instanceId, driver: p.driver, providerName: providerDisplayName(p), model: m })),
    );
  }, [props.serverConfig, query, selection?.instanceId, selection?.model]);

  const changeOption = (descriptorId: string, value: string | boolean) => {
    if (!selection) return;
    const options = buildProviderOptionSelectionsFromDescriptors(replaceDescriptorCurrentValue(descriptors, descriptorId, value));
    props.onSelectionChange(createModelSelection(selection.instanceId, selection.model, options));
  };
  const pick = (row: Row) => props.onSelectionChange(pickModelSelection(selection, row.instanceId, row.model.slug));
  const close = () => {
    setOpen(false);
    setQuery("");
  };

  return (
    <div ref={anchorRef} className="relative min-w-0 shrink">
      <button
        type="button"
        className={composerControlClassName(size, "group/model-trigger min-w-13 max-w-full shrink justify-between whitespace-nowrap")}
        data-chat-provider-model-picker="true"
        data-popup-open={open || undefined}
        aria-haspopup="dialog"
        aria-label={[triggerName, effortWord].filter(Boolean).join(", ")}
        disabled={props.disabled}
        onClick={() => {
          if (open) return close();
          setHighlight(Math.max(0, rows.findIndex((row) => row.instanceId === selection?.instanceId && row.model.slug === model?.slug)));
          setOpen(true);
        }}
      >
        <span className={cn("flex min-w-0 flex-1 items-center", size === "xs" ? "gap-1" : "gap-1.5")}>
          {provider ? <ProviderIcon driver={provider.driver} name={providerDisplayName(provider)} /> : null}
          <span className="min-w-0 max-w-56 flex-1 overflow-hidden truncate" data-chat-provider-model-picker-label="true">
            {triggerName}
          </span>
          {effortWord || fast ? (
            <span
              className={cn(
                "flex shrink-0 items-center gap-1.5 text-muted-foreground group-hover/model-trigger:text-foreground group-data-popup-open/model-trigger:text-foreground",
                size === "sm" && "-ms-0.5",
              )}
            >
              {effortWord ? (
                <span data-composer-control-label className="max-w-24 truncate">
                  {effortWord}
                </span>
              ) : null}
              {fast ? <FastBolt /> : null}
            </span>
          ) : null}
        </span>
      </button>
      <Popup open={open} onClose={close} anchorRef={anchorRef} align="end" className="before:hidden">
        <div className="flex max-h-[min(30rem,70vh)] flex-col">
          <div className="flex h-86.5 min-h-0 max-sm:h-auto max-sm:flex-col">
            <div className="relative flex w-screen max-w-90 min-h-0 flex-col overflow-hidden bg-muted/40 max-sm:h-56 max-sm:max-w-none">
              <label className="block min-w-0 shrink-0 cursor-text px-3 pt-2.5">
                <div className="relative -translate-y-px border-border/70 border-b pb-1.5 transition-colors focus-within:border-ring">
                  <SearchIcon aria-hidden="true" className="pointer-events-none absolute top-1.5 left-0 size-4 shrink-0 text-muted-foreground/55" />
                  <input
                    autoFocus
                    value={query}
                    placeholder="Search models..."
                    aria-label="Search models"
                    className="h-6.5 w-full bg-transparent ps-5 font-sans text-sm leading-6.5 text-foreground outline-none placeholder:text-placeholder"
                    onChange={(event) => {
                      setQuery(event.target.value);
                      setHighlight(0);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                        event.preventDefault();
                        const step = event.key === "ArrowDown" ? 1 : -1;
                        setHighlight((index) => Math.max(0, Math.min(rows.length - 1, index + step)));
                      } else if (event.key === "Enter") {
                        event.preventDefault();
                        const row = rows[highlight];
                        if (row) pick(row);
                      }
                    }}
                  />
                </div>
              </label>
              <div role="listbox" aria-label="Models" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1 pt-2">
                {rows.length === 0 ? (
                  <div className="px-2 py-1.5 text-muted-foreground text-sm">No models found</div>
                ) : (
                  rows.map((row, index) => {
                    const selected = row.instanceId === selection?.instanceId && row.model.slug === model?.slug;
                    return (
                      <button
                        key={`${row.instanceId}:${row.model.slug}`}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        data-highlighted={index === highlight || undefined}
                        ref={index === highlight ? (row) => row?.scrollIntoView({ block: "nearest" }) : undefined}
                        className={ROW}
                        onPointerEnter={() => setHighlight(index)}
                        onClick={() => pick(row)}
                      >
                        <ProviderIcon driver={row.driver} name={row.providerName} />
                        <div className="flex min-w-0 flex-1 items-center gap-2 text-left">
                          <div className="min-w-0 truncate font-normal text-sm leading-snug">
                            {displayModelName(row.model)}
                            <span className="sr-only">, {row.providerName}</span>
                          </div>
                          {selected ? <CheckIcon className="size-3.5 shrink-0" aria-hidden="true" /> : null}
                          {row.model.subProvider ? (
                            <span className="min-w-0 shrink truncate text-muted-foreground/70 text-xs">{row.model.subProvider}</span>
                          ) : null}
                          {row.model.badge === "new" ? (
                            <span className="shrink-0 rounded border border-update/35 bg-update/15 px-0.5 py-px font-bold text-3xs text-update-foreground uppercase leading-none tracking-wide">
                              New
                            </span>
                          ) : null}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
            <div data-model-picker-effort className="flex min-h-0 w-48 flex-col border-border/70 border-l bg-muted/40 max-sm:h-64 max-sm:w-full max-sm:border-t max-sm:border-l-0 sm:shrink-0">
              <div className="shrink-0 px-3 pt-2.5">
                <div className="flex h-8.25 -translate-y-px items-center gap-2 border-border/70 border-b pb-1.5 text-sm">
                  <span className="text-muted-foreground">{effort?.label ?? "Effort"}</span>
                  <span className="ms-auto min-w-0 truncate text-muted-foreground text-xs">{triggerName}</span>
                </div>
              </div>
              <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain px-2 pt-2.5 pb-1.5">
                {effort === null ? (
                  <div className="flex h-8 items-center px-2 text-muted-foreground text-sm">No effort levels</div>
                ) : effort.type === "boolean" ? (
                  <div role="radiogroup" aria-label={effort.label} className="flex flex-col gap-0.5">
                    {([true, false] as const).map((value) => (
                      <EffortRow key={String(value)} label={value ? "On" : "Off"} selected={(effort.currentValue === true) === value} onPick={() => changeOption(effort.id, value)} />
                    ))}
                  </div>
                ) : (
                  <div role="radiogroup" aria-label={effort.label} className="flex flex-col gap-0.5">
                    {selectableProviderOptionChoices(effort).map((option) => (
                      <EffortRow
                        key={option.id}
                        label={option.label}
                        description={option.description}
                        isDefault={option.isDefault}
                        selected={option.id === getProviderOptionCurrentValue(effort, selection)}
                        onPick={() => changeOption(effort.id, option.id)}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-border/70 border-t bg-muted/40 px-3 py-2">
            {speedSelect ? (
              <div role="radiogroup" aria-label={speedSelect.label} className="flex rounded-lg bg-input/40 p-0.5">
                {selectableProviderOptionChoices(speedSelect).map((option) => {
                  const checked = option.id === getProviderOptionCurrentValue(speedSelect, selection);
                  return (
                    <button key={option.id} type="button" role="radio" aria-checked={checked} data-checked={checked || undefined} className={FOOTER_SEGMENT} title={option.description} onClick={() => changeOption(speedSelect.id, option.id)}>
                      {option.label === "Fast" ? <FastBolt /> : null}
                      {option.label}
                    </button>
                  );
                })}
              </div>
            ) : fastToggle ? (
              <div role="radiogroup" aria-label={fastToggle.label} className="flex rounded-lg bg-input/40 p-0.5">
                {([false, true] as const).map((value) => {
                  const checked = (fastToggle.currentValue === true) === value;
                  return (
                    <button key={String(value)} type="button" role="radio" aria-checked={checked} data-checked={checked || undefined} className={FOOTER_SEGMENT} onClick={() => changeOption(fastToggle.id, value)}>
                      {value ? <FastBolt /> : null}
                      {value ? "Fast" : "Standard"}
                    </button>
                  );
                })}
              </div>
            ) : null}
            <PermissionsMenu runtimeMode={props.runtimeMode} modes={props.runtimeModes} onRuntimeModeChange={props.onRuntimeModeChange} />
          </div>
        </div>
      </Popup>
    </div>
  );
}

function EffortRow(props: { label: string; description?: string | undefined; selected: boolean; isDefault?: boolean | undefined; onPick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={props.selected} title={props.description} className={COLUMN_ROW} onClick={props.onPick}>
      <span className="min-w-0 flex-1 truncate">{props.label}</span>
      {props.selected ? (
        <CheckIcon aria-hidden="true" className="size-3.5" />
      ) : props.isDefault ? (
        <span className="text-muted-foreground/70 text-xs">Default</span>
      ) : null}
    </button>
  );
}

// The server's provider instances, for avatars, instance badges and model names. T3 web reads them
// from serverEnvironment.providersValueAtom; this tab asks once per connection with server.getConfig
// (read-only). Entry helpers port T3's providerInstances.ts and
// client-runtime state/providerInstanceDisplay.ts.
import { useEffect, useSyncExternalStore } from "react";
import {
  defaultInstanceIdForDriver,
  PROVIDER_DISPLAY_NAMES,
  type ProviderDriverKind,
  type ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import { t3, useT3 } from "../../t3/client.ts";

const EMPTY: ReadonlyArray<ServerProvider> = [];
let providers: ReadonlyArray<ServerProvider> = EMPTY;
let requested = false;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Provider snapshots from the connected server; empty until server.getConfig answers. */
export function useServerProviders(): ReadonlyArray<ServerProvider> {
  const online = useT3((s) => s.connection.kind === "online");
  useEffect(() => {
    if (!online || requested) return;
    requested = true;
    t3.call((rpc) => rpc["server.getConfig"]({})).then(
      (config) => {
        providers = config.providers;
        for (const listener of listeners) listener();
      },
      () => {
        requested = false;
      },
    );
  }, [online]);
  return useSyncExternalStore(subscribe, () => providers);
}

export interface ProviderInstanceEntry {
  readonly instanceId: ProviderInstanceId;
  readonly driverKind: ProviderDriverKind;
  readonly displayName: string;
  readonly accentColor: string | undefined;
  readonly iconUrl: string | undefined;
  readonly enabled: boolean;
  readonly snapshot: ServerProvider;
}

function humanizeSlug(slug: string): string {
  return slug
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function resolveProviderInstanceDisplayName(snapshot: ServerProvider): string {
  const trimmed = snapshot.displayName?.trim();
  const kindLabel = PROVIDER_DISPLAY_NAMES[snapshot.driver] ?? humanizeSlug(snapshot.driver);
  if (trimmed && trimmed !== kindLabel) return trimmed;
  if (snapshot.instanceId !== defaultInstanceIdForDriver(snapshot.driver)) {
    const humanized = humanizeSlug(snapshot.instanceId);
    if (humanized.length > 0) return humanized;
  }
  return trimmed || kindLabel;
}

export function normalizeProviderAccentColor(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  return /^#[0-9a-fA-F]{6}$/u.test(trimmed) ? trimmed : undefined;
}

export function providerAccentForegroundColor(accentColor: string): string {
  const linearChannel = (offset: number) => {
    const value = Number.parseInt(accentColor.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * linearChannel(1) + 0.7152 * linearChannel(3) + 0.0722 * linearChannel(5);
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? "#000000" : "#ffffff";
}

export function providerInstanceInitials(label: string): string {
  const toWords = (text: string) =>
    text
      .split(/\s+/u)
      .map((word) => word.replace(/^['’]+|['’]+$/gu, ""))
      .filter(Boolean);
  let words = toWords(label.replace(/[^\P{P}'’]+/gu, " "));
  const [first] = words;
  if (words.length === 1 && first !== undefined) words = toWords(first.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2"));
  const [only] = words;
  if (only === undefined) return "";
  if (words.length === 1) return Array.from(only).slice(0, 2).join("").toUpperCase();
  return words
    .slice(0, 2)
    .map((word) => Array.from(word)[0]?.toUpperCase() ?? "")
    .join("");
}

export function deriveProviderInstanceEntries(snapshots: ReadonlyArray<ServerProvider>): ReadonlyArray<ProviderInstanceEntry> {
  return snapshots.map((snapshot) => ({
    instanceId: snapshot.instanceId,
    driverKind: snapshot.driver,
    displayName: resolveProviderInstanceDisplayName(snapshot),
    accentColor: normalizeProviderAccentColor(snapshot.accentColor),
    iconUrl: snapshot.iconUrl,
    enabled: snapshot.enabled,
    snapshot,
  }));
}

/** An instance badge tells apart several instances of one driver, or carries an accent color. */
export function shouldShowInstanceBadge(entry: ProviderInstanceEntry, entries: ReadonlyArray<ProviderInstanceEntry>): boolean {
  if (entry.accentColor) return true;
  let shared = 0;
  for (const candidate of entries) {
    if (candidate.driverKind !== entry.driverKind) continue;
    if (entry.enabled && !candidate.enabled) continue;
    if (++shared > 1) return true;
  }
  return false;
}

export function hasInstanceBadge(entries: ReadonlyArray<ProviderInstanceEntry>): boolean {
  return entries.some((entry) => shouldShowInstanceBadge(entry, entries));
}

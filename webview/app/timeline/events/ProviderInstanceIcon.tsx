// Ports T3 web components/chat/ProviderInstanceIcon.tsx and ProviderPackageIcon.tsx: the provider's
// mark (bundled for Codex and Claude, from the provider package for Cursor, OpenCode, Grok and the
// rest), initials otherwise, with an optional instance badge.
import { type CSSProperties, type JSX, type SVGProps, useId } from "react";
import { providerClients } from "@t3tools/client-runtime/provider-clients";
import type { ProviderDriverKind } from "@t3tools/contracts";
import type { ProviderIcon } from "@t3tools/provider-core/client";
import { cn } from "../../lib/cn.ts";
import { ANTHROPIC_PATH, CLAUDE_PATH, OPENAI_PATH } from "./brandPaths.ts";
import { normalizeProviderAccentColor, providerAccentForegroundColor, providerInstanceInitials } from "./providers.ts";

type MarkProps = { readonly className?: string | undefined } & Omit<SVGProps<SVGSVGElement>, "className">;

function OpenAIMark({ className, ...props }: MarkProps) {
  return (
    <svg {...props} preserveAspectRatio="xMidYMid" viewBox="100 100 411 411" className={cn("fill-current", className)}>
      <path fillRule="evenodd" clipRule="evenodd" d={OPENAI_PATH} />
    </svg>
  );
}

function ClaudeMark({ className, ...props }: MarkProps) {
  return (
    <svg {...props} preserveAspectRatio="xMidYMid" viewBox="0 0 256 257" className={cn("fill-[#d97757]", className)}>
      <path d={CLAUDE_PATH} />
    </svg>
  );
}

function AnthropicMark({ className, ...props }: MarkProps) {
  return (
    <svg {...props} viewBox="0 0 24 24" className={cn("fill-current", className)}>
      <path d={ANTHROPIC_PATH} />
    </svg>
  );
}

const BUNDLED_MARKS: Partial<Record<string, (props: MarkProps) => JSX.Element>> = {
  codex: OpenAIMark,
  openai: OpenAIMark,
  claudeAgent: ClaudeMark,
  anthropic: AnthropicMark,
};

const PROVIDER_TEXT_COLOR: Partial<Record<string, string>> = {
  codex: "text-black dark:text-white",
  claudeAgent: "text-[#d97757]",
  antigravity: "text-[#5b87bf]",
  openai: "text-black dark:text-white",
  anthropic: "text-black dark:text-white",
  openrouter: "text-black dark:text-white",
  ollama: "text-black dark:text-white",
};

/** T3's providerTextColor: the label color that matches the provider's mark. */
export function providerTextColor(driverKind: ProviderDriverKind): { readonly className?: string; readonly style?: CSSProperties } {
  const icon = providerClients.get(driverKind)?.icon;
  if (icon) {
    return {
      className: "text-(--icon-light) dark:text-(--icon-dark)",
      style: { "--icon-light": icon.fill.light, "--icon-dark": icon.fill.dark } as CSSProperties,
    };
  }
  const className = PROVIDER_TEXT_COLOR[driverKind];
  return className ? { className } : {};
}

function ProviderPackageIcon({ icon, className, ...props }: { readonly icon: ProviderIcon } & MarkProps) {
  const gradientId = useId();
  return (
    <svg
      {...props}
      viewBox={icon.viewBox}
      fill="none"
      className={cn("fill-(--icon-light) dark:fill-(--icon-dark)", className)}
      style={{ "--icon-light": icon.fill.light, "--icon-dark": icon.fill.dark } as CSSProperties}
    >
      {icon.paths.some((path) => path.gradient) ? (
        <defs>
          {icon.paths.map((path, index) =>
            path.gradient ? (
              <linearGradient
                key={path.d}
                id={`${gradientId}-${index}`}
                x1={path.gradient.x1}
                y1={path.gradient.y1}
                x2={path.gradient.x2}
                y2={path.gradient.y2}
                gradientUnits="userSpaceOnUse"
              >
                {path.gradient.stops.map((stop) => (
                  <stop key={stop.offset} offset={stop.offset} stopColor={stop.color} />
                ))}
              </linearGradient>
            ) : null,
          )}
        </defs>
      ) : null}
      {icon.paths.map((path, index) => (
        <path
          key={path.d}
          d={path.d}
          fillRule={path.fillRule}
          fill={path.gradient ? `url(#${gradientId}-${index})` : undefined}
          className={path.fill ? "fill-(--path-light) dark:fill-(--path-dark)" : undefined}
          style={path.fill ? ({ "--path-light": path.fill.light, "--path-dark": path.fill.dark } as CSSProperties) : undefined}
        />
      ))}
    </svg>
  );
}

export function ProviderInstanceIcon(props: {
  readonly driverKind: ProviderDriverKind;
  readonly displayName: string;
  readonly accentColor?: string | undefined;
  readonly iconUrl?: string | undefined;
  readonly showBadge?: boolean;
  readonly badgeContent?: "initials" | "none";
  readonly size?: "default" | "compact";
  readonly className?: string;
  readonly iconClassName?: string;
  readonly badgeClassName?: string;
  readonly indicatorBackground?: string;
}) {
  const Mark = BUNDLED_MARKS[props.driverKind];
  const packageIcon = providerClients.get(props.driverKind)?.icon;
  const indicatorBackground = props.indicatorBackground ?? "var(--card)";
  const accentColor = normalizeProviderAccentColor(props.accentColor);
  const accentStyle = accentColor
    ? ({ "--provider-accent": accentColor, "--provider-accent-foreground": providerAccentForegroundColor(accentColor) } as CSSProperties)
    : undefined;
  const iconClassName = cn(props.size === "compact" && "size-3.5", props.iconClassName);
  return (
    <span
      className={cn("relative isolate z-30 inline-flex shrink-0 items-center justify-center overflow-visible", props.className)}
      style={accentStyle}
    >
      {props.driverKind === "acpRegistry" && props.iconUrl ? (
        <img src={props.iconUrl} alt="" className={cn("size-5 rounded-none bg-transparent", iconClassName)} />
      ) : packageIcon ? (
        <ProviderPackageIcon icon={packageIcon} className={cn("size-5 shrink-0", iconClassName)} aria-hidden />
      ) : Mark ? (
        <Mark className={cn("size-5 shrink-0", iconClassName)} aria-hidden />
      ) : (
        <span className={cn("text-3xs font-semibold leading-none", iconClassName)}>{providerInstanceInitials(props.displayName)}</span>
      )}
      {props.showBadge ? (
        <span
          className={cn(
            "pointer-events-none absolute right-0 bottom-0 z-10 flex h-3.5 min-w-3.5 items-center justify-center rounded-full border px-0.5 text-4xs font-semibold leading-none shadow-sm",
            accentColor ? "bg-(--provider-accent) text-(--provider-accent-foreground)" : "bg-card text-muted-foreground",
            props.size === "compact" && "right-[-0.1875rem] bottom-[-0.1875rem] h-3 min-w-3 px-0.5 text-5xs",
            props.badgeClassName,
          )}
          style={{ borderColor: indicatorBackground }}
          aria-hidden
        >
          {(props.badgeContent ?? "initials") === "initials" ? providerInstanceInitials(props.displayName) : null}
        </span>
      ) : null}
    </span>
  );
}

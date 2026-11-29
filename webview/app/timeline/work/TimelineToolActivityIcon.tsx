// Tool icons for work log rows. Ported from T3 web: components/chat/TimelineToolActivityIcon.tsx
// (T3Wordmark.tsx and pullRequestIcons.tsx inlined). Native app icons need an asset URL this
// client doesn't resolve, so they fall back to the lucide icon.
import type { ToolActivityIcon } from "@t3tools/contracts";
import { useState, type SVGProps } from "react";
import {
  BotIcon,
  BrainIcon,
  CheckIcon,
  CircleAlertIcon,
  Code2Icon,
  EyeIcon,
  GitPullRequestArrowIcon,
  GlobeIcon,
  HammerIcon,
  ListTodoIcon,
  MessageCircleIcon,
  SearchIcon,
  SmartphoneIcon,
  SquarePenIcon,
  TerminalIcon,
  WrenchIcon,
  XIcon,
  ZapIcon,
} from "lucide-react";
import { cn } from "../../lib/cn.ts";

export const failedToolIconClassName = "text-tool-error-icon/40";

export function toolIconAcceptsTint(toolIcon: ToolActivityIcon | undefined): boolean {
  return toolIcon === undefined;
}

export type WorkEntryIconName =
  | "bot"
  | "brain"
  | "browser"
  | "check"
  | "list-todo"
  | "circle-alert"
  | "computer"
  | "code"
  | "device"
  | "eye"
  | "globe"
  | "hammer"
  | "message-circle"
  | "search"
  | "square-pen"
  | "terminal"
  | "pull-request"
  | "t3-code"
  | "wrench"
  | "x"
  | "zap";

function T3Wordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="15.5309 37 94.3941 56.96" xmlns="http://www.w3.org/2000/svg">
      <path
        d="M33.4509 93V47.56H15.5309V37H64.3309V47.56H46.4109V93H33.4509ZM86.7253 93.96C82.832 93.96 78.9653 93.4533 75.1253 92.44C71.2853 91.3733 68.032 89.88 65.3653 87.96L70.4053 78.04C72.5386 79.5867 75.0186 80.8133 77.8453 81.72C80.672 82.6267 83.5253 83.08 86.4053 83.08C89.6586 83.08 92.2186 82.44 94.0853 81.16C95.952 79.88 96.8853 78.12 96.8853 75.88C96.8853 73.7467 96.0586 72.0667 94.4053 70.84C92.752 69.6133 90.0853 69 86.4053 69H80.4853V60.44L96.0853 42.76L97.5253 47.4H68.1653V37H107.365V45.4L91.8453 63.08L85.2853 59.32H89.0453C95.9253 59.32 101.125 60.8667 104.645 63.96C108.165 67.0533 109.925 71.0267 109.925 75.88C109.925 79.0267 109.099 81.9867 107.445 84.76C105.792 87.48 103.259 89.6933 99.8453 91.4C96.432 93.1067 92.0586 93.96 86.7253 93.96Z"
        fill="currentColor"
      />
    </svg>
  );
}

function BrowserAppIcon({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M8.5 19H7.2C4.4 19 3 17.5 3 14.6V7.4C3 4.5 4.5 3 7.4 3h8.2C18.5 3 20 4.5 20 7.4v2.4" />
      <circle cx="7.4" cy="7.2" r="0.75" fill="currentColor" stroke="none" />
      <path d="M11.2 7.2h4.3" />
      <path d="m12.4 11.4 7.5 2.6-3.4 1.6-1.5 3.6z" fill="currentColor" stroke="none" />
    </svg>
  );
}

// @t3tools/shared/favicon toolActivityFaviconUrl, dark appearance (the tab is always dark).
function safeImageUrl(raw: string | undefined, allowData: boolean): URL | null {
  if (!raw || raw.length > 4096) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" || (allowData && url.protocol === "data:") ? url : null;
  } catch {
    return null;
  }
}

function websiteFaviconUrl(icon: Extract<ToolActivityIcon, { readonly _tag: "website" }>): string | null {
  const explicitDark = safeImageUrl(icon.faviconUrlDark, true);
  if (explicitDark) return explicitDark.href;
  const page = safeImageUrl(icon.pageUrl, false);
  if (page?.hostname.toLowerCase() === "github.com") return "https://github.githubassets.com/favicons/favicon-dark.svg";
  const explicit = safeImageUrl(icon.faviconUrl, true);
  if (explicit) return explicit.href;
  return page ? new URL("/favicon.ico", page.origin).href : null;
}

export function ToolActivityIconView(props: {
  icon: ToolActivityIcon | undefined;
  fallbackName: WorkEntryIconName;
  className: string;
  muted: boolean;
}) {
  const fallbackClassName = cn(props.className, props.muted && "opacity-70 light:brightness-60");
  if (!props.icon || props.icon._tag === "native-app") {
    return (
      <WorkEntryIcon
        name={props.fallbackName}
        className={props.icon ? cn(fallbackClassName, "size-5") : fallbackClassName}
      />
    );
  }
  const src = props.icon._tag === "website" ? websiteFaviconUrl(props.icon) : (props.icon.logoUrlDark ?? props.icon.logoUrl);
  if (!src) return <WorkEntryIcon name={props.fallbackName} className={fallbackClassName} />;
  return <ToolActivityImageIcon key={src} src={src} fallbackName={props.fallbackName} className={props.className} muted={props.muted} />;
}

const loadedToolActivityIconSrcs = new Set<string>();

function ToolActivityImageIcon(props: { src: string; fallbackName: WorkEntryIconName; className: string; muted: boolean }) {
  const [state, setState] = useState<"loading" | "loaded" | "failed">(() =>
    loadedToolActivityIconSrcs.has(props.src) ? "loaded" : "loading",
  );
  const onError = () => {
    loadedToolActivityIconSrcs.delete(props.src);
    setState("failed");
  };
  return (
    <>
      {state !== "loaded" ? (
        <WorkEntryIcon name={props.fallbackName} className={cn(props.className, props.muted && "opacity-70 light:brightness-60")} />
      ) : (
        <span className={cn(props.className, "inline-block overflow-hidden rounded-xs bg-background", props.muted && "dark:opacity-70")}>
          <img
            src={props.src}
            alt=""
            aria-hidden
            decoding="async"
            referrerPolicy="no-referrer"
            className={cn("block size-full object-contain", props.muted && "light:brightness-70")}
            onError={onError}
          />
        </span>
      )}
      {state === "loading" ? (
        <img
          src={props.src}
          alt=""
          aria-hidden
          decoding="async"
          referrerPolicy="no-referrer"
          className="hidden"
          onLoad={() => {
            loadedToolActivityIconSrcs.add(props.src);
            setState("loaded");
          }}
          onError={onError}
        />
      ) : null}
    </>
  );
}

export function WorkEntryIcon({ name, className }: { name: WorkEntryIconName; className: string }) {
  switch (name) {
    case "pull-request":
      return <GitPullRequestArrowIcon className={className} aria-hidden />;
    case "bot":
      return <BotIcon className={className} aria-hidden />;
    case "brain":
      return <BrainIcon className={className} aria-hidden />;
    case "browser":
    case "computer":
      return <BrowserAppIcon className={className} />;
    case "code":
      return <Code2Icon className={className} aria-hidden />;
    case "device":
      return <SmartphoneIcon className={className} aria-hidden />;
    case "t3-code":
      return <T3Wordmark className={className} aria-hidden />;
    case "check":
      return <CheckIcon className={className} aria-hidden />;
    case "list-todo":
      return <ListTodoIcon className={className} aria-hidden />;
    case "circle-alert":
      return <CircleAlertIcon className={className} aria-hidden />;
    case "eye":
      return <EyeIcon className={className} aria-hidden />;
    case "globe":
      return <GlobeIcon className={className} aria-hidden />;
    case "hammer":
      return <HammerIcon className={className} aria-hidden />;
    case "search":
      return <SearchIcon className={className} aria-hidden />;
    case "message-circle":
      return <MessageCircleIcon className={className} aria-hidden />;
    case "square-pen":
      return <SquarePenIcon className={className} aria-hidden />;
    case "terminal":
      return <TerminalIcon className={className} aria-hidden />;
    case "wrench":
      return <WrenchIcon className={className} aria-hidden />;
    case "x":
      return <XIcon className={className} aria-hidden />;
    case "zap":
      return <ZapIcon className={className} aria-hidden />;
  }
}

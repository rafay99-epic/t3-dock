// Inline 16px line icons in the spirit of Phosphor regular. Codicons are not loaded in the webview.

import type { ReactElement } from "react";

const dot = (cx: number, cy: number) => <circle cx={cx} cy={cy} r={0.7} fill="currentColor" stroke="none" />;
const ring = <circle cx={8} cy={8} r={6} />;

const ICONS = {
  terminal: (
    <>
      <rect x={1.5} y={2.5} width={13} height={11} rx={1.5} />
      <path d="M4.5 6l2 2-2 2M8.5 10.5h3" />
    </>
  ),
  brain: (
    <path d="M8 3.2v10M8 4.2A2.2 2.2 0 0 0 4 4.6 2.4 2.4 0 0 0 2.6 8a2.4 2.4 0 0 0 1.4 3.4 2.2 2.2 0 0 0 4 .8M8 4.2a2.2 2.2 0 0 1 4 .4A2.4 2.4 0 0 1 13.4 8a2.4 2.4 0 0 1-1.4 3.4 2.2 2.2 0 0 1-4 .8M4 7.8a2 2 0 0 0 2-2M12 7.8a2 2 0 0 1-2-2M5.6 10.2A1.6 1.6 0 0 1 8 9.4M10.4 10.2A1.6 1.6 0 0 0 8 9.4" />
  ),
  wrench: (
    <path d="M13.6 4.4l-2.1 2.1-1.8-.2-.2-1.8 2.1-2.1a3.5 3.5 0 0 0-4.5 4.5L2.6 11.4a1.4 1.4 0 0 0 2 2l4.5-4.5a3.5 3.5 0 0 0 4.5-4.5z" />
  ),
  globe: (
    <>
      {ring}
      <ellipse cx={8} cy={8} rx={2.6} ry={6} />
      <path d="M2 8h12" />
    </>
  ),
  "magnifying-glass": (
    <>
      <circle cx={7} cy={7} r={4.5} />
      <path d="M10.2 10.2L14 14" />
    </>
  ),
  "list-checks": <path d="M2 4l1 1 2-2M2 8.5l1 1 2-2M2 13l1 1 2-2M7.5 4H14M7.5 8.5H14M7.5 13H14" />,
  "shield-check": <path d="M8 1.8l5 1.9v4c0 3.2-2.3 5.4-5 6.5-2.7-1.1-5-3.3-5-6.5v-4zM5.8 8l1.5 1.5 3-3" />,
  "check-circle": (
    <>
      {ring}
      <path d="M5.5 8.2l1.7 1.6 3.3-3.3" />
    </>
  ),
  "x-circle": (
    <>
      {ring}
      <path d="M6 6l4 4M10 6l-4 4" />
    </>
  ),
  "warning-circle": (
    <>
      {ring}
      <path d="M8 4.8v3.8" />
      {dot(8, 11)}
    </>
  ),
  info: (
    <>
      {ring}
      <path d="M8 7.4V11" />
      {dot(8, 5.2)}
    </>
  ),
  "play-circle": (
    <>
      {ring}
      <path d="M6.8 5.6l3.6 2.4-3.6 2.4z" />
    </>
  ),
  circle: ring,
  robot: (
    <>
      <rect x={2.5} y={5} width={11} height={8} rx={1.5} />
      <path d="M8 2.5V5M6 11h4" />
      {dot(6, 8.5)}
      {dot(10, 8.5)}
    </>
  ),
  "git-diff": (
    <>
      <circle cx={4} cy={4} r={1.6} />
      <circle cx={12} cy={12} r={1.6} />
      <path d="M4 5.6V10a2 2 0 0 0 2 2h2.5M7 10.5L8.5 12 7 13.5M12 10.4V6a2 2 0 0 0-2-2H7.5M9 2.5L7.5 4 9 5.5" />
    </>
  ),
  "file-text": <path d="M9.5 1.5H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V5zM9.5 1.5V5H13M5.5 8.5h5M5.5 11h5" />,
  "caret-right": <path d="M6 3.5L10.5 8 6 12.5" />,
  "caret-down": <path d="M3.5 6L8 10.5 12.5 6" />,
  "paper-plane-right": <path d="M2.5 2.5l11 5.5-11 5.5L4.3 8zM4.3 8h4.2" />,
  "stop-circle": (
    <>
      {ring}
      <rect x={5.8} y={5.8} width={4.4} height={4.4} rx={0.6} />
    </>
  ),
  paperclip: <path d="M10 4.5L5.2 9.3a1.4 1.4 0 0 0 2 2l5-5a2.8 2.8 0 0 0-4-4l-5 5a4.2 4.2 0 0 0 6 6L13.5 9" />,
  "folder-simple": <path d="M1.8 4a1 1 0 0 1 1-1h3.4l1.6 1.6h5.4a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1z" />,
  "git-branch": (
    <>
      <circle cx={4.5} cy={3.5} r={1.5} />
      <circle cx={4.5} cy={12.5} r={1.5} />
      <circle cx={11.5} cy={4.5} r={1.5} />
      <path d="M4.5 5v6M11.5 6v.5A2.5 2.5 0 0 1 9 9H7a2.5 2.5 0 0 0-2.5 2.5" />
    </>
  ),
  eye: (
    <>
      <path d="M1.5 8S3.9 3.5 8 3.5 14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z" />
      <circle cx={8} cy={8} r={2} />
    </>
  ),
  plugs: (
    <path d="M5.5 6.5l4 4-1.2 1.2a2.8 2.8 0 0 1-4-4zM10.5 9.5l-4-4 1.2-1.2a2.8 2.8 0 0 1 4 4zM4.3 11.7L2 14M11.7 4.3L14 2M6.5 9.5l1-1" />
  ),
  "wifi-slash": (
    <>
      <path d="M1.8 6.2a9 9 0 0 1 12.4 0M4 8.5a6 6 0 0 1 8 0M6.2 10.7a3 3 0 0 1 3.6 0M2.5 2.5l11 11" />
      {dot(8, 13)}
    </>
  ),
  "clipboard-text": (
    <>
      <rect x={3} y={2.5} width={10} height={12} rx={1} />
      <rect x={5.5} y={1.5} width={5} height={2.5} rx={0.6} />
      <path d="M5.5 7.5h5M5.5 10h5" />
    </>
  ),
  "chat-circle": <path d="M8 2a6 6 0 0 0-5.2 9L2 14l3-.8A6 6 0 1 0 8 2z" />,
  "arrow-square-out": <path d="M13 9v3.5a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1H7M10 2.5h3.5V6M13.5 2.5L8 8" />,
  copy: (
    <>
      <rect x={5} y={5} width={8.5} height={8.5} rx={1} />
      <path d="M11 5V3.5a1 1 0 0 0-1-1H3.5a1 1 0 0 0-1 1V10a1 1 0 0 0 1 1H5" />
    </>
  ),
  check: <path d="M3 8.5L6.5 12 13 4.5" />,
  x: <path d="M4 4l8 8M12 4l-8 8" />,
} satisfies Record<string, ReactElement>;

export type IconName = keyof typeof ICONS;

/** Decorative icon; pair it with text so meaning never rests on the glyph alone. */
export function Icon({ name, className }: { readonly name: IconName; readonly className?: string }) {
  return (
    <svg
      className={className ? `icon ${className}` : "icon"}
      viewBox="0 0 16 16"
      width={16}
      height={16}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  );
}

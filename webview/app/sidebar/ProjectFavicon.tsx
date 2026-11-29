// A project's icon. Ports T3's ProjectFavicon (apps/web/src/components/ProjectFavicon.tsx),
// ProjectMonogram and projectIdentity/projectIconColors: an icon override, else the server's
// favicon (assets.createUrl project-favicon), else a colored monogram from the title.
import { useEffect, useState } from "react";
import { FolderCodeIcon } from "lucide-react";
import type { ProjectIconColor } from "@t3tools/contracts";
import type { ProjectShell } from "../../../src/state/shell.ts";
import { cn } from "../lib/cn.ts";
import { t3, t3Store } from "../t3/client.ts";

const COLOR_CLASS: Record<ProjectIconColor, string> = {
  gray: "text-gray-600 dark:text-gray-400",
  red: "text-red-600 dark:text-red-400",
  orange: "text-orange-600 dark:text-orange-400",
  amber: "text-amber-600 dark:text-amber-400",
  yellow: "text-yellow-600 dark:text-yellow-400",
  lime: "text-lime-600 dark:text-lime-400",
  green: "text-green-600 dark:text-green-400",
  emerald: "text-emerald-600 dark:text-emerald-400",
  teal: "text-teal-600 dark:text-teal-400",
  cyan: "text-cyan-600 dark:text-cyan-400",
  sky: "text-sky-600 dark:text-sky-400",
  blue: "text-blue-600 dark:text-blue-400",
  indigo: "text-indigo-600 dark:text-indigo-400",
  violet: "text-violet-600 dark:text-violet-400",
  purple: "text-purple-600 dark:text-purple-400",
  fuchsia: "text-fuchsia-600 dark:text-fuchsia-400",
  pink: "text-pink-600 dark:text-pink-400",
  rose: "text-rose-600 dark:text-rose-400",
};
const COLORS = Object.keys(COLOR_CLASS) as ProjectIconColor[];

// projectIdentity.ts: two glyphs and a stable color from the name.
function deriveProjectIdentity(name: string): { monogram: string; color: ProjectIconColor } {
  const normalized = name.normalize("NFKC").trim();
  const words = normalized.match(/[\p{L}\p{N}]+/gu) ?? [];
  const firstWord = words[0];
  let monogram = "PR";
  if (firstWord) {
    const glyphs = Array.from(firstWord);
    const first = glyphs[0] ?? "P";
    const second = glyphs.slice(1).find((g) => /\p{N}/u.test(g)) ?? (words.length > 1 ? Array.from(words.at(-1) ?? "")[0] : glyphs.at(-1)) ?? first;
    monogram = Array.from(`${first}${second}`.toUpperCase()).slice(0, 2).join("");
  }
  const seed = normalized.toLocaleLowerCase("en-US") || "project";
  let index = 0;
  for (const glyph of seed) index = (index * 31 + (glyph.codePointAt(0) ?? 0)) % COLORS.length;
  return { monogram, color: COLORS[index] ?? "blue" };
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function ProjectMonogram(props: { text: string; color: ProjectIconColor; className?: string | undefined }) {
  return (
    <span aria-hidden="true" data-slot="project-monogram" className={cn("inline-flex size-4 shrink-0 items-center justify-center", props.className)}>
      <svg
        viewBox="0 0 16 16"
        className={cn("size-full overflow-hidden rounded-[25%] font-mono select-none", COLOR_CLASS[props.color])}
        style={{ backgroundColor: "color-mix(in srgb, currentColor 14%, transparent)" }}
      >
        <text
          x="8"
          y="10.8"
          textAnchor="middle"
          fill="currentColor"
          className="font-mono"
          fontSize="8.25"
          fontWeight="700"
          textLength={Array.from(segmenter.segment(props.text)).length === 1 ? 6 : 12}
          lengthAdjust="spacingAndGlyphs"
          textRendering="geometricPrecision"
        >
          {props.text}
        </text>
      </svg>
    </span>
  );
}

// shared/projectFavicon.ts: the server answers a missing icon with this marker as the file name.
const isProjectFaviconFallbackUrl = (url: string) => url.slice(url.lastIndexOf("/") + 1) === "project-favicon-missing";

// One signed URL per project for the session; null means the project has no favicon.
const faviconUrls = new Map<string, Promise<string | null>>();

function faviconUrl(project: ProjectShell): Promise<string | null> {
  const key = JSON.stringify([project.workspaceRoot, project.faviconPath ?? null]);
  let url = faviconUrls.get(key);
  if (!url) {
    url = t3
      .call((rpc) =>
        rpc["assets.createUrl"]({
          resource: { _tag: "project-favicon", cwd: project.workspaceRoot, ...(project.faviconPath ? { path: project.faviconPath } : {}) },
        }),
      )
      .then((result) => (isProjectFaviconFallbackUrl(result.relativeUrl) ? null : new URL(result.relativeUrl, t3Store.getState().baseUrl).href))
      .catch(() => {
        faviconUrls.delete(key);
        return null;
      });
    faviconUrls.set(key, url);
  }
  return url;
}

function AutomaticProjectFavicon(props: { project: ProjectShell; className?: string | undefined }) {
  const { project } = props;
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void faviconUrl(project).then((url) => {
      if (live) setSrc(url);
    });
    return () => {
      live = false;
    };
  }, [project]);
  if (src === null || failed) {
    const identity = deriveProjectIdentity(project.title);
    return <ProjectMonogram text={identity.monogram} color={identity.color} className={props.className} />;
  }
  return <img src={src} alt="" onError={() => setFailed(true)} className={cn("size-3.5 shrink-0 rounded-[25%] object-contain", props.className)} />;
}

export function ProjectFavicon(props: { project: ProjectShell; className?: string | undefined }) {
  const icon = props.project.projectIcon;
  if (icon?.kind === "monogram") return <ProjectMonogram text={icon.text} color={icon.color} className={props.className} />;
  if (icon?.kind === "emoji") {
    return (
      <span aria-hidden="true" className={cn("inline-flex size-3.5 shrink-0 items-center justify-center leading-none [container-type:size]", props.className)}>
        <span className="text-[length:80cqh] leading-none">{icon.emoji}</span>
      </span>
    );
  }
  // T3 lazy-loads every lucide icon for named overrides; the folder glyph in the chosen color stands in.
  if (icon?.kind === "lucide") {
    return (
      <span aria-hidden="true" className={cn("inline-flex size-3.5 shrink-0 items-center justify-center", COLOR_CLASS[icon.color], props.className)}>
        <FolderCodeIcon className="size-full" />
      </span>
    );
  }
  return <AutomaticProjectFavicon project={props.project} className={props.className} />;
}

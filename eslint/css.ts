// Detects continuously repainting CSS animations, shared by the `no-repainting-animation` lint rule
// (CSS inside JS strings) and scripts/check-css.mjs (.css files). Infinite animations and keyframes
// named like loading effects repaint every frame and peg the GPU on high refresh displays. The one
// exception is codicons' own `codicon-spin` (via `codicon-modifier-spin`), which VS Code itself uses.
// Finite one-shot animations are allowed: they stop repainting when they end.

export interface CssProblem {
  /** Offset of the offending declaration or at-rule in the scanned text. */
  readonly index: number;
  readonly message: string;
}

/** Keyframe names that are loading or attention effects. */
const REPAINTING_NAME = /shimmer|pulse|skeleton|blink|glow|breath|throb|spin|rotate|bounce|loading/i;
const ALLOWED_KEYFRAMES = "codicon-spin";

/** Problems in a stylesheet or a CSS fragment (comments ignored). */
export function animationProblems(css: string): CssProblem[] {
  // Blank out comments, keeping offsets stable.
  const text = css.replace(/\/\*[\s\S]*?\*\//g, (comment) => " ".repeat(comment.length));
  const problems: CssProblem[] = [];
  for (const match of text.matchAll(/@keyframes\s+([\w-]+)/g)) {
    const name = match[1] ?? "";
    if (name !== ALLOWED_KEYFRAMES && REPAINTING_NAME.test(name)) {
      problems.push({ index: match.index, message: `@keyframes ${name} is a repainting loading effect; use the codicon spin (codicon-modifier-spin) or a static state.` });
    }
  }
  for (const match of text.matchAll(/(?<![\w-])animation(-name|-iteration-count)?\s*:\s*([^;}"'`\n]*)/gi)) {
    const value = (match[2] ?? "").trim().toLowerCase();
    if (value === "" || /^(none|initial|inherit|unset|revert)$/.test(value) || value.includes(ALLOWED_KEYFRAMES)) continue;
    const names = value.split(/[\s,]+/).filter((token) => REPAINTING_NAME.test(token));
    if (/\binfinite\b/.test(value)) problems.push({ index: match.index, message: `"animation${match[1] ?? ""}: ${value}" repaints forever; only the codicon spin may loop.` });
    else if (match[1] !== "-iteration-count" && names.length > 0) problems.push({ index: match.index, message: `"${names.join(", ")}" is a repainting loading effect; use the codicon spin or a static state.` });
  }
  return problems.sort((a, b) => a.index - b.index);
}

/** Class names that animate continuously (Tailwind-style and common loading classes). */
export const REPAINTING_CLASS = /^(animate-(?!none$)[\w-]+|shimmer|pulse|skeleton|blink)$/;

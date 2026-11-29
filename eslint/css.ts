export interface CssProblem {
  readonly index: number;
  readonly message: string;
}

export function commentProblems(css: string): CssProblem[] {
  const problems: CssProblem[] = [];
  let quote: string | null = null;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (quote !== null) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "/" && css[i + 1] === "*") {
      problems.push({ index: i, message: "Comments are not allowed in this repo; let selectors and tokens explain themselves." });
      const end = css.indexOf("*/", i + 2);
      i = end < 0 ? css.length : end + 1;
    }
  }
  return problems;
}

const REPAINTING_NAME = /shimmer|pulse|skeleton|blink|glow|breath|throb|spin|rotate|bounce|loading/i;
const ALLOWED_KEYFRAMES = "codicon-spin";

export function animationProblems(css: string): CssProblem[] {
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

export const REPAINTING_CLASS = /^(animate-(?!none$)[\w-]+|shimmer|pulse|skeleton|blink)$/;

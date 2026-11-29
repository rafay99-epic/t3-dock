// Stand-in for @pierre/words, which compiles WebAssembly on load (not something a VS Code webview
// should need). T3's only caller (markdown/wordsHast.ts renderToHtml) already falls back to escaped
// text when the renderer throws, and the tab renders markdown with react-markdown anyway.

/** The options T3 passes through; unused here. */
export interface RenderOptions {
  readonly frontmatter?: unknown;
  readonly [option: string]: unknown;
}

export function renderToHtml(_markdown: string, _options: RenderOptions): Uint8Array {
  throw new Error("@pierre/words is not bundled in T3 Dock");
}

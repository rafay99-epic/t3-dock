// Which T3 projects belong to the folders open in the editor. The tab shows only these.
import type { ProjectShell, ShellState } from "../../../src/state/shell.ts";

// Case-insensitive: macOS and Windows paths are, and T3 and the editor can disagree on case ("Code" vs "code").
const normalize = (path: string) => path.replace(/[\\/]+$/, "").toLowerCase();
/** A home directory (/Users/me, /home/me, C:\\Users\\me) is a catch-all project; it claims no subfolder. */
const isHome = (path: string) => /^(\/users\/[^/]+|\/home\/[^/]+|\/root|[a-z]:\\users\\[^\\]+)$/.test(path);
const contains = (parent: string, child: string) => child === parent || child.startsWith(`${parent}/`) || child.startsWith(`${parent}\\`);

/**
 * Projects for the open folders, best match first: a project rooted at the folder, else one the
 * folder sits inside (a subfolder of a project is open; never a home-directory project), else one
 * inside the folder (a monorepo root is open). Each folder contributes its best match only.
 */
export function workspaceProjects(shell: ShellState, workspaceFolders: readonly string[]): ProjectShell[] {
  const projects = [...shell.projects.values()];
  const matched = new Map<string, ProjectShell>();
  for (const folder of workspaceFolders.map(normalize)) {
    const root = (p: ProjectShell) => normalize(p.workspaceRoot);
    const best =
      projects.find((p) => root(p) === folder) ??
      projects.filter((p) => !isHome(root(p)) && contains(root(p), folder)).sort((a, b) => root(b).length - root(a).length)[0] ??
      projects.find((p) => contains(folder, root(p)));
    if (best) matched.set(best.id, best);
  }
  return [...matched.values()];
}

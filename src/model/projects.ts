// Which T3 projects belong to the folders open in the editor. Pure; tested in test/projects.test.ts.
import type { ProjectView, ProjectScope } from "../panel/protocol.ts";
import type { ProjectShell, ShellState } from "../state/shell.ts";

// Case-insensitive: macOS and Windows paths are, and T3 and the editor can disagree ("Code" vs "code").
const normalize = (p: string) => p.replace(/[\\/]+$/, "").toLowerCase();
/** A home directory (/Users/me, /home/me, C:\Users\me) is a catch-all project; it claims no subfolder. */
const isHome = (p: string) => /^(\/users\/[^/]+|\/home\/[^/]+|\/root|[a-z]:\\users\\[^\\]+)$/.test(p);
const contains = (parent: string, child: string) => child === parent || child.startsWith(`${parent}/`) || child.startsWith(`${parent}\\`);

export const projectView = (p: ProjectShell): ProjectView => ({ id: p.id, title: p.title, root: p.workspaceRoot });

/**
 * Projects for the open folders, best match first per folder: rooted at the folder, else one the folder
 * sits inside (never a home-directory project), else one inside the folder (a monorepo root is open).
 */
export function workspaceProjects(shell: ShellState, folders: readonly string[]): ProjectShell[] {
  const projects = [...shell.projects.values()];
  const root = (p: ProjectShell) => normalize(p.workspaceRoot);
  const byRoot = new Map(projects.map((p) => [root(p), p] as const));
  const matched = new Map<string, ProjectShell>();
  for (const folder of folders.map(normalize)) {
    const best =
      byRoot.get(folder) ??
      // eslint-disable-next-line t3dock/no-array-lookup-in-loop -- containment can't be keyed by a Map; only a few folders are open.
      projects.filter((p) => !isHome(root(p)) && contains(root(p), folder)).sort((a, b) => root(b).length - root(a).length)[0] ??
      projects.find((p) => contains(folder, root(p)));
    if (best) matched.set(best.id, best);
  }
  return [...matched.values()];
}

/** The panel's top-level scope. `chosenId` is the user's pick when several folders are projects. */
export function projectScope(shell: ShellState, folders: readonly string[], chosenId: string | null): ProjectScope {
  if (shell.sequence < 0) return { kind: "loading" };
  const [firstFolder] = folders;
  if (firstFolder === undefined) return { kind: "noFolder" };
  const projects = workspaceProjects(shell, folders);
  const current = projects.find((p) => p.id === chosenId) ?? projects[0];
  if (!current) return { kind: "notAProject", folderName: firstFolder.split(/[\\/]/).filter(Boolean).at(-1) ?? firstFolder, folderPath: firstFolder };
  return { kind: "project", project: projectView(current), others: projects.filter((p) => p.id !== current.id).map(projectView) };
}

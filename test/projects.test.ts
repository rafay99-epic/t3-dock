import assert from "node:assert/strict";
import { test } from "node:test";
import { projectScope, workspaceProjects } from "../src/model/projects.ts";
import type { ProjectShell, ShellState } from "../src/state/shell.ts";

// Fixtures carry only the fields project matching reads; the cast is test-only.
const project = (id: string, workspaceRoot: string) => ({ id, title: id, workspaceRoot }) as unknown as ProjectShell;
const shell = (...projects: ProjectShell[]): ShellState => ({ sequence: 1, projects: new Map(projects.map((p) => [p.id, p])), threads: new Map() });

test("an open folder matches its project, ignoring case and trailing slashes", () => {
  const s = shell(project("web", "/Users/me/Code/manzil-web"));
  assert.deepEqual(workspaceProjects(s, ["/Users/me/code/manzil-web/"]).map((p) => p.id), ["web"]);
});

test("a subfolder matches the deepest enclosing project, never a home-directory project", () => {
  const s = shell(project("home", "/Users/me"), project("mono", "/Users/me/code/mono"), project("pkg", "/Users/me/code/mono/packages/app"));
  assert.deepEqual(workspaceProjects(s, ["/Users/me/code/mono/packages/app/src"]).map((p) => p.id), ["pkg"]);
  assert.deepEqual(workspaceProjects(s, ["/Users/me/code/elsewhere"]).map((p) => p.id), []);
});

test("scope: loading before the shell, notAProject with the folder name, project otherwise", () => {
  const empty: ShellState = { sequence: -1, projects: new Map(), threads: new Map() };
  assert.equal(projectScope(empty, ["/x"], null).kind, "loading");
  const s = shell(project("web", "/code/web"));
  assert.deepEqual(projectScope(s, ["/code/platform"], null), { kind: "notAProject", folderName: "platform", folderPath: "/code/platform" });
  const scope = projectScope(s, ["/code/web"], null);
  assert.equal(scope.kind === "project" ? scope.project.id : null, "web");
  assert.equal(projectScope(s, [], null).kind, "noFolder");
});

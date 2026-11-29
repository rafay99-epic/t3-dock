// The UI state gallery: every panel state as a named scenario of host messages (typed against the real
// protocol so they can't drift), optional replies to the panel's intents, and optional actions (clicks,
// typing, attached images) run after load. test/gallery/build.mjs renders and screenshots each one.
//
// Numbering is the position in `scenarios`: add new scenarios to `later` at the bottom so "07-..." stays
// "07-...".
import { readFileSync } from "node:fs";
import type { ConnectionState } from "../../src/protocol.ts";
import type {
  AgentCardView,
  FamilyMemberView,
  HostToPanel,
  ModelOptionView,
  ModelRef,
  PanelIntent,
  ProjectView,
  PullRequestView,
  ThreadHeaderView,
  ThreadRowView,
  TranscriptRow,
  WorkEntryView,
} from "../../src/panel/protocol.ts";
import { workSummary } from "../../src/model/transcript/work.ts";

export type Theme = "dark" | "light" | "hc";

/** What an uploadImage intent gets back, by file name. */
export type UploadOutcome = { readonly status: "uploading"; readonly progress: number } | { readonly status: "ready" } | { readonly status: "failed"; readonly error: string };

/** How the page answers an intent from the panel. */
export type Reply =
  | { readonly on: PanelIntent["type"]; readonly send: readonly HostToPanel[] }
  | { readonly on: "uploadImage"; readonly uploads: Readonly<Record<string, UploadOutcome>> }
  /** A send or launch result: null means it went through, a string is the error shown under the composer. */
  | { readonly on: "send" | "launch"; readonly result: string | null };

/** A step run after the messages land, in order. Selectors are CSS; `text` narrows to elements containing it. */
export type Action =
  | { readonly click: string; readonly text?: string; readonly all?: boolean }
  | { readonly fill: string; readonly value: string }
  /** Attaches generated PNGs through the composer's file input (inside `into`, default ".composer"). */
  | { readonly images: readonly string[]; readonly into?: string }
  /** Shows a native select's options as an open list (popups can't be screenshotted headless). */
  | { readonly expandSelect: string }
  /** Host messages posted after load (for listeners that mount late, like composer context chips). */
  | { readonly post: readonly HostToPanel[] }
  | { readonly js: string }
  | { readonly wait: number };

export interface Scenario {
  /** kebab-case; the screenshot is <NN>-<name>.png. */
  readonly name: string;
  /** One line: the state shown. */
  readonly shows: string;
  /** What a reviewer should check. */
  readonly look: string;
  readonly messages: readonly HostToPanel[];
  readonly replies?: readonly Reply[];
  readonly actions?: readonly Action[];
  readonly width?: number;
  readonly height?: number;
  readonly theme?: Theme;
}

// ---------------------------------------------------------------------------------------------------
// Fixtures

const NOW = Date.now();
const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const ago = (ms: number) => NOW - ms;

const PROJECT: ProjectView = { id: "proj-envpilot", title: "envpilot", root: "/Users/prometheus/code/envpilot" };
const OTHER_PROJECTS: readonly ProjectView[] = [
  { id: "proj-luma", title: "luma-cash", root: "/Users/prometheus/code/luma-cash" },
  { id: "proj-wryte", title: "wryte", root: "/Users/prometheus/code/wryte" },
];
const ROOT = PROJECT.root;

const OPUS: ModelRef = { instanceId: "claudeAgent", model: "claude-opus-5-5", label: "Opus 5.5", provider: "claudeAgent", effort: "high" };
const SONNET: ModelRef = { instanceId: "claudeAgent", model: "claude-sonnet-5", label: "Sonnet 5", provider: "claudeAgent", effort: null };
const CODEX: ModelRef = { instanceId: "codex", model: "gpt-5.5-codex", label: "GPT-5.5 Codex", provider: "codex", effort: "medium" };
const GLM: ModelRef = { instanceId: "opencode_command_code", model: "command-code/glm-5.3-flash", label: "GLM 5.3 Flash", provider: "opencode", effort: null };
const DEEPSEEK: ModelRef = { instanceId: "opencode_command_code", model: "command-code/deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash", provider: "opencode", effort: null };

const option = (model: ModelRef, providerLabel: string, efforts: readonly string[]): ModelOptionView => ({ ...model, providerLabel, efforts });
const MODELS: readonly ModelOptionView[] = [
  option(OPUS, "Claude", ["low", "medium", "high", "xhigh"]),
  option(SONNET, "Claude", ["low", "medium", "high"]),
  option({ instanceId: "claudeAgent", model: "claude-haiku-4-5", label: "Haiku 4.5", provider: "claudeAgent", effort: null }, "Claude", []),
  option(CODEX, "Codex", ["minimal", "low", "medium", "high", "xhigh"]),
  option({ instanceId: "codex", model: "gpt-5.5-mini", label: "GPT-5.5 mini", provider: "codex", effort: null }, "Codex", ["low", "medium", "high"]),
  option(GLM, "Command Code", []),
  option(DEEPSEEK, "Command Code", []),
  option({ instanceId: "opencode_command_code", model: "command-code/kimi-k3", label: "Kimi K3", provider: "opencode", effort: null }, "Command Code", []),
  option({ instanceId: "cursor", model: "composer-2", label: "Composer 2", provider: "cursor", effort: null }, "Cursor", []),
];
const SKILLS: readonly string[] = ["council", "code-review", "implement", "t3-pr", "tldr", "ponytail", "react-doctor", "unslop", "convex-expert"];

const pr = (number: number, title: string, state: PullRequestView["state"], checks: PullRequestView["checks"], watching = false): PullRequestView => ({
  number,
  title,
  url: `https://github.com/rafay99/envpilot/pull/${number}`,
  state,
  checks,
  watching,
});

type ThreadInit = Pick<ThreadRowView, "id" | "title"> & Partial<ThreadRowView>;
const thread = (init: ThreadInit): ThreadRowView => ({
  state: "idle",
  attention: null,
  updatedAt: ago(40 * MIN),
  unread: false,
  shelf: "active",
  branch: null,
  liveAgents: 0,
  pullRequest: null,
  ...init,
});

const THREADS: readonly ThreadRowView[] = [
  thread({ id: "t-billing", title: "Migrate billing webhooks to Convex actions", state: "running", updatedAt: ago(10 * SEC), liveAgents: 3, branch: "feat/convex-webhooks", pullRequest: pr(212, "feat(billing): Stripe webhooks run as Convex actions", "draft", "running") }),
  thread({ id: "t-rotate", title: "Rotate the leaked Stripe key in staging", state: "needs-input", attention: "approval", updatedAt: ago(2 * MIN) }),
  thread({ id: "t-pricing", title: "Pick a layout for the new pricing page", state: "needs-input", attention: "question", updatedAt: ago(6 * MIN), branch: "design/pricing" }),
  thread({ id: "t-sentry", title: "Connect Sentry to the API worker", state: "needs-input", attention: "key needed", updatedAt: ago(9 * MIN) }),
  thread({ id: "t-sync", title: "Fix flaky env sync on reconnect", state: "failed", updatedAt: ago(14 * MIN), branch: "fix/reconnect-sync", pullRequest: pr(208, "fix(sync): refresh the token before resubscribing", "open", "failing", true) }),
  thread({ id: "t-audit", title: "Add audit log export to CSV", unread: true, updatedAt: ago(22 * MIN), branch: "feat/audit-export", pullRequest: pr(205, "feat(audit): export the audit log as CSV", "open", "passing") }),
  thread({ id: "t-502", title: "Investigate 502s on /api/variables after deploy", updatedAt: ago(3 * HOUR), pullRequest: pr(203, "fix(api): keep-alive timeout above the load balancer's", "open", "none") }),
  thread({ id: "t-slug", title: "Rename org slugs without breaking shared links", updatedAt: ago(5 * HOUR), liveAgents: 1, pullRequest: pr(201, "feat(orgs): slug history with redirects", "open", "running") }),
  thread({ id: "t-vite", title: "Upgrade to Vite 8 and drop the CJS shim", shelf: "snoozed", updatedAt: ago(2 * DAY), pullRequest: pr(188, "chore: Vite 8", "closed", "failing") }),
  thread({ id: "t-docs-dark", title: "Dark mode for the docs site", shelf: "snoozed", updatedAt: ago(5 * DAY) }),
  thread({ id: "t-logs", title: "Enable invocation logs on the Worker", shelf: "settled", updatedAt: ago(3 * DAY), pullRequest: pr(180, "fix(web): Worker invocation logs are on", "merged", "passing") }),
  thread({ id: "t-deploy", title: "Deploy the app to Cloudflare from CI", shelf: "settled", updatedAt: ago(6 * DAY), pullRequest: pr(176, "ci: deploy on merge to main", "merged", "passing") }),
  thread({ id: "t-icons", title: "Unify social icon line weights", shelf: "settled", updatedAt: ago(12 * DAY) }),
  thread({ id: "t-council", title: "Council review: secrets rotation", shelf: "settled", updatedAt: ago(20 * DAY) }),
];

const msg = {
  connection: (state: ConnectionState): HostToPanel => ({ type: "connection", state, versionNotice: null }),
  models: { type: "models", options: MODELS, skills: SKILLS } satisfies HostToPanel,
  defaults: { type: "composer", event: { kind: "defaults", model: OPUS, projectModels: {}, runtimeMode: "full-access" } } satisfies HostToPanel,
} as const;

/** Online, this project open, its threads listed, the model catalog loaded. */
function project(threads: readonly ThreadRowView[] = THREADS, others: readonly ProjectView[] = []): HostToPanel[] {
  return [
    { type: "devtools", enabled: false },
    msg.connection({ kind: "online" }),
    { type: "scope", scope: { kind: "project", project: PROJECT, others } },
    { type: "threads", rows: threads },
    msg.models,
    msg.defaults,
  ];
}

type HeaderInit = Pick<ThreadHeaderView, "id" | "title"> & Partial<ThreadHeaderView>;
const header = (init: HeaderInit): ThreadHeaderView => ({
  projectTitle: PROJECT.title,
  model: OPUS,
  runtimeMode: "full-access",
  interactionMode: "default",
  running: false,
  runStartedAt: null,
  attention: null,
  breadcrumb: [],
  hasEarlier: false,
  pullRequest: null,
  queued: [],
  readOnly: false,
  ...init,
});

/** The project, then a thread opened with these rows in order. */
function open(h: ThreadHeaderView, rows: readonly TranscriptRow[], threads: readonly ThreadRowView[] = THREADS): HostToPanel[] {
  return [...project(threads), { type: "thread", header: h }, { type: "rows", threadId: h.id, patch: { upsert: rows, remove: [], order: rows.map((r) => r.id) } }];
}

/** Answers the Agents button's openFamily with this family. */
const familyReply = (threadId: string, members: readonly FamilyMemberView[]): Reply => ({ on: "openFamily", send: [{ type: "family", threadId, members }] });

/** A small fake screenshot as an SVG data URL, for user message thumbnails. */
function shot(label: string, hue: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="hsl(${hue},30%,14%)"/><rect width="320" height="24" fill="hsl(${hue},40%,24%)"/><rect y="24" width="70" height="176" fill="hsl(${hue},35%,18%)"/><g fill="hsl(${hue},70%,60%)"><rect x="86" y="44" width="150" height="10"/><rect x="86" y="66" width="200" height="10"/><rect x="86" y="88" width="120" height="10"/><rect x="236" y="160" width="68" height="22" rx="3"/></g><text x="8" y="17" font-family="sans-serif" font-size="12" fill="#fff">${label}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

// ---------------------------------------------------------------------------------------------------
// Transcript content

let seq = 0;
const id = (prefix: string) => `${prefix}-${++seq}`;
const at = (minutesAgo: number) => ago(minutesAgo * MIN);

const user = (text: string, init: Partial<Extract<TranscriptRow, { kind: "user" }>> = {}): TranscriptRow => ({ kind: "user", id: id("user"), at: at(30), text, attachments: [], contexts: [], steer: false, ...init });
const assistant = (markdown: string, streaming = false): TranscriptRow => ({ kind: "assistant", id: id("assistant"), at: at(29), markdown, streaming });

const ANSWER_MD = `Found it. On reconnect the client resubscribes before the auth token refreshes, so the first \`env.sync\` after a drop goes out with a stale token. The server answers 401, and the client reads 401 as "logged out" and clears the local cache.

### What changed

1. \`apps/web/src/sync/socket.ts:142\` now awaits \`refreshToken()\` before \`resubscribe()\`.
2. A 401 during reconnect retries once instead of clearing the cache.
3. A test covers the drop, refresh and resume sequence.

\`\`\`ts
export async function reconnect(socket: SyncSocket): Promise<void> {
  const token = await refreshToken();
  socket.setAuth(token);
  await socket.resubscribe({ since: socket.lastSeq });
}
\`\`\`

| Case | Before | After |
| --- | --- | --- |
| Drop under 30s | cache cleared | resumes from \`lastSeq\` |
| Token expired | 401 loop | refresh, then resume |
| Server restart | full resync | full resync |

- [x] Unit test for reconnect ordering
- [x] Manual check with network throttling in Chrome
- [ ] Run the e2e suite against staging

> The retry is capped at one attempt, so a revoked token still logs the user out.

Full change in [socket.ts](apps/web/src/sync/socket.ts#L142); the test is \`apps/web/src/sync/socket.test.ts\`. Docs: https://docs.envpilot.dev/sync`;

const STREAMING_MD = `I'll move the webhook handlers into Convex actions so they run next to the data they write.

Plan for the handler:

\`\`\`ts
export const stripeWebhook = httpAction(async (ctx, request) => {
  const signature = request.headers.get("stripe-signature");
  if (!signature) return new Response("missing signature", { status: 400 });
  const event = await verifyStripeEvent(await request.text(), signature);
  switch (event.type) {
    case "invoice.paid":
      await ctx.runMutation(internal.billing.markPaid, {`;

const REASONING_TEXT = `The 401 only shows up after a network drop, never on a cold start. That points at the reconnect path rather than login. socket.ts calls resubscribe() from the "open" handler, and refreshToken() is scheduled from the same handler but not awaited, so the order depends on timing. Under throttling the subscribe wins almost every time. I should check whether the server sends 401 or 403 for an expired token, because the client only clears the cache on 401.`;

const LONG_USER = `The env sync is flaky again after reconnects. Steps I can reproduce every time:

1. Open the dashboard for any org with more than 50 variables
2. Turn on "Offline" in Chrome devtools for about 20 seconds
3. Turn it back off
4. The variables table flashes empty, then shows a "Signed out" toast, then reloads everything

What I expect: it should resume from where it left off, no toast, no full reload.

What I already checked:
- It is not the service worker; disabling it changes nothing
- It happens on Safari too, so not a Chrome thing
- The server logs show a 401 for env.sync right after the reconnect, then a 200 a second later
- It started after we moved token refresh into the socket layer (PR #171)

Please find the root cause, fix it properly (no retries papering over it), add a test for the reconnect order, and keep the change small. If the fix needs a server change too, tell me before making it. I'd also like a short note in docs/sync.md about the reconnect sequence so nobody reintroduces this.`;

const cmd = (command: string, init: Partial<Extract<WorkEntryView, { kind: "command" }>> = {}): WorkEntryView => ({
  kind: "command",
  id: id("cmd"),
  command,
  status: "done",
  exitCode: 0,
  durationMs: 2400,
  outputTail: null,
  ...init,
});
const edit = (path: string, additions: number, deletions: number, status: WorkEntryView["status"] = "done"): WorkEntryView => ({ kind: "edit", id: id("edit"), path: `${ROOT}/${path}`, additions, deletions, status });
const read = (paths: readonly string[], status: WorkEntryView["status"] = "done"): WorkEntryView => ({ kind: "read", id: id("read"), paths: paths.map((p) => `${ROOT}/${p}`), status });

type WorkRow = Extract<TranscriptRow, { kind: "work" }>;
type WorkInit = Partial<Omit<WorkRow, "kind" | "summary">> & Pick<WorkRow, "entries">;
/** A work group; its one-line summary comes from the host's own wording (never hard-coded here). */
const work = (init: WorkInit): TranscriptRow => ({ kind: "work", id: id("work"), at: at(28), status: "done", durationMs: 48 * SEC, ...init, summary: workSummary(init.entries) });

/** A recorded row with its work summary recomputed, so the fixture follows the current wording. */
const restage = (row: TranscriptRow): TranscriptRow => (row.kind === "work" ? { ...row, summary: workSummary(row.entries) } : row);

const TEST_OUTPUT_FAIL = `> envpilot@1.14.0 test
> vitest run apps/web/src/sync

 RUN  v3.2.4 /Users/prometheus/code/envpilot

 ✓ apps/web/src/sync/queue.test.ts (12 tests) 41ms
 ❯ apps/web/src/sync/socket.test.ts (6 tests | 1 failed) 112ms
   × reconnect > refreshes the token before resubscribing
     → expected "resubscribe" to be called after "refreshToken"

 Test Files  1 failed | 1 passed (2)
      Tests  1 failed | 17 passed (18)
   Duration  1.84s`;

const LIVE_OUTPUT = `> envpilot@1.14.0 build
> turbo run build --filter=web

• Packages in scope: web
• Running build in 1 packages
web:build: vite v8.0.2 building for production...
web:build: transforming (812) src/routes/billing/webhooks.tsx
web:build: ✓ 1204 modules transformed.
web:build: rendering chunks (14)...`;

// ---------------------------------------------------------------------------------------------------
// Agents

type CardInit = Pick<AgentCardView, "id" | "title" | "status"> & Partial<AgentCardView>;
const card = (init: CardInit): AgentCardView => ({ kind: "subagent", model: OPUS, agentType: null, line: null, startedAt: ago(90 * SEC), completedAt: null, childThreadId: null, ...init });
const agents = (cards: readonly AgentCardView[]): TranscriptRow => ({ kind: "agents", id: id("agents"), at: at(5), cards });

const FAMILY: readonly FamilyMemberView[] = [
  { id: "t-billing", title: "Migrate billing webhooks to Convex actions", role: "orchestrator", depth: 0, status: "running", model: OPUS, startedAt: ago(14 * MIN), completedAt: null, current: true },
  { id: "c-explore", title: "Find every Stripe webhook handler", role: "subagent", depth: 1, status: "done", model: SONNET, startedAt: ago(13 * MIN), completedAt: ago(12 * MIN), current: false },
  { id: "c-plan", title: "Plan the Convex action layout", role: "subagent", depth: 1, status: "running", model: OPUS, startedAt: ago(4 * MIN), completedAt: null, current: false },
  { id: "c-codex", title: "Port invoice handlers to Convex", role: "delegated", depth: 1, status: "running", model: CODEX, startedAt: ago(6 * MIN), completedAt: null, current: false },
  { id: "c-tests", title: "Write webhook replay tests", role: "subagent", depth: 2, status: "waiting", model: SONNET, startedAt: ago(2 * MIN), completedAt: null, current: false },
  { id: "c-glm", title: "Council review: GLM 5.3 Flash", role: "delegated", depth: 1, status: "done", model: GLM, startedAt: ago(30 * MIN), completedAt: ago(24 * MIN), current: false },
  { id: "c-ds", title: "Council review: DeepSeek V4.1 Flash", role: "delegated", depth: 1, status: "failed", model: DEEPSEEK, startedAt: ago(30 * MIN), completedAt: ago(27 * MIN), current: false },
  { id: "c-fork", title: "Fork: try Stripe Billing Portal instead", role: "fork", depth: 1, status: "stopped", model: OPUS, startedAt: ago(50 * MIN), completedAt: ago(45 * MIN), current: false },
];

// ---------------------------------------------------------------------------------------------------
// Shared thread setups

const SYNC = header({ id: "t-sync", title: "Fix flaky env sync on reconnect", pullRequest: pr(208, "fix(sync): refresh the token before resubscribing", "open", "failing", true) });

const RUNNING_ROWS: readonly TranscriptRow[] = [
  user("Move the Stripe webhook handlers to Convex actions. Keep the signature check and add replay tests.", { contexts: [{ kind: "skill", label: "convex-expert" }] }),
  { kind: "reasoning", id: id("reasoning"), at: at(14), text: "There are four handlers under apps/api/src/webhooks. Two of them write to the same invoice table.", durationMs: 9 * SEC, streaming: false },
  work({ entries: [read(["apps/api/src/webhooks/stripe.ts", "apps/api/src/webhooks/invoice.ts"]), { kind: "search", id: id("search"), query: "stripe.webhooks.constructEvent", web: false, status: "done" }, read(["convex/billing.ts", "convex/schema.ts"])], durationMs: 31 * SEC }),
  agents([
    card({ id: "a-explore", title: "Find every Stripe webhook handler", status: "done", agentType: "Explore", model: SONNET, line: "4 handlers in apps/api/src/webhooks, 2 share the invoice table", startedAt: ago(13 * MIN), completedAt: ago(12 * MIN) }),
    card({ id: "a-plan", title: "Plan the Convex action layout", status: "running", agentType: "Plan", line: "Comparing httpAction per event vs one router", startedAt: ago(4 * MIN), canStop: true }),
    card({ id: "a-codex", kind: "delegated", title: "Port invoice handlers to Convex", status: "running", model: CODEX, line: "Editing convex/billing.ts", startedAt: ago(6 * MIN), childThreadId: "c-codex" }),
  ]),
  work({
    status: "running",
    durationMs: null,
    entries: [edit("convex/http.ts", 24, 3), edit("convex/billing.ts", 61, 0), cmd("pnpm build --filter=web", { status: "running", exitCode: null, durationMs: null, outputTail: LIVE_OUTPUT })],
  }),
];
const RUNNING_ID = RUNNING_ROWS[4]?.kind === "work" ? (RUNNING_ROWS[4].entries[2]?.id ?? "") : "";
const RUNNING = header({ id: "t-billing", title: "Migrate billing webhooks to Convex actions", running: true, runStartedAt: ago(14 * MIN + 12 * SEC), pullRequest: pr(212, "feat(billing): Stripe webhooks run as Convex actions", "draft", "running") });
const RUNNING_REPLIES: readonly Reply[] = [
  familyReply("t-billing", FAMILY),
  { on: "watchCommandOutput", send: [{ type: "commandOutput", itemId: RUNNING_ID, mode: "replace", text: `${LIVE_OUTPUT}\nweb:build: computing gzip size...\nweb:build: dist/assets/index-4f2a1c.js  412.38 kB │ gzip: 128.04 kB`, truncated: false, running: true }] },
];

/** A short idle thread for composer scenarios. */
const SMALL_ROWS: readonly TranscriptRow[] = [
  user("Why does the audit export time out for orgs with more than 10k events?"),
  assistant("The export builds the whole CSV in memory inside one Convex action, which hits the 10 minute limit around 12k events. I switched it to paginate 1,000 rows at a time and stream into file storage. Exports of 50k events now finish in about 40 seconds."),
  { kind: "turn", id: id("turn"), at: at(20), runId: "run-audit", durationMs: 4 * MIN + 12 * SEC, filesChanged: 3, interrupted: false, diffable: true },
];
const AUDIT = header({ id: "t-audit", title: "Add audit log export to CSV", pullRequest: pr(205, "feat(audit): export the audit log as CSV", "open", "passing") });

const CARD_ROWS = {
  approvalPending: { kind: "approval", id: id("approval"), at: at(2), requestId: "req-1", title: "Run a command", detail: "stripe keys roll sk_test_51Nx...Qa --env staging\nwrangler secret put STRIPE_SECRET_KEY --env staging", status: "pending", options: [
    { decision: "accept", label: "Allow once" },
    { decision: "acceptForSession", label: "Allow this session" },
    { decision: "acceptAlways", label: "Always allow" },
    { decision: "decline", label: "Deny" },
  ] },
  approvalDefault: { kind: "approval", id: id("approval"), at: at(2), requestId: "req-2", title: "Edit apps/api/wrangler.toml", detail: null, status: "pending" },
  approved: { kind: "approval", id: id("approval"), at: at(8), requestId: "req-3", title: "Run pnpm db:migrate --env staging", detail: "pnpm db:migrate --env staging", status: "approved" },
  denied: { kind: "approval", id: id("approval"), at: at(7), requestId: "req-4", title: "Delete apps/api/.env.production", detail: "rm apps/api/.env.production", status: "denied" },
  expired: { kind: "approval", id: id("approval"), at: at(6), requestId: "req-5", title: "Push to origin/main", detail: "git push origin HEAD:main", status: "expired" },
} as const satisfies Record<string, TranscriptRow>;

const QUESTION_SINGLE: TranscriptRow = {
  kind: "question",
  id: id("question"),
  at: at(3),
  requestId: "req-q1",
  status: "pending",
  answers: null,
  questions: [
    {
      id: "layout",
      header: "Layout",
      question: "Which layout should the pricing page use?",
      multiSelect: false,
      options: [
        { label: "Three columns", description: "Free, Team, Enterprise side by side, Team highlighted" },
        { label: "Toggle + two cards", description: "Monthly/yearly toggle above Team and Enterprise; Free as a text link" },
        { label: "Comparison table", description: "One dense table with every feature row" },
      ],
    },
  ],
};

const QUESTION_MULTI: TranscriptRow = {
  kind: "question",
  id: id("question"),
  at: at(3),
  requestId: "req-q2",
  status: "pending",
  answers: null,
  questions: [
    {
      id: "targets",
      header: "Targets",
      question: "Which environments should the rotated key go to?",
      multiSelect: true,
      options: [
        { label: "staging", description: null },
        { label: "preview", description: "Every open PR's preview deploy" },
        { label: "production", description: "Needs a maintenance window" },
      ],
    },
    { id: "notify", header: "Notify", question: "Who should get the rotation notice?", multiSelect: false, allowCustom: true, options: [{ label: "#eng-security", description: null }, { label: "Nobody", description: null }] },
  ],
};

const QUESTION_ANSWERED: TranscriptRow = {
  kind: "question",
  id: id("question"),
  at: at(12),
  requestId: "req-q3",
  status: "answered",
  answers: { db: "Convex", auth: "better-auth" },
  questions: [
    { id: "db", header: "Database", question: "Where should the audit events live?", multiSelect: false, options: [{ label: "Convex", description: null }, { label: "Postgres", description: null }] },
    { id: "auth", header: "Auth", question: "Which auth library?", multiSelect: false, options: [{ label: "Clerk", description: null }, { label: "better-auth", description: null }] },
  ],
};
const QUESTION_EXPIRED: TranscriptRow = { ...QUESTION_SINGLE, id: id("question"), requestId: "req-q4", status: "expired" };

const SECRET_PENDING: TranscriptRow = {
  kind: "secret",
  id: id("secret"),
  at: at(2),
  requestId: "req-s1",
  title: "Sentry credentials",
  status: "pending",
  reason: "The API worker needs a **DSN** to send errors and an **auth token** to upload source maps during `pnpm deploy`.",
  link: "https://sentry.io/settings/envpilot/projects/api-worker/keys/",
  fields: [
    { name: "dsn", label: "SENTRY_DSN", secret: false },
    { name: "token", label: "SENTRY_AUTH_TOKEN", secret: true },
  ],
};
const SECRET_ANSWERED: TranscriptRow = { kind: "secret", id: id("secret"), at: at(10), requestId: "req-s2", title: "Stripe test key", status: "answered", fields: [{ name: "secret", label: "Stripe test key", secret: true }] };
const SECRET_ENDED: TranscriptRow = { kind: "secret", id: id("secret"), at: at(9), requestId: "req-s3", title: "Cloudflare API token", status: "ended", fields: [{ name: "secret", label: "Cloudflare API token", secret: true }] };

const PLAN_MD = `## Move webhooks to Convex

1. **Router.** One \`httpAction\` at \`/stripe/webhook\` verifies the signature and dispatches by \`event.type\`.
2. **Handlers.** \`invoice.paid\`, \`invoice.payment_failed\`, \`customer.subscription.updated\` become internal mutations in \`convex/billing.ts\`.
3. **Idempotency.** Store \`event.id\` in a \`stripeEvents\` table; skip duplicates.
4. **Cutover.** Point the Stripe endpoint at Convex, keep the old Worker route returning 410 for a week.
5. **Tests.** Replay the 40 recorded events from \`fixtures/stripe/\` against the router.

Risks: the old handler retries on 5xx; Convex returns 500 on a thrown mutation, so a bug would cause Stripe retries. The idempotency table covers that.`;

const PLAN_PROPOSED: TranscriptRow = { kind: "plan", id: id("plan"), at: at(4), planId: "plan-1", title: "Plan", markdown: PLAN_MD, accepted: false };
const PLAN_ACCEPTED: TranscriptRow = { kind: "plan", id: id("plan"), at: at(30), planId: "plan-0", title: "Plan", markdown: "Paginate the export 1,000 rows at a time and stream into file storage; return a download URL when done.", accepted: true };
const PLAN_STEPS: TranscriptRow = {
  kind: "plan",
  id: id("plan"),
  at: at(3),
  planId: "todo-1",
  title: "To-do",
  markdown: "",
  accepted: false,
  steps: [
    { text: "Add the stripeEvents table and index", status: "completed" },
    { text: "Write the webhook router httpAction", status: "completed" },
    { text: "Port invoice.paid and invoice.payment_failed", status: "running" },
    { text: "Port customer.subscription.updated", status: "pending" },
    { text: "Replay recorded events in tests", status: "pending" },
  ],
};
const PLAN_STREAMING: TranscriptRow = { kind: "plan", id: id("plan"), at: at(1), planId: "plan-2", title: "Plan", markdown: "## Rotate the key\n\n1. Roll the staging key with the Stripe CLI\n2. Write it to", accepted: false, streaming: true };

// ---------------------------------------------------------------------------------------------------
// Scenarios

const RECORDED_PATH = new URL("./fixtures/recorded-thread.json", import.meta.url);
/**
 * The real busy thread recorded by test/live/panel.cjs, with work summaries recomputed and headers given
 * `attention: null` (the recording predates the field), plus the model catalog (the recording has none).
 */
const RECORDED: readonly HostToPanel[] = [
  ...(JSON.parse(readFileSync(RECORDED_PATH, "utf8")) as readonly HostToPanel[]).map((m): HostToPanel => {
    if (m.type === "rows") return { ...m, patch: { ...m.patch, upsert: m.patch.upsert.map(restage) } };
    if (m.type === "thread" && m.header !== null) return { ...m, header: { ...m.header, attention: m.header.attention ?? null } };
    return m;
  }),
  msg.models,
  msg.defaults,
];

const base: readonly Scenario[] = [
  // Connection and folder states
  {
    name: "connect-unpaired",
    shows: "No token yet: the Connect empty state.",
    look: "Plug icon, one line of copy, a single primary Connect button, centered.",
    messages: [msg.connection({ kind: "unpaired" }), { type: "scope", scope: { kind: "loading" } }],
  },
  {
    name: "loading",
    shows: "Connected, project scope still loading.",
    look: "Loading state: icon and 'Loading threads...'. Is the icon animated or static? Does it read as progress?",
    messages: [msg.connection({ kind: "connecting" }), { type: "scope", scope: { kind: "loading" } }],
  },
  {
    name: "offline-banner",
    shows: "Server dropped: offline banner over the (stale) thread list.",
    look: "Warning banner with reason, retry countdown and 'Retry now'; list still usable below.",
    messages: [...project(), msg.connection({ kind: "offline", message: "Lost connection to localhost:3773", retryInSec: 8 })],
  },
  {
    name: "error-banner",
    shows: "A host error shown as a dismissible banner over the thread list.",
    look: "Error color, dismiss button, long text wrapping.",
    messages: [...project(), { type: "error", message: "Couldn't open thread: orchestration.getThread timed out after 15s. Check that the T3 server is running." }],
  },
  {
    name: "not-a-project",
    shows: "Open folder isn't a T3 project: offer to add it.",
    look: "Folder name in the copy, 'Add to T3' primary button.",
    messages: [msg.connection({ kind: "online" }), { type: "scope", scope: { kind: "notAProject", folderName: "luma-cash", folderPath: "/Users/prometheus/code/luma-cash" } }],
  },
  {
    name: "no-folder",
    shows: "No folder open in the editor.",
    look: "Empty state copy and icon; no dead-end (is there any action?).",
    messages: [msg.connection({ kind: "online" }), { type: "scope", scope: { kind: "noFolder" } }],
  },

  // Thread list
  {
    name: "threads-mixed",
    shows: "Thread list with every status (running, approval, question, key needed, failed, unread done, idle), live agent counts, PR chips in every state, project switcher.",
    look: "Status icon + word for each row, never color alone; unread row distinguishable?; PR chips (draft/running, open failing, open passing, open no checks, open running) legible; shelves folded at the bottom.",
    messages: project(THREADS, OTHER_PROJECTS),
  },
  {
    name: "threads-shelves-open",
    shows: "Snoozed and Settled shelves expanded (closed and merged PR chips).",
    look: "Shelf headers with counts, nested rows indentation, merged/closed chips.",
    messages: project(),
    actions: [{ click: ".shelf > button", all: true }],
  },
  {
    name: "threads-search-empty",
    shows: "Search with no matches.",
    look: "'No threads match.' message; search field state.",
    messages: project(),
    actions: [{ fill: ".search input", value: "kubernetes" }],
  },
  {
    name: "threads-search-hits",
    shows: "Search with matches, including rows from folded shelves.",
    look: "Shelves auto-expand while searching; matched rows only.",
    messages: project(),
    actions: [{ fill: ".search input", value: "de" }],
  },
  {
    name: "threads-empty-project",
    shows: "A project with no threads yet.",
    look: "Empty copy under the new-thread composer; does the page feel finished?",
    messages: project([]),
  },

  // Thread, real
  {
    name: "thread-recorded",
    shows: "A real busy thread recorded from the live server (reasoning, assistant text, many work groups, turns, notices; still running).",
    look: "Density and rhythm of a long real transcript; 'Load earlier turns'; running work group at the bottom; header spinner.",
    messages: RECORDED,
  },

  // Thread, every row kind
  {
    name: "rows-user",
    shows: "User messages: images, context chips of every kind, a long folded text, a steer marker.",
    look: "Bubble alignment, thumbnails, chip icons, 'Show more' fold, Steer label.",
    messages: open(SYNC, [
      user(LONG_USER, { contexts: [{ kind: "file", label: "socket.ts", path: `${ROOT}/apps/web/src/sync/socket.ts` }, { kind: "thread", label: "Token refresh in the socket layer", threadId: "t-logs" }] }),
      user("This is what the table looks like after the reconnect:", {
        attachments: [
          { id: "img-1", name: "variables-empty.png", mimeType: "image/png", kind: "image", url: shot("variables-empty.png", 212) },
          { id: "img-2", name: "signed-out-toast.png", mimeType: "image/png", kind: "image", url: shot("signed-out-toast.png", 350) },
          { id: "img-3", name: "network-tab.png", mimeType: "image/png", kind: "image", url: null },
        ],
        contexts: [
          { kind: "skill", label: "principle-fix-root-causes" },
          { kind: "selection", label: "socket.ts:130-158", path: "apps/web/src/sync/socket.ts" },
          { kind: "terminal", label: "pnpm test output" },
          { kind: "other", label: "PR #171" },
        ],
      }),
      user("Actually don't touch the server, keep the fix client-side only.", { steer: true }),
    ]),
  },
  {
    name: "rows-assistant",
    shows: "Complete assistant markdown: headings, ordered list, code block, table, task list, quote, file links, a URL.",
    look: "Code block bar (lang, insert, copy), table borders and overflow, task checkboxes, file-path links vs real links.",
    messages: open(SYNC, [user("What was causing it?"), assistant(ANSWER_MD)]),
  },
  {
    name: "rows-streaming",
    shows: "Streaming: reasoning still thinking, assistant markdown mid code block.",
    look: "Any visual cue that the assistant text is still streaming? Unclosed code block rendering; 'Thinking' spinner.",
    messages: open({ ...RUNNING, queued: [] }, [
      user("Start the migration."),
      { kind: "reasoning", id: id("reasoning"), at: at(1), text: "The router should verify the signature before parsing JSON, since Stripe signs the raw body.", durationMs: null, streaming: true },
      assistant(STREAMING_MD, true),
    ]),
  },
  {
    name: "rows-reasoning",
    shows: "Reasoning rows: folded 'Thought for 41s', one expanded by click, a short 'Thought'.",
    look: "Fold line weight, expanded reasoning text style (muted, readable).",
    messages: open(SYNC, [
      user("Why only after reconnects?"),
      { kind: "reasoning", id: "r-open", at: at(10), text: REASONING_TEXT, durationMs: 41 * SEC, streaming: false },
      assistant("It's an ordering bug in the reconnect handler; details below."),
      { kind: "reasoning", id: id("reasoning"), at: at(9), text: "Check the 401 vs 403 path.", durationMs: 600, streaming: false },
      { kind: "reasoning", id: id("reasoning"), at: at(8), text: "Server answers 401 for expired tokens and 403 for revoked ones.", durationMs: 12 * SEC, streaming: false },
    ]),
    actions: [{ click: ".reasoning .fold-line" }],
  },
  {
    name: "rows-work-running",
    shows: "A running work group, expanded, with a live command streaming output.",
    look: "Spinner on the group and the command, output block height/scroll, 'Waiting for output' vs streamed text, actions under output.",
    messages: open(RUNNING, RUNNING_ROWS),
    replies: RUNNING_REPLIES,
  },
  {
    name: "rows-work-done-failed",
    shows: "A done work group (folded), a failed one (open, red) with a failing command expanded to its output.",
    look: "Failed styling, exit code badge, durations, output readability.",
    messages: open(SYNC, [
      work({ entries: [cmd("pnpm install"), edit("apps/web/src/sync/socket.ts", 14, 6), edit("apps/web/src/sync/socket.test.ts", 48, 0)], durationMs: 1 * MIN + 12 * SEC }),
      assistant("Running the sync tests."),
      work({
        status: "failed",
        durationMs: 9 * SEC,
        entries: [cmd("pnpm lint --filter=web", { durationMs: 4100 }), cmd("pnpm vitest run apps/web/src/sync", { id: "cmd-fail", status: "failed", exitCode: 1, durationMs: 4300, outputTail: TEST_OUTPUT_FAIL })],
      }),
    ]),
    actions: [{ click: ".command .entry", text: "vitest" }],
  },
  {
    name: "rows-work-entries",
    shows: "Every work entry kind in one open group: command (with title, open, Full output), edit, multi-file read, search, web search, tool, thought (open), running read.",
    look: "Icon per kind, verb + main + dim columns, truncation of long paths, +/- colors.",
    messages: open(SYNC, [
      work({
        status: "running",
        defaultOpen: true,
        durationMs: 3 * MIN + 4 * SEC,
        entries: [
          { kind: "thought", id: "th-1", text: "socket.ts owns both the refresh timer and the subscribe call; the fix belongs there, not in the API client.", durationMs: 7 * SEC, status: "done" },
          read(["apps/web/src/sync/socket.ts", "apps/web/src/sync/queue.ts", "apps/web/src/auth/token.ts"]),
          { kind: "search", id: id("search"), query: "resubscribe\\(", web: false, status: "done" },
          { kind: "search", id: id("search"), query: "websocket 401 vs 403 expired token best practice", web: true, status: "done" },
          edit("apps/web/src/sync/socket.ts", 14, 6),
          edit("apps/web/src/sync/socket.test.ts", 48, 0),
          edit("docs/sync.md", 12, 1),
          cmd("pnpm vitest run apps/web/src/sync --reporter=dot", { id: "cmd-titled", title: "Run the sync tests", outputTail: " ✓ 18 tests passed (2 files) in 1.62s", durationMs: 3200 }),
          cmd("git diff --stat", { outputOmitted: true, durationMs: 300 }),
          { kind: "tool", id: id("tool"), title: "EnvPilot: get_variables", detail: "project=envpilot env=staging", status: "done" },
          { kind: "tool", id: id("tool"), title: "Sentry: search_issues", detail: null, status: "failed" },
          read(["/Users/prometheus/code/envpilot/apps/web/src/routes/orgs/$orgSlug/variables/index.tsx"], "running"),
        ],
      }),
    ]),
    actions: [{ click: ".thought .entry" }, { click: ".command .entry", text: "Run the sync tests" }],
  },
  {
    name: "rows-turns",
    shows: "Turn summaries: normal (files changed, Open diff, folded steps), interrupted, failed (opens its steps).",
    look: "'Worked for', 'Stopped after', 'Failed after' wording; fork/side-chat icons; failed turn shows its steps.",
    messages: open(SYNC, [
      user("Fix the reconnect order."),
      work({ id: "f-1", at: at(40), entries: [cmd("pnpm test")], durationMs: 3 * MIN }),
      { kind: "assistant", id: "f-2", at: at(39), markdown: "Fixed; the token refreshes before the resubscribe now.", streaming: false },
      { kind: "turn", id: id("turn"), at: at(39), runId: "run-1", durationMs: 4 * MIN + 12 * SEC, filesChanged: 3, interrupted: false, diffable: true, foldedIds: ["f-1", "f-2"] },
      user("Also add a docs note."),
      work({ entries: [edit("docs/sync.md", 12, 1, "done")], durationMs: 20 * SEC }),
      { kind: "turn", id: id("turn"), at: at(30), runId: "run-2", durationMs: 31 * SEC, filesChanged: 1, interrupted: true },
      user("Run the e2e suite against staging."),
      work({ id: "f-3", at: at(20), status: "failed", entries: [cmd("pnpm e2e --env staging", { status: "failed", exitCode: 1, outputTail: "Error: STAGING_BASE_URL is not set" })], durationMs: 6 * SEC }),
      { kind: "notice", id: "f-4", at: at(20), tone: "error", text: "Provider error: the run ended without a final message." },
      { kind: "turn", id: id("turn"), at: at(20), runId: "run-3", durationMs: 7 * SEC, filesChanged: 0, interrupted: false, failed: true, foldedIds: ["f-3", "f-4"] },
    ]),
  },

  // Cards
  {
    name: "cards-approval-pending",
    shows: "Approval cards pending: one with four options and a command detail, one with default Allow/Deny.",
    look: "Shield title, detail block, button hierarchy (primary vs secondary), wrapping of four buttons.",
    messages: open(header({ id: "t-rotate", title: "Rotate the leaked Stripe key in staging", running: true, runStartedAt: ago(3 * MIN), attention: "approval" }), [user("Rotate the Stripe key that leaked in the staging logs."), CARD_ROWS.approvalPending, CARD_ROWS.approvalDefault]),
  },
  {
    name: "cards-approval-resolved",
    shows: "Approval cards after the fact: allowed, denied, expired.",
    look: "Status line icon + word, muted card once resolved.",
    messages: open(header({ id: "t-rotate", title: "Rotate the leaked Stripe key in staging" }), [CARD_ROWS.approved, CARD_ROWS.denied, CARD_ROWS.expired]),
  },
  {
    name: "cards-question-single",
    shows: "A pending single-select question with option descriptions.",
    look: "Number keys, option label vs description, disabled Answer until picked.",
    messages: open(header({ id: "t-pricing", title: "Pick a layout for the new pricing page", running: true, runStartedAt: ago(6 * MIN), attention: "question" }), [user("Redesign the pricing page."), QUESTION_SINGLE]),
  },
  {
    name: "cards-question-multi",
    shows: "Two questions: multi-select with two options picked, and one answered with a typed custom answer.",
    look: "Picked state, custom answer field, Answer enabled.",
    messages: open(header({ id: "t-rotate", title: "Rotate the leaked Stripe key in staging", running: true, runStartedAt: ago(3 * MIN), attention: "question" }), [QUESTION_MULTI]),
    actions: [{ click: ".option", text: "staging" }, { click: ".option", text: "preview" }, { fill: ".question-card .field", value: "#eng-security and @oncall" }],
  },
  {
    name: "cards-question-answered",
    shows: "Questions answered (two answers) and one expired.",
    look: "Answer line with check, expired wording, done card styling.",
    messages: open(header({ id: "t-pricing", title: "Pick a layout for the new pricing page" }), [QUESTION_ANSWERED, QUESTION_EXPIRED]),
  },
  {
    name: "cards-secret",
    shows: "Secret request pending (markdown reason, link, two fields) plus saved and closed ones.",
    look: "Masked vs plain field, link host, Save disabled until filled, resolved states.",
    messages: open(header({ id: "t-sentry", title: "Connect Sentry to the API worker", running: true, runStartedAt: ago(9 * MIN), attention: "key needed" }), [SECRET_ANSWERED, SECRET_ENDED, user("Wire Sentry into the API worker."), SECRET_PENDING]),
    actions: [{ fill: ".secret-field input", value: "https://3f9a1c@o4508.ingest.sentry.io/4508123" }],
  },
  {
    name: "cards-plan-proposed",
    shows: "A proposed plan with the 'Implement plan' button (plan mode on).",
    look: "Plan card typography, numbered list with bold leads, primary action placement.",
    messages: open(header({ id: "t-billing", title: "Migrate billing webhooks to Convex actions", interactionMode: "plan" }), [user("Plan the move of the Stripe webhooks to Convex. Don't change code yet."), PLAN_PROPOSED]),
  },
  {
    name: "cards-plan-steps",
    shows: "An accepted plan, a to-do checklist with completed/running/pending steps, and a plan still streaming.",
    look: "Accepted badge, step icons and states, no Implement button while streaming.",
    messages: open(header({ id: "t-billing", title: "Migrate billing webhooks to Convex actions", running: true, runStartedAt: ago(8 * MIN) }), [PLAN_ACCEPTED, PLAN_STEPS, PLAN_STREAMING]),
  },

  // Dividers and other rows
  {
    name: "rows-dividers-notices",
    shows: "Every divider icon (compaction, model, handoff, fork, interrupt, info), notices (info, warning, error), an unknown row.",
    look: "Divider rule and icon alignment, notice tones, the unknown item's neutral look.",
    messages: open(SYNC, [
      { kind: "divider", id: id("divider"), at: at(50), icon: "compaction", text: "Context compacted: 182k tokens summarized" },
      { kind: "divider", id: id("divider"), at: at(45), icon: "model", text: "Switched to GPT-5.5 Codex" },
      { kind: "divider", id: id("divider"), at: at(40), icon: "handoff", text: "Handed off from Opus 5.5 to GPT-5.5 Codex" },
      { kind: "divider", id: id("divider"), at: at(35), icon: "fork", text: "Forked from 'Fix flaky env sync on reconnect'" },
      { kind: "divider", id: id("divider"), at: at(30), icon: "interrupt", text: "Run stopped by you" },
      { kind: "divider", id: id("divider"), at: at(25), icon: "info", text: "Worktree created at ~/.t3/worktrees/envpilot/fix-reconnect-sync" },
      { kind: "notice", id: id("notice"), at: at(20), tone: "info", text: "Checkpoint saved. Open diff compares against it." },
      { kind: "notice", id: id("notice"), at: at(15), tone: "warning", text: "Rate limited by the provider; retrying in 20s." },
      { kind: "notice", id: id("notice"), at: at(10), tone: "error", text: "Provider error: 529 overloaded. The turn ended early." },
      { kind: "unknown", id: id("unknown"), at: at(5), itemType: "mcp_elicitation" },
    ]),
  },

  // Agents
  {
    name: "agents-single",
    shows: "One subagent running, with Stop and a live progress line.",
    look: "Monogram, title, elapsed timer, type + model, Stop button.",
    messages: open(RUNNING, [
      user("Find every place we read STRIPE_SECRET_KEY."),
      agents([card({ id: "a-solo", title: "Find every STRIPE_SECRET_KEY read", status: "running", agentType: "Explore", model: SONNET, line: "Searching apps/api and convex/ for env reads", startedAt: ago(47 * SEC), canStop: true })]),
    ]),
    replies: [familyReply("t-billing", FAMILY)],
  },
  {
    name: "agents-group-mixed",
    shows: "A group of 3 subagents with mixed statuses (running, needs input, done), open while live.",
    look: "Group header noun + summary ('1 running · 1 needs input'), card status icons, open-child chevrons.",
    messages: open(RUNNING, [
      user("Port the handlers in parallel."),
      agents([
        card({ id: "g-1", title: "Port invoice.paid", status: "running", agentType: "general-purpose", line: "Editing convex/billing.ts", startedAt: ago(2 * MIN + 5 * SEC), canStop: true }),
        card({ id: "g-2", title: "Port customer.subscription.updated", status: "waiting", agentType: "general-purpose", model: SONNET, line: "Waiting for approval to edit convex/schema.ts", startedAt: ago(3 * MIN), childThreadId: "c-tests" }),
        card({ id: "g-3", title: "Port invoice.payment_failed", status: "done", agentType: "general-purpose", model: SONNET, line: "Ported; 6 replay tests pass", startedAt: ago(5 * MIN), completedAt: ago(1 * MIN) }),
      ]),
    ]),
    replies: [familyReply("t-billing", FAMILY)],
  },
  {
    name: "agents-council",
    shows: "A council of two reviewers done with findings (group expanded by click).",
    look: "'2 reviewers · 7 findings', findings badges, reviewer result lines, provider monograms.",
    messages: open(header({ id: "t-council", title: "Council review: secrets rotation", pullRequest: pr(214, "feat(secrets): scheduled rotation", "open", "passing") }), [
      user("Run the council on this branch."),
      agents([
        card({ id: "cr-1", kind: "delegated", title: "Council review: GLM 5.3 Flash", status: "done", model: GLM, line: "4 findings: 1 security (token logged on retry), 2 bugs, 1 type", startedAt: ago(9 * MIN), completedAt: ago(4 * MIN), childThreadId: "c-glm", findings: 4 }),
        card({ id: "cr-2", kind: "delegated", title: "Council review: DeepSeek V4.1 Flash", status: "done", model: DEEPSEEK, line: "3 findings: missing await in rotate(), unbounded retry, any in schedule.ts", startedAt: ago(9 * MIN), completedAt: ago(3 * MIN), childThreadId: "c-ds", findings: 3 }),
      ]),
      assistant("Both reviewers are done. 5 of the 7 findings are real; fixing them now and dismissing the other 2 with reasons."),
    ]),
    actions: [{ click: ".agents-head" }],
  },
  {
    name: "agents-delegated-stopped-failed",
    shows: "Single cards: a delegated thread done, a stopped subagent, a failed subagent, a queued one.",
    look: "Distinct icons and words per status; failed result line; queued with no timer.",
    messages: open(RUNNING, [
      agents([card({ id: "d-1", kind: "delegated", title: "Port invoice handlers to Convex", status: "done", model: CODEX, line: "Opened PR #213 with 4 handlers ported", startedAt: ago(20 * MIN), completedAt: ago(8 * MIN), childThreadId: "c-codex" })]),
      agents([card({ id: "d-2", title: "Benchmark webhook latency", status: "stopped", agentType: "general-purpose", line: "Stopped by you", startedAt: ago(10 * MIN), completedAt: ago(9 * MIN) })]),
      agents([card({ id: "d-3", title: "Generate Stripe fixtures", status: "failed", agentType: "general-purpose", model: SONNET, line: "stripe fixtures failed: STRIPE_API_KEY is not set", startedAt: ago(7 * MIN), completedAt: ago(6 * MIN) })]),
      agents([card({ id: "d-4", kind: "delegated", title: "Update the billing docs", status: "queued", model: GLM, line: null, startedAt: null })]),
    ]),
    replies: [familyReply("t-billing", FAMILY)],
  },

  // Running thread
  {
    name: "running-thread",
    shows: "Header running, run in progress with live agents and a running command, two queued messages, Stop.",
    look: "Header spinner (is there an elapsed timer?), queued bubbles with edit/cancel, Stop button, Agents count badge.",
    messages: open({ ...RUNNING, queued: [
      { id: "run-q1", text: "When the build passes, run the replay tests too." },
      { id: "run-q2", text: "Then open a draft PR titled feat(billing): Stripe webhooks run as Convex actions and link it here so I can watch the checks." },
    ] }, RUNNING_ROWS),
    replies: RUNNING_REPLIES,
  },
  {
    name: "running-with-draft",
    shows: "Typing while a run is active: Queue, Stop and Steer buttons appear.",
    look: "Three actions in the footer; placeholder vs typed text; button clarity.",
    messages: open(RUNNING, RUNNING_ROWS),
    replies: RUNNING_REPLIES,
    actions: [{ fill: ".composer textarea", value: "Use one router httpAction, not one per event." }],
  },

  // Composer
  {
    name: "composer-empty",
    shows: "Idle thread composer, empty.",
    look: "Footer controls (attach, editor, permission, Plan), disabled Send, placeholder.",
    messages: open(AUDIT, SMALL_ROWS),
  },
  {
    name: "composer-chips",
    shows: "Composer with text and chips: @thread, $skill, a file mention and an attached selection.",
    look: "Chip icons and remove buttons, wrapping, textarea growth.",
    messages: open(AUDIT, SMALL_ROWS),
    actions: [
      {
        post: [
          { type: "composer", event: { kind: "context", context: { kind: "thread", threadId: "t-sync", title: "Fix flaky env sync on reconnect" } } },
          { type: "composer", event: { kind: "context", context: { kind: "skill", name: "code-review" } } },
          { type: "composer", event: { kind: "context", context: { kind: "mention", path: `${ROOT}/convex/audit.ts`, label: "convex/audit.ts" } } },
          { type: "composer", event: { kind: "context", context: { kind: "file", attachmentId: "att-sel", name: "export.ts", mimeType: "text/plain", sizeBytes: 812, label: "export.ts:40-88" } } },
        ],
      },
      { fill: ".composer textarea", value: "Review the export against the sync fix in the other thread.\nCheck the pagination cursor in export.ts especially." },
    ],
  },
  {
    name: "composer-images",
    shows: "Three images attached: one uploading (45%), one ready, one failed.",
    look: "Thumbnail sizes, progress bar, failed mark and its tooltip affordance, Send disabled while uploading.",
    messages: open(AUDIT, SMALL_ROWS),
    replies: [{ on: "uploadImage", uploads: { "export-dialog.png": { status: "uploading", progress: 0.45 }, "csv-preview.png": { status: "ready" }, "timeout-error.png": { status: "failed", error: "Upload failed: 413 Payload Too Large" } } }],
    actions: [{ images: ["export-dialog.png", "csv-preview.png", "timeout-error.png"] }, { fill: ".composer textarea", value: "The export dialog and the error from production." }, { wait: 300 }],
  },
  {
    name: "composer-model-picker",
    shows: "The header model chip's picker open: provider groups, current model checked, effort control.",
    look: "Group headers with provider icons, selected row, effort segmented control, filter field focus, popover edges at 420px.",
    messages: open(AUDIT, SMALL_ROWS),
    actions: [{ click: ".composer .model-chip button" }],
  },
  {
    name: "composer-permission-select",
    shows: "The permission mode select with its options shown (native popup emulated in place).",
    look: "Option labels (Ask first, Accept edits, Auto, Full access). Note: rendered as an expanded list because native popups can't be captured headless.",
    messages: open(AUDIT, SMALL_ROWS),
    actions: [{ expandSelect: ".composer .composer-select" }],
  },
  {
    name: "composer-plan-mode",
    shows: "Plan mode on (thread interaction mode plan), permission set to Ask first.",
    look: "Plan toggle on state is obvious; Ask first label.",
    messages: open({ ...AUDIT, interactionMode: "plan", runtimeMode: "approval-required" }, SMALL_ROWS),
  },
  {
    name: "composer-send-error",
    shows: "A send rejected by the host: the draft stays and the error shows under the composer.",
    look: "Error row styling and dismiss, draft kept.",
    messages: open(AUDIT, SMALL_ROWS),
    replies: [{ on: "send", result: "Couldn't send: the thread's provider session ended. Start a new turn or switch models." }],
    actions: [{ fill: ".composer textarea", value: "Also add a progress bar to the export dialog." }, { click: ".composer-send" }],
  },
  {
    name: "composer-thread-mention",
    shows: "Typing @ opens the thread picker.",
    look: "Suggestion popover position, highlighted row, icon + title.",
    messages: open(AUDIT, SMALL_ROWS),
    actions: [{ fill: ".composer textarea", value: "Compare with @" }],
  },
  {
    name: "composer-skill-mention",
    shows: "Typing $ opens the skill picker filtered by 'co'.",
    look: "Prefix matches first, popover over the transcript.",
    messages: open(AUDIT, SMALL_ROWS),
    actions: [{ fill: ".composer textarea", value: "Run $co" }],
  },

  // New-thread composer
  {
    name: "newthread-typed",
    shows: "The new-thread composer on the thread list with a first message, a chip, plan mode and New worktree.",
    look: "Model button with default model + effort, permission, Plan on, workspace select, Start button enabled.",
    messages: project(),
    actions: [
      { post: [{ type: "composer", event: { kind: "context", context: { kind: "skill", name: "implement" } } }] },
      { fill: ".new-thread textarea", value: "Add rate limiting to /api/variables: 100 req/min per token, 429 with Retry-After." },
      { click: ".new-thread .composer-toggle" },
      { js: "const s = document.querySelector('.new-thread select[aria-label=Workspace]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'worktree'); s.dispatchEvent(new Event('change', { bubbles: true }));" },
    ],
  },
  {
    name: "newthread-model-picker",
    shows: "The model picker opened from the new-thread composer on the thread list.",
    look: "Popover overlapping the list, clipping at the panel edges, effort row.",
    messages: project(),
    actions: [{ click: ".new-thread .model-chip button" }],
  },

  // Overlays
  {
    name: "overlay-family",
    shows: "The Agents overlay: orchestrator, subagents, delegated threads, a nested subagent, a fork; current thread marked.",
    look: "Tree indentation, status icons, role + model meta, live timers, current row, action buttons below.",
    messages: open(RUNNING, RUNNING_ROWS),
    replies: RUNNING_REPLIES,
    actions: [{ click: ".agents-button" }, { wait: 200 }],
  },
  {
    name: "overlay-handoff",
    shows: "The hand-off form in the Agents overlay with a task typed and the model select.",
    look: "Textarea, model select with groups, Cancel vs Hand off.",
    messages: open(RUNNING, RUNNING_ROWS),
    replies: RUNNING_REPLIES,
    actions: [{ click: ".agents-button" }, { wait: 200 }, { click: ".family-action", text: "Hand off" }, { fill: ".handoff-task", value: "Write replay tests for the 40 recorded Stripe events in fixtures/stripe and make them pass against the new router." }],
  },
  {
    name: "overlay-pr-menu",
    shows: "The header PR chip's menu (open PR, checks failing, watching).",
    look: "Chip state words, menu items with icons, menu position and shadow.",
    messages: open(SYNC, [user("Fix the reconnect order."), assistant(ANSWER_MD.split("\n\n")[0] ?? "")]),
    actions: [{ click: ".bar .pr-chip" }],
  },
  {
    name: "overlay-pr-link",
    shows: "No PR linked: the link-a-PR field open with a reference typed.",
    look: "Label, input, Link button enabled.",
    messages: open({ ...AUDIT, pullRequest: null }, SMALL_ROWS),
    actions: [{ click: "button[aria-label='Link a pull request']" }, { fill: ".pr-link input", value: "#205" }],
  },

  // Child threads
  {
    name: "thread-child",
    shows: "A delegated child thread with a breadcrumb back to its parent.",
    look: "Parent title above the child title, back arrow target, model chip for the child's model.",
    messages: open(
      header({ id: "c-codex", title: "Port invoice handlers to Convex", model: CODEX, breadcrumb: [{ id: "t-billing", title: "Migrate billing webhooks to Convex actions" }], running: true, runStartedAt: ago(6 * MIN) }),
      [
        user("Port invoice.paid and invoice.payment_failed from apps/api/src/webhooks/invoice.ts to internal mutations in convex/billing.ts. Keep behavior identical."),
        work({ status: "running", durationMs: null, entries: [read(["apps/api/src/webhooks/invoice.ts", "convex/billing.ts"]), edit("convex/billing.ts", 61, 0, "running")] }),
      ],
    ),
    replies: [familyReply("c-codex", FAMILY.map((m) => ({ ...m, current: m.id === "c-codex" })))],
  },
  {
    name: "thread-subagent-readonly",
    shows: "A provider subagent opened read-only (no composer, model chip disabled).",
    look: "Read-only note in place of the composer; disabled model chip; breadcrumb.",
    messages: open(header({ id: "c-explore", title: "Find every Stripe webhook handler", model: SONNET, readOnly: true, breadcrumb: [{ id: "t-billing", title: "Migrate billing webhooks to Convex actions" }] }), [
      user("Find every Stripe webhook handler in apps/api and list which tables each one writes."),
      work({ entries: [{ kind: "search", id: id("search"), query: "constructEvent", web: false, status: "done" }, read(["apps/api/src/webhooks/stripe.ts", "apps/api/src/webhooks/invoice.ts", "apps/api/src/webhooks/subscription.ts", "apps/api/src/webhooks/customer.ts"])] }),
      assistant("Four handlers:\n\n| Handler | Writes |\n| --- | --- |\n| `stripe.ts` | `stripeEvents` |\n| `invoice.ts` | `invoices`, `orgs.billingStatus` |\n| `subscription.ts` | `subscriptions`, `orgs.plan` |\n| `customer.ts` | `orgs.stripeCustomerId` |"),
    ]),
  },
  {
    name: "overlay-family-sidechat",
    shows: "The Agents overlay opened from a side chat (Merge back offered).",
    look: "Side chat role, Merge back action.",
    messages: open(header({ id: "c-side", title: "Side chat: is 410 right for the old route?", breadcrumb: [{ id: "t-billing", title: "Migrate billing webhooks to Convex actions" }] }), [user("Is 410 the right status for the retired Worker route, or should it be 308 to the Convex URL?"), assistant("410. Stripe doesn't follow redirects for webhooks; a 308 would be treated as a failure and retried. 410 also makes Stripe disable the endpoint after a while, which is what you want.")]),
    replies: [familyReply("c-side", [{ id: "t-billing", title: "Migrate billing webhooks to Convex actions", role: "orchestrator", depth: 0, status: "running", model: OPUS, startedAt: ago(14 * MIN), completedAt: null, current: false }, { id: "c-side", title: "Side chat: is 410 right for the old route?", role: "sideChat", depth: 1, status: "done", model: OPUS, startedAt: ago(3 * MIN), completedAt: ago(2 * MIN), current: true }])],
    actions: [{ click: ".agents-button" }, { wait: 200 }],
  },
];

/** Narrow (300px) and themed variants of base scenarios, by name. */
const byName = new Map(base.map((s) => [s.name, s]));
function variant(name: string, prefix: string, over: Partial<Scenario>, shows: string): Scenario {
  const s = byName.get(name);
  if (!s) throw new Error(`no scenario named ${name}`);
  return { ...s, ...over, name: `${prefix}-${name}`, shows: `${shows} ${s.shows}` };
}

const NARROW = { width: 300 } as const;
const variants: readonly Scenario[] = [
  variant("threads-mixed", "narrow", NARROW, "300px sidebar."),
  variant("rows-assistant", "narrow", NARROW, "300px sidebar."),
  variant("cards-question-multi", "narrow", NARROW, "300px sidebar."),
  variant("threads-mixed", "light", { theme: "light" }, "Light Modern."),
  variant("thread-recorded", "light", { theme: "light" }, "Light Modern."),
  variant("cards-approval-pending", "light", { theme: "light" }, "Light Modern."),
  variant("cards-question-multi", "light", { theme: "light" }, "Light Modern."),
  variant("agents-group-mixed", "light", { theme: "light" }, "Light Modern."),
  variant("composer-model-picker", "light", { theme: "light" }, "Light Modern."),
  variant("running-thread", "light", { theme: "light" }, "Light Modern."),
  variant("rows-work-entries", "light", { theme: "light" }, "Light Modern."),
  variant("rows-assistant", "light", { theme: "light" }, "Light Modern."),
  variant("cards-approval-pending", "hc", { theme: "hc" }, "Dark High Contrast."),
  variant("threads-mixed", "hc", { theme: "hc" }, "Dark High Contrast."),
];

/** New scenarios go here (or a new list after this one), so existing numbers never move. */
const later: readonly Scenario[] = [];

export const scenarios: readonly Scenario[] = [...base, ...variants, ...later];

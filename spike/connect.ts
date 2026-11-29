// Protocol spike: pair with a T3 server as a separate client, open the typed RPC socket,
// list projects/threads and stream one thread live. No UI, no T3 code changes.
//
//   node spike/connect.ts --pair <pairing-file>   first run: exchange a pairing link/code for a token
//   node spike/connect.ts                         later runs: reuse the saved token
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as RpcClient from "effect/rpc/RpcClient";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as Socket from "effect/socket/Socket";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { WsRpcGroup } from "../vendor/contracts/rpc.ts";
import { ORCHESTRATION_V2_WS_METHODS as M } from "../vendor/contracts/orchestrationV2.ts";
import {
  AuthAccessTokenType,
  AuthEnvironmentBootstrapTokenType,
  AuthTokenExchangeGrantType,
} from "../vendor/contracts/auth.ts";
import {
  ORCHESTRATION_PROTOCOL_QUERY_PARAM,
  ORCHESTRATION_PROTOCOL_VERSION,
} from "../vendor/contracts/environment.ts";

const SERVER = process.env.T3_URL ?? "http://localhost:3773";
const TOKEN_FILE = join(homedir(), ".t3-dock-spike-token");

/** Accepts a pairing URL (`...#token=` or `?token=`), a `t3code://pair` link, or a bare code. */
function pairingCredential(raw: string): string {
  const value = raw.trim();
  if (!URL.canParse(value)) return value;
  const url = new URL(value);
  const inner = url.host === "pair" ? url.searchParams.get("url") : null;
  const target = inner && URL.canParse(inner) ? new URL(inner) : url;
  const hash = new URLSearchParams(target.hash.slice(1));
  return hash.get("token") ?? target.searchParams.get("token") ?? value;
}

async function exchange(credential: string): Promise<string> {
  const res = await fetch(`${SERVER}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: AuthTokenExchangeGrantType,
      subject_token: credential,
      subject_token_type: AuthEnvironmentBootstrapTokenType,
      requested_token_type: AuthAccessTokenType,
      client_label: "T3 Dock (spike)",
      client_device_type: "desktop",
      client_os: "macOS",
    }),
  });
  const body = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!res.ok || !body.access_token) throw new Error(`token exchange ${res.status}: ${JSON.stringify(body)}`);
  console.log(`paired: token expires in ${Math.round((body.expires_in ?? 0) / 3600)}h`);
  return body.access_token;
}

async function wsTicket(token: string): Promise<string> {
  const res = await fetch(`${SERVER}/api/auth/websocket-ticket/rpc`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
  const body = (await res.json()) as { ticket?: string };
  if (!res.ok || !body.ticket) throw new Error(`ws ticket ${res.status}: ${JSON.stringify(body)}`);
  return body.ticket;
}

async function main() {
  const pairIdx = process.argv.indexOf("--pair");
  let token: string;
  if (pairIdx > 0) {
    token = await exchange(pairingCredential(readFileSync(process.argv[pairIdx + 1]!, "utf8")));
    writeFileSync(TOKEN_FILE, token);
    chmodSync(TOKEN_FILE, 0o600);
  } else if (existsSync(TOKEN_FILE)) {
    token = readFileSync(TOKEN_FILE, "utf8").trim();
  } else {
    throw new Error("no saved token; run with --pair <file>");
  }

  const env = await (await fetch(`${SERVER}/.well-known/t3/environment`)).json();
  console.log(`server ${env.serverVersion}, contracts ${readFileSync(new URL("../vendor/contracts/VERSION", import.meta.url), "utf8").trim()}`);

  const socket = new URL(`${SERVER.replace(/^http/, "ws")}/ws`);
  socket.searchParams.set("wsTicket", await wsTicket(token));
  socket.searchParams.set(ORCHESTRATION_PROTOCOL_QUERY_PARAM, String(ORCHESTRATION_PROTOCOL_VERSION));
  const socketUrl = socket.toString();
  const ProtocolLive = RpcClient.layerProtocolSocket().pipe(
    Layer.provide(Socket.layerWebSocket(socketUrl)),
    Layer.provide(Layer.succeed(Socket.WebSocketConstructor, (url, protocols) => new globalThis.WebSocket(url, protocols))),
    Layer.provide(RpcSerialization.layerJson),
  );

  const program = Effect.gen(function* () {
    const client = yield* RpcClient.make(WsRpcGroup);

    const snapshot = yield* client[M.subscribeShell]({}).pipe(
      Stream.filter((item) => item.kind === "snapshot"),
      Stream.runHead,
    );
    if (snapshot._tag === "None") return yield* Effect.die("no shell snapshot");
    const { projects, threads } = snapshot.value.snapshot;
    console.log(`\n${projects.length} projects, ${threads.length} threads`);
    for (const p of projects.slice(0, 8)) {
      const own = threads.filter((t) => t.projectId === p.id);
      console.log(`  ${p.title}  (${own.length} threads)`);
      for (const t of own.slice(0, 3)) {
        console.log(`    ${t.activeRunId ? "●" : "○"} ${t.title}  [${t.modelSelection.model ?? "?"}]${t.branch ? `  ${t.branch}` : ""}`);
      }
    }

    const live = threads.find((t) => t.activeRunId) ?? threads[0];
    if (!live) return;
    console.log(`\nstreaming "${live.title}" for 8s:`);
    yield* client[M.subscribeThread]({ threadId: live.id }).pipe(
      Stream.tap((item) =>
        Effect.sync(() => {
          const detail =
            item.kind === "snapshot"
              ? ` sequence=${item.snapshotSequence} keys=${Object.keys(item.projection).join(",")}`
              : "";
          console.log(`  <- ${item.kind}${detail}`);
        }),
      ),
      Stream.interruptWhen(Effect.sleep("8 seconds")),
      Stream.runDrain,
    );
  });

  await Effect.runPromise(program.pipe(Effect.provide(ProtocolLive), Effect.scoped));
  console.log("\nok");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

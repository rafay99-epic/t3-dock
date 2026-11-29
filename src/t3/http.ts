// T3's HTTP routes the extension uses, as Effects with typed failures. Bodies are decoded with T3's own
// response schemas through their JSON codec (dates and redacted values arrive as JSON strings).
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import {
  AuthAccessTokenResult,
  AuthAccessTokenType,
  AuthEnvironmentBootstrapTokenType,
  AuthTokenExchangeGrantType,
  AuthWebSocketTicketResult,
  ORCHESTRATION_PROTOCOL_HEADER,
  ORCHESTRATION_PROTOCOL_VERSION_TEXT,
  OrchestrationV2ThreadHistoryPage,
} from "@t3tools/contracts";
import { AuthRejected, ProtocolMismatch, ServerUnreachable } from "../errors.ts";

const TIMEOUT_MS = 10_000;

/** Fetches JSON and decodes it with `schema`; maps every failure to a typed error. */
function requestJson<A, I>(schema: Schema.Codec<A, I>, baseUrl: string, path: string, init: RequestInit, what: string) {
  return Effect.gen(function* () {
    const res = yield* Effect.tryPromise({
      try: (signal) => fetch(new URL(path, baseUrl), { ...init, signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) }),
      catch: (cause) => new ServerUnreachable({ baseUrl, cause }),
    });
    if (res.status === 401 || res.status === 403) return yield* new AuthRejected({ status: res.status });
    if (!res.ok) return yield* new ProtocolMismatch({ what, detail: `HTTP ${res.status}` });
    const body = yield* Effect.tryPromise({ try: () => res.json(), catch: () => new ProtocolMismatch({ what, detail: "body is not JSON" }) });
    return yield* Schema.decodeUnknownEffect(Schema.toCodecJson(schema))(body).pipe(
      Effect.mapError((issue) => new ProtocolMismatch({ what, detail: String(issue).split("\n")[0] ?? "doesn't decode" })),
    );
  }).pipe(Effect.withSpan(`t3.http ${what}`), Effect.annotateLogs({ route: path.split("?")[0] }));
}

/** Exchanges a one-time pairing code for a 30 day bearer token (T3's token-exchange grant). */
export const exchangePairingCode = (baseUrl: string, credential: string, label: string) =>
  requestJson(
    AuthAccessTokenResult,
    baseUrl,
    "/oauth/token",
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: AuthTokenExchangeGrantType,
        subject_token: credential,
        subject_token_type: AuthEnvironmentBootstrapTokenType,
        requested_token_type: AuthAccessTokenType,
        client_label: label,
        client_device_type: "desktop",
      }),
    },
    "pairing response",
  ).pipe(Effect.map((body) => body.access_token));

/** A single-use ticket for opening the socket. */
export const fetchSocketTicket = (baseUrl: string, token: string) =>
  requestJson(AuthWebSocketTicketResult, baseUrl, "/api/auth/websocket-ticket/rpc", { method: "POST", headers: { authorization: `Bearer ${token}` } }, "socket ticket").pipe(
    Effect.map((body) => Redacted.value(body.ticket)),
  );

/** One page of older turns ("Load earlier turns"). */
export const fetchHistoryPage = (baseUrl: string, token: string, threadId: string, cursor: string) =>
  requestJson(
    OrchestrationV2ThreadHistoryPage,
    baseUrl,
    `/api/orchestration/threads/${encodeURIComponent(threadId)}/history?cursor=${encodeURIComponent(cursor)}`,
    { headers: { authorization: `Bearer ${token}`, [ORCHESTRATION_PROTOCOL_HEADER]: ORCHESTRATION_PROTOCOL_VERSION_TEXT } },
    "history page",
  );

/** `serverVersion` from the unauthenticated environment descriptor. */
export const fetchServerVersion = (baseUrl: string) =>
  Effect.tryPromise({
    try: async (signal) => {
      const res = await fetch(new URL("/.well-known/t3/environment", baseUrl), { signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) });
      const body: unknown = res.ok ? await res.json() : null;
      return typeof body === "object" && body !== null && "serverVersion" in body && typeof body.serverVersion === "string" ? body.serverVersion : null;
    },
    catch: (cause) => new ServerUnreachable({ baseUrl, cause }),
  });

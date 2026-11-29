// Every way talking to T3 can fail, as typed errors. Each carries a message fit to show the user;
// the logger records the tag and fields.
import * as Data from "effect/Data";

/** T3 refused the token (expired or revoked). Pair again. */
export class AuthRejected extends Data.TaggedError("AuthRejected")<{ readonly status: number }> {
  override get message() {
    return `T3 rejected the credential (${this.status}). Connect again.`;
  }
}

/** The server didn't answer: not running, wrong URL, or offline. */
export class ServerUnreachable extends Data.TaggedError("ServerUnreachable")<{ readonly baseUrl: string; readonly cause?: unknown }> {
  override get message() {
    return `Can't reach T3 at ${this.baseUrl}`;
  }
}

/** The server answered with something we can't use (an HTTP error, or a body that doesn't decode). */
export class ProtocolMismatch extends Data.TaggedError("ProtocolMismatch")<{ readonly what: string; readonly detail: string }> {
  override get message() {
    return `T3 sent an unexpected ${this.what}: ${this.detail}`;
  }
}

/** No live socket right now; the connection is (re)connecting. */
export class NotConnected extends Data.TaggedError("NotConnected")<{}> {
  override get message() {
    return "Not connected to T3";
  }
}

/** The server rejected a command (dispatch, launch, upload...). */
export class CommandRejected extends Data.TaggedError("CommandRejected")<{ readonly command: string; readonly detail: string }> {
  override get message() {
    return `T3 rejected ${this.command}: ${this.detail}`;
  }
}

/** A user-facing message for any failure, typed or not. */
export function describeError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") return error.message;
  return String(error);
}

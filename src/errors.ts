import * as Data from "effect/Data";

export class AuthRejected extends Data.TaggedError("AuthRejected")<{ readonly status: number }> {
  override get message() {
    return `T3 rejected the credential (${this.status}). Connect again.`;
  }
}

export class ServerUnreachable extends Data.TaggedError("ServerUnreachable")<{ readonly baseUrl: string; readonly cause?: unknown }> {
  override get message() {
    return `Can't reach T3 at ${this.baseUrl}`;
  }
}

export class ProtocolMismatch extends Data.TaggedError("ProtocolMismatch")<{ readonly what: string; readonly detail: string }> {
  override get message() {
    return `T3 sent an unexpected ${this.what}: ${this.detail}`;
  }
}

export class NotConnected extends Data.TaggedError("NotConnected")<{}> {
  override get message() {
    return "Not connected to T3";
  }
}

export class CommandRejected extends Data.TaggedError("CommandRejected")<{ readonly command: string; readonly detail: string }> {
  override get message() {
    return `T3 rejected ${this.command}: ${this.detail}`;
  }
}

export function describeError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") return error.message;
  return String(error);
}

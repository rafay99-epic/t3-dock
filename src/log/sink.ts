// Where logs go: the "T3 Dock" output channel (live, filterable by level) and a rotating JSON-lines
// file in the extension's storage (to read after something broke). Secrets never reach either.
import { appendFileSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";

export type Level = "error" | "warn" | "info" | "debug" | "trace";

export interface LogEntry {
  readonly level: Level;
  readonly message: string;
  /** Structured context: method, threadId, durationMs, error tag... */
  readonly fields?: Readonly<Record<string, unknown>>;
}

/** The parts of vscode.LogOutputChannel the sink writes to (kept small so tests can fake it). */
export interface OutputChannelLike {
  error(message: string): void;
  warn(message: string): void;
  info(message: string): void;
  debug(message: string): void;
  trace(message: string): void;
}

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const KEPT_FILES = 3;
const REDACTED = "[redacted]";
/** Field names whose values are never written. */
const SECRET_KEYS = /token|ticket|authorization|secret|password|credential|apikey|api_key/i;

/** Copies a fields record with secrets replaced (see `redact`). */
export function redactFields(fields: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) out[key] = SECRET_KEYS.test(key) ? REDACTED : redact(value, 1);
  return out;
}

/** Copies `value` with secret-looking fields and bearer/ticket strings replaced. */
export function redact(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return value.replace(/(Bearer\s+)[\w.~+/=-]+/gi, `$1${REDACTED}`).replace(/(wsTicket=)[^&\s]+/gi, `$1${REDACTED}`);
  if (depth > 4 || typeof value !== "object" || value === null) return value;
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) out[key] = SECRET_KEYS.test(key) ? REDACTED : redact(v, depth + 1);
  return out;
}

export class LogSink {
  private readonly channel: OutputChannelLike;
  private readonly file: string | null;

  /** `directory` null disables the file (tests). */
  constructor(channel: OutputChannelLike, directory: string | null) {
    this.channel = channel;
    this.file = directory === null ? null : path.join(directory, "t3-dock.log.jsonl");
    if (directory !== null) mkdirSync(directory, { recursive: true });
  }

  /** The log file's path, for "T3: Show Logs". */
  get filePath(): string | null {
    return this.file;
  }

  write(entry: LogEntry): void {
    const message = String(redact(entry.message));
    const fields = entry.fields === undefined ? undefined : redactFields(entry.fields);
    const line = fields && Object.keys(fields).length > 0 ? `${message} ${JSON.stringify(fields)}` : message;
    this.channel[entry.level](line);
    if (this.file === null) return;
    try {
      this.rotate(this.file);
      appendFileSync(this.file, JSON.stringify({ at: new Date().toISOString(), level: entry.level, message, ...(fields ? { fields } : {}) }) + "\n");
    } catch (error) {
      this.channel.warn(`Couldn't write the log file: ${String(error)}`);
    }
  }

  /** Keeps the file under MAX_FILE_BYTES by shifting it to .1, .2 (oldest dropped). */
  private rotate(file: string): void {
    let size = 0;
    try {
      size = statSync(file).size;
    } catch {
      return;
    }
    if (size < MAX_FILE_BYTES) return;
    rmSync(`${file}.${KEPT_FILES - 1}`, { force: true });
    for (let i = KEPT_FILES - 2; i >= 1; i--) {
      try {
        renameSync(`${file}.${i}`, `${file}.${i + 1}`);
      } catch {
        // That generation doesn't exist yet.
      }
    }
    renameSync(file, `${file}.1`);
  }
}

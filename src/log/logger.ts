// Effect's logger, writing to the LogSink. Effect.log* calls anywhere in the host land in the output
// channel and the log file, with log annotations as structured fields and failures' causes attached.
import * as Cause from "effect/Cause";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import type * as LogLevel from "effect/LogLevel";
import * as References from "effect/References";
import type { Level, LogSink } from "./sink.ts";

const LEVEL: Partial<Record<LogLevel.LogLevel, Level>> = { Fatal: "error", Error: "error", Warn: "warn", Info: "info", Debug: "debug", Trace: "trace" };

/** Splits Effect's log arguments into a message (the strings) and fields (the objects). */
function format(message: unknown): { text: string; fields: Record<string, unknown> } {
  const parts = Array.isArray(message) ? message : [message];
  const text: string[] = [];
  const fields: Record<string, unknown> = {};
  for (const part of parts) {
    if (typeof part === "string") text.push(part);
    else if (part instanceof Error) text.push(part.message);
    else if (typeof part === "object" && part !== null) Object.assign(fields, part);
    else text.push(String(part));
  }
  return { text: text.join(" "), fields };
}

/** Effect logger layer for the extension; `minimum` follows the t3Dock.logLevel setting. */
export function loggerLayer(sink: LogSink, minimum: LogLevel.LogLevel) {
  const logger = Logger.make((options) => {
    const level = LEVEL[options.logLevel];
    if (level === undefined) return;
    const { text, fields } = format(options.message);
    const annotations = options.fiber.getRef(References.CurrentLogAnnotations);
    const cause = options.cause.reasons.length === 0 ? undefined : Cause.pretty(options.cause);
    sink.write({ level, message: text, fields: { ...annotations, ...fields, ...(cause ? { cause } : {}) } });
  });
  return Layer.merge(Logger.layer([logger]), Layer.succeed(References.MinimumLogLevel, minimum));
}

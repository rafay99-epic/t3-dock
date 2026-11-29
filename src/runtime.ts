// The extension's Effect runtime: every host service, wired once at activation.
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import type * as vscode from "vscode";
import { config } from "./config.ts";
import { loggerLayer } from "./log/logger.ts";
import type { LogSink } from "./log/sink.ts";
import { connectionLayer } from "./t3/connection.ts";
import { shellLayer } from "./t3/shell.ts";
import { threadsLayer } from "./t3/threads.ts";
import { tokenStoreLayer } from "./t3/tokens.ts";

export function makeRuntime(secrets: vscode.SecretStorage, sink: LogSink) {
  const tokens = tokenStoreLayer(secrets);
  const connection = connectionLayer(config.serverUrl).pipe(Layer.provide(tokens));
  const services = Layer.mergeAll(shellLayer, threadsLayer).pipe(Layer.provideMerge(connection), Layer.provideMerge(tokens));
  // provideMerge: the logger also applies to every effect the runtime runs later, not just construction.
  return ManagedRuntime.make(services.pipe(Layer.provideMerge(loggerLayer(sink, config.logLevel()))));
}

export type T3Runtime = ReturnType<typeof makeRuntime>;

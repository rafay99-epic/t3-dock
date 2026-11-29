// The extension's settings (package.json contributes.configuration), read fresh each time.
import * as vscode from "vscode";
import type * as LogLevel from "effect/LogLevel";

const section = () => vscode.workspace.getConfiguration("t3Dock");

export const LOG_LEVELS = ["error", "warn", "info", "debug", "trace"] as const;
export type LogLevelSetting = (typeof LOG_LEVELS)[number];

const EFFECT_LEVEL: Record<LogLevelSetting, LogLevel.LogLevel> = { error: "Error", warn: "Warn", info: "Info", debug: "Debug", trace: "Trace" };
const isLogLevel = (value: string): value is LogLevelSetting => LOG_LEVELS.some((level) => level === value);

export const config = {
  /** The T3 server, without a trailing slash. */
  serverUrl: (): string => section().get("url", "http://localhost:3773").replace(/\/+$/, ""),
  logLevel: (): LogLevel.LogLevel => {
    const value = section().get<string>("logLevel", "info");
    return EFFECT_LEVEL[isLogLevel(value) ? value : "info"];
  },
  follow: (): boolean => section().get("follow", true),
  /** Developer aids in the panel: the raw turn item behind a row, the patch log. */
  devtools: (): boolean => section().get("devtools", false),
};

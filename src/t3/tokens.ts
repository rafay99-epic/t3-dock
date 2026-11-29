// The bearer token per server, kept in the editor's SecretStorage (OS keychain). Never logged.
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import type * as vscode from "vscode";

export class TokenStore extends Context.Service<
  TokenStore,
  {
    readonly get: (baseUrl: string) => Effect.Effect<string | undefined>;
    readonly set: (baseUrl: string, token: string) => Effect.Effect<void>;
    readonly forget: (baseUrl: string) => Effect.Effect<void>;
    /** Publishes whenever a token is stored or forgotten, so the connection can retry at once. */
    readonly changes: PubSub.PubSub<void>;
  }
>()("t3dock/TokenStore") {}

const key = (baseUrl: string) => `t3Dock.token:${baseUrl}`;

export const tokenStoreLayer = (secrets: vscode.SecretStorage) =>
  Layer.effect(
    TokenStore,
    Effect.gen(function* () {
      const changes = yield* PubSub.unbounded<void>();
      return TokenStore.of({
        get: (baseUrl) => Effect.promise(() => Promise.resolve(secrets.get(key(baseUrl)))),
        set: (baseUrl, token) => Effect.promise(() => Promise.resolve(secrets.store(key(baseUrl), token))).pipe(Effect.andThen(PubSub.publish(changes, undefined)), Effect.asVoid),
        forget: (baseUrl) => Effect.promise(() => Promise.resolve(secrets.delete(key(baseUrl)))).pipe(Effect.andThen(PubSub.publish(changes, undefined)), Effect.asVoid),
        changes,
      });
    }),
  );

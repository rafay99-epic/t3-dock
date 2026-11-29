// The local `t3dock` ESLint plugin: our performance and safety rules. Wired in eslint.config.mjs.
import noArrayLookupInLoop from "./rules/no-array-lookup-in-loop.ts";
import noConsole from "./rules/no-console.ts";
import noEmDash from "./rules/no-em-dash.ts";
import noFloatingEffect from "./rules/no-floating-effect.ts";
import noFullTranscriptPost from "./rules/no-full-transcript-post.ts";
import noInlineHandlerToMemo from "./rules/no-inline-handler-to-memo.ts";
import noInnerHtml from "./rules/no-inner-html.ts";
import noRepaintingAnimation from "./rules/no-repainting-animation.ts";
import noSecretLogging from "./rules/no-secret-logging.ts";

export const rules = {
  "no-array-lookup-in-loop": noArrayLookupInLoop,
  "no-console": noConsole,
  "no-em-dash": noEmDash,
  "no-floating-effect": noFloatingEffect,
  "no-full-transcript-post": noFullTranscriptPost,
  "no-inline-handler-to-memo": noInlineHandlerToMemo,
  "no-inner-html": noInnerHtml,
  "no-repainting-animation": noRepaintingAnimation,
  "no-secret-logging": noSecretLogging,
};

export default { meta: { name: "t3dock" }, rules };

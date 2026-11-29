import rule from "./no-inline-handler-to-memo.ts";
import { syntaxTester, typedTester } from "../tester.ts";

const memoRow = `import { memo } from "react"; const Row = memo(function Row(props: { onOpen: () => void; style?: object }) { return null; });`;

typedTester.run("no-inline-handler-to-memo (typed)", rule, {
  valid: [
    { code: `${memoRow} declare const open: () => void; const a = <Row onOpen={open} />;`, filename: "react.tsx" },
    // Not memoized: inline handlers are fine.
    { code: `function Plain(props: { onOpen: () => void }) { return null; } const a = <Plain onOpen={() => {}} />;`, filename: "react.tsx" },
    { code: `const a = <button onClick={() => {}} />;`, filename: "react.tsx" },
  ],
  invalid: [
    { code: `${memoRow} const a = <Row onOpen={() => {}} />;`, filename: "react.tsx", errors: [{ messageId: "fresh" }] },
    { code: `${memoRow} declare const f: () => void; const a = <Row onOpen={f} style={{ color: "red" }} />;`, filename: "react.tsx", errors: [{ messageId: "fresh" }] },
  ],
});

syntaxTester.run("no-inline-handler-to-memo (untyped)", rule, {
  valid: [`const a = <Row onOpen={() => {}} />;`],
  invalid: [{ code: `const a = <Row onOpen={function () {}} items={[]} />; const Row = React.memo(RowImpl);`, errors: [{ messageId: "fresh" }, { messageId: "fresh" }] }],
});

import rule from "./no-array-lookup-in-loop.ts";
import { syntaxTester, typedTester } from "../tester.ts";

typedTester.run("no-array-lookup-in-loop (typed)", rule, {
  valid: [
    `const name = "abc"; for (const x of ["a"]) name.includes(x);`,
    `declare const groups: { items: number[] }[]; for (const g of groups) g.items.find((i) => i > 1);`,
    `declare const xs: string[]; xs.map((x) => ["a", "b"].includes(x));`,
    `declare const xs: number[]; xs.indexOf(1);`,
    `declare const ids: string[]; declare const Option: { map: (f: (x: string) => boolean) => void }; Option.map((x) => ids.includes(x));`,
    `declare const EFFORT_IDS: string[]; declare const selects: { id: string }[]; EFFORT_IDS.flatMap((id) => selects.filter((d) => d.id === id));`,
    `declare const ids: Set<string>; declare const rows: { id: string }[]; rows.filter((r) => ids.has(r.id));`,
  ],
  invalid: [
    { code: `declare const ids: string[]; declare const rows: { id: string }[]; rows.filter((r) => ids.includes(r.id));`, errors: [{ messageId: "lookup" }] },
    { code: `declare const items: { id: string }[]; declare const order: readonly string[]; for (const id of order) items.find((i) => i.id === id);`, errors: [{ messageId: "lookup" }] },
    { code: `declare const items: string[]; declare const order: string[]; for (const id of order) { items.find((i) => i === id) ?? items.filter((i) => i > id)[0]; }`, errors: [{ messageId: "lookup" }] },
    { code: `declare const all: number[]; declare const m: Map<string, number>; m.forEach((v) => all.indexOf(v));`, errors: [{ messageId: "lookup" }] },
    { code: `declare const all: number[] | undefined; for (let i = 0; i < 3; i++) all?.some((x) => x === i);`, errors: [{ messageId: "lookup" }] },
    { code: `declare const KINDS: string[]; declare const rows: { k: string }[]; declare const all: string[]; rows.map((r) => KINDS.map(() => all.indexOf(r.k)));`, errors: [{ messageId: "lookup" }] },
  ],
});

syntaxTester.run("no-array-lookup-in-loop (untyped)", rule, {
  valid: [
    `for (const x of xs) name.includes(x);`,
    `Stream.map((x) => all.find((y) => y === x));`,
  ],
  invalid: [{ code: `rows.map((r) => all.find((a) => a.id === r.id));`, errors: [{ messageId: "lookup" }] }],
});

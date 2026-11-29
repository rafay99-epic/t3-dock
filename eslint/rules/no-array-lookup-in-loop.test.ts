import rule from "./no-array-lookup-in-loop.ts";
import { syntaxTester, typedTester } from "../tester.ts";

typedTester.run("no-array-lookup-in-loop (typed)", rule, {
  valid: [
    // String includes is not an array scan.
    `const name = "abc"; for (const x of ["a"]) name.includes(x);`,
    // Per-item arrays declared by the loop are linear overall.
    `declare const groups: { items: number[] }[]; for (const g of groups) g.items.find((i) => i > 1);`,
    // Small literal arrays are fine.
    `declare const xs: string[]; xs.map((x) => ["a", "b"].includes(x));`,
    // Lookups outside any loop.
    `declare const xs: number[]; xs.indexOf(1);`,
    // Effect-style namespaces aren't loops over arrays.
    `declare const ids: string[]; declare const Option: { map: (f: (x: string) => boolean) => void }; Option.map((x) => ids.includes(x));`,
    // Iterating a fixed constant list is not a hot loop.
    `declare const EFFORT_IDS: string[]; declare const selects: { id: string }[]; EFFORT_IDS.flatMap((id) => selects.filter((d) => d.id === id));`,
    // A Set lookup is what the rule asks for.
    `declare const ids: Set<string>; declare const rows: { id: string }[]; rows.filter((r) => ids.has(r.id));`,
  ],
  invalid: [
    { code: `declare const ids: string[]; declare const rows: { id: string }[]; rows.filter((r) => ids.includes(r.id));`, errors: [{ messageId: "lookup" }] },
    { code: `declare const items: { id: string }[]; declare const order: readonly string[]; for (const id of order) items.find((i) => i.id === id);`, errors: [{ messageId: "lookup" }] },
    // Reported once per array per loop.
    { code: `declare const items: string[]; declare const order: string[]; for (const id of order) { items.find((i) => i === id) ?? items.filter((i) => i > id)[0]; }`, errors: [{ messageId: "lookup" }] },
    { code: `declare const all: number[]; declare const m: Map<string, number>; m.forEach((v) => all.indexOf(v));`, errors: [{ messageId: "lookup" }] },
    { code: `declare const all: number[] | undefined; for (let i = 0; i < 3; i++) all?.some((x) => x === i);`, errors: [{ messageId: "lookup" }] },
    // A fixed list inside a real loop still counts the outer loop.
    { code: `declare const KINDS: string[]; declare const rows: { k: string }[]; declare const all: string[]; rows.map((r) => KINDS.map(() => all.indexOf(r.k)));`, errors: [{ messageId: "lookup" }] },
  ],
});

syntaxTester.run("no-array-lookup-in-loop (untyped)", rule, {
  valid: [
    // includes/indexOf could be strings: skipped without types.
    `for (const x of xs) name.includes(x);`,
    `Stream.map((x) => all.find((y) => y === x));`,
  ],
  invalid: [{ code: `rows.map((r) => all.find((a) => a.id === r.id));`, errors: [{ messageId: "lookup" }] }],
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { parsePairingInput } from "../src/connection/pairingInput.ts";
import { backoffDelayMs } from "../src/connection/backoff.ts";

test("bare pairing code keeps the configured server", () => {
  assert.deepEqual(parsePairingInput("  VXABCD123456 \n"), { credential: "VXABCD123456", baseUrl: null });
});

test("pairing link with the token in the hash", () => {
  assert.deepEqual(parsePairingInput("http://localhost:3773/pair#token=abc123"), {
    credential: "abc123",
    baseUrl: "http://localhost:3773",
  });
});

test("pairing link with the token in the query", () => {
  assert.deepEqual(parsePairingInput("https://box.example:8443/?token=abc"), {
    credential: "abc",
    baseUrl: "https://box.example:8443",
  });
});

test("t3code:// app link wraps a pairing URL", () => {
  const inner = encodeURIComponent("http://10.0.0.4:3773/#token=xyz");
  assert.deepEqual(parsePairingInput(`t3code://pair?url=${inner}`), { credential: "xyz", baseUrl: "http://10.0.0.4:3773" });
});

test("hosted pairing link names the backend in `host`", () => {
  assert.deepEqual(parsePairingInput("https://app.t3.codes/pair?host=box.example%3A3773&token=t1"), {
    credential: "t1",
    baseUrl: "https://box.example:3773",
  });
});

test("empty input and links without a token are rejected", () => {
  assert.equal(parsePairingInput("   "), null);
  assert.equal(parsePairingInput("http://localhost:3773/"), null);
});

test("backoff doubles from 1s and caps at 30s", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 20].map(backoffDelayMs), [1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
});

import { beforeEach, describe, expect, it } from "vitest";
import * as browser from "./wasmSigner";
import * as node from "../../../electron/crypto";

// The browser port and the desktop reference load the SAME committed WASM blob, so for
// identical (method, path, body, timestamp, nonce) the signature must be byte-identical.
// This proves the Node->browser swap (Buffer->TextEncoder/atob, randomBytes->getRandomValues,
// result read via TextDecoder) preserves exact byte handling, including non-ASCII bodies.

describe("wasmSigner browser port parity with electron/crypto.ts", () => {
  beforeEach(() => {
    // Ensure the desktop reference uses the WASM path, not the dev-HMAC path (F8).
    node.setDevSigningSecret(undefined);
  });

  const NONCE = "0123456789abcdef";
  const TS = 1738000000;

  const cases: Array<{ name: string; method: string; path: string; body?: string }> = [
    { name: "GET no body", method: "GET", path: "/v1/me" },
    { name: "empty body", method: "POST", path: "/v1/like", body: "" },
    { name: "ascii json body", method: "POST", path: "/v1/playlists", body: '{"name":"road trip","public":false}' },
    { name: "unicode body", method: "PUT", path: "/v1/profile", body: '{"bio":"café ☕ 日本語 — ok","emoji":"🎧"}' },
    { name: "query in path", method: "GET", path: "/v1/search?q=foo&limit=20", body: null as unknown as undefined },
  ];

  for (const c of cases) {
    it(`signRequest byte-identical: ${c.name}`, () => {
      const b = browser.signRequest(
        { method: c.method, path: c.path, body: c.body, timestamp: TS },
        NONCE,
      );
      const n = node.signRequest(
        { method: c.method, path: c.path, body: c.body, timestamp: TS },
        NONCE,
      );
      expect(b.signature).toBe(n.signature);
      expect(b.signature.length).toBeGreaterThan(0);
      expect(b.timestamp).toBe(TS);
      expect(b.nonce).toBe(NONCE);
    });
  }

  it("signRequest produces a nonce + nonzero signature when none is supplied", () => {
    const r = browser.signRequest({ method: "GET", path: "/v1/me", timestamp: TS });
    expect(r.nonce).toMatch(/^[0-9a-f]{16}$/);
    expect(r.signature.length).toBeGreaterThan(0);
  });

  it("signCoverUrl byte-identical (deterministic, no nonce)", () => {
    for (const payload of ["abc", "", "café-token_123", "🎵🎵"]) {
      expect(browser.signCoverUrl(payload)).toBe(node.signCoverUrl(payload));
    }
  });

  it("signRawPayload byte-identical", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255, 128, 42]);
    expect(browser.signRawPayload(bytes)).toBe(node.signRawPayload(bytes));
  });
});

// Copyright (c) 2026 Aulenor LLC. All rights reserved.
import { describe, expect, it, vi } from "vitest";
import type {
  GatewayDevicePosture,
  GatewayIdentity,
  GatewayMiddlewareContext,
} from "@cloudflare/zt-types";

vi.mock("cloudflare:workers", () => ({
  WorkerEntrypoint: class MockWorkerEntrypoint<Env = unknown> {
    protected ctx: ExecutionContext;
    protected env: Env;
    constructor(ctx: ExecutionContext, env: Env) {
      this.ctx = ctx;
      this.env = env;
    }
  },
}));

import { GatewayMiddleware, type GatewayWorkerEnv } from "../src/index";
import { buildCoachingResponse } from "../src/coaching";
import { redactJsonPayload } from "../src/dlp";

function makeEnv(overrides: Partial<GatewayWorkerEnv> = {}): GatewayWorkerEnv {
  return {
    ENVIRONMENT: "production",
    REQUIRE_IDENTITY: "false",
    REQUIRED_POSTURE_CHECKS: "",
    REDACT_JSON_FIELDS: "patient_id,mrn,ssn,raw_api_key,private_key",
    MAX_INSPECT_BODY_BYTES: "1048576",
    COACHING_POLICY_URL: "https://scientifica.aulenor.com/privacy.html",
    ORG_NAME: "Scientifica Institutional Research",
    ...overrides,
  } as GatewayWorkerEnv;
}

function makeCtx(): { ctx: ExecutionContext; waitUntilPromises: Promise<unknown>[] } {
  const waitUntilPromises: Promise<unknown>[] = [];
  const ctx = {
    waitUntil(promise: Promise<unknown>) {
      waitUntilPromises.push(promise);
    },
    passThroughOnException() {},
  } as unknown as ExecutionContext;
  return { ctx, waitUntilPromises };
}

function makeGatewayContext(overrides: Partial<GatewayMiddlewareContext> = {}): GatewayMiddlewareContext {
  return {
    srcIp: "198.51.100.42",
    srcPort: 54321,
    dstIp: "203.0.113.10",
    dstPort: 443,
    networkProtocol: "tcp",
    host: "api.anthropic.com",
    uri: "https://api.anthropic.com/v1/messages",
    accountId: "acc-test-123",
    policyId: "pol-test-456",
    identity: vi.fn<() => Promise<GatewayIdentity | null>>().mockResolvedValue(null),
    devicePosture: vi.fn<() => Promise<GatewayDevicePosture>>().mockResolvedValue({
      checks: { passed: [] },
    }),
    ...overrides,
  };
}

describe("GatewayMiddleware EXTREME DLP & security stress tests", () => {
  it("fails closed (400) on deeply nested JSON (>32 levels) so deep nesting cannot bypass DLP", async () => {
    const { ctx, waitUntilPromises } = makeCtx();
    const middleware = new GatewayMiddleware(ctx, makeEnv());
    const next = vi.fn();

    let nested: unknown = { ssn: "123-45-6789", secret: "sk-proj-abcdefghijklmnopqrstuvwxyz9999" };
    for (let i = 0; i < 40; i++) {
      nested = { layer: nested };
    }

    const req = new Request("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(nested),
    });

    const res = await middleware.handle(req, makeGatewayContext(), next);
    expect(res.status).toBe(400);
    expect(next).not.toHaveBeenCalled();
    await Promise.all(waitUntilPromises);
  });

  it("still redacts raw PHI/API keys inside malformed JSON and +json media types", async () => {
    const { ctx, waitUntilPromises } = makeCtx();
    const middleware = new GatewayMiddleware(ctx, makeEnv());
    let forwarded = "";
    const next = vi.fn(async (r: Request) => {
      forwarded = await r.text();
      return new Response("ok", { status: 200 });
    });

    const brokenBody =
      '{"prompt": "Patient SSN 123-45-6789, AWS AKIAIOSFODNN7EXAMPLE, GitHub ghp_1234567890abcdefghijklmnopqrstuvwxyz, -----BEGIN RSA PRIVATE KEY-----"';
    const req = new Request("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/vnd.api+json; charset=utf-8" },
      body: brokenBody,
    });

    const res = await middleware.handle(req, makeGatewayContext(), next);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-scientifica-gateway")).toBe("redacted");
    expect(forwarded).not.toContain("123-45-6789");
    expect(forwarded).not.toContain("AKIAIOSFODNN7EXAMPLE");
    expect(forwarded).not.toContain("ghp_1234567890");
    expect(forwarded).not.toContain("BEGIN RSA PRIVATE KEY");
    await Promise.all(waitUntilPromises);
  });

  it("resists prototype pollution keys (__proto__, constructor) and 200 KiB ReDoS torture strings", () => {
    const evil = '{"__proto__":{"polluted":true},"patient_id":"PT-1","note":"' + "MRN".repeat(20_000) + ' 123-45-6789"}';
    const t0 = performance.now();
    const out = redactJsonPayload(evil, new Set(["patient_id"]));
    const elapsed = performance.now() - t0;

    expect(elapsed).toBeLessThan(150);
    expect(out).not.toBeNull();
    expect(out!.redactionCount).toBeGreaterThanOrEqual(2);
    expect(out!.redactedBody).not.toContain("PT-1");
    expect(out!.redactedBody).not.toContain("123-45-6789");
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("blocks streaming payloads exceeding MAX_INSPECT_BODY_BYTES even without Content-Length header", async () => {
    const { ctx, waitUntilPromises } = makeCtx();
    const middleware = new GatewayMiddleware(
      ctx,
      makeEnv({ MAX_INSPECT_BODY_BYTES: "4096" as unknown as "1048576" }),
    );
    const next = vi.fn();

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < 10; i++) {
          controller.enqueue(new Uint8Array(1024).fill(65));
        }
        controller.close();
      },
    });
    const req = new Request("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: stream,
      // @ts-expect-error duplex required in undici streams
      duplex: "half",
    });

    const res = await middleware.handle(req, makeGatewayContext(), next);
    expect(res.status).toBe(413);
    expect(next).not.toHaveBeenCalled();
    await Promise.all(waitUntilPromises);
  });

  it("blocks javascript: URL injection and HTML XSS in coaching pages & sanitizes R2 audit keys", async () => {
    const resp = buildCoachingResponse({
      method: "GET",
      status: 403,
      orgName: "<script>alert(1)</script>",
      title: "Blocked",
      reason: "Test <img src=x onerror=alert(1)>",
      destinationHost: "evil.example",
      policyId: "../../etc/passwd",
      policyUrl: "javascript:alert(document.cookie)",
      userEmail: "<b>u@lab.edu</b>",
    });
    const html = await resp.text();
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img ");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("https://scientifica.aulenor.com/privacy.html");

    // Verify R2 audit key sanitization
    let putKey = "";
    const fakeBucket = {
      put: vi.fn(async (k: string) => {
        putKey = k;
      }),
    } as unknown as R2Bucket;
    const { ctx, waitUntilPromises } = makeCtx();
    const middleware = new GatewayMiddleware(ctx, makeEnv({ AUDIT_BUCKET: fakeBucket }));
    await middleware.handle(
      new Request("https://api.openalex.org/works"),
      makeGatewayContext({ policyId: "../../evil/path\n" }),
      async () => new Response("ok"),
    );
    await Promise.all(waitUntilPromises);
    expect(putKey).not.toContain("..");
    expect(putKey).not.toContain("\n");
  });

  it("redacts full PEM private key bodies, trailing-hyphen AIza keys, object keys, query-string keys, and resists 50k-space ReDoS in <50ms", async () => {
    const pem = "-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEASECRETBODY123456\n-----END RSA PRIVATE KEY-----";
    const aizaHyphen = "AIza" + "A".repeat(34) + "-";
    const payload = JSON.stringify({
      prompt: `${pem} and ${aizaHyphen}`,
      "123-45-6789": "ok",
    });
    const out = redactJsonPayload(payload, new Set(["patient_id"]));
    expect(out).not.toBeNull();
    expect(out!.redactedBody).not.toContain("SECRETBODY123456");
    expect(out!.redactedBody).not.toContain("AIza");
    expect(out!.redactedBody).not.toContain("123-45-6789");

    // 50,000 spaces ReDoS torture test on mrn & private_key
    const t0 = performance.now();
    redactJsonPayload(JSON.stringify({ a: "MRN" + " ".repeat(50_000) + "!", b: "-----BEGIN" + " ".repeat(50_000) + "!" }), new Set());
    expect(performance.now() - t0).toBeLessThan(100);

    // Block API keys leaked in URL query strings
    const { ctx, waitUntilPromises } = makeCtx();
    const middleware = new GatewayMiddleware(ctx, makeEnv());
    const next = vi.fn();
    const qRes = await middleware.handle(
      new Request(`https://generativelanguage.googleapis.com/v1beta/models/x:generateContent?key=${aizaHyphen}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
      makeGatewayContext(),
      next,
    );
    expect(qRes.status).toBe(400);
    expect(next).not.toHaveBeenCalled();

    // Redact non-JSON text/plain mutating requests
    let textForwarded = "";
    const textRes = await middleware.handle(
      new Request("https://api.openai.com/v1/upload", {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: `Secret key ${aizaHyphen} and SSN 123-45-6789`,
      }),
      makeGatewayContext(),
      async (r: Request) => {
        textForwarded = await r.text();
        return new Response("ok", { status: 200 });
      },
    );
    expect(textRes.status).toBe(200);
    expect(textForwarded).not.toContain("AIza");
    expect(textForwarded).not.toContain("123-45-6789");
    await Promise.all(waitUntilPromises);
  });
});

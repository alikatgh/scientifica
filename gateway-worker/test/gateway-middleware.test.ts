// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import { describe, expect, it, vi } from "vitest";
import type {
  GatewayDevicePosture,
  GatewayIdentity,
  GatewayMiddlewareContext,
} from "@cloudflare/zt-types";

// Mock `cloudflare:workers` WorkerEntrypoint base class for direct RPC unit testing.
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

describe("GatewayMiddleware RPC contract", () => {
  it("streams GET passthrough with exactly one next() call and does not call identity/posture lazily when unconfigured", async () => {
    const { ctx, waitUntilPromises } = makeCtx();
    const middleware = new GatewayMiddleware(ctx, makeEnv());
    const gwCtx = makeGatewayContext({ host: "api.openalex.org", uri: "https://api.openalex.org/works" });
    const next = vi.fn(async (_req: Request) => new Response("streamed-payload", { status: 200 }));

    const res = await middleware.handle(new Request("https://api.openalex.org/works"), gwCtx, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(gwCtx.identity).not.toHaveBeenCalled();
    expect(gwCtx.devicePosture).not.toHaveBeenCalled();
    expect(res.status).toBe(200);
    expect(res.headers.get("x-scientifica-gateway")).toBe("verified");
    expect(await res.text()).toBe("streamed-payload");
    await Promise.all(waitUntilPromises);
  });

  it("redacts sensitive JSON keys and PHI/secret patterns before calling next() once", async () => {
    const { ctx, waitUntilPromises } = makeCtx();
    const middleware = new GatewayMiddleware(ctx, makeEnv());
    const gwCtx = makeGatewayContext();
    let capturedBody = "";
    const next = vi.fn(async (req: Request) => {
      capturedBody = await req.text();
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    const payload = {
      model: "claude-sonnet-4-5-20250929",
      patient_id: "PT-998877",
      messages: [
        {
          role: "user",
          content: "Compare cohort MRN: HOSP99123 with SSN 123-45-6789, key sk-proj-abcdefghijklmnopqrstuvwxyz1234, hf_abcdefghijklmnopqrstuv1234, and token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
        },
      ],
    };

    const req = new Request("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });

    const res = await middleware.handle(req, gwCtx, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-scientifica-gateway")).toBe("redacted");
    expect(Number(res.headers.get("x-scientifica-redactions"))).toBeGreaterThanOrEqual(4);

    const forwarded = JSON.parse(capturedBody) as {
      patient_id: string;
      messages: { content: string }[];
    };
    expect(forwarded.patient_id).toBe("[REDACTED]");
    expect(forwarded.messages[0]?.content).toContain("[REDACTED:MRN]");
    expect(forwarded.messages[0]?.content).toContain("[REDACTED:SSN]");
    expect(forwarded.messages[0]?.content).toContain("[REDACTED:API_KEY]");
    expect(forwarded.messages[0]?.content).toContain("[REDACTED:JWT]");
    expect(capturedBody).not.toContain("eyJhbGciOiJIUzI1NiJ9");
    expect(capturedBody).not.toContain("hf_abcdefghijklmnopqrstuv1234");
    expect(capturedBody).not.toContain("123-45-6789");
    expect(capturedBody).not.toContain("PT-998877");
    await Promise.all(waitUntilPromises);
  });

  it("returns synthetic 403 coaching page with 0 next() calls when identity is required and session is anonymous", async () => {
    const { ctx, waitUntilPromises } = makeCtx();
    const middleware = new GatewayMiddleware(
      ctx,
      makeEnv({ REQUIRE_IDENTITY: "true" as unknown as "false" }),
    );
    const gwCtx = makeGatewayContext({
      identity: vi.fn().mockResolvedValue(null),
    });
    const next = vi.fn();

    const res = await middleware.handle(new Request("https://api.openai.com/v1/chat/completions"), gwCtx, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toBe(403);
    expect(res.headers.get("x-scientifica-gateway-action")).toBe("coaching");
    const html = await res.text();
    expect(html).toContain("Institutional Sign-In Required");
    await Promise.all(waitUntilPromises);
  });

  it("handles identity lookup rejection separately from anonymous null with 503 and 0 next() calls", async () => {
    const { ctx, waitUntilPromises } = makeCtx();
    const middleware = new GatewayMiddleware(
      ctx,
      makeEnv({ REQUIRE_IDENTITY: "true" as unknown as "false" }),
    );
    const gwCtx = makeGatewayContext({
      identity: vi.fn().mockRejectedValue(new Error("RPC identity timeout")),
    });
    const next = vi.fn();

    const res = await middleware.handle(new Request("https://api.openai.com/v1/chat/completions"), gwCtx, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toBe(503);
    expect(await res.text()).toContain("Identity Verification Temporarily Unavailable");
    await Promise.all(waitUntilPromises);
  });

  it("enforces required device posture checks using posture.checks.passed and catches lookup failures", async () => {
    const { ctx, waitUntilPromises } = makeCtx();
    const middleware = new GatewayMiddleware(
      ctx,
      makeEnv({ REQUIRED_POSTURE_CHECKS: "disk-encryption,os-version" as unknown as "" }),
    );

    // Case 1: Missing one required check -> 403 synthetic coaching, 0 next() calls
    const failingCtx = makeGatewayContext({
      devicePosture: vi.fn().mockResolvedValue({ checks: { passed: ["disk-encryption"] } }),
    });
    const next1 = vi.fn();
    const res1 = await middleware.handle(new Request("https://api.anthropic.com/v1/messages"), failingCtx, next1);
    expect(next1).not.toHaveBeenCalled();
    expect(res1.status).toBe(403);

    // Case 2: Posture lookup rejects -> 403 unavailable, 0 next() calls
    const rejectedCtx = makeGatewayContext({
      devicePosture: vi.fn().mockRejectedValue(new Error("Posture unavailable")),
    });
    const next2 = vi.fn();
    const res2 = await middleware.handle(new Request("https://api.anthropic.com/v1/messages"), rejectedCtx, next2);
    expect(next2).not.toHaveBeenCalled();
    expect(res2.status).toBe(403);
    expect(await res2.text()).toContain("Device Posture Check Unavailable");

    // Case 3: All checks pass -> 1 next() call
    const passingCtx = makeGatewayContext({
      devicePosture: vi.fn().mockResolvedValue({ checks: { passed: ["disk-encryption", "os-version", "edr"] } }),
    });
    const next3 = vi.fn(async () => new Response("ok", { status: 200 }));
    const res3 = await middleware.handle(new Request("https://api.anthropic.com/v1/messages"), passingCtx, next3);
    expect(next3).toHaveBeenCalledTimes(1);
    expect(res3.status).toBe(200);
    await Promise.all(waitUntilPromises);
  });

  it("honors Gateway empty-body rules on HEAD and 204/205/304 responses and persists optional R2 audit", async () => {
    const putMock = vi.fn().mockResolvedValue(undefined);
    const mockBucket = { put: putMock } as unknown as R2Bucket;
    const { ctx, waitUntilPromises } = makeCtx();
    const middleware = new GatewayMiddleware(ctx, makeEnv({ AUDIT_BUCKET: mockBucket }));
    const gwCtx = makeGatewayContext({
      identity: vi.fn().mockResolvedValue({ email: "dr.curie@university.edu", groups: [{ name: "labs" }] }),
    });

    // HEAD request must have null body even if upstream returned body
    const headRes = await middleware.handle(
      new Request("https://api.openalex.org/works", { method: "HEAD" }),
      gwCtx,
      async () => new Response("should-be-stripped", { status: 200 }),
    );
    expect(headRes.status).toBe(200);
    expect(headRes.body).toBeNull();

    // 204 / 205 / 304 must have null body
    for (const status of [204, 205, 304]) {
      const res = await middleware.handle(
        new Request("https://api.openalex.org/works"),
        gwCtx,
        async () => new Response(null, { status }),
      );
      expect(res.status).toBe(status);
      expect(res.body).toBeNull();
    }

    await Promise.all(waitUntilPromises);
    expect(putMock).toHaveBeenCalledTimes(4);
  });
});

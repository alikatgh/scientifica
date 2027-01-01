// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import { WorkerEntrypoint } from "cloudflare:workers";
import type {
  GatewayDevicePosture,
  GatewayIdentity,
  GatewayMiddlewareContext,
  GatewayMiddlewareNext,
} from "@cloudflare/zt-types";
import { recordGatewayAudit, type GatewayAuditAction, type GatewayAuditEvent } from "./audit";
import { buildCoachingResponse } from "./coaching";
import { readBoundedText, redactJsonPayload, redactRawPatterns } from "./dlp";

export interface GatewayWorkerEnv extends Cloudflare.Env {
  AUDIT_BUCKET?: R2Bucket;
}

interface ParsedPolicyConfig {
  readonly requireIdentity: boolean;
  readonly requiredPostureChecks: readonly string[];
  readonly sensitiveJsonFields: ReadonlySet<string>;
  readonly maxInspectBodyBytes: number;
  readonly coachingPolicyUrl: string;
  readonly orgName: string;
}

const DEFAULT_MAX_INSPECT_BYTES = 1_048_576; // 1 MiB
const EMPTY_BODY_STATUSES = new Set([204, 205, 304]);

function parseConfig(env: GatewayWorkerEnv): ParsedPolicyConfig {
  const requireIdentity = String(env.REQUIRE_IDENTITY ?? "false").toLowerCase() === "true";
  const requiredPostureChecks = String(env.REQUIRED_POSTURE_CHECKS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const sensitiveJsonFields = new Set(
    String(env.REDACT_JSON_FIELDS ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.length > 0),
  );
  const parsedLimit = Number.parseInt(String(env.MAX_INSPECT_BODY_BYTES ?? DEFAULT_MAX_INSPECT_BYTES), 10);
  const maxInspectBodyBytes =
    Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 10 * 1024 * 1024) : DEFAULT_MAX_INSPECT_BYTES;

  return {
    requireIdentity,
    requiredPostureChecks,
    sensitiveJsonFields,
    maxInspectBodyBytes,
    coachingPolicyUrl: String(env.COACHING_POLICY_URL ?? "https://scientifica.aulenor.com/privacy.html"),
    orgName: String(env.ORG_NAME ?? "Scientifica Institutional Research"),
  };
}

/**
 * Normalizes a forwarded upstream Response to honor Cloudflare Gateway response & streaming rules:
 * - Status code strictly within [200, 599]
 * - Null body on HEAD requests or statuses 204, 205, 304
 * - Streams body directly without buffering
 */
function finalizeGatewayResponse(
  upstream: Response,
  requestMethod: string,
  redactionCount: number,
): Response {
  const status = upstream.status >= 200 && upstream.status <= 599 ? upstream.status : 502;
  const headers = new Headers(upstream.headers);
  headers.set("x-scientifica-gateway", redactionCount > 0 ? "redacted" : "verified");
  if (redactionCount > 0) {
    headers.set("x-scientifica-redactions", String(redactionCount));
  }

  const mustOmitBody = requestMethod.toUpperCase() === "HEAD" || EMPTY_BODY_STATUSES.has(status);
  if (mustOmitBody) {
    // Cancel unused body stream cleanly when omitting body on HEAD / 204 / 205 / 304.
    void upstream.body?.cancel();
    return new Response(null, { status, statusText: upstream.statusText, headers });
  }

  return new Response(upstream.body, {
    status,
    statusText: upstream.statusText,
    headers,
  });
}

/**
 * Cloudflare Gateway Forward HTTP middleware entrypoint for Scientifica.
 * Invoked by Cloudflare Gateway over RPC on permitted HTTP traffic matching a Forward policy.
 */
export class GatewayMiddleware extends WorkerEntrypoint<GatewayWorkerEnv> {
  async handle(
    request: Request,
    context: GatewayMiddlewareContext,
    next: GatewayMiddlewareNext,
  ): Promise<Response> {
    const config = parseConfig(this.env);
    const eventId = crypto.randomUUID();
    const timestamp = new Date().toISOString();

    let identity: GatewayIdentity | null = null;
    let posture: GatewayDevicePosture | null = null;

    const emitAudit = (
      action: GatewayAuditAction,
      responseStatus: number,
      redactionCount = 0,
      redactedFields: readonly string[] = [],
    ): void => {
      const event: GatewayAuditEvent = {
        eventId,
        timestamp,
        action,
        method: request.method,
        destinationHost: context.host,
        policyId: context.policyId,
        accountId: context.accountId,
        srcIp: context.srcIp,
        identityEmail: identity?.email ?? null,
        identityGroupCount: identity?.groups?.length ?? 0,
        passedPostureCount: posture ? posture.checks.passed.length : null,
        redactionCount,
        redactedFields,
        responseStatus,
      };
      this.ctx.waitUntil(recordGatewayAudit(event, this.env.AUDIT_BUCKET));
    };

    // 1. Lazily resolve Gateway identity only when required by policy or audit bucket is attached.
    //    Distinguish lookup failures (rejected Promise) from anonymous sessions (`null`).
    if (config.requireIdentity || this.env.AUDIT_BUCKET) {
      try {
        identity = await context.identity();
      } catch {
        if (config.requireIdentity) {
          const resp = buildCoachingResponse({
            method: request.method,
            status: 503,
            orgName: config.orgName,
            title: "Identity Verification Temporarily Unavailable",
            reason:
              "Cloudflare Gateway could not verify your institutional identity for this protected research endpoint. Please retry in a moment.",
            destinationHost: context.host,
            policyId: context.policyId,
            policyUrl: config.coachingPolicyUrl,
          });
          emitAudit("blocked_identity_lookup_failed", resp.status);
          return resp;
        }
        identity = null;
      }

      if (config.requireIdentity && !identity) {
        const resp = buildCoachingResponse({
          method: request.method,
          status: 403,
          orgName: config.orgName,
          title: "Institutional Sign-In Required",
          reason:
            "Sign in to Cloudflare One (WARP) with your institutional account before sending research data to external AI or scholarly APIs.",
          destinationHost: context.host,
          policyId: context.policyId,
          policyUrl: config.coachingPolicyUrl,
        });
        emitAudit("blocked_identity_required", resp.status);
        return resp;
      }
    }

    // 2. Lazily resolve Device Posture only when required posture check IDs are configured.
    //    Catch lookup rejections separately from missing check IDs.
    if (config.requiredPostureChecks.length > 0) {
      try {
        posture = await context.devicePosture();
      } catch {
        const resp = buildCoachingResponse({
          method: request.method,
          status: 403,
          orgName: config.orgName,
          title: "Device Posture Check Unavailable",
          reason:
            "This research endpoint requires a managed device verified by Cloudflare One Device Posture. Verify your WARP client status and retry.",
          destinationHost: context.host,
          policyId: context.policyId,
          policyUrl: config.coachingPolicyUrl,
          userEmail: identity?.email,
        });
        emitAudit("blocked_posture_lookup_failed", resp.status);
        return resp;
      }

      const passedSet = new Set(posture.checks.passed);
      const missingChecks = config.requiredPostureChecks.filter((id) => !passedSet.has(id));
      if (missingChecks.length > 0) {
        const resp = buildCoachingResponse({
          method: request.method,
          status: 403,
          orgName: config.orgName,
          title: "Managed Research Device Compliance Required",
          reason:
            "Your device did not pass all required institutional posture checks (such as disk encryption or OS patch level) to access this destination.",
          destinationHost: context.host,
          policyId: context.policyId,
          policyUrl: config.coachingPolicyUrl,
          userEmail: identity?.email,
        });
        emitAudit("blocked_posture_failed", resp.status);
        return resp;
      }
    }

    // 2.5. Inspect URL query strings for leaked credentials/PHI (e.g. ?key=AIza... or SSN/MRN).
    const parsedReqUrl = (() => {
      try {
        return new URL(request.url);
      } catch {
        return null;
      }
    })();
    if (parsedReqUrl && parsedReqUrl.search.length > 1) {
      let decodedSearch = parsedReqUrl.search;
      try {
        decodedSearch = decodeURIComponent(parsedReqUrl.search);
      } catch {
        // Keep raw query string if malformed percent-encoding
      }
      const queryScan = redactRawPatterns(decodedSearch);
      if (queryScan.redactionCount > 0) {
        const resp = buildCoachingResponse({
          method: request.method,
          status: 400,
          orgName: config.orgName,
          title: "Sensitive Credential or PHI Detected in URL Query String",
          reason:
            "API keys, tokens, or protected health identifiers must not be transmitted in URL query parameters. Pass credentials via request headers instead.",
          destinationHost: context.host,
          policyId: context.policyId,
          policyUrl: config.coachingPolicyUrl,
          userEmail: identity?.email,
        });
        emitAudit("blocked_body_limit", resp.status, queryScan.redactionCount, queryScan.redactedKeys);
        return resp;
      }
    }

    // 3. Pre-upstream DLP inspection on mutating requests (JSON, text, form, multipart, compressed).
    //    Explicit binary uploads (PDF/image/audio/video) stream through unless marked JSON/text.
    const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
    const isJsonContentType =
      contentType.includes("application/json") ||
      contentType.includes("+json") ||
      contentType.includes("text/json");
    const isBinaryMedia =
      contentType.startsWith("image/") ||
      contentType.startsWith("audio/") ||
      contentType.startsWith("video/") ||
      contentType.includes("application/pdf");
    const isMutating = request.method === "POST" || request.method === "PUT" || request.method === "PATCH";
    const shouldInspectBody = isMutating && request.body !== null && (isJsonContentType || !isBinaryMedia);

    let forwardRequest = request;
    let redactionCount = 0;
    let redactedFields: readonly string[] = [];

    if (shouldInspectBody) {
      const contentLengthHeader = request.headers.get("content-length");
      const declaredLength = contentLengthHeader ? Number.parseInt(contentLengthHeader, 10) : NaN;
      if (Number.isFinite(declaredLength) && declaredLength > config.maxInspectBodyBytes) {
        const resp = buildCoachingResponse({
          method: request.method,
          status: 413,
          orgName: config.orgName,
          title: "Payload Exceeds Institutional DLP Inspection Limit",
          reason: `Requests larger than ${Math.round(config.maxInspectBodyBytes / 1024)} KiB cannot be inspected by this Gateway DLP policy.`,
          destinationHost: context.host,
          policyId: context.policyId,
          policyUrl: config.coachingPolicyUrl,
          userEmail: identity?.email,
        });
        emitAudit("blocked_body_limit", resp.status);
        return resp;
      }

      const contentEncoding = (request.headers.get("content-encoding") ?? "").trim().toLowerCase();
      let inspectStream: ReadableStream<Uint8Array> | null = request.body;
      let wasDecompressed = false;
      if (contentEncoding && contentEncoding !== "identity") {
        if (contentEncoding === "gzip" || contentEncoding === "deflate") {
          inspectStream = request.body!.pipeThrough(new DecompressionStream(contentEncoding));
          wasDecompressed = true;
        } else {
          const resp = buildCoachingResponse({
            method: request.method,
            status: 415,
            orgName: config.orgName,
            title: "Unsupported Request Compression Under DLP Policy",
            reason: `Content-Encoding '${contentEncoding}' cannot be safely inspected by this Gateway DLP policy.`,
            destinationHost: context.host,
            policyId: context.policyId,
            policyUrl: config.coachingPolicyUrl,
            userEmail: identity?.email,
          });
          emitAudit("blocked_body_limit", resp.status);
          return resp;
        }
      }

      let rawBody: string | null;
      try {
        rawBody = await readBoundedText(inspectStream, config.maxInspectBodyBytes);
      } catch {
        const resp = buildCoachingResponse({
          method: request.method,
          status: 400,
          orgName: config.orgName,
          title: "Corrupted Compressed Payload Blocked by DLP Policy",
          reason: "Compressed request body failed decompression and could not be inspected.",
          destinationHost: context.host,
          policyId: context.policyId,
          policyUrl: config.coachingPolicyUrl,
          userEmail: identity?.email,
        });
        emitAudit("blocked_body_limit", resp.status);
        return resp;
      }

      if (rawBody === null) {
        const resp = buildCoachingResponse({
          method: request.method,
          status: 413,
          orgName: config.orgName,
          title: "Payload Exceeds Institutional DLP Inspection Limit",
          reason: `Requests larger than ${Math.round(config.maxInspectBodyBytes / 1024)} KiB cannot be inspected by this Gateway DLP policy.`,
          destinationHost: context.host,
          policyId: context.policyId,
          policyUrl: config.coachingPolicyUrl,
          userEmail: identity?.email,
        });
        emitAudit("blocked_body_limit", resp.status);
        return resp;
      }

      const outboundHeaders = new Headers(request.headers);
      outboundHeaders.delete("content-length");
      if (wasDecompressed) {
        outboundHeaders.delete("content-encoding");
      }

      if (isJsonContentType) {
        const redacted = redactJsonPayload(rawBody, config.sensitiveJsonFields);
        if (redacted?.depthExceeded) {
          const resp = buildCoachingResponse({
            method: request.method,
            status: 400,
            orgName: config.orgName,
            title: "JSON Payload Exceeds Institutional DLP Nesting Depth",
            reason:
              "Deeply nested JSON payloads (>32 levels) cannot be safely inspected by this Gateway DLP policy and were blocked to prevent data exfiltration.",
            destinationHost: context.host,
            policyId: context.policyId,
            policyUrl: config.coachingPolicyUrl,
            userEmail: identity?.email,
          });
          emitAudit("blocked_body_limit", resp.status);
          return resp;
        }

        if (redacted && redacted.redactionCount > 0) {
          redactionCount = redacted.redactionCount;
          redactedFields = redacted.redactedKeys;
          forwardRequest = new Request(request.url, {
            method: request.method,
            headers: outboundHeaders,
            body: redacted.redactedBody,
          });
        } else if (redacted === null) {
          // Malformed JSON: apply raw PHI/secret AND sensitiveJsonFields redaction
          const rawRedacted = redactRawPatterns(rawBody, config.sensitiveJsonFields);
          redactionCount = rawRedacted.redactionCount;
          redactedFields = rawRedacted.redactedKeys;
          forwardRequest = new Request(request.url, {
            method: request.method,
            headers: outboundHeaders,
            body: rawRedacted.redactedBody,
          });
        } else {
          forwardRequest = new Request(request.url, {
            method: request.method,
            headers: outboundHeaders,
            body: rawBody,
          });
        }
      } else {
        // Non-JSON text/form/multipart mutating payload: run bounded raw DLP
        const rawRedacted = redactRawPatterns(rawBody, config.sensitiveJsonFields);
        redactionCount = rawRedacted.redactionCount;
        redactedFields = rawRedacted.redactedKeys;
        forwardRequest = new Request(request.url, {
          method: request.method,
          headers: outboundHeaders,
          body: rawRedacted.redactedBody,
        });
      }
    }

    // 4. Continue to the original destination at most once via `next()`.
    const upstreamResponse = await next(forwardRequest);
    const finalResponse = finalizeGatewayResponse(upstreamResponse, request.method, redactionCount);

    emitAudit(
      redactionCount > 0 ? "redacted_and_forwarded" : "passthrough",
      finalResponse.status,
      redactionCount,
      redactedFields,
    );

    return finalResponse;
  }
}

export default {
  fetch(): Response {
    return new Response(
      JSON.stringify({
        service: "scientifica-gateway-worker",
        status: "ready",
        entrypoint: "GatewayMiddleware",
        note: "Invoke via a Cloudflare One Gateway Forward HTTP policy.",
      }),
      {
        status: 200,
        headers: { "content-type": "application/json; charset=utf-8" },
      },
    );
  },
};

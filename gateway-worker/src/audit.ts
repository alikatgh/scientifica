// Copyright (c) 2026 Aulenor LLC. All rights reserved.

export type GatewayAuditAction =
  | "passthrough"
  | "redacted_and_forwarded"
  | "blocked_identity_required"
  | "blocked_identity_lookup_failed"
  | "blocked_posture_failed"
  | "blocked_posture_lookup_failed"
  | "blocked_body_limit";

export interface GatewayAuditEvent {
  readonly eventId: string;
  readonly timestamp: string;
  readonly action: GatewayAuditAction;
  readonly method: string;
  readonly destinationHost: string;
  readonly policyId: string;
  readonly accountId: string;
  readonly srcIp: string;
  readonly identityEmail: string | null;
  readonly identityGroupCount: number;
  readonly passedPostureCount: number | null;
  readonly redactionCount: number;
  readonly redactedFields: readonly string[];
  readonly responseStatus: number;
}

/**
 * Emits a structured JSON observability log (for Workers Logs & Traces)
 * and optionally persists a bounded audit record to an attached R2 bucket.
 * Never logs raw request payloads, credentials, or sensitive field values.
 */
export async function recordGatewayAudit(
  event: GatewayAuditEvent,
  auditBucket?: R2Bucket,
): Promise<void> {
  console.log(JSON.stringify({ service: "scientifica-gateway-worker", ...event }));

  if (!auditBucket) {
    return;
  }

  const dayPrefix = event.timestamp.slice(0, 10);
  const safePolicyId = event.policyId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 128) || "unknown";
  const key = `gateway-audit/${dayPrefix}/${safePolicyId}/${event.eventId}.json`;
  try {
    await auditBucket.put(key, JSON.stringify(event), {
      httpMetadata: { contentType: "application/json; charset=utf-8" },
    });
  } catch (err) {
    console.error(
      JSON.stringify({
        service: "scientifica-gateway-worker",
        level: "error",
        message: "Failed to persist audit record to R2",
        eventId: event.eventId,
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }
}

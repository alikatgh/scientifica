// Copyright (c) 2026 Aulenor LLC. All rights reserved.

export interface RedactionResult {
  readonly redactedBody: string;
  readonly redactionCount: number;
  readonly redactedKeys: readonly string[];
}

const DEFAULT_SENSITIVE_PATTERNS: readonly { readonly label: string; readonly regex: RegExp }[] = [
  // Social Security Numbers (US)
  { label: "ssn", regex: /\b\d{3}-\d{2}-\d{4}\b/g },
  // Medical Record Numbers (explicit MRN labels)
  { label: "mrn", regex: /\b(?:MRN|Medical\s+Record(?:\s+Number)?)\s*[:#-]?\s*[A-Z0-9-]{5,16}\b/gi },
  // Raw cloud / LLM API keys accidentally pasted into prompts
  { label: "api_key", regex: /\b(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{35})\b/g },
];

/**
 * Bounded, deterministic JSON DLP redactor for outbound research AI requests.
 * Redacts configured sensitive JSON keys (case-insensitive) and high-confidence secret/PHI
 * string patterns before the request is forwarded upstream via `next(request)`.
 * Never throws on malformed JSON — returns `null` so the caller can decide how to proceed.
 */
export function redactJsonPayload(
  rawJson: string,
  sensitiveFieldNames: ReadonlySet<string>,
): RedactionResult | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return null;
  }

  let redactionCount = 0;
  const redactedKeys = new Set<string>();

  const visit = (value: unknown, depth: number): unknown => {
    // Bound recursion depth to prevent stack exhaustion on adversarial JSON.
    if (depth > 32) {
      return value;
    }

    if (typeof value === "string") {
      let current = value;
      for (const { label, regex } of DEFAULT_SENSITIVE_PATTERNS) {
        regex.lastIndex = 0;
        const matches = current.match(regex);
        if (matches && matches.length > 0) {
          redactionCount += matches.length;
          redactedKeys.add(`pattern:${label}`);
          current = current.replace(regex, `[REDACTED:${label.toUpperCase()}]`);
        }
      }
      return current;
    }

    if (Array.isArray(value)) {
      return value.map((item) => visit(item, depth + 1));
    }

    if (value !== null && typeof value === "object") {
      const record = value as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(record)) {
        if (sensitiveFieldNames.has(key.toLowerCase())) {
          redactionCount += 1;
          redactedKeys.add(key);
          out[key] = "[REDACTED]";
        } else {
          out[key] = visit(val, depth + 1);
        }
      }
      return out;
    }

    return value;
  };

  const transformed = visit(parsed, 0);
  if (redactionCount === 0) {
    return {
      redactedBody: rawJson,
      redactionCount: 0,
      redactedKeys: [],
    };
  }

  return {
    redactedBody: JSON.stringify(transformed),
    redactionCount,
    redactedKeys: Array.from(redactedKeys).sort(),
  };
}

/**
 * Reads a request body up to `maxBytes` without buffering unbounded streams.
 * Returns `null` if the body exceeds `maxBytes` so callers can stream or reject cleanly.
 */
export async function readBoundedText(
  stream: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<string | null> {
  if (!stream) {
    return "";
  }
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(combined);
}

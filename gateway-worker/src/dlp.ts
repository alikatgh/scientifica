// Copyright (c) 2026 Aulenor LLC. All rights reserved.

export interface RedactionResult {
  readonly redactedBody: string;
  readonly redactionCount: number;
  readonly redactedKeys: readonly string[];
  readonly depthExceeded?: boolean;
}

const MAX_JSON_DEPTH = 32;

const DEFAULT_SENSITIVE_PATTERNS: readonly { readonly label: string; readonly regex: RegExp }[] = [
  // Social Security Numbers (US)
  { label: "ssn", regex: /\b\d{3}-\d{2}-\d{4}\b/g },
  // Medical Record Numbers (explicit MRN labels)
  { label: "mrn", regex: /\b(?:MRN|Medical\s+Record(?:\s+Number)?)\s*[:#-]?\s*[A-Z0-9-]{5,16}\b/gi },
  // Raw cloud / LLM / VCS / Bearer / JWT credentials accidentally pasted into prompts
  {
    label: "api_key",
    regex: /\b(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{35}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{16,}|hf_[A-Za-z0-9]{20,})\b/g,
  },
  // Compact JWS/JWT tokens (`eyJ... . eyJ... . sig`)
  {
    label: "jwt",
    regex: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  },
  // PEM Private Key headers
  { label: "private_key", regex: /-----BEGIN\s+[A-Z0-9 ]*PRIVATE KEY-----/g },
];

function applyPatternRedactions(
  input: string,
  redactedKeys: Set<string>,
): { text: string; count: number } {
  let current = input;
  let count = 0;
  for (const { label, regex } of DEFAULT_SENSITIVE_PATTERNS) {
    regex.lastIndex = 0;
    let localHits = 0;
    const replaced = current.replace(regex, () => {
      localHits += 1;
      return `[REDACTED:${label.toUpperCase()}]`;
    });
    if (localHits > 0) {
      count += localHits;
      redactedKeys.add(`pattern:${label}`);
      current = replaced;
    }
  }
  return { text: current, count };
}

export function redactRawPatterns(raw: string): RedactionResult {
  const redactedKeys = new Set<string>();
  const { text, count } = applyPatternRedactions(raw, redactedKeys);

  return {
    redactedBody: count > 0 ? text : raw,
    redactionCount: count,
    redactedKeys: Array.from(redactedKeys).sort(),
  };
}

/**
 * Bounded, deterministic JSON DLP redactor for outbound research AI requests.
 * Redacts configured sensitive JSON keys (case-insensitive) and high-confidence secret/PHI
 * string patterns before the request is forwarded upstream via `next(request)`.
 * Fails closed (`depthExceeded: true`) if adversarial nesting exceeds MAX_JSON_DEPTH
 * so deep JSON nesting can never bypass DLP inspection.
 * Never throws on malformed JSON — returns `null` so the caller can apply raw pattern redaction or reject.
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
  let depthExceeded = false;
  const redactedKeys = new Set<string>();

  const visit = (value: unknown, depth: number): unknown => {
    // Fail closed if adversarial JSON nesting exceeds MAX_JSON_DEPTH
    if (depth > MAX_JSON_DEPTH) {
      depthExceeded = true;
      return "[REDACTED:DEPTH_LIMIT]";
    }

    if (typeof value === "string") {
      const { text, count } = applyPatternRedactions(value, redactedKeys);
      redactionCount += count;
      return text;
    }

    if (Array.isArray(value)) {
      return value.map((item) => visit(item, depth + 1));
    }

    if (value !== null && typeof value === "object") {
      const record = value as Record<string, unknown>;
      // Use null-prototype object to safely handle "__proto__" / "constructor" keys without pollution
      const out: Record<string, unknown> = Object.create(null);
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
  if (depthExceeded) {
    return {
      redactedBody: "",
      redactionCount,
      redactedKeys: Array.from(redactedKeys).sort(),
      depthExceeded: true,
    };
  }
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

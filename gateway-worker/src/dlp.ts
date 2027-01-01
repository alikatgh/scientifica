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
  // Medical Record Numbers (explicit MRN labels, O(N) non-overlapping whitespace)
  {
    label: "mrn",
    regex: /\b(?:MRN|Medical[ \t]+Record(?:[ \t]+Number)?)(?:[ \t]{0,4}[:#-][ \t]{0,4}|[ \t]{1,4})[A-Z0-9-]{5,16}\b/gi,
  },
  // Raw cloud / LLM / VCS / Bearer credentials (lookarounds handle trailing '-' on Google AIza keys)
  {
    label: "api_key",
    regex: /(?<![A-Za-z0-9_-])(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{35}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{16,}|hf_[A-Za-z0-9]{20,})(?![A-Za-z0-9_-])/g,
  },
  // Compact JWS/JWT tokens (`eyJ... . eyJ... . sig`)
  {
    label: "jwt",
    regex: /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}(?![A-Za-z0-9_-])/g,
  },
  // Full PEM Private Key blocks (header + base64 body + footer, O(N) linear)
  {
    label: "private_key",
    regex: /-----BEGIN (?:[A-Z0-9]{1,20} ){0,4}PRIVATE KEY-----(?:[\s\S]*?-----END (?:[A-Z0-9]{1,20} ){0,4}PRIVATE KEY-----|[\r\n\t A-Za-z0-9+/=]{0,16384})/g,
  },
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

export function redactRawPatterns(
  raw: string,
  sensitiveFieldNames?: ReadonlySet<string>,
): RedactionResult {
  const redactedKeys = new Set<string>();
  let { text, count } = applyPatternRedactions(raw, redactedKeys);

  if (sensitiveFieldNames && sensitiveFieldNames.size > 0) {
    for (const field of sensitiveFieldNames) {
      const clean = field.replace(/[^a-zA-Z0-9_-]/g, "");
      if (!clean) continue;
      // Redact both JSON-like ("field": "val") and form-like (field=val) occurrences in malformed/non-JSON payloads
      const jsonFieldRe = new RegExp(`("${clean}"\\s*:\\s*)(?:"(?:\\\\.|[^"\\\\])*"|[^,}\\s\\]]+)`, "gi");
      let fieldHits = 0;
      text = text.replace(jsonFieldRe, (_m, prefix: string) => {
        fieldHits += 1;
        return `${prefix}"[REDACTED]"`;
      });
      const formFieldRe = new RegExp(`((?:^|[&\\n\\r])${clean}=)([^&\\r\\n]+)`, "gi");
      text = text.replace(formFieldRe, (_m, prefix: string) => {
        fieldHits += 1;
        return `${prefix}%5BREDACTED%5D`;
      });
      if (fieldHits > 0) {
        count += fieldHits;
        redactedKeys.add(clean);
      }
    }
  }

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
        const keyCheck = applyPatternRedactions(key, redactedKeys);
        const safeKey = keyCheck.count > 0 ? keyCheck.text : key;
        if (keyCheck.count > 0) {
          redactionCount += keyCheck.count;
        }
        if (sensitiveFieldNames.has(key.toLowerCase())) {
          redactionCount += 1;
          redactedKeys.add(key);
          out[safeKey] = "[REDACTED]";
        } else {
          out[safeKey] = visit(val, depth + 1);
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

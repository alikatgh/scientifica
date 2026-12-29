// Copyright (c) 2026 Aulenor LLC. All rights reserved.

export interface CoachingPageOptions {
  readonly method: string;
  readonly status: number;
  readonly orgName: string;
  readonly title: string;
  readonly reason: string;
  readonly destinationHost: string;
  readonly policyId: string;
  readonly policyUrl: string;
  readonly userEmail?: string;
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Builds a synthetic Gateway coaching/block Response without calling `next()`.
 * Complies with Cloudflare Gateway response rules:
 * - Status strictly in [200, 599]
 * - Empty body for HEAD requests or statuses 204, 205, 304
 */
export function buildCoachingResponse(options: CoachingPageOptions): Response {
  const status = Math.min(599, Math.max(200, Math.trunc(options.status)));
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "x-scientifica-gateway-action": "coaching",
  });

  if (options.method.toUpperCase() === "HEAD" || status === 204 || status === 205 || status === 304) {
    return new Response(null, { status, headers });
  }

  const safeOrg = escapeHtml(options.orgName);
  const safeTitle = escapeHtml(options.title);
  const safeReason = escapeHtml(options.reason);
  const safeHost = escapeHtml(options.destinationHost);
  const safePolicyId = escapeHtml(options.policyId);
  const rawPolicyUrl = options.policyUrl.trim();
  const safePolicyUrl = /^https?:\/\//i.test(rawPolicyUrl)
    ? escapeHtml(rawPolicyUrl)
    : "https://scientifica.aulenor.com/privacy.html";
  const safeUser = options.userEmail ? escapeHtml(options.userEmail) : "Anonymous session";

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${safeTitle} — ${safeOrg}</title>
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif; background: #FAF9F6; color: #141C1B; line-height: 1.6; }
    main { max-width: 620px; margin: 72px auto; padding: 32px; background: #FFFFFF; border: 1px solid #DDE5E3; border-radius: 10px; }
    .eyebrow { font-size: 12px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: #0F766E; margin-bottom: 8px; }
    h1 { font-family: "Iowan Old Style", Georgia, serif; font-size: 26px; margin: 0 0 12px; }
    p { margin: 0 0 16px; color: #475553; font-size: 15px; }
    dl { display: grid; grid-template-columns: 140px 1fr; gap: 8px 12px; padding: 14px; background: #F2F5F4; border-radius: 6px; font-size: 13px; margin: 0 0 20px; }
    dt { font-weight: 600; color: #141C1B; }
    dd { margin: 0; color: #475553; word-break: break-all; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    a { color: #0F766E; font-weight: 600; text-decoration: none; }
    a:hover { text-decoration: underline; }
  </style>
</head>
<body>
  <main>
    <div class="eyebrow">${safeOrg} · Cloudflare Zero Trust Gateway</div>
    <h1>${safeTitle}</h1>
    <p>${safeReason}</p>
    <dl>
      <dt>Destination</dt><dd>${safeHost}</dd>
      <dt>Identity</dt><dd>${safeUser}</dd>
      <dt>Policy ID</dt><dd>${safePolicyId}</dd>
    </dl>
    <p><a href="${safePolicyUrl}" rel="noopener noreferrer">Review Research AI &amp; Data Governance Policy</a></p>
  </main>
</body>
</html>`;

  return new Response(html, { status, headers });
}

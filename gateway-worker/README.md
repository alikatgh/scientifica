# Scientifica Gateway Worker (Cloudflare One Forward Policy)

Institutional Zero Trust HTTP middleware for **Scientifica** built on Cloudflare Gateway's **Forward** action (`GatewayMiddleware` RPC entrypoint, typed with `@cloudflare/zt-types`).

## Capabilities

- **`GatewayMiddleware` RPC Entrypoint (`src/index.ts`):** Extends `WorkerEntrypoint<GatewayWorkerEnv>` from `cloudflare:workers` and implements `handle(request, context, next)`.
- **Zero Trust Identity & Device Posture Coaching (`src/coaching.ts`):** Lazily resolves `context.identity()` and `context.devicePosture()` only when policy vars require them, handles lookup rejections separately from anonymous/missing checks, and returns a synthetic HTML coaching page (`0` calls to `next()`) without leaking traffic upstream.
- **Pre-Upstream JSON DLP Redaction (`src/dlp.ts`):** Redacts configured JSON keys (`patient_id`, `mrn`, `ssn`, `raw_api_key`, `private_key`) and high-confidence PHI/API-key patterns on bounded JSON `POST`/`PUT`/`PATCH` payloads before calling `next(modifiedRequest)` once.
- **Streaming & Gateway Response Compliance:** Streams upstream response bodies directly without buffering, keeps final statuses strictly in `200`–`599`, and enforces empty bodies on `HEAD` requests and statuses `204`, `205`, and `304`.
- **Observability & Optional R2 Audit (`src/audit.ts`):** Emits structured JSON logs (`observability.enabled = true` and `observability.traces.enabled = true`) and optionally archives metadata-only compliance records to an R2 `AUDIT_BUCKET` via `this.ctx.waitUntil(...)`.

## Local Validation

```sh
npm install
npm run types
npm run typecheck
npm test
npm run deploy:dry-run
```

## Deploying & Scoping a Cloudflare One Gateway Forward Policy

1. Deploy the Worker to your Cloudflare One account:
   ```sh
   npm run deploy
   ```
2. In **Cloudflare One → Gateway → Firewall policies → HTTP**, create a **scoped** policy with action **Forward** targeting only your intended research AI / scholarly API hostnames (for example `api.anthropic.com`, `api.openai.com`, `generativelanguage.googleapis.com`, `api.deepseek.com`, `openrouter.ai`) and select `scientifica-gateway-worker`.
3. Test a permitted request routed through WARP / Cloudflare Gateway matching that Forward policy (note: calling the Worker's default `fetch()` URL directly does **not** exercise the Gateway RPC path).

## Important Cloudflare Gateway Behavior & Limitations

- **HTTPS traffic requires TLS decryption** in Gateway for HTTP Forward policies to apply.
- **Only the first matching Forward policy** invokes a Worker; modified request bytes are not inspected again before reaching the origin, while Gateway inspects the final response (including synthetic coaching responses).
- **WebSockets** bypass the Worker, and **Workers VPC** HTTP traffic matching a Forward policy is dropped.
- **Fail-closed:** Worker invocation errors or deleting the Worker while referenced by a saved Forward policy causes matching requests to fail (`500`). Update or disable the Forward policy before deleting the Worker.

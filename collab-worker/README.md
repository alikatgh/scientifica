# Scientifica Collaboration Worker (`collab-worker`)

Cloudflare Workers + SQLite-backed Durable Objects backend for **Scientifica Live Lab Rooms** (`https://collab.scientifica.aulenor.com`).

## Architecture
- **1 SQLite Durable Object (`LabRoomDO`) per Lab Room** (`getByName("room:<roomId>")`) — strong consistency, per-room isolation, zero global bottleneck.
- **Shard-per-invite-code lookup** (`getByName("invite:<inviteCode>")`) — constant-time SHA-256 invite-code verification.
- **Server-Enforced Blind PRISMA Screening:** When `blindScreening` is enabled on a room, `GET /api/rooms/:id/snapshot` hides other reviewers' votes for any `publicationKey` until the requesting reviewer has submitted their own vote for that paper.
- **Bounded Payloads:** Strict 512 KiB request body cap and 200-publication sync cap per request.
- **No Raw PDF Storage:** Only bibliographic metadata, page-anchored discussions, and PRISMA votes sync through Lab Rooms.

## Self-Hosting for Your University or Lab

```sh
cd collab-worker
npm install
npx wrangler types
npx tsc --noEmit
npx vitest run
npx wrangler deploy
```

Then enter your Worker URL in **Scientifica → Collaboration → Live Lab Rooms → Collab server URL**.

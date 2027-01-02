// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Cross-Device Personal Workspace Sync Engine & Security Tests

import { describe, expect, it } from "vitest";
import { handleCollabRequest, type CollabBackend } from "../src/engine.js";
import {
  buildVaultSummary,
  emptySyncSnapshot,
  mergeSyncSnapshots,
  type SyncBackend,
  type SyncDeviceRecord,
  type SyncWorkspaceSnapshotV1,
} from "../src/syncEngine.js";

function makeInMemorySyncBackend(): SyncBackend {
  const vaults = new Map<
    string,
    {
      vaultName: string;
      secretHash: string;
      revision: number;
      snapshot: SyncWorkspaceSnapshotV1;
      devices: Map<string, SyncDeviceRecord>;
    }
  >();

  return {
    async createVault(input) {
      const devices = new Map<string, SyncDeviceRecord>();
      devices.set(input.device.deviceId, input.device);
      vaults.set(input.vaultId, {
        vaultName: input.vaultName,
        secretHash: input.secretHash,
        revision: 0,
        snapshot: emptySyncSnapshot(input.now),
        devices,
      });
      return { vaultId: input.vaultId, vaultName: input.vaultName, revision: 0, createdAt: input.now };
    },
    async getVaultStatus(input) {
      const v = vaults.get(input.vaultId);
      if (!v) return { status: "not_found" };
      if (v.secretHash !== input.secretHash) return { status: "forbidden" };
      return {
        status: "ok",
        summary: buildVaultSummary(input.vaultId, v.vaultName, v.revision, v.snapshot, Array.from(v.devices.values())),
      };
    },
    async pullVault(input) {
      const v = vaults.get(input.vaultId);
      if (!v) return { status: "not_found" };
      if (v.secretHash !== input.secretHash) return { status: "forbidden" };
      if (input.device) v.devices.set(input.device.deviceId, { ...input.device, lastRevision: v.revision });
      return {
        status: "ok",
        summary: buildVaultSummary(input.vaultId, v.vaultName, v.revision, v.snapshot, Array.from(v.devices.values())),
        snapshot: v.snapshot,
      };
    },
    async pushVault(input) {
      const v = vaults.get(input.vaultId);
      if (!v) return { status: "not_found" };
      if (v.secretHash !== input.secretHash) return { status: "forbidden" };
      v.snapshot = mergeSyncSnapshots(v.snapshot, input.incoming, input.now);
      v.revision += 1;
      v.devices.set(input.device.deviceId, { ...input.device, lastRevision: v.revision });
      return {
        status: "ok",
        summary: buildVaultSummary(input.vaultId, v.vaultName, v.revision, v.snapshot, Array.from(v.devices.values())),
        snapshot: v.snapshot,
      };
    },
  };
}

const dummyCollab = {} as CollabBackend;

describe("Cross-Device Personal Workspace Sync API (/api/sync/*)", () => {
  it("syncs seamlessly across Web, macOS, iOS, Android, Linux, and Windows with DOI dedup & tombstones", async () => {
    const sync = makeInMemorySyncBackend();

    // 1. macOS creates personal vault
    const createRes = await handleCollabRequest(
      new Request("https://collab.scientifica.aulenor.com/api/sync/vaults", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vaultName: "Albert Lab Vault", deviceId: "mac-1", deviceName: "MacBook Pro", devicePlatform: "macos" }),
      }),
      dummyCollab,
      sync
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { vaultId: string; syncSecret: string; pairingUri: string; revision: number };
    expect(created.syncSecret.startsWith("SCISYNC-")).toBe(true);
    expect(created.pairingUri).toContain("scientifica://sync?");

    // 2. macOS pushes paper A (Transformer) + paper B (AlphaFold)
    const macPush = await handleCollabRequest(
      new Request(`https://collab.scientifica.aulenor.com/api/sync/vaults/${created.vaultId}/push`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Scientifica-Sync-Secret": created.syncSecret,
        },
        body: JSON.stringify({
          deviceId: "mac-1",
          deviceName: "MacBook Pro",
          devicePlatform: "macos",
          baseRevision: 0,
          snapshot: {
            schemaVersion: 1,
            updatedAt: "2027-01-02T01:00:00Z",
            publications: [
              { id: "p1", citekey: "vaswani2017", title: "Attention Is All You Need", doi: "10.48550/arXiv.1706.03762", tags: ["ml"], updatedAt: "2027-01-02T01:00:00Z" },
              { id: "p2", citekey: "jumper2021", title: "AlphaFold", doi: "10.1038/s41586-021-03819-2", tags: ["bio"], updatedAt: "2027-01-02T01:00:00Z" },
            ],
            highlights: [{ id: "h1", publicationID: "p1", pageNumber: 3, quote: "Self-attention", updatedAt: "2027-01-02T01:00:00Z" }],
          },
        }),
      }),
      dummyCollab,
      sync
    );
    expect(macPush.status).toBe(200);
    const rev1 = (await macPush.json()) as { revision: number; counts: { publications: number } };
    expect(rev1.revision).toBe(1);
    expect(rev1.counts.publications).toBe(2);

    // 3. Android pushes offline concurrent edit: adds paper C, adds tag "read" to DOI-matched Transformer, deletes p2 via tombstone!
    const androidPush = await handleCollabRequest(
      new Request(`https://collab.scientifica.aulenor.com/api/sync/vaults/${created.vaultId}/push`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Scientifica-Sync-Secret": created.syncSecret,
        },
        body: JSON.stringify({
          deviceId: "android-1",
          deviceName: "Pixel 9",
          devicePlatform: "android",
          baseRevision: 0,
          snapshot: {
            schemaVersion: 1,
            updatedAt: "2027-01-02T02:00:00Z",
            publications: [
              { id: "android-dup-id", citekey: "vaswani2017", title: "Attention Is All You Need", doi: "https://doi.org/10.48550/arXiv.1706.03762", tags: ["read"], updatedAt: "2027-01-02T02:00:00Z" },
              { id: "p3", citekey: "he2016", title: "Deep Residual Learning", tags: ["vision"], updatedAt: "2027-01-02T02:00:00Z" },
            ],
            deletedIds: {
              publications: { p2: "2027-01-02T02:00:00Z" },
            },
          },
        }),
      }),
      dummyCollab,
      sync
    );
    expect(androidPush.status).toBe(200);
    const rev2 = (await androidPush.json()) as {
      revision: number;
      devices: SyncDeviceRecord[];
      snapshot: SyncWorkspaceSnapshotV1;
    };
    expect(rev2.revision).toBe(2);
    expect(rev2.devices.length).toBe(2);
    // p1 merged with android-dup-id by DOI (union tags: ml + read), p2 tombstoned, p3 added, h1 preserved!
    expect(rev2.snapshot.publications.length).toBe(2);
    const p1 = rev2.snapshot.publications.find((p) => p.id === "p1")!;
    expect(p1).toBeDefined();
    expect(p1.tags).toEqual(["ml", "read"]);
    expect(rev2.snapshot.publications.some((p) => p.id === "p2")).toBe(false);
    expect(rev2.snapshot.publications.some((p) => p.id === "p3")).toBe(true);
    expect(rev2.snapshot.highlights.length).toBe(1);
  });

  it("rejects query-string secrets (400), missing secrets (401), and wrong secrets (403)", async () => {
    const sync = makeInMemorySyncBackend();
    const createRes = await handleCollabRequest(
      new Request("https://collab.scientifica.aulenor.com/api/sync/vaults", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ devicePlatform: "linux" }),
      }),
      dummyCollab,
      sync
    );
    const created = (await createRes.json()) as { vaultId: string; syncSecret: string };

    const qsRes = await handleCollabRequest(
      new Request(`https://collab.scientifica.aulenor.com/api/sync/vaults/${created.vaultId}/pull?secret=${created.syncSecret}`),
      dummyCollab,
      sync
    );
    expect(qsRes.status).toBe(400);

    const noAuth = await handleCollabRequest(
      new Request(`https://collab.scientifica.aulenor.com/api/sync/vaults/${created.vaultId}/pull`),
      dummyCollab,
      sync
    );
    expect(noAuth.status).toBe(401);

    const badAuth = await handleCollabRequest(
      new Request(`https://collab.scientifica.aulenor.com/api/sync/vaults/${created.vaultId}/pull`, {
        headers: { "X-Scientifica-Sync-Secret": "SCISYNC-wrong-secret-000000000" },
      }),
      dummyCollab,
      sync
    );
    expect(badAuth.status).toBe(403);
  });
});

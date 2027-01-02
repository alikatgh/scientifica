// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Cross-Device Personal Workspace Sync Engine & Security Tests

import { describe, expect, it } from "vitest";
import { handleCollabRequest, type CollabBackend } from "../src/engine.js";
import {
  buildVaultSummary,
  decryptSyncSnapshot,
  emptySyncSnapshot,
  encryptSyncSnapshot,
  mergeSyncSnapshots,
  type EncryptedSyncEnvelopeV1,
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
      e2eeEnabled: boolean;
      snapshot: SyncWorkspaceSnapshotV1;
      encryptedEnvelope: EncryptedSyncEnvelopeV1 | null;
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
        e2eeEnabled: input.e2eeEnabled,
        snapshot: emptySyncSnapshot(input.now),
        encryptedEnvelope: null,
        devices,
      });
      return {
        vaultId: input.vaultId,
        vaultName: input.vaultName,
        revision: 0,
        e2eeEnabled: input.e2eeEnabled,
        createdAt: input.now,
      };
    },
    async getVaultStatus(input) {
      const v = vaults.get(input.vaultId);
      if (!v) return { status: "not_found" };
      if (v.secretHash !== input.secretHash) return { status: "forbidden" };
      return {
        status: "ok",
        summary: buildVaultSummary(input.vaultId, v.vaultName, v.revision, v.snapshot, Array.from(v.devices.values()), v.e2eeEnabled),
      };
    },
    async pullVault(input) {
      const v = vaults.get(input.vaultId);
      if (!v) return { status: "not_found" };
      if (v.secretHash !== input.secretHash) return { status: "forbidden" };
      if (input.device) v.devices.set(input.device.deviceId, { ...input.device, lastRevision: v.revision });
      return {
        status: "ok",
        summary: buildVaultSummary(input.vaultId, v.vaultName, v.revision, v.snapshot, Array.from(v.devices.values()), v.e2eeEnabled),
        snapshot: v.snapshot,
        encryptedEnvelope: v.encryptedEnvelope,
      };
    },
    async pushVault(input) {
      const v = vaults.get(input.vaultId);
      if (!v) return { status: "not_found" };
      if (v.secretHash !== input.secretHash) return { status: "forbidden" };
      if (input.encryptedEnvelope) {
        if (v.revision > 0 && input.baseRevision !== v.revision) {
          return {
            status: "conflict",
            summary: buildVaultSummary(input.vaultId, v.vaultName, v.revision, emptySyncSnapshot(input.now), Array.from(v.devices.values()), true),
            encryptedEnvelope: v.encryptedEnvelope,
          };
        }
        v.e2eeEnabled = true;
        v.encryptedEnvelope = input.encryptedEnvelope;
        v.snapshot = emptySyncSnapshot(input.now);
        v.revision += 1;
        v.devices.set(input.device.deviceId, { ...input.device, lastRevision: v.revision });
        return {
          status: "ok",
          summary: buildVaultSummary(input.vaultId, v.vaultName, v.revision, v.snapshot, Array.from(v.devices.values()), true),
          snapshot: v.snapshot,
          encryptedEnvelope: v.encryptedEnvelope,
        };
      }
      if (v.e2eeEnabled) return { status: "e2ee_required" };
      v.snapshot = mergeSyncSnapshots(v.snapshot, input.incoming ?? emptySyncSnapshot(input.now), input.now);
      v.revision += 1;
      v.devices.set(input.device.deviceId, { ...input.device, lastRevision: v.revision });
      return {
        status: "ok",
        summary: buildVaultSummary(input.vaultId, v.vaultName, v.revision, v.snapshot, Array.from(v.devices.values()), false),
        snapshot: v.snapshot,
        encryptedEnvelope: null,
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

  it("enforces Zero-Knowledge AES-256-GCM E2EE with 409 optimistic conflict merge & fails closed on plaintext/wrong key", async () => {
    const sync = makeInMemorySyncBackend();
    const createRes = await handleCollabRequest(
      new Request("https://collab.scientifica.aulenor.com/api/sync/vaults", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vaultName: "Zero-Knowledge Vault",
          deviceId: "web-1",
          deviceName: "Web PWA",
          devicePlatform: "web",
          e2eeEnabled: true,
        }),
      }),
      dummyCollab,
      sync
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      vaultId: string;
      syncSecret: string;
      e2eeEnabled: boolean;
      pairingUri: string;
    };
    expect(created.e2eeEnabled).toBe(true);
    expect(created.pairingUri).toContain("e2ee=1");

    // Plaintext push to E2EE vault MUST fail closed (409)
    const plainReject = await handleCollabRequest(
      new Request(`https://collab.scientifica.aulenor.com/api/sync/vaults/${created.vaultId}/push`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Scientifica-Sync-Secret": created.syncSecret,
        },
        body: JSON.stringify({
          deviceId: "web-1",
          devicePlatform: "web",
          baseRevision: 0,
          snapshot: emptySyncSnapshot("2027-01-02T01:00:00Z"),
        }),
      }),
      dummyCollab,
      sync
    );
    expect(plainReject.status).toBe(409);

    // Device A encrypts & pushes rev 0 -> rev 1
    const snapA: SyncWorkspaceSnapshotV1 = {
      ...emptySyncSnapshot("2027-01-02T01:00:00Z"),
      publications: [
        { id: "p1", citekey: "vaswani2017", title: "Secret Preprint Alpha", tags: ["e2ee"], updatedAt: "2027-01-02T01:00:00Z" },
      ],
    };
    const envA = await encryptSyncSnapshot(snapA, created.syncSecret, created.vaultId);
    expect(JSON.stringify(envA)).not.toContain("Secret Preprint Alpha");

    // Wrong key & AAD vault swap MUST fail decryption
    await expect(decryptSyncSnapshot(envA, "SCISYNC-wrong-secret-000000000", created.vaultId)).rejects.toThrow();
    await expect(decryptSyncSnapshot(envA, created.syncSecret, "different-vault-id")).rejects.toThrow();

    const pushA = await handleCollabRequest(
      new Request(`https://collab.scientifica.aulenor.com/api/sync/vaults/${created.vaultId}/push`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Scientifica-Sync-Secret": created.syncSecret,
        },
        body: JSON.stringify({
          deviceId: "web-1",
          deviceName: "Web PWA",
          devicePlatform: "web",
          baseRevision: 0,
          encryptedEnvelope: envA,
        }),
      }),
      dummyCollab,
      sync
    );
    expect(pushA.status).toBe(200);
    const bodyA = (await pushA.json()) as { revision: number; e2eeEnabled: boolean; snapshot: SyncWorkspaceSnapshotV1 };
    expect(bodyA.revision).toBe(1);
    expect(bodyA.e2eeEnabled).toBe(true);
    expect(bodyA.snapshot.publications.length).toBe(0); // Server never holds plaintext!

    // Device B pushes stale baseRevision=0 -> gets 409 with rev 1 envelope -> decrypts, merges locally, re-encrypts & pushes rev 1 -> rev 2!
    const snapB: SyncWorkspaceSnapshotV1 = {
      ...emptySyncSnapshot("2027-01-02T02:00:00Z"),
      publications: [
        { id: "p2", citekey: "jumper2021", title: "Confidential Structure Study", tags: ["mobile"], updatedAt: "2027-01-02T02:00:00Z" },
      ],
    };
    const envBStale = await encryptSyncSnapshot(snapB, created.syncSecret, created.vaultId);
    const conflictRes = await handleCollabRequest(
      new Request(`https://collab.scientifica.aulenor.com/api/sync/vaults/${created.vaultId}/push`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Scientifica-Sync-Secret": created.syncSecret,
        },
        body: JSON.stringify({
          deviceId: "ios-1",
          deviceName: "iPhone 16",
          devicePlatform: "ios",
          baseRevision: 0,
          encryptedEnvelope: envBStale,
        }),
      }),
      dummyCollab,
      sync
    );
    expect(conflictRes.status).toBe(409);
    const conflictBody = (await conflictRes.json()) as {
      conflict: boolean;
      revision: number;
      encryptedEnvelope: EncryptedSyncEnvelopeV1;
    };
    expect(conflictBody.conflict).toBe(true);
    expect(conflictBody.revision).toBe(1);

    // Client B decrypts server envelope, merges deterministically, re-encrypts, retries with baseRevision=1
    const serverPlain = await decryptSyncSnapshot(conflictBody.encryptedEnvelope, created.syncSecret, created.vaultId);
    const mergedPlain = mergeSyncSnapshots(serverPlain, snapB, "2027-01-02T02:00:01Z");
    const envBMerged = await encryptSyncSnapshot(mergedPlain, created.syncSecret, created.vaultId);
    const pushB = await handleCollabRequest(
      new Request(`https://collab.scientifica.aulenor.com/api/sync/vaults/${created.vaultId}/push`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Scientifica-Sync-Secret": created.syncSecret,
        },
        body: JSON.stringify({
          deviceId: "ios-1",
          deviceName: "iPhone 16",
          devicePlatform: "ios",
          baseRevision: 1,
          encryptedEnvelope: envBMerged,
        }),
      }),
      dummyCollab,
      sync
    );
    expect(pushB.status).toBe(200);
    const finalBody = (await pushB.json()) as { revision: number; encryptedEnvelope: EncryptedSyncEnvelopeV1 };
    expect(finalBody.revision).toBe(2);
    const verified = await decryptSyncSnapshot(finalBody.encryptedEnvelope, created.syncSecret, created.vaultId);
    expect(verified.publications.map((p) => p.id).sort()).toEqual(["p1", "p2"]);
  });
});

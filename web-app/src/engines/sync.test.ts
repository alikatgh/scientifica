// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Cross-Device Sync Client & Pairing URI Unit Tests

import { describe, expect, it } from "vitest";
import {
  buildNativePairingUri,
  buildWebPairingUrl,
  parseSyncPairingInput,
  reconcileSyncedPublications,
} from "../services/sync";
import type { Publication } from "./types";

describe("Cross-Device Personal Workspace Sync Client", () => {
  it("round-trips native scientifica://sync URIs, web pairing links, and compact keys", () => {
    const cfg = {
      vaultId: "12345678-1234-4123-8123-123456789abc",
      syncSecret: "SCISYNC-AbCdEfGhIjKlMnOpQrStUvWx",
      serverUrl: "https://collab.scientifica.aulenor.com",
    };

    const nativeUri = buildNativePairingUri(cfg);
    expect(nativeUri).toContain("scientifica://sync?vault=");
    expect(parseSyncPairingInput(nativeUri)).toMatchObject(cfg);

    const webUrl = buildWebPairingUrl(cfg);
    expect(webUrl).toContain("#sync=");
    expect(parseSyncPairingInput(webUrl)).toMatchObject(cfg);

    const compact = `${cfg.vaultId}:${cfg.syncSecret}`;
    expect(parseSyncPairingInput(compact)).toMatchObject(cfg);
    expect(parseSyncPairingInput("invalid-key")).toBeNull();
  });

  it("preserves local IndexedDB hasLocalPDF flags when reconciling remote synced publications", () => {
    const localPub: Publication = {
      id: "p1",
      citekey: "vaswani2017",
      title: "Attention Is All You Need",
      authors: "Vaswani et al.",
      year: 2017,
      venue: "NeurIPS",
      abstractText: "Local abstract",
      tags: ["ml"],
      isFavorite: false,
      inReadingQueue: false,
      integrityStatus: "unchecked",
      hasLocalPDF: true,
      localPDFName: "attention.pdf",
      evidence: { researchQuestion: "", method: "", datasetOrCohort: "", keyResult: "", limitations: "" },
      notes: "",
      createdAt: "2026-01-01T00:00:00Z",
    };
    const remotePub: Publication = {
      ...localPub,
      hasLocalPDF: false,
      localPDFName: undefined,
      isFavorite: true,
      tags: ["ml", "transformers"],
    };

    const merged = reconcileSyncedPublications([localPub], [remotePub]);
    expect(merged.length).toBe(1);
    expect(merged[0]!.hasLocalPDF).toBe(true);
    expect(merged[0]!.localPDFName).toBe("attention.pdf");
    expect(merged[0]!.isFavorite).toBe(true);
    expect(merged[0]!.tags).toEqual(["ml", "transformers"]);
  });
});

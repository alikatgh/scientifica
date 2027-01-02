// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Scientifica v7.2.0 Verification Suite: Zero-Knowledge E2EE Sync (AES-256-GCM + HKDF-SHA256) & Local OCR Detection.

import { describe, expect, it } from "vitest";
import {
  buildNativePairingUri,
  buildWebPairingUrl,
  decryptSyncSnapshot,
  encryptSyncSnapshot,
  mergeWorkspaceSnapshotsClient,
  parseSyncPairingInput,
  type SyncWorkspaceSnapshotV1,
} from "../services/sync";
import { detectScannedPages } from "../components/pdf/pdfOcrEngine";
import { parseWebShareTargetParams } from "../services/platformApis";
import { buildObsidianMarkdownExport, filterGraphNodesAndEdges } from "../components/CitationKnowledgeGraph";
import { buildPdfDocumentOptions, computeAutomaticZoom } from "../components/pdf/pdfjsRuntime";
import {
  buildRawBypassUrl,
  inferArxivIdFromPdfUrl,
  inferDoiFromPdfUrl,
  inferPdfFilenameFromUrl,
  parseInterceptedPdfUrl,
} from "../services/extensionBridge";
import {
  cleanPdfCitationText,
  matchReferenceToPublication,
  parseBibliographyFromPages,
  repairAuthorTitledPublications,
} from "../components/pdf/pdfReferenceResolver";

function makeSnap(pubs: Array<{ id: string; title: string; doi?: string; tags?: string[]; updatedAt?: string }>, deletedPubs: Record<string, string> = {}): SyncWorkspaceSnapshotV1 {
  return {
    schemaVersion: 1,
    updatedAt: "2027-01-02T12:00:00Z",
    publications: pubs.map(p => ({
      id: p.id,
      citekey: p.id,
      title: p.title,
      authors: "Author A",
      year: 2026,
      venue: "Nature",
      doi: p.doi,
      abstractText: "",
      tags: p.tags ?? [],
      isFavorite: false,
      inReadingQueue: false,
      integrityStatus: "unchecked",
      evidence: { researchQuestion: "", method: "", datasetOrCohort: "", keyResult: "", limitations: "" },
      notes: "",
      hasLocalPDF: false,
      createdAt: p.updatedAt ?? "2027-01-02T12:00:00Z",
      updatedAt: p.updatedAt ?? "2027-01-02T12:00:00Z",
    })),
    collections: [],
    highlights: [],
    screeningRecords: [],
    labEntries: [],
    rebuttals: [],
    savedSmartSearches: [],
    pdfAnnotations: {},
    pdfBookmarks: {},
    deletedIds: {
      publications: deletedPubs,
      collections: {},
      highlights: {},
      labEntries: {},
      rebuttals: {},
    },
  };
}

describe("Scientifica v7.2.0 — Zero-Knowledge E2EE Sync & Local OCR", () => {
  it("encrypts and decrypts snapshots with HKDF-SHA256 + AES-256-GCM, random IVs, and AAD vault binding", async () => {
    const secret = "SCISYNC-0123456789abcdef0123456789abcdef";
    const vaultId = "vault-e2ee-test-0001";
    const snap = makeSnap([{ id: "p1", title: "Confidential Preprint 2027", doi: "10.1000/secret" }]);

    const env1 = await encryptSyncSnapshot(snap, secret, vaultId);
    const env2 = await encryptSyncSnapshot(snap, secret, vaultId);
    expect(env1.v).toBe(1);
    expect(env1.alg).toBe("AES-256-GCM");
    expect(env1.kdf).toBe("HKDF-SHA256");
    expect(env1.iv).not.toBe(env2.iv); // Fresh random 96-bit IV every push
    expect(JSON.stringify(env1)).not.toContain("Confidential Preprint");

    const plain = await decryptSyncSnapshot(env1, secret, vaultId);
    expect(plain.publications[0]?.title).toBe("Confidential Preprint 2027");

    // Wrong secret or swapped vaultId (AAD mismatch) must fail authentication
    await expect(decryptSyncSnapshot(env1, "SCISYNC-wrong-secret-0000000000000", vaultId)).rejects.toThrow();
    await expect(decryptSyncSnapshot(env1, secret, "vault-other-9999")).rejects.toThrow();
  });

  it("round-trips e2ee=1 flag in both native scientifica://sync and web #sync= pairing URIs", () => {
    const cfg = {
      vaultId: "12345678-abcd-efgh",
      syncSecret: "SCISYNC-abcdefghijklmnopqrstuv",
      serverUrl: "https://collab.scientifica.aulenor.com",
      e2eeEnabled: true,
    };
    const nativeUri = buildNativePairingUri(cfg);
    expect(nativeUri).toContain("e2ee=1");
    const parsedNative = parseSyncPairingInput(nativeUri);
    expect(parsedNative?.e2eeEnabled).toBe(true);
    expect(parsedNative?.vaultId).toBe(cfg.vaultId);

    const webUrl = buildWebPairingUrl(cfg);
    const parsedWeb = parseSyncPairingInput(webUrl);
    expect(parsedWeb?.e2eeEnabled).toBe(true);
    expect(parsedWeb?.syncSecret).toBe(cfg.syncSecret);
  });

  it("merges concurrent client snapshots with DOI deduplication, tag union, and tombstones", () => {
    const remote = makeSnap([
      { id: "p1", title: "Attention Is All You Need", doi: "10.48550/arXiv.1706.03762", tags: ["ml"], updatedAt: "2027-01-02T10:00:00Z" },
      { id: "p2", title: "Old Paper", updatedAt: "2027-01-02T10:00:00Z" },
    ]);
    const local = makeSnap(
      [
        { id: "dup1", title: "Attention Is All You Need", doi: "https://doi.org/10.48550/arXiv.1706.03762", tags: ["read"], updatedAt: "2027-01-02T11:00:00Z" },
        { id: "p3", title: "AlphaFold 3", tags: ["bio"], updatedAt: "2027-01-02T11:00:00Z" },
      ],
      { p2: "2027-01-02T11:05:00Z" }
    );
    const merged = mergeWorkspaceSnapshotsClient(remote, local, "2027-01-02T12:00:00Z");
    expect(merged.publications.map(p => p.id).sort()).toEqual(["p1", "p3"]);
    expect(merged.publications.find(p => p.id === "p1")?.tags.sort()).toEqual(["ml", "read"]);
  });

  it("detects scanned image-only PDF pages accurately", () => {
    const audit = detectScannedPages([
      "Title: Deep Learning in Genomics with extensive searchable text layer.",
      "   \n  ",
      "fig 1",
      "Another full page of crisp searchable typography exceeding twenty characters easily.",
    ]);
    expect(audit.totalPages).toBe(4);
    expect(audit.scannedPages).toEqual([2, 3]);
    expect(audit.textPages).toBe(2);
  });

  it("parses OS Web Share Target URLs, DOIs, and arXiv IDs cleanly", () => {
    const shared = parseWebShareTargetParams(
      "?share_title=Attention+Is+All+You+Need&share_text=Check+doi:10.48550/arXiv.1706.03762&share_url=https://arxiv.org/abs/1706.03762"
    );
    expect(shared?.title).toBe("Attention Is All You Need");
    expect(shared?.doi).toBe("10.48550/arXiv.1706.03762");
    expect(shared?.arxivID).toBe("1706.03762");
    expect(shared?.url).toBe("https://arxiv.org/abs/1706.03762");
    expect(parseWebShareTargetParams("")).toBeNull();
  });

  it("exports Obsidian-compatible [[wikilink]] citation graph Markdown", () => {
    const md = buildObsidianMarkdownExport(
      [
        {
          id: "pub:1",
          label: "Vaswani 2017",
          title: "Attention Is All You Need",
          authors: "Vaswani et al.",
          year: 2017,
          kind: "focal",
          origin: "focal",
          hasLocalPDF: true,
          degree: 1,
        },
        {
          id: "ref:25",
          label: "[25] Marcus 1993",
          title: "Building a Large Annotated Corpus of English: The Penn Treebank",
          authors: "Marcus",
          year: "1993",
          doi: "10.3115/1075671.1075742",
          kind: "cited_ref",
          origin: "cited_in_pdf",
          degree: 1,
        },
      ],
      [{ source: "pub:1", target: "ref:25", kind: "cites" }],
      "Attention Is All You Need"
    );
    expect(md).toContain("[[Attention Is All You Need]]");
    expect(md).toContain("[[Building a Large Annotated Corpus of English The Penn Treebank]]");
    expect(md).toContain("10.3115/1075671.1075742");
  });

  it("parses unnumbered ICML/ACL Author-Year bibliographies cleanly while stripping running headers and Appendices", () => {
    const refs = parseBibliographyFromPages([
      {
        page: 1,
        text: "Convolutional Sequence to Sequence Learning\nJonas Gehring, Michael Auli, David Grangier\n1. Introduction\nWe present ConvS2S.",
      },
      {
        page: 10,
        text: [
          "Convolutional Sequence to Sequence Learning",
          "References",
          "Bradbury, James, Merity, Stephen, Xiong, Caiming, and",
          "Socher, Richard. Quasi-Recurrent Neural Networks.",
          "arXiv preprint arXiv:1611.01576, 2016.",
          "Cho, Kyunghyun, Van Merriënboer, Bart, Gulcehre,",
          "Caglar, Bahdanau, Dzmitry, and Bengio, Yoshua. Learn-",
          "ing Phrase Representations using RNN Encoder-Decoder",
          "for Statistical Machine Translation. In Proc. of EMNLP, 2014.",
          "Collobert, Ronan, Kavukcuoglu, Koray, and Farabet,",
          "Clement. Torch7: A Matlab-like Environment for Machine",
          "Learning. In BigLearn, NIPS Workshop, 2011.",
          "URL http://torch.ch.",
          "Dauphin, Yann N., Fan, Angela, Auli, Michael, and Grang-",
          "ier, David. Language modeling with gated linear units.",
          "arXiv preprint arXiv:1612.08083, 2016.",
          "Elman, Jeffrey L. Finding Structure in Time. Cognitive",
          "Science, 14:179–211, 1990.",
          "Hochreiter, Sepp and Schmidhuber, Jürgen. Long short-",
          "term memory. Neural computation, 9(8):1735–1780,",
          "1997.",
          "10",
        ].join("\n"),
      },
      {
        page: 11,
        text: [
          "Convolutional Sequence to Sequence Learning",
          "Ioffe, Sergey and Szegedy, Christian. Batch normalization:",
          "Accelerating deep network training by reducing internal",
          "covariate shift. In Proc. of ICML, pp. 448–456, 2015.",
          "L'Hostis, Gurvan, Grangier, David, and Auli, Michael. Vo-",
          "cabulary Selection Strategies for Neural Machine Trans-",
          "lation. arXiv preprint arXiv:1610.00072, 2016.",
          "Oord, Aaron van den, Kalchbrenner, Nal, and Kavukcuoglu,",
          "Koray. Conditional image generation with pixelcnn de-",
          "coders. arXiv preprint arXiv:1606.05328, 2016b.",
          "Appendix A. Hyperparameter Details",
          "In this appendix we list learning rates from 2016 and 2017.",
          "11",
        ].join("\n"),
      },
    ]);
    expect(refs.length).toBe(9);
    expect(refs.map(r => r.firstAuthorSurname)).toEqual([
      "bradbury",
      "cho",
      "collobert",
      "dauphin",
      "elman",
      "hochreiter",
      "ioffe",
      "l'hostis",
      "oord",
    ]);
    expect(refs[0]!.titleGuess).toContain("Quasi-Recurrent Neural Networks");
    expect(refs[0]!.arxiv).toBe("1611.01576");
    expect(refs[1]!.titleGuess).toContain("Learning Phrase Representations");
    expect(refs.some(r => r.titleGuess.includes("Convolutional Sequence to Sequence Learning"))).toBe(false);
    expect(refs.some(r => r.rawText.includes("Hyperparameter Details"))).toBe(false);
  });

  it("extracts real paper titles & surnames from NeurIPS first-name-first references and repairs legacy author-titled rows", () => {
    const refs = parseBibliographyFromPages([
      {
        page: 11,
        text: [
          "References",
          "[28] Romain Paulus, Caiming Xiong, and Richard Socher. A deep reinforced model for abstractive summarization. arXiv preprint arXiv:1705.04304, 2017.",
          "[29] Zhouhan Lin, Minwei Feng, Cicero Nogueira dos Santos, Mo Yu, Bing Xiang, Bowen Zhou, and Yoshua Bengio. A structured self-attentive sentence embedding. arXiv preprint arXiv:1703.03130, 2017.",
          "[30] Minh-Thang Luong, Quoc V. Le, Ilya Sutskever, Oriol Vinyals, and Lukasz Kaiser. Multi-task sequence to sequence learning. arXiv preprint arXiv:1511.06114, 2015.",
          "[31] Oleksii Kuchaiev and Boris Ginsburg. Factorization tricks for LSTM networks. arXiv preprint arXiv:1703.10722, 2017.",
          "[32] Nal Kalchbrenner, Lasse Espeholt, Karen Simonyan, Aaron van den Oord, Alex Graves, and Ko- ray Kavukcuoglu. Neural machine translation in linear time. arXiv preprint arXiv:1610.10099, 2017.",
          "[33] Francois Chollet. Xception: Deep learning with depthwise separable convolutions. arXiv preprint arXiv:1610.02357, 2016.",
        ].join("\n"),
      },
    ]);
    expect(refs.length).toBe(6);
    expect(refs[0]!.titleGuess).toBe("A deep reinforced model for abstractive summarization");
    expect(refs[0]!.firstAuthorSurname).toBe("paulus");
    expect(refs[1]!.titleGuess).toBe("A structured self-attentive sentence embedding");
    expect(refs[1]!.firstAuthorSurname).toBe("lin");
    expect(refs[2]!.titleGuess).toBe("Multi-task sequence to sequence learning");
    expect(refs[2]!.firstAuthorSurname).toBe("luong");
    expect(refs[3]!.titleGuess).toBe("Factorization tricks for LSTM networks");
    expect(refs[3]!.firstAuthorSurname).toBe("kuchaiev");
    expect(refs[4]!.titleGuess).toBe("Neural machine translation in linear time");
    expect(refs[4]!.firstAuthorSurname).toBe("kalchbrenner");
    expect(refs[5]!.titleGuess).toBe("Xception: Deep learning with depthwise separable convolutions");
    expect(refs[5]!.firstAuthorSurname).toBe("chollet");

    // Verify automatic legacy repair for already-imported author-in-title rows
    const { updated, repairedCount } = repairAuthorTitledPublications([
      {
        id: "old-1",
        title: "Romain Paulus, Caiming Xiong, and Richard Socher",
        authors: "Romain et al.",
        year: 2017,
        venue: "",
        citekey: "romain2017",
        abstractText: "",
        tags: ["traced-reference"],
        isFavorite: false,
        inReadingQueue: true,
        integrityStatus: "unchecked",
        evidence: { researchQuestion: "", method: "", datasetOrCohort: "", keyResult: "", limitations: "" },
        notes: "Extracted from vaswani2017 p. 11:\nRomain Paulus, Caiming Xiong, and Richard Socher. A deep reinforced model for abstractive summarization. arXiv preprint arXiv:1705.04304, 2017.",
        createdAt: "2027-01-02T00:00:00Z",
      },
    ]);
    expect(repairedCount).toBe(1);
    expect(updated[0]!.title).toBe("A deep reinforced model for abstractive summarization");
    expect(updated[0]!.authors).toContain("Romain Paulus");
    expect(updated[0]!.citekey).toBe("paulus2017");
  });

  it("keeps downloaded PDF Ready nodes visible under Cited in PDF filter and fuzzy-matches downloaded library articles", () => {
    // 1) Initial-author & TeX accent cleanup ("M. Schuster and K. K. Paliwal", "Gr¨ unwald")
    expect(cleanPdfCitationText("P. D. Gr¨ unwald")).toBe("P. D. Grünwald");
    const refs = parseBibliographyFromPages([
      {
        page: 12,
        text: [
          "References",
          "[13] P. D. Gr¨ unwald. The Minimum Description Length Principle. MIT Press, 2007.",
          "[27] Ilya Sutskever, James Martens, and Geoffrey Hinton. Generating text with recurrent neural networks. In ICML, 2011.",
          "[28] M. Schuster and K. K. Paliwal. Bidirectional recurrent neural networks. IEEE Transactions on Signal Processing, 45(11):2673-2681, 1997.",
        ].join("\n"),
      },
    ]);
    expect(refs.length).toBe(3);
    expect(refs[0]!.firstAuthorSurname).toBe("grünwald");
    expect(refs[0]!.titleGuess).toContain("Minimum Description Length Principle");
    expect(refs[1]!.firstAuthorSurname).toBe("sutskever");
    expect(refs[1]!.titleGuess).toContain("Generating text with recurrent neural networks");
    expect(refs[2]!.firstAuthorSurname).toBe("schuster");
    expect(refs[2]!.titleGuess).toContain("Bidirectional recurrent neural networks");

    // 2) Fuzzy match against already-downloaded library articles (case/diacritic/prefix/arXiv tolerant)
    const library = [
      {
        id: "lib-grunwald",
        title: "The Minimum Description Length Principle (Adaptive Computation and Machine Learning)",
        authors: "Peter D. Grunwald",
        year: 2007,
        venue: "MIT Press",
        citekey: "grunwald2007",
        abstractText: "",
        tags: [],
        isFavorite: false,
        inReadingQueue: false,
        integrityStatus: "verified" as const,
        evidence: { researchQuestion: "", method: "", datasetOrCohort: "", keyResult: "", limitations: "" },
        hasLocalPDF: true,
        notes: "",
        createdAt: "2027-01-02T00:00:00Z",
      },
      {
        id: "lib-alex",
        title: "Generating sequences with recurrent neural networks",
        authors: "Alex et al.",
        year: 2013,
        venue: "arXiv",
        citekey: "alex2013",
        abstractText: "",
        tags: [],
        isFavorite: false,
        inReadingQueue: false,
        integrityStatus: "verified" as const,
        evidence: { researchQuestion: "", method: "", datasetOrCohort: "", keyResult: "", limitations: "" },
        hasLocalPDF: true,
        notes: "Extracted from gehring2017 p. 10:\nAlex Graves. Generating sequences with recurrent neural networks. arXiv preprint arXiv:1308.0850, 2013.",
        createdAt: "2027-01-02T00:00:00Z",
      },
    ];
    expect(matchReferenceToPublication(refs[0]!, library)?.id).toBe("lib-grunwald");

    // Repair first-name-only author stub ("Alex et al." -> "Alex Graves", citekey "graves2013")
    // AND 1-word stub title ("Tieleman" -> full ICML 2008 title)
    const repaired = repairAuthorTitledPublications([
      ...library,
      {
        id: "lib-tieleman",
        title: "Tieleman",
        authors: "Tieleman et al.",
        year: 2008,
        venue: "",
        citekey: "ref2008",
        abstractText: "",
        tags: ["traced-reference"],
        isFavorite: false,
        inReadingQueue: true,
        integrityStatus: "unchecked" as const,
        evidence: { researchQuestion: "", method: "", datasetOrCohort: "", keyResult: "", limitations: "" },
        hasLocalPDF: false,
        notes: "Extracted from sutskever2008 p. 8:\nT. Tieleman. Training restricted Boltzmann machines using approximations to the likelihood gradient. In ICML, 2008.",
        createdAt: "2027-01-02T00:00:00Z",
      },
    ]);
    expect(repaired.repairedCount).toBe(2);
    expect(repaired.updated[1]!.authors).toBe("Alex Graves");
    expect(repaired.updated[1]!.citekey).toBe("graves2013");
    expect(repaired.updated[2]!.title).toContain("Training restricted Boltzmann machines");
    expect(repaired.updated[2]!.citekey).toBe("tieleman2008");

    // 3) Cited in PDF filter MUST keep BOTH green pdf_ready AND blue cited_ref nodes!
    const filtered = filterGraphNodesAndEdges(
      [
        {
          id: "pub:focal",
          label: "Graves 2013",
          title: "Generating sequences with recurrent neural networks",
          authors: "Alex Graves",
          year: 2013,
          kind: "focal",
          origin: "focal",
          hasLocalPDF: true,
          degree: 2,
        },
        {
          id: "pub:lib-grunwald",
          label: "[13] Grünwald 2007",
          title: "The Minimum Description Length Principle",
          authors: "Peter D. Grunwald",
          year: 2007,
          kind: "pdf_ready",
          origin: "cited_in_pdf",
          hasLocalPDF: true,
          degree: 1,
        },
        {
          id: "ref:num-28",
          label: "[28] Schuster 1997",
          title: "Bidirectional recurrent neural networks",
          authors: "M. Schuster",
          year: "1997",
          kind: "cited_ref",
          origin: "cited_in_pdf",
          hasLocalPDF: false,
          degree: 1,
        },
        {
          id: "fwd:1",
          label: "Vaswani 2017",
          title: "Attention Is All You Need",
          authors: "Ashish Vaswani",
          year: 2017,
          kind: "cited_by",
          origin: "cited_by",
          hasLocalPDF: false,
          degree: 1,
        },
      ],
      [
        { source: "pub:focal", target: "pub:lib-grunwald", kind: "cites" },
        { source: "pub:focal", target: "ref:num-28", kind: "cites" },
        { source: "fwd:1", target: "pub:focal", kind: "cited_by" },
      ],
      "cited_ref",
      ""
    );
    expect(filtered.visibleNodes.map(n => n.id)).toEqual(["pub:focal", "pub:lib-grunwald", "ref:num-28"]);
    expect(filtered.visibleEdges.length).toBe(2);
  });

  it("configures MV3-safe PDF.js 6.5 runtime options (CMaps, StandardFonts, WASM, HWA) and parses extension PDF URLs", () => {
    const opts = buildPdfDocumentOptions(new Uint8Array([37, 80, 68, 70, 45]));
    expect(opts.cMapPacked).toBe(true);
    expect(opts.cMapUrl).toContain("pdfjs/cmaps/");
    expect(opts.standardFontDataUrl).toContain("pdfjs/standard_fonts/");
    expect(opts.iccUrl).toContain("pdfjs/iccs/");
    expect(opts.wasmUrl).toContain("pdfjs/wasm/");
    expect(opts.enableHWA).toBe(true);
    expect(opts.isEvalSupported).toBe(false);

    // Automatic Zoom caps at 1.25x on wide monitors and fits width on narrow panes
    expect(computeAutomaticZoom(1440, 612, 1)).toBe(1.25);
    expect(computeAutomaticZoom(640, 612, 1)).toBeCloseTo(0.97, 2);

    // Chrome Extension PDF takeover URL parsing (encoded AND raw DNR regexSubstitution with nested query params!)
    const viewerHref = "chrome-extension://abcdefghijklmnop/app/index.html?pdf=https%3A%2F%2Farxiv.org%2Fpdf%2F1706.03762.pdf";
    const extractedUrl = parseInterceptedPdfUrl(viewerHref);
    expect(extractedUrl).toBe("https://arxiv.org/pdf/1706.03762.pdf");
    expect(
      parseInterceptedPdfUrl("chrome-extension://abcdefghijklmnop/app/index.html?pdf=https://openreview.net/pdf?id=abc123&v=2")
    ).toBe("https://openreview.net/pdf?id=abc123&v=2");
    expect(inferArxivIdFromPdfUrl(extractedUrl!)).toBe("1706.03762");
    expect(inferPdfFilenameFromUrl(extractedUrl!)).toBe("1706.03762.pdf");
    expect(inferDoiFromPdfUrl("https://www.nature.com/articles/s41586-021-03819-2.pdf")).toBe("10.1038/s41586-021-03819-2");
    expect(buildRawBypassUrl("https://arxiv.org/pdf/1706.03762.pdf")).toBe("https://arxiv.org/pdf/1706.03762.pdf#scientifica-bypass=1");
  });
});

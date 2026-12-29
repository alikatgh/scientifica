// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

/// Seeds an initial clean starter collection with three open-access landmark papers
/// on first launch so a researcher can immediately test reference retrieval, citations,
/// notes, and AI context staging.
public enum SampleLibrarySeeder {
    public static func seedIfEmpty(store: SQLiteStore) throws {
        let existing = try store.fetchPublications(includeDeleted: true)
        guard existing.isEmpty else { return }

        let starterCollection = ResearchCollection(
            name: "Starter Reading List",
            iconName: "sparkles"
        )
        let biologyCollection = ResearchCollection(
            name: "Computational Biology",
            parentID: starterCollection.id,
            iconName: "folder"
        )
        let mlCollection = ResearchCollection(
            name: "Machine Learning",
            parentID: starterCollection.id,
            iconName: "folder"
        )
        try store.saveCollection(starterCollection)
        try store.saveCollection(biologyCollection)
        try store.saveCollection(mlCollection)

        let hhSuite = Publication(
            type: .journalArticle,
            title: "HH-suite3 for fast remote homology detection and deep protein annotation",
            creators: [
                Creator(firstName: "Martin", lastName: "Steinegger"),
                Creator(firstName: "Markus", lastName: "Meier"),
                Creator(firstName: "Milot", lastName: "Mirdita"),
                Creator(firstName: "Harald", lastName: "Vöhringer"),
                Creator(firstName: "Stephan J.", lastName: "Haunsberger"),
                Creator(firstName: "Johannes", lastName: "Söding"),
            ],
            year: 2019,
            venue: "BMC Bioinformatics",
            volume: "20",
            issue: "1",
            pages: "473",
            publisher: "Springer Nature",
            doi: "10.1186/s12859-019-3019-7",
            url: "https://doi.org/10.1186/s12859-019-3019-7",
            abstractText: "HH-suite3 is an open-source software suite for fast and sensitive protein sequence searching based on pairwise comparison of profile hidden Markov models (HMMs). It achieves dramatic speedups via SIMD vectorization and supports deep functional annotation.",
            citekey: "steinegger2019hhsuite3",
            tags: ["bioinformatics", "open-access", "proteins"],
            collectionIDs: [starterCollection.id, biologyCollection.id],
            citationCount: 1620,
            readStatus: .reading,
            isFavorite: true,
            inReadingQueue: true,
            integrityStatus: .verified,
            integrityNote: "Open-access peer-reviewed article (CC BY 4.0).",
            artifacts: [
                ReproducibilityArtifact(kind: .githubRepo, label: "github.com/soedinglab/hh-suite", url: "https://github.com/soedinglab/hh-suite")
            ],
            evidence: EvidenceMatrixRow(
                researchQuestion: "How to accelerate sensitive HMM-HMM remote protein homology search?",
                method: "AVX2/SSE2 SIMD-vectorized Viterbi & posterior probability HMM alignment",
                datasetOrCohort: "SCOP20 / UniClust30 protein sequence databases",
                keyResult: "Up to 4×–10× faster search with identical sensitivity for remote homologs",
                limitations: "Requires pre-built profile HMM databases for maximum throughput"
            ),
            estimatedReadingMinutes: 18
        )

        let alphaFold = Publication(
            type: .journalArticle,
            title: "Highly accurate protein structure prediction with AlphaFold",
            creators: [
                Creator(firstName: "John", lastName: "Jumper"),
                Creator(firstName: "Richard", lastName: "Evans"),
                Creator(firstName: "Alexander", lastName: "Pritzel"),
                Creator(firstName: "Tim", lastName: "Green"),
                Creator(firstName: "Demis", lastName: "Hassabis"),
            ],
            year: 2021,
            venue: "Nature",
            volume: "596",
            issue: "7873",
            pages: "583-589",
            publisher: "Nature Publishing Group",
            doi: "10.1038/s41586-021-03819-2",
            url: "https://doi.org/10.1038/s41586-021-03819-2",
            abstractText: "Proteins are essential to life, and understanding their structure can facilitate a mechanistic understanding of their function. Here we provide the first computational method that can regularly predict protein structures with atomic accuracy even in cases in which no similar structure is known.",
            citekey: "jumper2021alphafold",
            tags: ["structural-biology", "deep-learning", "open-access"],
            collectionIDs: [starterCollection.id, biologyCollection.id],
            relatedIDs: [hhSuite.id],
            citationCount: 28400,
            readStatus: .read,
            isFavorite: true,
            integrityStatus: .verified,
            artifacts: [
                ReproducibilityArtifact(kind: .githubRepo, label: "github.com/google-deepmind/alphafold", url: "https://github.com/google-deepmind/alphafold")
            ],
            evidence: EvidenceMatrixRow(
                researchQuestion: "Can deep learning predict 3D atomic protein structure from sequence alone?",
                method: "Evoformer MSA/pair attention + SE(3)-equivariant Structure Module with recycling",
                datasetOrCohort: "CASP14 blind assessment (87 domains)",
                keyResult: "Median backbone RMSD 0.96 Å vs. 2.8 Å next-best method",
                limitations: "Single static conformation; weaker on orphan sequences without MSA depth"
            ),
            estimatedReadingMinutes: 26
        )

        let attention = Publication(
            type: .conferencePaper,
            title: "Attention Is All You Need",
            creators: [
                Creator(firstName: "Ashish", lastName: "Vaswani"),
                Creator(firstName: "Noam", lastName: "Shazeer"),
                Creator(firstName: "Niki", lastName: "Parmar"),
                Creator(firstName: "Jakob", lastName: "Uszkoreit"),
                Creator(firstName: "Llion", lastName: "Jones"),
                Creator(firstName: "Aidan N.", lastName: "Gomez"),
                Creator(firstName: "Łukasz", lastName: "Kaiser"),
                Creator(firstName: "Illia", lastName: "Polosukhin"),
            ],
            year: 2017,
            venue: "Advances in Neural Information Processing Systems",
            volume: "30",
            pages: "5998-6008",
            doi: "10.48550/arXiv.1706.03762",
            arxivID: "1706.03762",
            url: "https://arxiv.org/abs/1706.03762",
            abstractText: "The dominant sequence transduction models are based on complex recurrent or convolutional neural networks. We propose a new simple network architecture, the Transformer, based solely on attention mechanisms, dispensing with recurrence and convolutions entirely.",
            citekey: "vaswani2017attention",
            tags: ["transformers", "deep-learning", "nlp"],
            collectionIDs: [starterCollection.id, mlCollection.id],
            citationCount: 145000,
            readStatus: .read,
            isFavorite: true,
            inReadingQueue: true,
            integrityStatus: .verified,
            evidence: EvidenceMatrixRow(
                researchQuestion: "Can sequence transduction dispense entirely with recurrence and convolutions?",
                method: "Multi-head scaled dot-product self-attention encoder–decoder (Transformer)",
                datasetOrCohort: "WMT 2014 English–German (4.5M pairs) & English–French (36M pairs)",
                keyResult: "28.4 BLEU EN–DE and 41.8 BLEU EN–FR at a fraction of prior training compute",
                limitations: "Quadratic O(n²) attention memory/compute scaling with sequence length"
            ),
            estimatedReadingMinutes: 22
        )

        try store.savePublication(hhSuite)
        try store.savePublication(alphaFold)
        try store.savePublication(attention)

        let welcomeNote = ResearchNote(
            publicationID: hhSuite.id,
            title: "Quick Start: Reference Retrieval & AI Copilot",
            markdownBody: """
            # Welcome to Scientifica

            1. **Retrieve Open-Access References:** Open the **References** tab in the right inspector and click **Fetch References & PDFs** on *HH-suite3* to automatically resolve its deposited DOI bibliography and download available open-access PDFs into a dedicated collection.
            2. **Add Any Paper by Identifier:** Press `⌘⇧I` and paste any DOI, arXiv ID (`1706.03762`), PMID, PMCID, or ISBN.
            3. **Ask with Explicit Context:** Configure Anthropic, OpenAI, Gemini, DeepSeek, or a local Ollama server in **Connections** (keys live safely in macOS Keychain). Selecting PDF passages stages context chips—nothing is ever sent until you press **Ask**.
            4. **Citations & Manuscripts:** Press `⌘⇧C` to copy formatted citations in APA 7, IEEE, Nature, Chicago, MLA, Vancouver, Harvard, BibTeX, or RIS.
            """,
            tags: ["onboarding"]
        )
        try store.saveNote(welcomeNote)

        let recentSavedSearch = SavedSearch(
            name: "High-Impact Papers (≥ 2019)",
            matchAll: true,
            conditions: [
                SearchCondition(field: .year, op: .greaterThanOrEqual, value: "2019")
            ]
        )
        try store.saveSavedSearch(recentSavedSearch)

        let arxivFeed = LiteratureFeed(
            title: "arXiv — Computation & Language (cs.CL)",
            feedURL: "https://export.arxiv.org/api/query?search_query=cat:cs.CL&sortBy=submittedDate&sortOrder=descending&max_results=15"
        )
        try store.saveFeed(arxivFeed)
    }
}

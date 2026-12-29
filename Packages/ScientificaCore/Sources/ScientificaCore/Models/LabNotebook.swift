// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import CryptoKit
import Foundation

// MARK: - Reproducible Electronic Lab Notebook (ELN) with SHA-256 Witnessing

public enum HypothesisStatus: String, Codable, CaseIterable, Identifiable, Sendable {
    case proposed = "Proposed"
    case investigating = "Under Investigation"
    case supported = "Supported"
    case refuted = "Refuted"
    case inconclusive = "Inconclusive"

    public var id: String { rawValue }
}

public struct ExperimentParameter: Codable, Identifiable, Hashable, Sendable {
    public var id: UUID
    public var key: String
    public var value: String
    public var unit: String

    public init(id: UUID = UUID(), key: String, value: String, unit: String = "") {
        self.id = id
        self.key = key
        self.value = value
        self.unit = unit
    }
}

public struct LabNotebookEntry: Codable, Identifiable, Hashable, Sendable {
    public var id: UUID
    public var title: String
    public var projectCode: String
    public var authorName: String
    public var hypothesis: String
    public var hypothesisStatus: HypothesisStatus
    public var protocolSteps: String
    public var observations: String
    public var parameters: [ExperimentParameter]
    public var supportingPublicationIDs: [UUID]
    public var contradictingPublicationIDs: [UUID]
    public var tags: [String]
    public var createdAt: Date
    public var updatedAt: Date
    /// Immutable SHA-256 witness seal (computed when researcher witnesses/locks an entry for reproducibility & IP provenance).
    public var witnessedAt: Date?
    public var witnessSHA256: String?

    public init(
        id: UUID = UUID(),
        title: String,
        projectCode: String = "EXP-001",
        authorName: String = "",
        hypothesis: String = "",
        hypothesisStatus: HypothesisStatus = .proposed,
        protocolSteps: String = "",
        observations: String = "",
        parameters: [ExperimentParameter] = [],
        supportingPublicationIDs: [UUID] = [],
        contradictingPublicationIDs: [UUID] = [],
        tags: [String] = [],
        createdAt: Date = Date(),
        updatedAt: Date = Date(),
        witnessedAt: Date? = nil,
        witnessSHA256: String? = nil
    ) {
        self.id = id
        self.title = title
        self.projectCode = projectCode
        self.authorName = authorName
        self.hypothesis = hypothesis
        self.hypothesisStatus = hypothesisStatus
        self.protocolSteps = protocolSteps
        self.observations = observations
        self.parameters = parameters
        self.supportingPublicationIDs = supportingPublicationIDs
        self.contradictingPublicationIDs = contradictingPublicationIDs
        self.tags = tags
        self.createdAt = createdAt
        self.updatedAt = updatedAt
        self.witnessedAt = witnessedAt
        self.witnessSHA256 = witnessSHA256
    }

    public var isWitnessed: Bool { witnessSHA256 != nil }

    /// Computes canonical SHA-256 fingerprint of the entry's scientific content.
    public func canonicalContentHash() -> String {
        let paramBlob = parameters
            .sorted { $0.key < $1.key }
            .map { "\($0.key)=\($0.value)|\($0.unit)" }
            .joined(separator: ";")
        let canonical = [
            id.uuidString,
            projectCode,
            title,
            authorName,
            hypothesis,
            hypothesisStatus.rawValue,
            protocolSteps,
            observations,
            paramBlob,
            supportingPublicationIDs.map(\.uuidString).sorted().joined(separator: ","),
            contradictingPublicationIDs.map(\.uuidString).sorted().joined(separator: ",")
        ].joined(separator: "\n---\n")
        let digest = SHA256.hash(data: Data(canonical.utf8))
        return digest.map { String(format: "%02x", $0) }.joined()
    }

    /// Returns true if the witnessed SHA-256 still matches the current content (tamper-evident verification).
    public func verifyWitnessIntegrity() -> Bool {
        guard let sealed = witnessSHA256 else { return false }
        return sealed == canonicalContentHash()
    }

    public mutating func sealWitness() {
        let hash = canonicalContentHash()
        self.witnessSHA256 = hash
        self.witnessedAt = Date()
        self.updatedAt = Date()
    }
}

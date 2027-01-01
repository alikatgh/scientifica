// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

public enum CollabRole: String, Codable, CaseIterable, Identifiable, Sendable {
    case pi = "PI / Admin"
    case coAuthor = "Co-Author"
    case reviewer = "Reviewer"

    public var id: String { rawValue }
}

public struct LabRoom: Codable, Identifiable, Hashable, Sendable {
    public var id: String
    public var name: String
    public var inviteCode: String
    public var serverBaseURL: String
    public var memberName: String
    public var memberORCID: String
    public var role: CollabRole
    public var blindScreeningEnabled: Bool
    public var memberToken: String?
    public var lastSyncedAt: Date?

    public init(
        id: String,
        name: String,
        inviteCode: String,
        serverBaseURL: String = "https://collab.scientifica.aulenor.com",
        memberName: String,
        memberORCID: String = "",
        role: CollabRole = .coAuthor,
        blindScreeningEnabled: Bool = true,
        memberToken: String? = nil,
        lastSyncedAt: Date? = nil
    ) {
        self.id = id
        self.name = name
        self.inviteCode = inviteCode
        self.serverBaseURL = serverBaseURL
        self.memberName = memberName
        self.memberORCID = memberORCID
        self.role = role
        self.blindScreeningEnabled = blindScreeningEnabled
        self.memberToken = memberToken
        self.lastSyncedAt = lastSyncedAt
    }
}

public struct PaperDiscussionComment: Codable, Identifiable, Hashable, Sendable {
    public var id: String
    public var roomID: String
    public var publicationKey: String
    public var publicationTitle: String
    public var pageNumber: Int?
    public var quotedPassage: String
    public var authorName: String
    public var authorORCID: String
    public var body: String
    public var createdAt: Date

    public init(
        id: String = UUID().uuidString,
        roomID: String,
        publicationKey: String,
        publicationTitle: String,
        pageNumber: Int? = nil,
        quotedPassage: String = "",
        authorName: String,
        authorORCID: String = "",
        body: String,
        createdAt: Date = Date()
    ) {
        self.id = id
        self.roomID = roomID
        self.publicationKey = publicationKey
        self.publicationTitle = publicationTitle
        self.pageNumber = pageNumber
        self.quotedPassage = quotedPassage
        self.authorName = authorName
        self.authorORCID = authorORCID
        self.body = body
        self.createdAt = createdAt
    }
}

public struct SharedRoomMember: Codable, Identifiable, Hashable, Sendable {
    public var id: String { "\(memberName)-\(role)" }
    public var memberName: String
    public var memberORCID: String
    public var role: String
    public var joinedAt: String
}

public struct RemotePrismaVote: Codable, Identifiable, Hashable, Sendable {
    public var id: String
    public var publicationKey: String
    public var reviewerName: String
    public var decision: String
    public var exclusionReason: String?
    public var rationale: String
    public var votedAt: String
}

public struct RemoteRoomSnapshot: Codable, Sendable {
    public var roomId: String
    public var roomName: String
    public var inviteCode: String
    public var blindScreening: Bool
    public var members: [SharedRoomMember]
    public var publications: [Publication]
    public var comments: [PaperDiscussionComment]
    public var prismaVotes: [RemotePrismaVote]
}

public struct GitResearchPackSummary: Sendable, Equatable {
    public var publicationCount: Int
    public var screeningCount: Int
    public var labEntryCount: Int
    public var rebuttalCount: Int
    public var directoryPath: String

    public init(
        publicationCount: Int,
        screeningCount: Int,
        labEntryCount: Int,
        rebuttalCount: Int,
        directoryPath: String
    ) {
        self.publicationCount = publicationCount
        self.screeningCount = screeningCount
        self.labEntryCount = labEntryCount
        self.rebuttalCount = rebuttalCount
        self.directoryPath = directoryPath
    }
}

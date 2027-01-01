// Copyright (c) 2026 Aulenor LLC. All rights reserved.

export type IntegrityStatus = "unchecked" | "verified" | "preprintHasPublished" | "concern" | "retracted";

export interface EvidenceMatrixRow {
  researchQuestion: string;
  method: string;
  datasetOrCohort: string;
  keyResult: string;
  limitations: string;
}

export interface Publication {
  id: string;
  title: string;
  authors: string;
  year: number | null;
  venue: string;
  doi?: string;
  arxivID?: string;
  citekey: string;
  abstractText: string;
  tags: string[];
  isFavorite: boolean;
  inReadingQueue: boolean;
  integrityStatus: IntegrityStatus;
  integrityNote?: string;
  evidence: EvidenceMatrixRow;
  hasLocalPDF?: boolean;
  localPDFName?: string;
  relatedIDs?: string[];
  notes: string;
  createdAt: string;
}

export interface SavedSmartSearch {
  id: string;
  name: string;
  query: string;
  facet: "all" | "has-pdf" | "no-pdf" | "annotated" | "flagged";
  createdAt: string;
}

export interface FulltextIndexedPaper {
  pubID: string;
  updatedAt: string;
  pages: Array<{ page: number; text: string }>;
}

export type ScreeningDecision = "Undecided" | "Include" | "Exclude" | "Maybe";
export type ScreeningStage = "Title & Abstract" | "Full-Text Eligibility" | "Included" | "Excluded";

export interface ReviewerVote {
  id: string;
  reviewerName: string;
  decision: ScreeningDecision;
  exclusionReason?: string;
  rationale: string;
  votedAt: string;
}

export interface ScreeningRecord {
  publicationID: string;
  stage: ScreeningStage;
  finalDecision: ScreeningDecision;
  finalExclusionReason?: string;
  votes: ReviewerVote[];
  updatedAt: string;
}

export interface ExperimentParameter {
  id: string;
  key: string;
  value: string;
  unit: string;
}

export interface LabEntry {
  id: string;
  projectCode: string;
  title: string;
  authorName: string;
  hypothesis: string;
  hypothesisStatus: "Proposed" | "Under Investigation" | "Supported" | "Refuted" | "Inconclusive";
  protocolSteps: string;
  observations: string;
  parameters: ExperimentParameter[];
  supportingPubIDs: string[];
  contradictingPubIDs: string[];
  witnessedAt?: string;
  witnessSHA256?: string;
  updatedAt: string;
}

export interface ReviewerCommentItem {
  id: string;
  reviewerLabel: string;
  commentCode: string;
  severity: "Major" | "Minor" | "Statistical / Methods" | "Editorial";
  status: "Open" | "Drafting" | "Experiment Running" | "Resolved";
  assignee: string;
  reviewerComment: string;
  authorResponse: string;
  manuscriptChange: string;
  evidenceCitekeys: string[];
}

export interface RebuttalProject {
  id: string;
  manuscriptTitle: string;
  targetJournal: string;
  roundLabel: string;
  coverLetterOpening: string;
  comments: ReviewerCommentItem[];
  updatedAt: string;
}

export interface LabRoom {
  id: string;
  name: string;
  inviteCode: string;
  memberToken?: string;
  serverBaseURL: string;
  memberName: string;
  memberORCID: string;
  role: string;
  blindScreeningEnabled: boolean;
  lastSyncedAt?: string;
}

export interface RemoteRoomSnapshot {
  roomId: string;
  roomName: string;
  inviteCode: string;
  blindScreening: boolean;
  members: Array<{ memberName: string; memberORCID: string; role: string; joinedAt: string }>;
  publications: Array<Record<string, unknown>>;
  comments: Array<{
    id: string;
    roomID: string;
    publicationKey: string;
    publicationTitle: string;
    pageNumber: number | null;
    quotedPassage: string;
    authorName: string;
    authorORCID: string;
    body: string;
    createdAt: string;
  }>;
  prismaVotes: Array<{
    id: string;
    publicationKey: string;
    reviewerName: string;
    decision: string;
    exclusionReason: string | null;
    rationale: string;
    votedAt: string;
  }>;
}

export interface AuthSession {
  authenticated: boolean;
  user?: {
    id: string;
    email: string;
    name: string;
    avatar?: string;
    provider?: string;
    totpEnabled?: boolean;
  };
}

export type HighlightColor = "amber" | "emerald" | "blue" | "red" | "slate";

export interface PDFHighlight {
  id: string;
  publicationID: string;
  pageNumber: number;
  color: HighlightColor;
  quote: string;
  note: string;
  createdAt: string;
}

export interface UserCollection {
  id: string;
  name: string;
  publicationIDs: string[];
  createdAt: string;
}

export type CitationStyle =
  | "APA 7th"
  | "IEEE"
  | "Nature"
  | "Chicago"
  | "MLA 9th"
  | "Vancouver"
  | "Harvard"
  | "BibTeX";

export interface CitationGraphNode {
  id: string;
  title: string;
  authors: string;
  year: number | null;
  venue: string;
  doi?: string;
  relation: "reference" | "citedBy";
  citedByCount?: number;
  openAccessPDF?: string;
}

export interface DuplicateGroup {
  key: string;
  reason: string;
  publications: Publication[];
}

export interface ManuscriptCitationFinding {
  citekey: string;
  count: number;
  status: "matched" | "missing" | "retracted" | "preprintUpgrade";
  publication?: Publication;
}

export interface AIChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  provider?: string;
}

export type AIProviderID = "openai" | "anthropic" | "gemini" | "deepseek" | "openrouter" | "custom";

export interface AIProviderConfig {
  provider: AIProviderID;
  apiKey: string;
  model: string;
  baseURL?: string;
}

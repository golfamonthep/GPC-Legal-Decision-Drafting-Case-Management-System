export type UserRole = "ADMIN" | "OFFICER";

export interface UserRecord {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  passwordHash: string;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export type PublicUser = Omit<UserRecord, "passwordHash">;

export interface AuditLogEntry {
  id: string;
  username: string;
  displayName: string;
  action: string;
  targetId: string;
  detail: string;
  createdAt: string;
}

export type IntakeSlotType =
  | "complaint"
  | "response_1"
  | "explanation"
  | "rebuttal_1"
  | "response_next"
  | "rebuttal_next";

export interface SlotDefinition {
  key: IntakeSlotType;
  order: number;
  label: string;
  short: string;
  actor: "ผู้ร้องทุกข์" | "คู่กรณี";
  defaultRound: number;
  needsRespondent: boolean;
  description: string;
}

export const INTAKE_SLOT_CATALOG: Record<IntakeSlotType, SlotDefinition> = {
  complaint: {
    key: "complaint",
    order: 1,
    label: "๑. คำร้องทุกข์",
    short: "คำร้องทุกข์",
    actor: "ผู้ร้องทุกข์",
    defaultRound: 1,
    needsRespondent: false,
    description: "คำร้องทุกข์ต้นเรื่อง หรือเพิ่มเติม",
  },
  response_1: {
    key: "response_1",
    order: 2,
    label: "๒. คำแก้คำร้องทุกข์ (ครั้งที่ ๑)",
    short: "คำแก้ฯ ครั้งที่ ๑",
    actor: "คู่กรณี",
    defaultRound: 1,
    needsRespondent: true,
    description: "คำแก้ของคู่กรณีที่ ๑ หรือคู่กรณีอื่น",
  },
  explanation: {
    key: "explanation",
    order: 3,
    label: "๓. คำชี้แจงคำร้องทุกข์",
    short: "คำชี้แจง",
    actor: "คู่กรณี",
    defaultRound: 1,
    needsRespondent: true,
    description: "คำชี้แจงเพิ่มเติม (ถ้ามี)",
  },
  rebuttal_1: {
    key: "rebuttal_1",
    order: 4,
    label: "๔. คำโต้แย้งคำแก้คำร้องทุกข์",
    short: "คำโต้แย้ง",
    actor: "ผู้ร้องทุกข์",
    defaultRound: 1,
    needsRespondent: true,
    description: "คำโต้แย้งหรือคัดค้านของผู้ร้องทุกข์",
  },
  response_next: {
    key: "response_next",
    order: 5,
    label: "๕. คำแก้คำร้องทุกข์ (เพิ่มเติม)",
    short: "คำแก้ฯ เพิ่มเติม",
    actor: "คู่กรณี",
    defaultRound: 2,
    needsRespondent: true,
    description: "คำแก้หรือคำชี้แจงครั้งที่ ๒ ขึ้นไป (ถ้ามี)",
  },
  rebuttal_next: {
    key: "rebuttal_next",
    order: 6,
    label: "๖. คำโต้แย้งฯ (เพิ่มเติม)",
    short: "คำโต้แย้งเพิ่มเติม",
    actor: "ผู้ร้องทุกข์",
    defaultRound: 2,
    needsRespondent: true,
    description: "คำโต้แย้งรอบถัดไป (ถ้ามี)",
  },
};

export interface RespondentEntry {
  index: number;
  name: string;
  representative?: string;
}

export interface CommitteeMemberEntry {
  name: string;
  role: string;
  extra?: string;
}

export const DEFAULT_COMMITTEE_MEMBERS: CommitteeMemberEntry[] = [
  { name: "พลตำรวจเอก วิเชียร  พจน์โพธิ์ศรี", role: "กรรมการ ก.พ.ค.ตร.", extra: "" },
  { name: "นายสมรรถชัย  วิศาลาภรณ์", role: "ประธานกรรมการ ก.พ.ค.ตร.", extra: "" },
  { name: "นายธวัชชัย  ไทยเขียว", role: "กรรมการ ก.พ.ค.ตร.", extra: "" },
  { name: "นายวันชาติ  สันติกุญชร", role: "กรรมการ ก.พ.ค.ตร.", extra: "" },
  { name: "พลตำรวจโท อาจิณ  โชติวงศ์", role: "กรรมการ ก.พ.ค.ตร.", extra: "" },
  { name: "พลตำรวจเอก อำนาจ  อันอาตม์งาม", role: "กรรมการ ก.พ.ค.ตร.", extra: "" },
  { name: "พลตำรวจโท ปัญญา  เอ่งฉ้วน", role: "กรรมการและเลขานุการ ก.พ.ค.ตร.", extra: "" },
];

export interface OcrLineEntry {
  text: string;
  confidence: number | null;
  row: number;
}

export interface IntakePageRecord {
  pageNo: number;
  extractionMode: "digital_pdf" | "ocr_cloud" | "ocr_local" | "manual";
  avgConfidence: number | null;
  confidenceUnknown?: boolean;
  droppedCount?: number;
  blankPage?: boolean;
  text: string;
  lines: OcrLineEntry[];
}

export type NumericCategory =
  | "date"
  | "order_no"
  | "letter_no"
  | "case_no"
  | "seniority"
  | "percentage"
  | "quantity"
  | "statute"
  | "year";

export interface NumericAuditItem {
  id: string;
  docId: string;
  pageNo: number;
  offset?: number;
  category: NumericCategory;
  rawValue: string;
  normalizedThai: string;
  context: string;
  lineConfidence: number | null;
  severity: "critical" | "warning" | "info";
  note: string;
  verified: boolean;
}

export interface ProofreadIssue {
  type:
    | "sara_am"
    | "typo"
    | "duplicate"
    | "digits"
    | "orthography"
    | "ocr_noise"
    | "judicial_tone"
    | "style_wordiness"
    | "party_term_mismatch";
  severity: "critical" | "warning" | "info";
  found: string;
  suggestion: string;
  reason: string;
  offset: number;
  context: string;
}

export interface CrossDocDiscrepancy {
  category: string;
  valueA: string;
  docA: string;
  pageA: number;
  valueB: string;
  docB: string;
  pageB: number;
  message: string;
}

export interface IntakeDocument {
  id: string;
  slotType: IntakeSlotType;
  respondentIndex: number;
  respondentName: string;
  representativeName: string;
  roundNo: number;
  docDateText: string;
  docDateSort: string;
  docNumber: string;
  verbStyle: "โต้แย้ง" | "คัดค้าน";
  originalFilename: string;
  pageCount: number;
  ocrEngine: string;
  avgConfidence: number | null;
  confidenceUnknown?: boolean;
  droppedCount?: number;
  blankPageCount?: number;
  trimBoilerplate: boolean;
  rawText: string;
  cleanedText: string;
  editedText: string;
  isInDraft: boolean;
  pages: IntakePageRecord[];
  numericAudits: NumericAuditItem[];
  uploadedBy: string;
  createdAt: string;
  updatedAt: string;
}

export type DecisionStageBlockType =
  | "established_facts"
  | "admissibility"
  | "merit_procedure"
  | "merit_discretion"
  | "verdict";

export type VerdictDirection = "neutral" | "remedy" | "dismiss" | "inadmissible";

export type SynthesisMode = "rule_free" | "gemini_free" | "ollama_free";

export const DECISION_STAGE_ORDER: readonly DecisionStageBlockType[] = [
  "established_facts",
  "admissibility",
  "merit_procedure",
  "merit_discretion",
  "verdict",
] as const;

export const DECISION_STAGE_LABELS: Record<DecisionStageBlockType, string> = {
  established_facts: "ข้อเท็จจริงรับฟังได้ว่า",
  admissibility: "ประเด็นเงื่อนไขการรับคำร้องทุกข์",
  merit_procedure: "ประเด็นที่ ๑ ความชอบด้วยขั้นตอนกฎหมาย",
  merit_discretion: "ประเด็นที่ ๒ ดุลพินิจและความเหมาะสมตามระบบคุณธรรม",
  verdict: "จึงวินิจฉัย",
};

export type DecisionCaseKind = "grievance" | "appeal";

export type BlockReviewStatus = "unreviewed" | "reviewed";

export type ExportMode = "working_draft" | "signing_ready";

export interface DraftReviewNote {
  id: string;
  severity: "blocker" | "warning" | "info";
  category:
    | "missing_evidence"
    | "date_conflict"
    | "unverified_statute"
    | "ai_diff_rejected"
    | "pii_blocked"
    | "style"
    | "structure";
  blockType?: string;
  title: string;
  detail: string;
  originalSnippet?: string;
  suggestedSnippet?: string;
  evidenceRef?: string;
}

export interface DraftBlockProvenance {
  tool: "human" | "ocr_offline" | "rule_engine_offline" | "ai_polish" | "ai_reasoning";
  model?: string;
  purpose: string;
  aiCallStatus?: "not_applicable" | "applied" | "rejected_by_guard" | "blocked_pii" | "failed";
  adoptedScope: string;
  adoptedBy: string;
  adoptedAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface CommitteeDirectionRecord {
  direction: VerdictDirection;
  nearRetirement?: boolean;
  note?: string;
  decidedBy: string;
  decidedAt: string;
}

export interface AiUsageAuditEntry {
  id: string;
  caseVersion: number;
  tool: string;
  purpose: string;
  section: string;
  aiCallStatus: "not_applicable" | "applied" | "rejected_by_guard" | "blocked_pii" | "failed";
  adoptedScope: string;
  reviewer?: string;
  verifiedAgainst?: string;
  reviewedAt?: string;
  reviewOutcome?: string;
  disclosureStatus?: string;
  createdAt: string;
}

export interface DissentingOpinionEntry {
  memberName: string;
  text: string;
}

export interface SynthesisSummaryMetadata {
  mode: SynthesisMode;
  verdictDirection: VerdictDirection;
  nearRetirement: boolean;
  matchedDoctrines: Array<{ code: string; title: string }>;
  admissibilityStatus:
    | "pass"
    | "fail_late"
    | "fail_scope"
    | "needs_dates"
    | "conflict"
    | "needs_holiday_check";
  dayDelta: number | null;
  gaps: string[];
  toneWarningCount: number;
  styleWarningCount?: number;
  reviewNotes?: DraftReviewNote[];
  statuteCitations?: Array<{
    citationKey: string;
    actTitle: string;
    sectionLabel: string;
    source: string;
    verificationLevel: string;
  }>;
  aiGuardNotices?: string[];
  customGuidance?: string;
  generatedBy: string;
  generatedAt: string;
}

export interface DraftBlock {
  id: string;
  documentId: string | null;
  blockType: "doc_section" | "transition" | "multi_respondent_intro" | DecisionStageBlockType;
  title: string;
  content: string;
  isLocked: boolean;
  /** True when system suggested a procedural transition that must be confirmed by officer before Word export (GPC-13) */
  pendingConfirmation?: boolean;
  /** True when synthesized by Admin/Commissioner engine (do not infer AI usage from this flag alone — check provenance[]) */
  synthesizedByEngine?: boolean;
  synthesisMode?: SynthesisMode;
  /** Explicit human review status separate from pendingConfirmation (GPC-2026) */
  reviewStatus?: BlockReviewStatus;
  reviewedBy?: string;
  reviewedAt?: string;
  /** Internal reviewer checklist/warnings attached to this block (NEVER rendered in A4 or Word) */
  reviewNotes?: DraftReviewNote[];
  /** Auditable tool/AI provenance for this block */
  provenance?: DraftBlockProvenance[];
  /** Previous content preserved when a block is replaced after explicit unlock (GPC-04) */
  previousContent?: string;
  previousUpdatedAt?: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExportHistoryEntry {
  id: string;
  filename: string;
  exportMode?: ExportMode;
  blockCount: number;
  unverifiedNumbers: number;
  exportedBy: string;
  exportedAt: string;
}

export interface IntakeCase {
  id: string;
  version: number;
  /** Case type determining Rule 18 (grievance) vs Rule 52 (appeal) structure and party terminology */
  caseKind?: DecisionCaseKind;
  title: string;
  petitionerName: string;
  petitionerPosition: string;
  blackNumber: string;
  redNumber: string;
  subject: string;
  decisionMonthText: string;
  decisionYearBe: string;
  meetingNo: string;
  meetingDateText: string;
  respondents: RespondentEntry[];
  committeeMembers: CommitteeMemberEntry[];
  /** Rule 18 para 3 / Rule 52 para 3: President's notation when a commissioner cannot sign */
  unableToSignNote?: string;
  /** Rule 18 para 4 / Rule 52 para 4: Optional dissenting opinions attached to decision */
  dissentingOpinions?: DissentingOpinionEntry[];
  documents: IntakeDocument[];
  draftBlocks: DraftBlock[];
  exports: ExportHistoryEntry[];
  createdBy: string;
  updatedBy: string;
  syncedByOfficer?: string;
  syncedByKeyId?: string;
  syncedAt?: string;
  syncedLocalVersion?: number;
  syncedPortalVersion?: number;
  syncSource?: "officer_desktop" | "portal";
  /** Optional link to Master Registry Case (`prisma.case.id`) */
  masterCaseId?: string;
  /** Optional link to Master AI Analysis Workspace (`prisma.analysisWorkspace.id`) */
  analysisJobId?: string;
  /** Optional verdict direction chosen for synthesis */
  verdictDirection?: VerdictDirection;
  /** Explicit committee direction recorded by Commissioner/Admin before requesting grounded reasoning suggestions */
  committeeDirection?: CommitteeDirectionRecord;
  /** Latest Admin/Commissioner synthesis report (matched doctrines, timeliness check, gaps, tone/style audit) */
  lastSynthesisSummary?: SynthesisSummaryMetadata;
  /** Auditable AI & tool usage log (contains no raw secret/prompt content) */
  aiUsageLog?: AiUsageAuditEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface IntakeCaseSummary {
  id: string;
  version: number;
  petitionerName: string;
  blackNumber: string;
  subject: string;
  docCount: number;
  draftedDocCount: number;
  blockCount: number;
  pendingAlerts: number;
  createdBy: string;
  updatedBy: string;
  syncedByOfficer?: string;
  syncedByKeyId?: string;
  syncedAt?: string;
  syncedLocalVersion?: number;
  syncSource?: "officer_desktop" | "portal";
  masterCaseId?: string;
  analysisJobId?: string;
  verdictDirection?: "neutral" | "remedy" | "dismiss" | "inadmissible";
  updatedAt: string;
}

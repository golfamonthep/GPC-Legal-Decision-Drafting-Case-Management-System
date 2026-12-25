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
  type: "sara_am" | "typo" | "duplicate" | "digits" | "orthography" | "ocr_noise" | "judicial_tone";
  severity: "critical" | "warning";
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

export interface DraftBlock {
  id: string;
  documentId: string | null;
  blockType: "doc_section" | "transition" | "multi_respondent_intro";
  title: string;
  content: string;
  isLocked: boolean;
  /** True when system suggested a procedural transition that must be confirmed by officer before Word export (GPC-13) */
  pendingConfirmation?: boolean;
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
  blockCount: number;
  unverifiedNumbers: number;
  exportedBy: string;
  exportedAt: string;
}

export interface IntakeCase {
  id: string;
  version: number;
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
  /** Optional verdict direction chosen for Zero-to-Hero 8-stage synthesis */
  verdictDirection?: "neutral" | "remedy" | "dismiss" | "inadmissible";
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

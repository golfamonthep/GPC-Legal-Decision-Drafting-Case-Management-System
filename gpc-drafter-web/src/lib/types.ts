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
    description: "คำร้องทุกข์ต้นเรื่อง หรือคำร้องทุกข์เพิ่มเติม / แก้ไขคำร้องทุกข์",
  },
  response_1: {
    key: "response_1",
    order: 2,
    label: "๒. คำแก้คำร้องทุกข์ (ครั้งที่ ๑)",
    short: "คำแก้คำร้องทุกข์ ครั้งที่ ๑",
    actor: "คู่กรณี",
    defaultRound: 1,
    needsRespondent: true,
    description: "คำแก้คำร้องทุกข์ของคู่กรณีในการร้องทุกข์ที่ ๑, ๒, ๓... ครั้งที่ ๑",
  },
  explanation: {
    key: "explanation",
    order: 3,
    label: "๓. คำชี้แจงคำร้องทุกข์ (ถ้ามี)",
    short: "คำชี้แจงคำร้องทุกข์",
    actor: "คู่กรณี",
    defaultRound: 1,
    needsRespondent: true,
    description: "คำชี้แจงคำร้องทุกข์ หรือคำชี้แจงข้อเท็จจริงเพิ่มเติมของคู่กรณี/หน่วยงาน",
  },
  rebuttal_1: {
    key: "rebuttal_1",
    order: 4,
    label: "๔. คำโต้แย้งคำแก้คำร้องทุกข์ (ผู้ร้องทุกข์จัดทำ)",
    short: "คำโต้แย้งคำแก้คำร้องทุกข์",
    actor: "ผู้ร้องทุกข์",
    defaultRound: 1,
    needsRespondent: true,
    description: "คำโต้แย้งหรือคำคัดค้านคำแก้คำร้องทุกข์ของคู่กรณีที่ ... (ผู้ร้องทุกข์จัดทำ)",
  },
  response_next: {
    key: "response_next",
    order: 5,
    label: "๕. คำแก้คำร้องทุกข์ / ชี้แจงเพิ่มเติม (ครั้งที่ ๒, ๓...)",
    short: "คำแก้คำร้องทุกข์ ครั้งถัดไป",
    actor: "คู่กรณี",
    defaultRound: 2,
    needsRespondent: true,
    description: "คำแก้คำร้องทุกข์หรือคำชี้แจงเพิ่มเติมของคู่กรณีในการร้องทุกข์ที่ ... ครั้งที่ ๒, ๓... (ถ้ามี)",
  },
  rebuttal_next: {
    key: "rebuttal_next",
    order: 6,
    label: "๖. คำโต้แย้งคำแก้คำร้องทุกข์ ครั้งถัดไป (ถ้ามี)",
    short: "คำโต้แย้งฯ ครั้งถัดไป",
    actor: "ผู้ร้องทุกข์",
    defaultRound: 2,
    needsRespondent: true,
    description: "คำโต้แย้ง/คำคัดค้านคำแก้คำร้องทุกข์หรือคำชี้แจงเพิ่มเติมรอบถัดไป (ผู้ร้องทุกข์จัดทำ)",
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
  { name: "พลตำรวจเอก วิเชียร  พจน์โพธิ์ศรี", role: "กรรมการ ก.พ.ค.ตร.", extra: "กรรมการเจ้าของสำนวน" },
  { name: "นายสมรรถชัย  วิศาลาภรณ์", role: "ประธานกรรมการ ก.พ.ค.ตร.", extra: "" },
  { name: "นายธวัชชัย  ไทยเขียว", role: "กรรมการ ก.พ.ค.ตร.", extra: "" },
  { name: "นายวันชาติ  สันติกุญชร", role: "กรรมการ ก.พ.ค.ตร.", extra: "" },
  { name: "พลตำรวจโท อาจิณ  โชติวงศ์", role: "กรรมการ ก.พ.ค.ตร.", extra: "" },
  { name: "พลตำรวจเอก อำนาจ  อันอาตม์งาม", role: "กรรมการ ก.พ.ค.ตร.", extra: "" },
  { name: "พลตำรวจโท ปัญญา  เอ่งฉ้วน", role: "กรรมการและเลขานุการ ก.พ.ค.ตร.", extra: "" },
];

export interface OcrLineEntry {
  text: string;
  confidence: number;
  row: number;
}

export interface IntakePageRecord {
  pageNo: number;
  extractionMode: "digital_pdf" | "ocr_cloud" | "ocr_local" | "manual";
  avgConfidence: number;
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
  category: NumericCategory;
  rawValue: string;
  normalizedThai: string;
  context: string;
  lineConfidence: number;
  severity: "critical" | "warning" | "info";
  note: string;
  verified: boolean;
}

export interface ProofreadIssue {
  type: "sara_am" | "typo" | "duplicate" | "digits";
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
  avgConfidence: number;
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
  updatedAt: string;
}

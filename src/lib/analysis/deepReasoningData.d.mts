export interface DeepReasoningStage {
  stage: number;
  openingPhrase: string;
  purpose: string;
}

export interface DeepReasoningStatutorySection {
  section: string;
  sectionArabic: string;
  page: string;
  summary: string;
}

export interface DeepReasoningLawEntry {
  rank: number;
  hierarchyLevel: string;
  actId: string;
  actTitle: string;
  officialSource: string;
  pdfUrl?: string;
  extractedPages: string;
  sections: DeepReasoningStatutorySection[];
}

export interface DeepReasoningPillar {
  pillar: number;
  title: string;
  statutes: string[];
  logic: string;
}

export interface DeepReasoningRiskCheck {
  id: string;
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  title: string;
  detail: string;
}

export interface DeepReasoningDoctrine {
  id: string;
  code: string;
  title: string;
  shortTitle: string;
  category: string;
  applicableTiers: string[];
  status: string;
  verifiedDate: string;
  issueSummary: string;
  coreThesis: string;
  keywords: string[];
  combinedPdfUrl?: string;
  combinedPdfPages?: number;
  combinedPdfLabel?: string;
  statutoryHierarchy: DeepReasoningLawEntry[];
  reasoningPillars: DeepReasoningPillar[];
  decisionTemplates: {
    paragraph1_law: string;
    paragraph2_analysis: string;
  };
  riskChecks: DeepReasoningRiskCheck[];
  referenceCaseData?: {
    role: string;
    disclaimer: string;
    title: string;
    totalDeputyCommissioners: number;
    totalInspectorGenerals: number;
    totalEligibleCandidates: number;
    krtVote: string;
    appointedChief: string;
    candidates: Array<{
      seniorityOrder: number;
      name: string;
      positionAtSelection: string;
      retirementYearBE: number;
      eligible: boolean;
      selected: boolean;
    }>;
    retiringDeputiesNotEligible: Array<{
      name: string;
      position: string;
      retirementYearBE: number;
      reason: string;
    }>;
  };
}

export interface DeepReasoningKb {
  schemaVersion: string;
  databaseId: string;
  title: string;
  subtitle?: string;
  updatedAt: string;
  methodology: {
    name?: string;
    citationFirewall?: string;
    stages: DeepReasoningStage[];
    decisionStructure8Stages?: string[];
    judicialStyleRules?: {
      principle: string;
      avoidTerms: string[];
      preferredTransitions: string[];
    };
  };
  doctrines: DeepReasoningDoctrine[];
}

export interface DeepReasoningChunk {
  id: string;
  kind: 'law' | 'precedent';
  role: 'law' | 'reference_only';
  document_id: string;
  source_pdf: string;
  public_url?: string;
  page: number;
  section_num: string;
  section_num_arabic: string;
  label: string;
  text: string;
  status: string;
}

export declare const DEEP_REASONING_KB: DeepReasoningKb;
export declare const DEEP_REASONING_SOURCES: Array<{
  filename: string;
  sha256: string;
  page_count: number;
  role: string;
  title: string;
  public_url?: string;
}>;
export declare const DEEP_REASONING_CHUNKS: DeepReasoningChunk[];

export declare function loadDeepReasoningKb(): DeepReasoningKb;
export declare function matchDeepReasoningDoctrines(
  textOrJob: string | Record<string, unknown>,
): Array<{ doctrine: DeepReasoningDoctrine; score: number; matchedKeywords: string[] }>;
export declare function evaluateDeepReasoningRules(
  jobData?: Record<string, unknown>,
  refs?: Array<{ id: string }>,
): {
  matched: boolean;
  matchedDoctrines: DeepReasoningDoctrine[];
  checks: Array<{ id: string; title: string; status: string; detail: string }>;
  baselineIds: string[];
};
export declare function searchDeepReasoningKnowledge(
  query: string,
  topK?: number,
): DeepReasoningChunk[];

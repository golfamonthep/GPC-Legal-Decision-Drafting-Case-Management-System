export declare const GPC_DRAFTING_POLICY_VERSION: string;

export interface SupremeCourtAiPrinciple {
  clause: string;
  title: string;
  systemControl: string;
}

export declare const SUPREME_COURT_AI_PRINCIPLES: SupremeCourtAiPrinciple[];
export declare const AGENCY_POLICY_OPEN_ITEMS: string[];

export interface DecisionElementSpec {
  item: string;
  key: string;
  label: string;
  optional?: boolean;
}

export interface DecisionKindSpec {
  ruleRef: string;
  petitionerTerm: string;
  respondentTerm: string;
  blackPrefix: string;
  wrongPartyTerms: string[];
  requiredElements: DecisionElementSpec[];
}

export declare const DECISION_ELEMENTS: {
  grievance: DecisionKindSpec;
  appeal: DecisionKindSpec;
};

export declare const JUDICIAL_TONE_RULES: Array<[string, string, string]>;
export declare const STYLE_WORDINESS_RULES: Array<[string, string, string]>;

export declare const SHARED_AI_STYLE_POLICY_PROMPT: string;
export declare const SHARED_POLISHING_SYSTEM_PROMPT: string;
export declare const SHARED_REASONING_ASSISTANT_PROMPT: string;

export declare const THAI_RANK_PREFIX_PATTERN: string;
export declare const THAI_TITLE_PREFIX_PATTERN: string;
export declare const THAI_PERSON_NAME_REGEX: RegExp;
export declare const THAI_PERSON_NON_NAMES: Set<string>;
export declare const THAI_PERSON_NEXT_WORD_STOPWORDS: Set<string>;
export declare function isLikelyThaiPersonNameMatch(matchText: string): boolean;
export declare const CONFIDENTIAL_MARKERS_REGEX: RegExp;
export declare const INTERNAL_MARKER_REGEX: RegExp;

export interface AiDisclosureFormatInput {
  caseVersion?: number | string;
  tool?: string;
  purpose?: string;
  section?: string;
  adoptedScope?: string;
  reviewer?: string;
  verifiedAgainst?: string;
  reviewedAt?: string;
  createdAt?: string;
  reviewOutcome?: string;
  disclosureStatus?: string;
}

export declare function formatAiDisclosureRecord(entry: AiDisclosureFormatInput): string;

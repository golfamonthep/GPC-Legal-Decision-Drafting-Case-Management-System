export type AnalysisAiStatus = {
  enabled: boolean;
  configured: boolean;
  provider: string;
  model: string;
  costMode?: 'free_zero_baht' | 'paid' | string;
  zeroBahtReady?: boolean;
  modeLabel?: string;
  reason: 'disabled' | 'ready' | 'missing_key' | 'offline_zero_baht_ready' | string;
};
export function analysisAiStatus(env?: Record<string, string | undefined>): AnalysisAiStatus;
export function proposeAnalysisSection(options: {
  job: any;
  documents: any[];
  knowledge: any;
  section: string;
  userId?: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}): Promise<any>;

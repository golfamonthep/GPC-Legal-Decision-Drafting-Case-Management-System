import { NextRequest, NextResponse } from 'next/server';
import {
  DEEP_REASONING_KB,
  DEEP_REASONING_SOURCES,
  matchDeepReasoningDoctrines,
  searchDeepReasoningKnowledge,
} from '@/lib/analysis/deepReasoningData.mjs';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const q = (searchParams.get('q') || '').trim();
  const topK = Math.min(20, Math.max(1, parseInt(searchParams.get('topK') || '10', 10) || 10));

  try {
    if (q) {
      const matchedDoctrines = matchDeepReasoningDoctrines(q).map((m) => ({
        id: m.doctrine.id,
        code: m.doctrine.code,
        title: m.doctrine.title,
        shortTitle: m.doctrine.shortTitle,
        score: m.score,
        matchedKeywords: m.matchedKeywords,
        combinedPdfUrl: m.doctrine.combinedPdfUrl,
      }));
      const chunks = searchDeepReasoningKnowledge(q, topK);
      return NextResponse.json({
        query: q,
        matchedDoctrines,
        chunks,
        total: chunks.length,
      });
    }

    return NextResponse.json({
      ...DEEP_REASONING_KB,
      sources: DEEP_REASONING_SOURCES,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Internal Server Error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

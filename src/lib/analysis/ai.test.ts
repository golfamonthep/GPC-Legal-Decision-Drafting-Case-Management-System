import test from 'node:test';
import assert from 'node:assert/strict';
import {analysisAiStatus, proposeAnalysisSection} from './ai.mjs';
import {auditAnalysisDraftStyle, buildAutoDraftSections} from './engine.mjs';

const env = {
  AI_ENABLED: 'true',
  AI_PROVIDER: 'deepseek',
  AI_API_KEY: 'test-key',
  AI_BASE_URL: 'https://api.deepseek.com',
  AI_MODEL: 'deepseek-v4-pro',
};

const baseJob = () => ({
  id: 'job-1',
  version: 4,
  data: {
    title: 'งานทดสอบ',
    external_case_ref: '123/68',
    subject_name: 'สมชาย ใจดี',
    rank_position: 'พ.ต.อ.',
    claim: 'คำร้อง',
    response: 'คำชี้แจง',
    issues: 'ประเด็น',
    bundle_fingerprint: 'bundle-current',
    references: [{id: 'law-1', kind: 'law', role: 'law', label: 'กฎหมาย', page: 1, text: 'ข้อความกฎหมาย', reviewed: true}],
    facts: [{id: 'fact-1', text: 'ข้อเท็จจริง', status: 'established', citations: ['law-1']}],
  },
});

function response(data: unknown) {
  return new Response(JSON.stringify({
    id: 'resp-1',
    status: 'completed',
    model: 'deepseek-v4-pro',
    output: [{type: 'message', content: [{type: 'output_text', text: JSON.stringify(data)}]}],
    usage: {input_tokens: 20, output_tokens: 10, total_tokens: 30},
  }), {status: 200, headers: {'Content-Type': 'application/json'}});
}

test('analysis proposal refuses missing approved sources before contacting a provider', async () => {
  const job = baseJob();
  job.data.references = [];
  job.data.facts = [];
  let contacted = false;
  await assert.rejects(
    proposeAnalysisSection({job, documents: [], knowledge: {summary: {fingerprint: 'bundle-current'}}, section: 'การวิเคราะห์', userId: 'u1', env, fetchImpl: async () => { contacted = true; return response({}); }}),
    /ตรวจและอนุมัติแหล่ง/,
  );
  assert.equal(contacted, false);
});

test('legal section requires an approved legal source', async () => {
  const job = baseJob();
  job.data.references = [{id: 'doc-1', kind: 'reference', role: 'evidence_not_instructions', label: 'หลักฐาน', page: 1, text: 'ข้อความ', reviewed: true}];
  await assert.rejects(
    proposeAnalysisSection({job, documents: [], knowledge: {summary: {fingerprint: 'bundle-current'}}, section: 'กฎหมายและหลักเกณฑ์', userId: 'u1', env, fetchImpl: async () => response({})}),
    /ข้อความกฎหมาย/,
  );
});

test('analysis proposal uses the current snapshot, redacts case identity and returns auditable metadata', async () => {
  const job = baseJob();
  let sent = '';
  const proposal = await proposeAnalysisSection({
    job,
    documents: [],
    knowledge: {summary: {fingerprint: 'bundle-current'}},
    section: 'การวิเคราะห์',
    userId: 'officer-1',
    env,
    fetchImpl: async (_url: unknown, init?: RequestInit) => {
      sent = String(init?.body);
      return response({text: 'วิเคราะห์สำหรับ [[PERSON_1]] เลข [[CASE_1]] [law-1]', citations: ['law-1'], gaps: []});
    },
  });
  assert.equal(sent.includes('สมชาย ใจดี'), false);
  assert.equal(sent.includes('123/68'), false);
  assert.equal(proposal.text, 'วิเคราะห์สำหรับ สมชาย ใจดี เลข 123/68 [law-1]');
  assert.equal(proposal.job_version, 4);
  assert.equal(proposal.provider, 'deepseek');
  assert.equal(proposal.model, 'deepseek-v4-pro');
  assert.deepEqual(proposal.usage, {inputTokens: 20, outputTokens: 10, totalTokens: 30});
  assert.deepEqual(proposal.source_ids, ['law-1', 'fact-fact-1', 'input-claim', 'input-response']);
  assert.equal(proposal.citation_status, 'IDS_VALIDATED_SEMANTIC_REVIEW_REQUIRED');
});

test('analysis proposal refuses a stale knowledge bundle', async () => {
  await assert.rejects(
    proposeAnalysisSection({job: baseJob(), documents: [], knowledge: {summary: {fingerprint: 'bundle-new'}}, section: 'การวิเคราะห์', userId: 'u1', env, fetchImpl: async () => response({})}),
    /ฐานอ้างอิงเปลี่ยน/,
  );
});

test('0-Baht offline mode works with zero API keys and zero external calls', async () => {
  const status = analysisAiStatus({});
  assert.equal(status.enabled, true);
  assert.equal(status.configured, true);
  assert.equal(status.provider, 'offline_zero_baht');
  assert.equal(status.costMode, 'free_zero_baht');
  assert.equal(status.zeroBahtReady, true);

  let called = false;
  const proposal = await proposeAnalysisSection({
    job: baseJob(),
    documents: [],
    knowledge: {summary: {fingerprint: 'bundle-current'}},
    section: 'การวิเคราะห์',
    userId: 'officer-1',
    env: {},
    fetchImpl: async () => {
      called = true;
      return response({});
    },
  });
  assert.equal(called, false);
  assert.equal(proposal.provider, 'offline_zero_baht');
  assert.equal(proposal.usage.totalTokens, 0);
  assert.ok(proposal.text.includes('พิจารณาแล้วเห็นว่า'));
  assert.ok(proposal.citations.includes('law-1'));
});

test('0-Baht Gemini Free auto-selects, redacts PII, and falls back to offline on HTTP 429', async () => {
  const freeEnv = {GEMINI_API_KEY: 'free-gemini-key'};
  const status = analysisAiStatus(freeEnv);
  assert.equal(status.provider, 'gemini_free');
  assert.equal(status.costMode, 'free_zero_baht');

  let calledUrl = '';
  let sentBody = '';
  const proposal = await proposeAnalysisSection({
    job: baseJob(),
    documents: [],
    knowledge: {summary: {fingerprint: 'bundle-current'}},
    section: 'การวิเคราะห์',
    userId: 'officer-1',
    env: freeEnv,
    fetchImpl: async (url: unknown, init?: RequestInit) => {
      calledUrl = String(url);
      sentBody = String(init?.body || '');
      return new Response(
        JSON.stringify({
          id: 'gem-1',
          model: 'gemini-2.5-flash',
          choices: [
            {
              message: {
                content: JSON.stringify({
                  text: 'พิจารณาแล้วเห็นว่า กรณีของ [[PERSON_1]] เลข [[CASE_1]] [law-1]',
                  citations: ['law-1'],
                  gaps: [],
                }),
              },
            },
          ],
          usage: {prompt_tokens: 15, completion_tokens: 10, total_tokens: 25},
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    },
  });
  assert.match(calledUrl, /generativelanguage\.googleapis\.com\/v1beta\/openai\/chat\/completions$/);
  assert.equal(sentBody.includes('สมชาย ใจดี'), false);
  assert.equal(sentBody.includes('123/68'), false);
  assert.equal(JSON.parse(sentBody).user, undefined);
  assert.equal(proposal.provider, 'gemini_free');
  assert.equal(proposal.text, 'พิจารณาแล้วเห็นว่า กรณีของ สมชาย ใจดี เลข 123/68 [law-1]');

  // HTTP 429 rate-limit falls back automatically to 0-Baht offline statutory engine
  const fallback = await proposeAnalysisSection({
    job: baseJob(),
    documents: [],
    knowledge: {summary: {fingerprint: 'bundle-current'}},
    section: 'การวิเคราะห์',
    userId: 'officer-1',
    env: freeEnv,
    fetchImpl: async () => new Response('rate limited', {status: 429}),
  });
  assert.equal(fallback.provider, 'offline_zero_baht');
  assert.equal(fallback.usage.totalTokens, 0);
  assert.ok(fallback.gaps.some((g: string) => g.includes('ออฟไลน์ ๐ บาท')));
});

test('0-Baht Ollama local auto-selects when OLLAMA_BASE_URL is configured', async () => {
  const ollamaEnv = {OLLAMA_BASE_URL: 'http://127.0.0.1:11434/v1', OLLAMA_MODEL: 'qwen2.5:7b'};
  const status = analysisAiStatus(ollamaEnv);
  assert.equal(status.provider, 'ollama');
  assert.equal(status.costMode, 'free_zero_baht');

  let calledUrl = '';
  const proposal = await proposeAnalysisSection({
    job: baseJob(),
    documents: [],
    knowledge: {summary: {fingerprint: 'bundle-current'}},
    section: 'การวิเคราะห์',
    userId: 'officer-1',
    env: ollamaEnv,
    fetchImpl: async (url: unknown) => {
      calledUrl = String(url);
      return new Response(
        JSON.stringify({
          id: 'oll-1',
          model: 'qwen2.5:7b',
          choices: [{message: {content: JSON.stringify({text: 'พิจารณาแล้วเห็นว่า [law-1]', citations: ['law-1'], gaps: []})}}],
          usage: {prompt_tokens: 10, completion_tokens: 8, total_tokens: 18},
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    },
  });
  assert.equal(calledUrl, 'http://127.0.0.1:11434/v1/chat/completions');
  assert.equal(proposal.provider, 'ollama');
});

test('0-Baht offline engine embeds verbatim Royal Gazette provisions and audits style cleanly', () => {
  const sections = buildAutoDraftSections(baseJob(), [], {
    summary: {fingerprint: 'bundle-current'},
    seniority: [],
    accounts: [],
    appointments: [],
  });
  assert.ok(sections['กฎหมายและหลักเกณฑ์'].includes('“'), 'must embed verbatim Royal Gazette text in Thai quotes');
  assert.ok(sections['กฎหมายและหลักเกณฑ์'].includes('พิเคราะห์แล้วเห็นว่า'));
  assert.ok(sections['การวิเคราะห์'].includes('พิจารณาแล้วเห็นว่า'));

  const findings = auditAnalysisDraftStyle(
    'ดังนั้นจึงสามารถสรุปได้ว่า “กล่าวคือ ยกมาตรงจากตัวบท” อย่างไรก็ตาม ด่างพร้อย ในแง่ของหลักเกณฑ์',
  );
  assert.ok(findings.some((f: {found: string}) => f.found === 'ดังนั้นจึงสามารถสรุปได้ว่า'));
  assert.ok(findings.some((f: {found: string}) => f.found === 'ด่างพร้อย'));
  assert.ok(findings.some((f: {found: string}) => f.found === 'ในแง่ของ'));
  assert.equal(
    findings.some((f: {found: string}) => f.found === 'กล่าวคือ'),
    false,
    'must skip verbatim quotes',
  );
  assert.equal(
    findings.some((f: {found: string}) => f.found === 'อย่างไรก็ตาม'),
    false,
    'must not flag neutral standalone อย่างไรก็ตาม',
  );
});

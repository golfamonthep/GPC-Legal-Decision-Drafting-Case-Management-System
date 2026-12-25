import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEEP_REASONING_KB,
  DEEP_REASONING_SOURCES,
  DEEP_REASONING_CHUNKS,
  matchDeepReasoningDoctrines,
  evaluateDeepReasoningRules,
  searchDeepReasoningKnowledge,
} from './deepReasoningData.mjs';
import { analyze } from './engine.mjs';

test('Deep Reasoning KB contains verified DEEP-APPT-001 doctrine with strict statutory hierarchy and templates', () => {
  assert.equal(DEEP_REASONING_KB.databaseId, 'gpc-deep-reasoning-kb');
  assert.ok(DEEP_REASONING_KB.doctrines.length >= 1);

  const doc = DEEP_REASONING_KB.doctrines.find((d) => d.id === 'gpc-deep-001');
  assert.ok(doc, 'DEEP-APPT-001 doctrine must exist');
  assert.equal(doc.code, 'DEEP-APPT-001');
  assert.equal(doc.statutoryHierarchy.length, 6, 'Must include all 6 hierarchical statutes');

  // Verify strict hierarchy order 1..6
  assert.deepEqual(
    doc.statutoryHierarchy.map((l) => l.rank),
    [1, 2, 3, 4, 5, 6],
  );
  assert.equal(doc.statutoryHierarchy[0].actId, 'constitution-2560');
  assert.equal(doc.statutoryHierarchy[3].actId, 'police-act-2565');
  assert.equal(doc.statutoryHierarchy[5].actId, 'ktr-appointment-2567');

  // Verify 4-law general combined PDF excludes Police Act & KTR Appointment (kept standalone)
  assert.equal(doc.combinedPdfUrl, '/documents/laws/deep-reasoning/00-deep-001-combined-4-general-laws.pdf');
  assert.equal(doc.combinedPdfPages, 22);

  // Verify 2-paragraph decision opening phrases
  assert.ok(doc.decisionTemplates.paragraph1_law.startsWith('พิเคราะห์แล้วเห็นว่า'));
  assert.ok(doc.decisionTemplates.paragraph2_analysis.startsWith('พิจารณาแล้วเห็นว่า'));
  assert.ok(doc.decisionTemplates.paragraph1_law.includes('มาตรา ๑๐๙'));

  // Verify reference case data is tagged reference_only
  assert.equal(doc.referenceCaseData?.role, 'reference_only');
  assert.equal(doc.referenceCaseData?.totalDeputyCommissioners, 5);
  assert.equal(doc.referenceCaseData?.totalEligibleCandidates, 4);
});

test('All official extracted PDF files referenced by Deep Reasoning KB exist on disk', () => {
  const publicRoot = path.resolve(process.cwd(), 'public');
  const doc = DEEP_REASONING_KB.doctrines[0];
  const urls = [
    doc.combinedPdfUrl,
    ...doc.statutoryHierarchy.map((l) => l.pdfUrl),
    ...DEEP_REASONING_SOURCES.map((s) => s.public_url).filter(Boolean),
  ];
  for (const rel of new Set(urls)) {
    const abs = path.join(publicRoot, String(rel).replace(/^\//, ''));
    assert.ok(fs.existsSync(abs), `Missing official PDF asset: ${abs}`);
    const stat = fs.statSync(abs);
    assert.ok(stat.size > 10_000, `PDF too small / invalid: ${abs} (${stat.size} bytes)`);
  }
});

test('evaluateDeepReasoningRules detects Police Chief appointment impartiality grievance and provides checks', () => {
  const jobData = {
    title: 'ร้องทุกข์การคัดเลือกแต่งตั้งผู้บัญชาการตำรวจแห่งชาติ',
    level: 'ผู้บัญชาการตำรวจแห่งชาติ',
    rank_position: 'รอง ผบ.ตร.',
    claim: 'นายกรัฐมนตรีแต่งตั้ง รอง ผบ.ตร. อันดับ 4 ขึ้นเป็น ผบ.ตร. โดยมีความสนิทสนมคุ้นเคยและรู้จักกันมานาน',
    response: 'เป็นการใช้อำนาจตามมาตรา 78 (1) ผ่านมติ ก.ตร.',
  };

  const matched = matchDeepReasoningDoctrines(jobData);
  assert.ok(matched.length >= 1);
  assert.equal(matched[0].doctrine.code, 'DEEP-APPT-001');

  const evalRes = evaluateDeepReasoningRules(jobData, [{ id: 'police-act-2565-sec-78' }]);
  assert.equal(evalRes.matched, true);
  assert.equal(evalRes.checks.length, 3);
  assert.ok(evalRes.baselineIds.includes('deep-law-constitution-2560-sec-186'));
  assert.ok(evalRes.baselineIds.includes('deep-law-admin-proc-2539-sec-16'));
  assert.ok(evalRes.baselineIds.includes('deep-law-admin-proc-2539-sec-18'));
  assert.ok(evalRes.baselineIds.includes('police-act-2565-sec-109'));
  assert.equal(evalRes.checks[2].status, 'PASS');
});

test('engine.analyze integrates Deep Reasoning checks and auto-draft hints for Police Chief grievance', () => {
  const job = {
    id: 'deep-test-1',
    version: 1,
    data: {
      title: 'ร้องทุกข์แต่งตั้ง ผบ.ตร. กรณีอ้างความสนิทสนมกับนายกรัฐมนตรี',
      subject_name: 'ตัวอย่าง ผู้ร้องทุกข์',
      rank_position: 'รอง ผบ.ตร.',
      level: 'ผู้บัญชาการตำรวจแห่งชาติ',
      claim: 'นายกรัฐมนตรีแต่งตั้ง รอง ผบ.ตร. ลำดับ ๔ ที่สนิทสนมคุ้นเคยมาก่อนเป็น ผบ.ตร.',
      response: 'เป็นไปตาม พ.ร.บ.ตำรวจแห่งชาติ ม.๗๘ (๑) และผ่าน ก.ตร.',
      bundle_fingerprint: 'fp-1',
      references: [
        {
          id: 'police-act-2565-sec-78',
          kind: 'law',
          role: 'law',
          label: 'พ.ร.บ.ตำรวจแห่งชาติ ๒๕๖๕ ม.๗๘',
          page: 37,
          text: 'มาตรา ๗๘ (๑)',
          reviewed: true,
        },
      ],
      facts: [],
    },
  };
  const result = analyze(job, [], { summary: { fingerprint: 'fp-1' }, seniority: [], appointments: [] });
  assert.ok(result.deep_reasoning_doctrines && result.deep_reasoning_doctrines.length >= 1);
  assert.equal(result.deep_reasoning_doctrines[0].code, 'DEEP-APPT-001');
  assert.ok(result.rule_checks.some((c) => c.id.includes('gpc-deep-001')));
  assert.ok(result.auto_draft_sections?.['กฎหมายและหลักเกณฑ์']?.includes('DEEP-APPT-001'));
  assert.ok(result.auto_draft_sections?.['การวิเคราะห์']?.includes('DEEP-APPT-001'));
});

test('searchDeepReasoningKnowledge retrieves verified chunks for Thai legal queries', () => {
  assert.ok(DEEP_REASONING_CHUNKS.length >= 15);
  const hits186 = searchDeepReasoningKnowledge('มาตรา 186 ขัดกันแห่งผลประโยชน์', 5);
  assert.ok(hits186.some((h) => h.id === 'deep-law-constitution-2560-sec-186'));

  const hits16 = searchDeepReasoningKnowledge('สภาพร้ายแรง ไม่เป็นกลาง สนิทสนม นายกรัฐมนตรี', 5);
  assert.ok(hits16.length > 0);
  assert.ok(hits16.some((h) => h.document_id === 'gpc-deep-001' || h.document_id === 'admin-proc-2539'));
});

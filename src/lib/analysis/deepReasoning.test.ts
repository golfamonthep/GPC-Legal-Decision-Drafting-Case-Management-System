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
  const urls = [];
  for (const doc of DEEP_REASONING_KB.doctrines || []) {
    if (doc.combinedPdfUrl) urls.push(doc.combinedPdfUrl);
    for (const law of doc.statutoryHierarchy || []) {
      if (law.pdfUrl) urls.push(law.pdfUrl);
    }
  }
  for (const s of DEEP_REASONING_SOURCES) {
    if (s.public_url) urls.push(s.public_url);
  }
  assert.ok(urls.length >= 6);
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

test('Deep Reasoning KB includes DEEP-APPT-002 (Internal Audit / CGIA / Sec 90 waiver) with strict Zero-PII firewall and 8-stage methodology', () => {
  assert.ok(Array.isArray(DEEP_REASONING_KB.methodology.decisionStructure8Stages));
  assert.equal(DEEP_REASONING_KB.methodology.decisionStructure8Stages?.length, 8);

  const doc2 = DEEP_REASONING_KB.doctrines.find((d) => d.id === 'gpc-deep-002');
  assert.ok(doc2, 'DEEP-APPT-002 doctrine must exist');
  assert.equal(doc2.code, 'DEEP-APPT-002');
  assert.equal(doc2.statutoryHierarchy.length, 6);
  assert.deepEqual(
    doc2.statutoryHierarchy.map((l) => l.rank),
    [1, 2, 3, 4, 5, 6],
  );
  assert.equal(doc2.statutoryHierarchy[0].actId, 'fiscal-discipline-2561');
  assert.equal(doc2.statutoryHierarchy[1].actId, 'police-act-2565');
  assert.equal(doc2.reasoningPillars.length, 4);
  assert.equal(doc2.riskChecks.length, 3);
  assert.ok(doc2.decisionTemplates.paragraph1_law.startsWith('พิเคราะห์แล้วเห็นว่า'));
  assert.ok(doc2.decisionTemplates.paragraph2_analysis.startsWith('พิจารณาแล้วเห็นว่า'));
  assert.ok(doc2.decisionTemplates.paragraph1_law.includes('มาตรา ๗๙'));
  assert.ok(doc2.decisionTemplates.paragraph1_law.includes('มาตรา ๙๐'));
  assert.ok(doc2.decisionTemplates.paragraph2_analysis.includes('CGIA'));

  // Zero-PII check: pending case names and docket numbers must NEVER leak into the reusable doctrine
  const serialized = JSON.stringify(doc2);
  for (const forbidden of ['ลักขณา', 'ศักดิแพทย์', 'รท.๗๑/๒๕๖๙', '71/2569']) {
    assert.equal(serialized.includes(forbidden), false, `PII leaked into DEEP-APPT-002: ${forbidden}`);
  }

  // Dedicated matching & rule evaluation for Internal Audit / CGIA / Sec 90 waiver
  const auditJobData = {
    title: 'ร้องทุกข์การแต่งตั้งระดับ ผบช. หน่วยงานเฉพาะด้านตรวจสอบภายใน',
    level: 'ผู้บัญชาการ',
    rank_position: 'รอง ผบช.สตส.',
    unit_name: 'สำนักงานตรวจสอบภายใน',
    claim:
      'ผู้ร้องทุกข์มีวุฒิบัตร CGIA ครบถ้วนตามหลักเกณฑ์กระทรวงการคลังและ พ.ร.บ.วินัยการเงินการคลังฯ มาตรา ๗๙ แต่ ก.ตร. ขออนุมัติยกเว้นคุณสมบัติเฉพาะตามมาตรา ๙๐ ให้บุคคลอื่นจากหน่วยอื่น',
    response: 'ดำเนินการตามมาตรา ๗๘ (๓) และข้อเสนอ คตส.ตร. ไม่ผูกพัน',
  };

  const matched = matchDeepReasoningDoctrines(auditJobData);
  assert.ok(matched.length >= 1);
  assert.equal(matched[0].doctrine.code, 'DEEP-APPT-002');
  assert.equal(
    matched.some((m) => m.doctrine.code === 'DEEP-APPT-001'),
    false,
    'Internal audit PhBCh grievance must not falsely match DEEP-APPT-001 (Police Chief impartiality)',
  );

  const evalRes = evaluateDeepReasoningRules(auditJobData, [{ id: 'police-act-2565-sec-90' }]);
  assert.equal(evalRes.matched, true);
  assert.equal(evalRes.checks.length, 3);
  assert.ok(evalRes.baselineIds.includes('deep-law-fiscal-discipline-2561-sec-79'));
  assert.ok(evalRes.baselineIds.includes('deep-law-cgd-v104-2569-sec-4-3'));
  assert.ok(evalRes.baselineIds.includes('police-act-2565-sec-90'));
  assert.equal(evalRes.checks[1].status, 'PASS');

  // Engine integration uses dynamic DEEP-APPT-002 guidance (NOT hardcoded DEEP-APPT-001 text)
  const analysisRes = analyze(
    {
      id: 'deep-test-2',
      version: 1,
      data: {
        ...auditJobData,
        subject_name: 'ตัวอย่าง ผู้ร้องทุกข์ สตส.',
        bundle_fingerprint: 'fp-2',
        references: [
          {
            id: 'police-act-2565-sec-90',
            kind: 'law',
            role: 'law',
            label: 'พ.ร.บ.ตำรวจแห่งชาติ ๒๕๖๕ ม.๙๐',
            page: 45,
            text: 'มาตรา ๙๐ วรรคหนึ่ง',
            reviewed: true,
          },
        ],
        facts: [],
      },
    },
    [],
    { summary: { fingerprint: 'fp-2' }, seniority: [], appointments: [] },
  );
  assert.equal(analysisRes.deep_reasoning_doctrines?.[0]?.code, 'DEEP-APPT-002');
  assert.ok(analysisRes.rule_checks.some((c) => c.id.includes('gpc-deep-002')));
  assert.ok(analysisRes.auto_draft_sections?.['กฎหมายและหลักเกณฑ์']?.includes('DEEP-APPT-002'));
  assert.ok(
    analysisRes.auto_draft_sections?.['กฎหมายและหลักเกณฑ์']?.includes('พระราชบัญญัติวินัยการเงินการคลังของรัฐ'),
  );
  assert.ok(analysisRes.auto_draft_sections?.['การวิเคราะห์']?.includes('DEEP-APPT-002'));
  assert.ok(analysisRes.auto_draft_sections?.['การวิเคราะห์']?.includes('CGIA'));

  // Search retrieval for DEEP-APPT-002 legal concepts
  const cgiaHits = searchDeepReasoningKnowledge('CGIA วินัยการเงินการคลัง มาตรา 79 ตรวจสอบภายใน', 5);
  assert.ok(cgiaHits.some((h) => h.id === 'deep-law-fiscal-discipline-2561-sec-79' || h.id === 'deep-law-cgd-v104-2569-sec-4-3' || h.document_id === 'gpc-deep-002'));

  // Judicial neutrality standard: KB rules, searchable chunk, and ZERO non-neutral terms inside decision templates
  assert.ok(DEEP_REASONING_KB.methodology.judicialStyleRules);
  assert.ok(DEEP_REASONING_KB.methodology.judicialStyleRules.avoidTerms.length >= 4);
  const styleHits = searchDeepReasoningKnowledge('ด่างพร้อย หักล้าง ถ้อยคำทางศาล ความเป็นกลาง', 5);
  assert.ok(styleHits.some((h) => h.id === 'gpc-judicial-style-rules'));
  for (const d of DEEP_REASONING_KB.doctrines) {
    const templateAll = `${d.decisionTemplates.paragraph1_law} ${d.decisionTemplates.paragraph2_analysis}`;
    for (const banned of ['ด่างพร้อย', 'หักล้าง', 'อำเภอใจ', 'พวกพ้อง', 'เพียงลอย', 'แต่กลับ']) {
      assert.equal(
        templateAll.includes(banned),
        false,
        `Non-neutral judicial wording "${banned}" found in template ${d.code}`,
      );
    }
  }
});

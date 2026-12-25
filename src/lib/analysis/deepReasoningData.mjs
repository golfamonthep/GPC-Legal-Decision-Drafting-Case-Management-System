import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

let cachedKb = null;

export function loadDeepReasoningKb() {
  if (cachedKb) return cachedKb;
  const candidates = [
    path.resolve(process.cwd(), 'src/data/analysis/deep-reasoning-kb.json'),
    'C:\\APP\\src\\data\\analysis\\deep-reasoning-kb.json',
  ];
  for (const p of candidates) {
    if (!existsSync(p)) continue;
    try {
      cachedKb = JSON.parse(readFileSync(p, 'utf8'));
      return cachedKb;
    } catch {
      // fall through
    }
  }
  return {
    schemaVersion: '1.0.0',
    databaseId: 'gpc-deep-reasoning-kb',
    title: 'ฐานข้อมูลการคิดและการวิเคราะห์เชิงลึก ก.พ.ค.ตร.',
    updatedAt: '2026-12-25',
    methodology: { stages: [] },
    doctrines: [],
  };
}

export const DEEP_REASONING_KB = loadDeepReasoningKb();

const THAI_DIGITS = '๐๑๒๓๔๕๖๗๘๙';
function norm(value) {
  return String(value || '')
    .normalize('NFC')
    .replace(/[๐-๙]/g, (d) => String(THAI_DIGITS.indexOf(d)))
    .replace(/\s+/g, '')
    .toLowerCase();
}

export const DEEP_REASONING_SOURCES = [
  {
    filename: '00-deep-001-combined-4-general-laws.pdf',
    sha256: 'deep-reasoning-kb-2569-v2',
    page_count: 22,
    role: 'active_source',
    title: 'รวมกฎหมายทั่วไปฉบับจริงคัดหน้าอ้างอิง ๔ ฉบับ (รธน. ๒๕๖๐, พ.ร.บ.ระเบียบบริหารราชการแผ่นดิน ๒๕๓๔, พ.ร.บ.วิ.ปกครอง ๒๕๓๙, พ.ร.ฎ.บริหารกิจการบ้านเมืองที่ดี ๒๕๔๖ · แยก พ.ร.บ.ตำรวจฯ และ กฎ ก.ตร. แต่งตั้งฯ ออกต่างหาก)',
    public_url: '/documents/laws/deep-reasoning/00-deep-001-combined-4-general-laws.pdf',
  },
  {
    filename: '01-constitution-2560-extract.pdf',
    sha256: 'const-2560-rg-extract-v2',
    page_count: 5,
    role: 'active_source',
    title: 'รัฐธรรมนูญแห่งราชอาณาจักรไทย พุทธศักราช ๒๕๖๐ (ราชกิจจานุเบกษา เล่ม ๑๓๔ ตอนที่ ๔๐ ก · หน้าแรกราชกิจจาฯ, ม.๑๕๘, ๑๖๒, ๑๖๔, ๑๘๖)',
    public_url: '/documents/laws/deep-reasoning/01-constitution-2560-extract.pdf',
  },
  {
    filename: '02-admin-org-2534-extract.pdf',
    sha256: 'admin-org-2534-krisdika-v8-extract-v2',
    page_count: 10,
    role: 'active_source',
    title: 'พ.ร.บ.ระเบียบบริหารราชการแผ่นดิน พ.ศ. ๒๕๓๔ (กฤษฎีกา แก้ไขถึง ฉ.๘ พ.ศ. ๒๕๕๓ · หน้าแรก, ม.๓/๑, ๑๐, ๑๑, ๒๐, ๒๑, ๓๘)',
    public_url: '/documents/laws/deep-reasoning/02-admin-org-2534-extract.pdf',
  },
  {
    filename: '03-admin-proc-2539-extract.pdf',
    sha256: 'admin-proc-2539-admincourt-extract-v1',
    page_count: 3,
    role: 'active_source',
    title: 'พ.ร.บ.วิธีปฏิบัติราชการทางปกครอง พ.ศ. ๒๕๓๙ (สำนักงานศาลปกครอง · หน้าแรก, ม.๑๓, ๑๖, ๑๘)',
    public_url: '/documents/laws/deep-reasoning/03-admin-proc-2539-extract.pdf',
  },
  {
    filename: '05-good-gov-2546-extract.pdf',
    sha256: 'good-gov-2546-krisdika-extract-v1',
    page_count: 4,
    role: 'active_source',
    title: 'พ.ร.ฎ.ว่าด้วยหลักเกณฑ์และวิธีการบริหารกิจการบ้านเมืองที่ดี พ.ศ. ๒๕๔๖ (กฤษฎีกา · หน้าแรก, ม.๖, ๙)',
    public_url: '/documents/laws/deep-reasoning/05-good-gov-2546-extract.pdf',
  },
];

function buildChunksFromKb(kb) {
  const chunks = [];
  const skipCatalogDuplicates = new Set(['police-act-2565', 'ktr-appointment-2567']);

  for (const doctrine of kb.doctrines || []) {
    // 1. Add verified statutory chunks for statutes NOT already in police-laws.json (Constitution, Admin Org, Admin Proc, Good Gov)
    for (const law of doctrine.statutoryHierarchy || []) {
      if (skipCatalogDuplicates.has(law.actId)) continue;
      for (const sec of law.sections || []) {
        const cleanSecId = String(sec.sectionArabic || '0').replace(/[^0-9a-zA-Z]+/g, '-');
        chunks.push({
          id: `deep-law-${law.actId}-sec-${cleanSecId}`,
          kind: 'law',
          role: 'law',
          document_id: law.actId,
          source_pdf: path.basename(law.pdfUrl || '00-deep-001-combined-4-general-laws.pdf'),
          public_url: law.pdfUrl,
          page: 1,
          section_num: sec.section,
          section_num_arabic: sec.sectionArabic,
          label: `${law.actTitle} · ${sec.section} (หน้า ${sec.page} · ${law.officialSource})`,
          text: `${law.actTitle} ${sec.section} (${law.officialSource} หน้า ${sec.page})\n${sec.summary}`,
          status: 'HUMAN_REVIEWED',
        });
      }
    }

    // 2. Add Deep Reasoning Playbook chunks as reference_only precedent chunks (strict Citation Firewall)
    const pillarsText = (doctrine.reasoningPillars || [])
      .map((p) => `เสาหลักที่ ${p.pillar} ${p.title} [${(p.statutes || []).join(', ')}]: ${p.logic}`)
      .join('\n\n');
    const risksText = (doctrine.riskChecks || [])
      .map((r, i) => `${i + 1}. [${r.severity}] ${r.title}: ${r.detail}`)
      .join('\n');

    chunks.push({
      id: `${doctrine.id}-reasoning-playbook`,
      kind: 'precedent',
      role: 'reference_only',
      document_id: doctrine.id,
      source_pdf: '00-deep-001-combined-4-general-laws.pdf',
      public_url: doctrine.combinedPdfUrl,
      page: 1,
      section_num: doctrine.code,
      section_num_arabic: '1',
      label: `[ฐานคิดวิเคราะห์เชิงลึก ก.พ.ค.ตร. · ${doctrine.code}] ${doctrine.shortTitle}`,
      text: `${doctrine.title}\n\nประเด็นพิพาท: ${doctrine.issueSummary}\n\nแก่นคำวินิจฉัย: ${doctrine.coreThesis}\n\nหลักการวิเคราะห์ ๔ เสาหลัก:\n${pillarsText}\n\nข้อพึงระวังปิดช่องโหว่สำนวน:\n${risksText}`,
      status: 'HUMAN_REVIEWED',
    });

    if (doctrine.decisionTemplates?.paragraph1_law && doctrine.decisionTemplates?.paragraph2_analysis) {
      chunks.push({
        id: `${doctrine.id}-decision-template`,
        kind: 'precedent',
        role: 'reference_only',
        document_id: doctrine.id,
        source_pdf: '00-deep-001-combined-4-general-laws.pdf',
        public_url: doctrine.combinedPdfUrl,
        page: 1,
        section_num: `${doctrine.code}-TEMPLATE`,
        section_num_arabic: '2',
        label: `[แม่แบบคำวินิจฉัย ๒ พารากราฟ · ${doctrine.code}] พิเคราะห์แล้วเห็นว่า / พิจารณาแล้วเห็นว่า (${doctrine.shortTitle})`,
        text: `${doctrine.decisionTemplates.paragraph1_law}\n\n${doctrine.decisionTemplates.paragraph2_analysis}`,
        status: 'HUMAN_REVIEWED',
      });
    }
  }
  return chunks;
}

export const DEEP_REASONING_CHUNKS = buildChunksFromKb(DEEP_REASONING_KB);

export function matchDeepReasoningDoctrines(textOrJob) {
  const raw =
    typeof textOrJob === 'string'
      ? textOrJob
      : [
          textOrJob?.title,
          textOrJob?.level,
          textOrJob?.rank_position,
          textOrJob?.claim,
          textOrJob?.response,
          textOrJob?.issues,
        ]
          .filter(Boolean)
          .join(' ');
  const haystack = norm(raw);
  if (!haystack) return [];

  const matched = [];
  for (const doctrine of DEEP_REASONING_KB.doctrines || []) {
    const hits = (doctrine.keywords || []).filter((kw) => haystack.includes(norm(kw)));
    const hasTopChiefSignal =
      haystack.includes(norm('ผบ.ตร.')) ||
      haystack.includes(norm('ผู้บัญชาการตำรวจแห่งชาติ')) ||
      (haystack.includes(norm('รอง ผบ.ตร.')) && haystack.includes(norm('นายกรัฐมนตรี'))) ||
      haystack.includes(norm('สนิทสนม')) ||
      haystack.includes(norm('คุ้นเคย')) ||
      haystack.includes(norm('ไม่เป็นกลาง')) ||
      haystack.includes(norm('มาตรา 78')) ||
      haystack.includes(norm('มาตรา 186')) ||
      haystack.includes(norm('มาตรา 16'));
    if (hits.length >= 2 || (hits.length >= 1 && hasTopChiefSignal)) {
      matched.push({ doctrine, score: hits.length, matchedKeywords: hits });
    }
  }
  matched.sort((a, b) => b.score - a.score);
  return matched;
}

export function evaluateDeepReasoningRules(jobData = {}, refs = []) {
  const matches = matchDeepReasoningDoctrines(jobData);
  if (!matches.length) {
    return { matched: false, matchedDoctrines: [], checks: [], baselineIds: [] };
  }

  const primary = matches[0].doctrine;
  const refIds = new Set((refs || []).map((r) => r.id));

  const checks = [
    {
      id: `${primary.id}-check-hierarchy`,
      title: 'กรอบกฎหมายเรียงตามลำดับศักดิ์ (ฐานคิดวิเคราะห์เชิงลึก DEEP-APPT-001)',
      status: 'INFO',
      detail:
        'ตรวจพบบริบทการคัดเลือกแต่งตั้ง ผบ.ตร. / ความเป็นกลางทางปกครอง: ใช้โครงสร้าง ๒ พารากราฟ คือ "พิเคราะห์แล้วเห็นว่า" (รธน. ๒๕๖๐ ม.๑๕๘, ๑๖๒, ๑๖๔, ๑๘๖ → พ.ร.บ.ระเบียบบริหารราชการแผ่นดิน ๒๕๓๔ ม.๓/๑, ๑๐, ๑๑, ๒๐, ๒๑, ๓๘ → พ.ร.บ.วิ.ปกครอง ๒๕๓๙ ม.๑๓, ๑๖, ๑๘ → พ.ร.บ.ตำรวจแห่งชาติ ๒๕๖๕ ม.๖, ๑๔–๑๕, ๒๒, ๖๐, ๖๓–๖๔, ๗๗(๑), ๗๘(๑), ๘๒(๑), ๘๗, ๑๐๕(๑), ๑๐๗, ๑๐๙, ๑๑๑ → พ.ร.ฎ.บริหารกิจการบ้านเมืองที่ดี ๒๕๔๖ ม.๖, ๙ → กฎ ก.ตร. แต่งตั้ง ๒๕๖๗ ข้อ ๒)',
    },
    {
      id: `${primary.id}-check-impartiality`,
      title: 'หลักความเป็นกลางและข้อยกเว้น ม.๑๓, ๑๖, ๑๘ พ.ร.บ.วิ.ปกครองฯ + รธน. ม.๑๘๖',
      status: 'INFO',
      detail:
        'การรู้จักคุ้นเคยหรือเคยประสานงานกันมาก่อนเป็นปกติวิสัยโดยสภาพตำแหน่ง (รอง ผบ.ตร. ๕ อันดับแรกเป็นกรรมการ ก.ตร. ร่วมกับนายกรัฐมนตรีตาม ม.๒๒ (๓) และรับถ่ายทอดนโยบายจาก ผบ.ตร. ตาม ม.๖๓–๖๔, ๑๐๙) ไม่เข้า ม.๑๓ ไม่เป็นสภาพร้ายแรงตาม ม.๑๖ หากปราศจากหลักฐานอคติ/ผลประโยชน์ทับซ้อน และเข้าข้อยกเว้นไม่มีเจ้าหน้าที่อื่นแทนได้ตาม ม.๑๘ รวมถึงข้อยกเว้น รธน. ม.๑๘๖ วรรคหนึ่ง',
    },
    {
      id: `${primary.id}-check-merit-guard`,
      title: 'ข้อพึงระวังปิดช่องโหว่สำนวน: พิสูจน์สาระแห่งดุลพินิจ ม.๗๘ (๑) และ ม.๖๐ (๓)',
      status: refIds.has('police-act-2565-sec-78') ? 'PASS' : 'WARN',
      detail:
        'ม.๗๘ (๑) มิได้บังคับแต่งตั้งอาวุโสลำดับ ๑ เสมอไป (ต่างจาก ม.๘๒ (๑) ที่ใช้ระดับ รอง ผบ.ตร. ลงมา) แต่ต้องแสดงพยานหลักฐานรายงานการประชุม ก.ตร. และการเปรียบเทียบผลงาน ประสบการณ์ด้านสืบสวนสอบสวนหรือป้องกันปราบปรามอย่างเป็นรูปธรรม และหลีกเลี่ยงถ้อยคำที่ส่อถึงความใกล้ชิดทางการเมืองตาม ม.๖๐ (๓) และ (๕)',
    },
  ];

  const baselineIds = [
    'deep-law-constitution-2560-sec-158',
    'deep-law-constitution-2560-sec-162',
    'deep-law-constitution-2560-sec-164',
    'deep-law-constitution-2560-sec-186',
    'deep-law-admin-org-2534-sec-3-1',
    'deep-law-admin-org-2534-sec-10',
    'deep-law-admin-org-2534-sec-11',
    'deep-law-admin-org-2534-sec-20',
    'deep-law-admin-org-2534-sec-21',
    'deep-law-admin-org-2534-sec-38',
    'deep-law-admin-proc-2539-sec-13',
    'deep-law-admin-proc-2539-sec-16',
    'deep-law-admin-proc-2539-sec-18',
    'deep-law-good-gov-2546-sec-6',
    'deep-law-good-gov-2546-sec-9',
    'police-act-2565-sec-6',
    'police-act-2565-sec-14',
    'police-act-2565-sec-15',
    'police-act-2565-sec-22',
    'police-act-2565-sec-60',
    'police-act-2565-sec-63',
    'police-act-2565-sec-64',
    'police-act-2565-sec-77',
    'police-act-2565-sec-78',
    'police-act-2565-sec-82',
    'police-act-2565-sec-87',
    'police-act-2565-sec-105',
    'police-act-2565-sec-107',
    'police-act-2565-sec-109',
    'police-act-2565-sec-111',
    `${primary.id}-reasoning-playbook`,
  ];

  return {
    matched: true,
    matchedDoctrines: matches.map((m) => m.doctrine),
    checks,
    baselineIds,
  };
}

export function searchDeepReasoningKnowledge(query, topK = 5) {
  const q = norm(query);
  if (!q) return DEEP_REASONING_CHUNKS.slice(0, topK);

  // Split query into meaningful tokens (>=2 chars) to support natural Thai legal questions
  const tokens = String(query || '')
    .normalize('NFC')
    .replace(/[๐-๙]/g, (d) => String(THAI_DIGITS.indexOf(d)))
    .split(/[\s,.;:()\/]+/)
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length >= 2);

  const scored = [];
  for (const chunk of DEEP_REASONING_CHUNKS) {
    const labelNorm = norm(chunk.label);
    const textNorm = norm(chunk.text);
    let score = 0;
    if (labelNorm.includes(q)) score += 300;
    else if (textNorm.includes(q)) score += 120;
    for (const tok of tokens) {
      const nt = norm(tok);
      if (!nt) continue;
      if (labelNorm.includes(nt)) score += 45;
      else if (textNorm.includes(nt)) score += 15;
    }
    if (score > 0) {
      if (chunk.kind === 'precedent') score += 25;
      scored.push({ chunk, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK).map((s) => s.chunk);
}

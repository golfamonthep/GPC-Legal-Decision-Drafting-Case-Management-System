import rawData from '@/data/thai-law/police-laws.json';
import { PoliceLawSection, PoliceLawAct, LawSearchOptions, LawSearchResult, LawGpcScope } from './types';

const thaiNumMap: Record<string, string> = {
  '๐': '0', '๑': '1', '๒': '2', '๓': '3', '๔': '4',
  '๕': '5', '๖': '6', '๗': '7', '๘': '8', '๙': '9'
};

const arabicNumMap: Record<string, string> = {
  '0': '๐', '1': '๑', '2': '๒', '3': '๓', '4': '๔',
  '5': '๕', '6': '๖', '7': '๗', '8': '๘', '9': '๙'
};

export function toArabicNum(str: string): string {
  if (!str) return '';
  return str.replace(/[๐-๙]/g, d => thaiNumMap[d] || d);
}

export function toThaiNum(str: string): string {
  if (!str) return '';
  return str.replace(/[0-9]/g, d => arabicNumMap[d] || d);
}

const SHORT_TITLES: Record<string, string> = {
  'tr-order-515-2569': 'คำสั่ง ตร. ที่ ๕๑๕/๒๕๖๙ (มอบอำนาจวินัย)',
  'ktr-discipline-2569': 'กฎ ก.ตร. การดำเนินการทางวินัย พ.ศ. ๒๕๖๙',
  'tr-circular-2456-2569': 'ว ๒๔๕๖ (แต่งตั้ง รอง ผบก.–สว. ๒๕๖๙)',
  'tr-circular-v7-2562': 'หนังสือ ตร. ว ๗/๒๕๖๒ (ตรวจสอบคนต่างด้าว)',
  'police-act-2565': 'พ.ร.บ.ตำรวจแห่งชาติ พ.ศ. ๒๕๖๕',
  'ktr-appointment-2567': 'กฎ ก.ตร. แต่งตั้ง พ.ศ. ๒๕๖๗',
  'kpkt-appeal-2567': 'กฎ ก.พ.ค.ตร. อุทธรณ์ พ.ศ. ๒๕๖๗',
  'kpkt-grievance-2567': 'กฎ ก.พ.ค.ตร. ร้องทุกข์ พ.ศ. ๒๕๖๗',
  'ktr-investigation-fact-2556': 'กฎ ก.ตร. สืบสวนข้อเท็จจริง ๒๕๕๖ (ยกเลิกแล้ว)',
  'ktr-inquiry-2547': 'กฎ ก.ตร. สอบสวนพิจารณา ๒๕๔๗ (ยกเลิกแล้ว)',
  'ktr-punish-power-2547': 'กฎ ก.ตร. อำนาจและอัตราโทษ ๒๕๔๗ (ยกเลิกแล้ว)',
  'ktr-suspend-leave-2547': 'กฎ ก.ตร. พักราชการ/ให้ออกไว้ก่อน ๒๕๔๗ (ยกเลิกแล้ว)',
  'ktr-flagrant-offense-2547': 'กฎ ก.ตร. ความผิดปรากฏชัดแจ้ง ๒๕๔๗ (ยกเลิกแล้ว)',
  'ktr-filter-committee-2547': 'กฎ ก.ตร. กลั่นกรองลงโทษ ๒๕๔๗ (ยกเลิกแล้ว)',
  'ktr-ethics-2551': 'กฎ ก.ตร. จริยธรรมตำรวจ ๒๕๕๑',
  'ktr-discharge-ineff-2547': 'กฎ ก.ตร. ให้ออกเหตุหย่อนประสิทธิภาพ ๒๕๔๗',
  'ktr-restore-status-2547': 'กฎ ก.ตร. คืนฐานะเดิม/เพิ่มโทษ ๒๕๔๗ (ยกเลิกแล้ว)',
  'ktr-regular-reserve-2548': 'กฎ ก.ตร. ประจำ ตร./สำรองราชการ ๒๕๔๘',
  'ktr-order-manner-2547': 'กฎ ก.ตร. วิธีการออกคำสั่งลงโทษ ๒๕๔๗ (ยกเลิกแล้ว)',
  'ktr-qualifications-2547': 'กฎ ก.ตร. คุณสมบัติและลักษณะต้องห้าม ๒๕๔๗',
  'ktr-appeal-2547': 'กฎ ก.ตร. อุทธรณ์ ๒๕๔๗ (ยกเลิกแล้ว)',
  'ktr-petition-2547': 'กฎ ก.ตร. ร้องทุกข์ ๒๕๔๗ (ยกเลิกแล้ว)',
  'criminal-code-2499': 'ประมวลกฎหมายอาญา',
  'admin-court-2542': 'พ.ร.บ.จัดตั้งศาลปกครอง ๒๕๔๒',
  'tortious-liability-2539': 'พ.ร.บ.ความรับผิดทางละเมิด ๒๕๓๙',
  'official-info-2540': 'พ.ร.บ.ข้อมูลข่าวสารฯ ๒๕๔๐',
  'pdpa-2562': 'พ.ร.บ.คุ้มครองข้อมูลส่วนบุคคล (PDPA)',
};

const GRIEVANCE_ACT_IDS = new Set([
  'tr-circular-2456-2569',
  'ktr-appointment-2567',
  'kpkt-grievance-2567',
  'ktr-petition-2547',
  'ktr-regular-reserve-2548',
]);

const NEW_ACT_IDS = new Set([
  'tr-order-515-2569',
  'ktr-discipline-2569',
  'tr-circular-2456-2569',
  'tr-circular-v7-2562',
]);

const OFFICIAL_PDF_BY_ACT: Record<string, { url: string; label: string }> = {
  'police-act-2565': {
    url: '/documents/laws/police_act_2565.pdf',
    label: 'PDF ราชกิจจานุเบกษา (๑๖ ต.ค. ๒๕๖๕ · ๘๒ หน้า)',
  },
  'ktr-discipline-2569': {
    url: '/documents/laws/ktr_discipline_2569.pdf',
    label: 'PDF ราชกิจจานุเบกษา (๑๒ ต.ค. ๒๕๖๙ · ๙๑ หน้า)',
  },
  'tr-order-515-2569': {
    url: '/documents/laws/tr_order_515_2569.pdf',
    label: 'PDF คำสั่ง ตร. ต้นฉบับ (๒๔ พ.ย. ๒๕๖๙ · ๗ หน้า)',
  },
  'kpkt-appeal-2567': {
    url: '/documents/laws/kpkt_appeal_2567.pdf',
    label: 'PDF ราชกิจจานุเบกษา (๓๑ ม.ค. ๒๕๖๗ · ๑๔ หน้า)',
  },
  'kpkt-grievance-2567': {
    url: '/documents/laws/kpkt_grievance_2567.pdf',
    label: 'PDF ราชกิจจานุเบกษา (๓๑ ม.ค. ๒๕๖๗ · ๑๖ หน้า)',
  },
  'ktr-appointment-2567': {
    url: '/documents/laws/ktr_appointment_2567.pdf',
    label: 'PDF ราชกิจจานุเบกษา (กฎ ก.ตร. แต่งตั้ง ๒๕๖๗)',
  },
  'tr-circular-2456-2569': {
    url: '/documents/circular_2456_2569.pdf',
    label: 'PDF หนังสือ ตร. ต้นฉบับ (ว ๒๔๕๖ · ๑๑ หน้า)',
  },
  'tr-circular-v7-2562': {
    url: '/documents/laws/tr_circular_v7_2562.pdf',
    label: 'PDF หนังสือ ตร. ต้นฉบับ (ว ๗/๒๕๖๒ · หน้า ๒–๑๓ · ๑๒ หน้า)',
  },
  // Verified Google Drive PDFs linked directly from PoliceWorker.one
  'narcotics-code-2564': {
    url: 'https://drive.google.com/file/d/1lF43QGrxYN9uujiEIPjjsUaFSCaCxjvF/view',
    label: 'PDF ต้นฉบับจาก PoliceWorker.one (ประมวลกฎหมายยาเสพติด ๒๕๖๔)',
  },
  'cybercrime-act-2550': {
    url: 'https://drive.google.com/file/d/1YdRTcFBIKo7JRR4zRRbl_LNHv5qwLey4/view',
    label: 'PDF ต้นฉบับจาก PoliceWorker.one (พ.ร.บ.คอมพิวเตอร์ ๒๕๕๐)',
  },
  'anti-money-laundering-2542': {
    url: 'https://drive.google.com/file/d/1KB-EI13zQOovRXE4h9kZWu-7Keec6WDG/view',
    label: 'PDF ต้นฉบับจาก PoliceWorker.one (พ.ร.บ.ป้องกันและปราบปรามการฟอกเงิน ๒๕๔๒)',
  },
  'anti-corruption-2561': {
    url: 'https://drive.google.com/file/d/1XFyrqBNT2yAgx7zXYdxeGeI1vVoUM2QQ/view',
    label: 'PDF ต้นฉบับจาก PoliceWorker.one (พ.ร.ป.ป.ป.ช. ๒๕๖๑)',
  },
  'entertainment-act-2509': {
    url: 'https://drive.google.com/file/d/1Zn5Vkwc7XfL5-DSZGMk0G2AYlAUnJiZP/view',
    label: 'PDF ต้นฉบับจาก PoliceWorker.one (พ.ร.บ.สถานบริการ ๒๕๐๙)',
  },
  'ktr-qualifications-2547': {
    url: 'https://drive.google.com/file/d/1wgMd0HAUUqBxGLkO39o_ZRJRzyjJGeua/view',
    label: 'PDF ต้นฉบับจาก PoliceWorker.one (กฎ ก.ตร. คุณสมบัติและลักษณะต้องห้าม ๒๕๔๗)',
  },
  'ktr-regular-reserve-2548': {
    url: 'https://docs.google.com/document/d/1GzWyRUa6HfDmhnbCHkWWzYoJB2U6cM9R/edit',
    label: 'เอกสารต้นฉบับจาก PoliceWorker.one (กฎ ก.ตร. ประจำ ตร./สำรองราชการ ๒๕๔๘)',
  },
  'ktr-ethics-2551': {
    url: 'https://drive.google.com/file/d/1P3-m1KgsM1U81m7WCI-lE0GU4JJVRFCU/view',
    label: 'PDF ต้นฉบับจาก PoliceWorker.one (จริยธรรมและจรรยาบรรณตำรวจ)',
  },
};

function inferGpcScope(act: PoliceLawAct): Exclude<LawGpcScope, 'all'> {
  if (GRIEVANCE_ACT_IDS.has(act.id)) return 'grievance_appointment';
  if (act.category === 'วินัย อุทธรณ์ ร้องทุกข์') return 'appeal_discipline';
  if (act.category === 'กฎหมายอาญาและวิธีพิจารณา') return 'criminal';
  if (act.category === 'กฎหมายปกครองและการปฏิบัติราชการ') return 'admin';
  return 'security';
}

const sections: PoliceLawSection[] = (rawData.catalog as PoliceLawSection[]).map((sec) => {
  const pdf = OFFICIAL_PDF_BY_ACT[sec.actId];
  return pdf
    ? { ...sec, officialPdfUrl: pdf.url, officialPdfLabel: pdf.label }
    : sec;
});

const sectionCountByAct: Record<string, number> = {};
for (const sec of sections) {
  sectionCountByAct[sec.actId] = (sectionCountByAct[sec.actId] || 0) + 1;
}

const acts: PoliceLawAct[] = (rawData.acts as PoliceLawAct[]).map((act) => {
  const pdf = OFFICIAL_PDF_BY_ACT[act.id];
  return {
    ...act,
    shortTitle: SHORT_TITLES[act.id] || act.title.replace(/\s*\(ฉบับ[^)]*\)/g, '').slice(0, 68),
    gpcScope: inferGpcScope(act),
    sectionCount: sectionCountByAct[act.id] || 0,
    isRepealed: act.title.includes('ยกเลิกแล้ว'),
    isNew: NEW_ACT_IDS.has(act.id),
    officialPdfUrl: pdf?.url,
    officialPdfLabel: pdf?.label,
  };
});

const actById = new Map(acts.map((a) => [a.id, a]));

// Pre-calculate category counts
const categoryCounts: Record<string, number> = {};
for (const sec of sections) {
  categoryCounts[sec.category] = (categoryCounts[sec.category] || 0) + 1;
}

const allCategories = [
  { name: 'ทั้งหมด', count: sections.length },
  { name: 'วินัย อุทธรณ์ ร้องทุกข์', count: categoryCounts['วินัย อุทธรณ์ ร้องทุกข์'] || 0 },
  { name: 'กฎหมายอาญาและวิธีพิจารณา', count: categoryCounts['กฎหมายอาญาและวิธีพิจารณา'] || 0 },
  { name: 'กฎหมายปกครองและการปฏิบัติราชการ', count: categoryCounts['กฎหมายปกครองและการปฏิบัติราชการ'] || 0 },
  { name: 'การรักษาความสงบเรียบร้อยและความมั่นคง', count: categoryCounts['การรักษาความสงบเรียบร้อยและความมั่นคง'] || 0 }
];

function matchesScope(act: PoliceLawAct | undefined, scope: string): boolean {
  if (!act || !scope || scope === 'all') return true;
  // พ.ร.บ.ตำรวจแห่งชาติ 2565 ใช้ได้ทั้งงานอุทธรณ์ (วินัย หมวด 7–9) และงานร้องทุกข์ (แต่งตั้ง หมวด 5 & ม.147)
  if (act.id === 'police-act-2565' && (scope === 'appeal_discipline' || scope === 'grievance_appointment')) {
    return true;
  }
  return act.gpcScope === scope;
}

function buildScopes(hideRepealed: boolean) {
  const activeActs = hideRepealed ? acts.filter((a) => !a.isRepealed) : acts;
  const defs: { id: LawGpcScope; label: string }[] = [
    { id: 'all', label: 'ทั้งหมด' },
    { id: 'appeal_discipline', label: 'อุทธรณ์ / วินัยตำรวจ' },
    { id: 'grievance_appointment', label: 'ร้องทุกข์ / แต่งตั้ง' },
    { id: 'criminal', label: 'อาญาและวิธีพิจารณา' },
    { id: 'admin', label: 'ปกครอง / ละเมิด / ข้อมูล' },
    { id: 'security', label: 'ความมั่นคงและอื่นๆ' },
  ];
  return defs.map((d) => {
    const matchedActs = activeActs.filter((a) => matchesScope(a, d.id));
    const matchedActIds = new Set(matchedActs.map((a) => a.id));
    const count = sections.filter((s) => matchedActIds.has(s.actId)).length;
    return { id: d.id, label: d.label, count, actCount: matchedActs.length };
  });
}

export function getLawActs(): PoliceLawAct[] {
  return acts;
}

export function getLawCategories() {
  return allCategories;
}

export function getLawStats() {
  return {
    totalActs: acts.length,
    activeActs: acts.filter((a) => !a.isRepealed).length,
    totalSections: sections.length,
  };
}

export function getSectionById(id: string): {
  section: PoliceLawSection | null;
  prevSection: PoliceLawSection | null;
  nextSection: PoliceLawSection | null;
  act: PoliceLawAct | null;
} {
  const index = sections.findIndex(s => s.id === id);
  if (index === -1) {
    return { section: null, prevSection: null, nextSection: null, act: null };
  }

  const section = sections[index];
  const act = actById.get(section.actId) || null;

  // Previous section in same act
  let prevSection: PoliceLawSection | null = null;
  if (index > 0 && sections[index - 1].actId === section.actId) {
    prevSection = sections[index - 1];
  }

  // Next section in same act
  let nextSection: PoliceLawSection | null = null;
  if (index < sections.length - 1 && sections[index + 1].actId === section.actId) {
    nextSection = sections[index + 1];
  }

  return { section, prevSection, nextSection, act };
}

export function searchPoliceLaws(options: LawSearchOptions = {}): LawSearchResult {
  const {
    q = '',
    category = 'ทั้งหมด',
    scope = 'all',
    actId = 'all',
    hideRepealed = false,
    page = 1,
    pageSize = 20
  } = options;

  let pool = sections;

  if (hideRepealed && (!actId || actId === 'all')) {
    pool = pool.filter(s => !actById.get(s.actId)?.isRepealed);
  }

  // Category filter (backward compatible)
  if (category && category !== 'ทั้งหมด') {
    pool = pool.filter(s => s.category === category);
  }

  // Scope filter (GPC workflow grouping)
  if (scope && scope !== 'all' && (!actId || actId === 'all')) {
    pool = pool.filter(s => matchesScope(actById.get(s.actId), scope));
  }

  // Act filter
  if (actId && actId !== 'all') {
    pool = pool.filter(s => s.actId === actId);
  }

  const query = q.trim().toLowerCase();
  const scopes = buildScopes(Boolean(hideRepealed));

  if (!query) {
    const total = pool.length;
    const startIndex = (page - 1) * pageSize;
    const items = pool.slice(startIndex, startIndex + pageSize);
    return {
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      items,
      acts,
      categories: allCategories,
      scopes
    };
  }

  const queryArabic = toArabicNum(query);
  const queryThai = toThaiNum(query);
  const tokens = query.split(/\s+/).filter(Boolean);

  const scored: { item: PoliceLawSection; score: number }[] = [];

  for (const item of pool) {
    let score = 0;
    const secNum = item.sectionNum.toLowerCase();
    const secNumArabic = item.sectionNumArabic.toLowerCase();
    const label = item.sectionLabel.toLowerCase();
    const title = item.actTitle.toLowerCase();
    const titleArabic = toArabicNum(title);
    const content = item.content.toLowerCase();
    const contentArabic = toArabicNum(content);

    // 1. Exact match on section number (top priority: user typed "105" or "มาตรา 105")
    if (
      secNumArabic === query ||
      secNumArabic === queryArabic ||
      secNum === query ||
      secNum === queryThai ||
      label === query ||
      label === `มาตรา ${query}` ||
      label === `ข้อ ${query}` ||
      label === `มาตรา ${queryThai}` ||
      label === `ข้อ ${queryThai}`
    ) {
      score += 2000;
    } else if (
      secNumArabic.includes(queryArabic) ||
      secNum.includes(queryThai) ||
      label.includes(query) ||
      label.includes(queryThai)
    ) {
      score += 400;
    }

    // 2. Act Title match (Thai & Arabic numerals)
    if (title.includes(query) || title.includes(queryThai) || titleArabic.includes(queryArabic)) {
      score += 250;
    }

    // 3. Multi-token match across content
    let matchedTokenCount = 0;
    for (const token of tokens) {
      const tokenArabic = toArabicNum(token);
      const tokenThai = toThaiNum(token);

      if (secNumArabic === tokenArabic || secNum === tokenThai) {
        score += 300;
        matchedTokenCount++;
      } else if (label.includes(token) || label.includes(tokenThai)) {
        score += 150;
        matchedTokenCount++;
      } else if (title.includes(token) || title.includes(tokenThai) || titleArabic.includes(tokenArabic)) {
        score += 60;
        matchedTokenCount++;
      } else if (content.includes(token) || content.includes(tokenThai) || contentArabic.includes(tokenArabic)) {
        score += 20;
        matchedTokenCount++;
      }
    }

    // Extra bonus if all search tokens matched
    if (tokens.length > 1 && matchedTokenCount === tokens.length) {
      score += 100;
    }

    // Slight priority boost for non-repealed current laws, and primary mother statute (พ.ร.บ.ตำรวจแห่งชาติ 2565)
    if (score > 0 && !actById.get(item.actId)?.isRepealed) {
      score += 15;
      if (item.actId === 'police-act-2565') {
        score += 10;
      }
    }

    if (score > 0) {
      scored.push({ item, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  const total = scored.length;
  const startIndex = (page - 1) * pageSize;
  const items = scored.slice(startIndex, startIndex + pageSize).map(s => s.item);

  return {
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    items,
    acts,
    categories: allCategories,
    scopes
  };
}

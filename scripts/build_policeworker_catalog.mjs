import fs from 'node:fs';
import path from 'node:path';

const POLICEWORKER_BASE_URL = 'https://www.policeworker.one';

const SOURCE_PAGES = [
  { path: '/หนาแรก', section: 'อัปเดตล่าสุดจากหน้าแรก', isHome: true },
  { path: '/กฎหมายระเบยบประกาศ', section: 'กฎหมาย ระเบียบ ประกาศ ตร.', isHome: false },
  { path: '/กฎหมายระเบยบประกาศ/ระเบยบการตำรวจไมเกยวกบคด', section: 'ระเบียบการตำรวจไม่เกี่ยวกับคดี', isHome: false },
  { path: '/กฎหมายระเบยบประกาศ/ระเบยบการตำรวจเกยวกบคด', section: 'ระเบียบการตำรวจเกี่ยวกับคดีและงานสอบสวน', isHome: false },
  { path: '/งานอำนวยการ/งานวนย', section: 'วินัยและการร้องทุกข์อุทธรณ์', isHome: false },
  { path: '/งานอำนวยการ/งานกำลงพล', section: 'การแต่งตั้งและกำลังพล', isHome: false },
  { path: '/งานอำนวยการ/งานสารบรรณ', section: 'งานสารบรรณและแนวทางปฏิบัติ ตร.', isHome: false },
  { path: '/งานอำนวยการ/งานจรยธรรมและจรรยาบรรณ', section: 'จริยธรรมและจรรยาบรรณตำรวจ', isHome: false },
  { path: '/คำสง-ตร-เรอง-กำหนดลกษณะงานและการมอบอำนาจหนาทความรบผ', section: 'การมอบอำนาจหน้าที่และโครงสร้างบริหาร', isHome: false },
  { path: '/แตงตงประจำป/แตงตง-วาระประจำป-2569', section: 'การแต่งตั้งและกำลังพล', isHome: false },
  { path: '/งานปฏบตการตางๆ/งานสอบสวน', section: 'ระเบียบการตำรวจเกี่ยวกับคดีและงานสอบสวน', isHome: false },
  { path: '/งานปฏบตการตางๆ/งานจราจร', section: 'กฎหมาย ระเบียบ ประกาศ ตร.', isHome: false },
];

const PRIORITY_ITEMS = [
  {
    id: 'police-order-515-2569',
    title: 'คำสั่งสำนักงานตำรวจแห่งชาติ ที่ ๕๑๕/๒๕๖๙ ลงวันที่ ๒๔ พฤศจิกายน ๒๕๖๙ เรื่อง การมอบอำนาจการดำเนินการทางวินัย การสั่งให้ข้าราชการตำรวจออกจากราชการ และกำหนดแนวทางปฏิบัติ (ยกเลิกคำสั่ง ตร. ที่ ๔๓๖/๒๕๔๘)',
    shortTitle: 'คำสั่ง ตร. ที่ ๕๑๕/๒๕๖๙ มอบอำนาจทางวินัย (ใหม่ล่าสุด)',
    category: 'วินัยและการร้องทุกข์อุทธรณ์',
    year: 2569,
    dateIssued: '2569-11-24',
    sourceUrl: '/library?act=tr-order-515-2569',
    localFile: 'public/documents/laws/tr_order_515_2569.pdf',
    summary: 'คำสั่ง ตร. ยกเลิกคำสั่ง ที่ ๔๓๖/๒๕๔๘ และกำหนดการมอบอำนาจดำเนินการทางวินัยและสั่งให้ออกจากราชการใหม่ครบ ๒๐ ข้อ ให้สอดคล้องกับ พ.ร.บ.ตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ และกฎ ก.ตร. วินัย พ.ศ. ๒๕๖๙ (มีผลตั้งแต่ ๒๔ พ.ย. ๒๕๖๙)',
    isNew: true,
    badgeText: 'NEW ๒๔ พ.ย. ๒๕๖๙',
    authority: 'พล.ต.อ.กิตติ์รัฐ พันธุ์เพ็ชร์ ผบ.ตร.',
  },
  {
    id: 'police-circular-v7-2562',
    title: 'หนังสือ ตร. ที่ ๐๐๒๙.๑๓๒/ว ๗ ลงวันที่ ๓๑ มกราคม ๒๕๖๒ เรื่อง แนวทางปฏิบัติในการตรวจสอบคนต่างด้าว (เฉพาะเนื้อหาหนังสือ หน้า ๒–๑๓)',
    shortTitle: 'หนังสือ ตร. ว ๗/๒๕๖๒ แนวทางปฏิบัติในการตรวจสอบคนต่างด้าว',
    category: 'ระเบียบการตำรวจเกี่ยวกับคดีและงานสอบสวน',
    year: 2562,
    dateIssued: '2562-01-31',
    sourceUrl: '/library?act=tr-circular-v7-2562',
    localFile: 'public/documents/laws/tr_circular_v7_2562.pdf',
    summary: 'แนวทางปฏิบัติในการตรวจสอบคนต่างด้าว ๖ ข้อหลัก ครอบคลุมลักษณะการตรวจ หลักเกณฑ์ผู้ได้รับการยกเว้น พฤติการณ์ต้องสงสัย ขั้นตอนการตรวจหนังสือเดินทาง ๔.๑–๔.๒๔ การประสาน สตม. และข้อพึงระวังทางวินัยและกฎหมาย',
    isNew: true,
    badgeText: 'PDF ต้นฉบับ ๑๒ หน้า',
    authority: 'พล.ต.อ.จักรทิพย์ ชัยจินดา ผบ.ตร.',
  },
  {
    id: 'police-circular-2456-2569',
    title: 'บันทึกข้อความ ตร. ที่ ๐๐๐๙.๒๓๑/ว ๒๔๕๖ ลงวันที่ ๒๒ ต.ค. ๖๙ เรื่อง การแต่งตั้งข้าราชการตำรวจระดับ รอง ผบก. ลงมาถึง สว. วาระประจำปี ๒๕๖๙',
    shortTitle: 'ว ๒๔๕๖ (๒๒ ต.ค. ๖๙) แต่งตั้ง รอง ผบก. ลงมาถึง สว. วาระ ๒๕๖๙',
    category: 'การแต่งตั้งและกำลังพล',
    year: 2569,
    dateIssued: '2569-10-22',
    sourceUrl: '/documents/circular_2456_2569.pdf',
    localFile: 'public/documents/circular_2456_2569.pdf',
    summary: 'หนังสือเวียน ตร. กำหนดหลักเกณฑ์ วิธีพิจารณา กลั่นกรอง และปฏิทินการแต่งตั้งข้าราชการตำรวจระดับ รอง ผบก. ลงมาถึง สว. ประจำปี ๒๕๖๙ ตาม พ.ร.บ.ตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ และกฎ ก.ตร. ว่าด้วยการแต่งตั้งฯ พ.ศ. ๒๕๖๗',
    isNew: true,
    badgeText: 'NEW ๒๒ ต.ค. ๖๙',
    authority: 'พล.ต.อ.สำราญ นวลมา ผบ.ตร.',
  },
  {
    id: 'discipline-regulation-2569',
    title: 'กฎ ก.ตร. ว่าด้วยการดำเนินการทางวินัย พ.ศ. ๒๕๖๙ (๑๒ ต.ค. ๖๙)',
    shortTitle: 'กฎ ก.ตร. วินัย ๒๕๖๙ (ฉบับใหม่ล่าสุด)',
    category: 'วินัยและการร้องทุกข์อุทธรณ์',
    year: 2569,
    dateIssued: '2569-10-12',
    sourceUrl: 'https://drive.google.com/file/d/19LZd1pbMTrF5nOZAtmjcqv-mQH_n5AR6/view',
    localFile: 'public/documents/laws/ktr_discipline_2569.pdf',
    summary: 'กฎ ก.ตร. ออกตามความใน พ.ร.บ.ตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ ว่าด้วยหลักเกณฑ์ วิธีการ และระยะเวลาการดำเนินการทางวินัย การสืบสวนข้อเท็จจริง และการสอบสวนพิจารณาโทษข้าราชการตำรวจ (ฉบับสมบูรณ์ ๙๑ หน้า)',
    isNew: true,
    badgeText: 'NEW ล่าสุด 2569',
    authority: 'ก.ตร. / สำนักงานตำรวจแห่งชาติ',
  },
  {
    id: 'police-order-424-2569',
    title: 'คำสั่ง ตร. ที่ ๔๒๔/๒๕๖๙ ลง ๑ ต.ค. ๖๙ เรื่อง กำหนดลักษณะงานและการมอบอำนาจหน้าที่ความรับผิดชอบให้ รอง ผบ.ตร. และ ผู้ช่วย ผบ.ตร.',
    shortTitle: 'คำสั่ง ตร. ที่ ๔๒๔/๒๕๖๙ มอบอำนาจหน้าที่ รอง ผบ.ตร. และ ผู้ช่วย ผบ.ตร.',
    category: 'การมอบอำนาจหน้าที่และโครงสร้างบริหาร',
    year: 2569,
    dateIssued: '2569-10-01',
    sourceUrl: 'https://drive.google.com/file/d/1j7fi3Dl2QaI8gKGUFIt0gngsF___20iu/view',
    summary: 'คำสั่ง ตร. แบ่งมอบสายงานบังคับบัญชาด้านความมั่นคง กฎหมายและคดี ป้องกันปราบปราม สืบสวน กิจการพิเศษ และบริหารงานบุคคล ประจำปีงบประมาณ ๒๕๗๐',
    isNew: true,
    badgeText: 'NEW ล่าสุด 2569',
    authority: 'พล.ต.อ.สำราญ นวลมา ผบ.ตร.',
  },
  {
    id: 'police-policy-2570',
    title: 'พล.ต.อ.สำราญ นวลมา ผบ.ตร. มอบนโยบายการปฏิบัติราชการ ตร. ประจำปีงบประมาณ ๒๕๗๐ (๙ ต.ค. ๖๙)',
    shortTitle: 'นโยบาย ผบ.ตร. ประจำปีงบประมาณ ๒๕๗๐',
    category: 'นโยบายและแผนยุทธศาสตร์ ตร.',
    year: 2570,
    dateIssued: '2569-10-09',
    sourceUrl: 'https://drive.google.com/drive/folders/11f86a9G8YzD51-c73PKeECmBB0qAXlhG',
    summary: 'แนวทางและวิสัยทัศน์การขับเคลื่อนสำนักงานตำรวจแห่งชาติ ประจำปีงบประมาณ ๒๕๗๐ ภายใต้การบริหารของ พล.ต.อ.สำราญ นวลมา ผบ.ตร.',
    isNew: true,
    badgeText: 'NEW ล่าสุด 2570',
    authority: 'พล.ต.อ.สำราญ นวลมา ผบ.ตร.',
  },
  {
    id: 'royal-decree-gpc-remuneration-2567',
    title: 'พระราชกฤษฎีกาเงินประจำตำแหน่งและประโยชน์ตอบแทนอย่างอื่นของกรรมการพิทักษ์ระบบคุณธรรมข้าราชการตำรวจ พ.ศ. ๒๕๖๗',
    shortTitle: 'พ.ร.ฎ.เงินประจำตำแหน่งและประโยชน์ตอบแทน ก.พ.ค.ตร. ๒๕๖๗',
    category: 'ก.พ.ค.ตร. และการพิทักษ์ระบบคุณธรรม',
    year: 2567,
    dateIssued: '2567-01-01',
    sourceUrl: 'https://drive.google.com/file/d/1PydpnYR8478sh3mSKl5sy5kmqxsKo5xg/view',
    summary: 'พระราชกฤษฎีกากำหนดเงินประจำตำแหน่ง ค่าตอบแทน และสิทธิประโยชน์ของกรรมการพิทักษ์ระบบคุณธรรมข้าราชการตำรวจ (ก.พ.ค.ตร.) ตาม พ.ร.บ.ตำรวจแห่งชาติ พ.ศ. ๒๕๖๕',
    isNew: false,
    badgeText: 'ก.พ.ค.ตร. โดยตรง',
    authority: 'ราชกิจจานุเบกษา / ก.พ.ค.ตร.',
  },
];

const JUNK_TEXTS = new Set(['new', 'คลิก', 'คลิกที่นี่', 'ที่นี่', 'ดาวน์โหลด', 'download', 'อ่านเพิ่มเติม', 'รายละเอียด', 'ดูเพิ่มเติม', 'เปิดดู', 'link', 'pdf']);

function decodeHtml(s) {
  return s
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function toArabic(str) {
  const thai = '๐๑๒๓๔๕๖๗๘๙';
  return str.replace(/[๐-๙]/g, (c) => String(thai.indexOf(c)));
}

function resourceKey(rawUrl) {
  const f = rawUrl.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i) || rawUrl.match(/drive\.google\.com\/open\?[^#]*\bid=([a-zA-Z0-9_-]+)/i);
  if (f) return `gdrive-file:${f[1]}`;
  const fd = rawUrl.match(/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([a-zA-Z0-9_-]+)/i);
  if (fd) return `gdrive-folder:${fd[1]}`;
  const doc = rawUrl.match(/docs\.google\.com\/(document|spreadsheets|presentation)\/d\/([a-zA-Z0-9_-]+)/i);
  if (doc) return `gdocs-${doc[1].toLowerCase()}:${doc[2]}`;
  return rawUrl;
}

function categorize(title, section) {
  const t = title.toLowerCase();
  if (t.includes('ก.พ.ค.ตร.') || t.includes('พิทักษ์ระบบคุณธรรม')) return 'ก.พ.ค.ตร. และการพิทักษ์ระบบคุณธรรม';
  if (t.includes('วินัย') || t.includes('อุทธรณ์') || t.includes('ร้องทุกข์') || t.includes('ลงโทษ') || t.includes('สอบสวนพิจารณา')) return 'วินัยและการร้องทุกข์อุทธรณ์';
  if (t.includes('แต่งตั้ง') || t.includes('กำลังพล') || t.includes('ลำดับอาวุโส') || t.includes('คุณสมบัติและลักษณะต้องห้าม')) return 'การแต่งตั้งและกำลังพล';
  if (t.includes('มอบอำนาจ') || t.includes('มอบหมาย') || t.includes('กำหนดลักษณะงาน') || t.includes('แบ่งส่วนราชการ')) return 'การมอบอำนาจหน้าที่และโครงสร้างบริหาร';
  if (t.includes('นโยบาย') || t.includes('ยุทธศาสตร์') || t.includes('ผบ.ตร.')) return 'นโยบายและแผนยุทธศาสตร์ ตร.';
  if (t.includes('จริยธรรม') || t.includes('จรรยาบรรณ')) return 'จริยธรรมและจรรยาบรรณตำรวจ';
  if (t.includes('สารบรรณ')) return 'งานสารบรรณและแนวทางปฏิบัติ ตร.';
  if (t.includes('ไม่เกี่ยวกับคดี')) return 'ระเบียบการตำรวจไม่เกี่ยวกับคดี';
  if (t.includes('เกี่ยวกับคดี') || t.includes('สอบสวน') || t.includes('ป.วิ.อาญา') || t.includes('ป.อาญา') || t.includes('คดีอาญา')) return 'ระเบียบการตำรวจเกี่ยวกับคดีและงานสอบสวน';
  return section || 'กฎหมาย ระเบียบ ประกาศ ตร.';
}

function extractYear(title) {
  const n = toArabic(title);
  const full = n.match(/\b(25\d{2}|24\d{2})\b/);
  if (full) {
    const yr = parseInt(full[1], 10);
    if (yr >= 2470 && yr <= 2580) return yr;
  }
  const shortDate = n.match(/(?:ต\.ค\.|พ\.ย\.|ธ\.ค\.|ม\.ค\.|ก\.พ\.|มี\.ค\.|เม\.ย\.|พ\.ค\.|มิ\.ย\.|ก\.ค\.|ส\.ค\.|ก\.ย\.)\s*(6[0-9]|7[0-5])\b/);
  if (shortDate) return 2500 + parseInt(shortDate[1], 10);
  return 2567;
}

const items = [...PRIORITY_ITEMS];
const seenKeys = new Set(items.map((i) => resourceKey(i.sourceUrl)));
const seenTitles = new Set(items.map((i) => i.title.replace(/\s+/g, '').toLowerCase()));

let seq = 1;
for (const page of SOURCE_PAGES) {
  const url = `${POLICEWORKER_BASE_URL}${encodeURI(page.path)}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GPC-LegalLibrary/2.0)' } });
  if (!res.ok) {
    console.warn(`WARN ${res.status} ${page.path}`);
    continue;
  }
  const html = await res.text();
  const re = /<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  let added = 0;
  while ((m = re.exec(html)) !== null) {
    const href = decodeHtml(m[1]).trim();
    if (!/(?:drive\.google\.com|docs\.google\.com|\.pdf(?:$|\?))/i.test(href)) continue;
    const text = decodeHtml(m[2].replace(/<[^>]+>/g, ' ')).replace(/\uFFFD/g, '').replace(/\s+/g, ' ').trim();
    if (!text || text.length < 6 || JUNK_TEXTS.has(text.toLowerCase())) continue;
    if (/^\(?\d{1,2}\s*[ก-ฮ.]+\s*\d{2,4}\)?$/.test(text)) continue;

    const key = resourceKey(href);
    const normTitle = text.replace(/\s+/g, '').toLowerCase();
    if (seenKeys.has(key) || seenTitles.has(normTitle)) continue;

    seenKeys.add(key);
    seenTitles.add(normTitle);
    const year = extractYear(text);
    const category = categorize(text, page.section);
    const displayTitle = text.replace(/\s+NEW$/i, '').trim();
    const isNew = page.isHome || /\bnew\b/i.test(text) || year >= 2568;
    const slug = displayTitle.slice(0, 36).replace(/[^a-zA-Z0-9\u0E00-\u0E7F]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').toLowerCase();

    items.push({
      id: `pw-${seq++}-${slug || 'doc'}`,
      title: displayTitle,
      shortTitle: displayTitle.length > 68 ? `${displayTitle.slice(0, 65)}...` : displayTitle,
      category,
      year,
      sourceUrl: href,
      summary: `เอกสารกฎหมาย/ระเบียบ ตร. ดึงจาก PoliceWorker.one หมวด "${category}" (ปี พ.ศ. ${year}) — เปิดอ่าน PDF ในหน้าเว็บได้ทันที`,
      isNew,
      badgeText: page.isHome ? 'อัปเดตหน้าแรก' : year >= 2569 ? `ปี ${year}` : category.includes('วินัย') ? 'วินัย ตร.' : null,
      authority: 'สำนักงานตำรวจแห่งชาติ / PoliceWorker.one',
      sourcePage: url,
    });
    added++;
  }
  console.log(`OK ${res.status} ${page.path} => +${added} items`);
}

const outPath = path.resolve('src/data/thai-law/policeworker-regulations.json');
fs.writeFileSync(outPath, JSON.stringify(items, null, 2), 'utf8');
console.log(`\nSaved ${items.length} clean regulations from live PoliceWorker.one to ${outPath}`);

import bundledSnapshot from "@/data/thai-law/policeworker-regulations.json";

export interface PoliceWorkerRegulationItem {
  id: string;
  title: string;
  shortTitle: string;
  category: string;
  year: number;
  dateIssued?: string;
  sourceUrl: string;
  localFile?: string;
  summary: string;
  isNew: boolean;
  badgeText?: string | null;
  authority?: string;
  sourcePage?: string;
  fromLiveSync?: boolean;
}

export interface PdfViewerInfo {
  embedUrl: string;
  openUrl: string;
  downloadUrl: string | null;
  canvasFetchUrl: string | null;
  canEmbed: boolean;
  sourceKind: "local" | "google_drive" | "google_docs" | "google_drive_folder" | "external";
  badgeLabel: string;
}

export interface PoliceWorkerSyncResult {
  items: PoliceWorkerRegulationItem[];
  total: number;
  source: "live" | "snapshot";
  fetchedAt: string;
  pagesSynced: number;
  totalPages: number;
  liveItemCount: number;
}

export const POLICEWORKER_BASE_URL = "https://www.policeworker.one";
export const POLICEWORKER_LAWS_URL =
  "https://www.policeworker.one/%E0%B8%81%E0%B8%8E%E0%B8%AB%E0%B8%A1%E0%B8%B2%E0%B8%A2%E0%B8%A3%E0%B8%B0%E0%B9%80%E0%B8%9A%E0%B8%A2%E0%B8%9A%E0%B8%9B%E0%B8%A3%E0%B8%B0%E0%B8%81%E0%B8%B2%E0%B8%A8";
export const POLICEWORKER_HOME_URL =
  "https://www.policeworker.one/%E0%B8%AB%E0%B8%99%E0%B8%B2%E0%B9%81%E0%B8%A3%E0%B8%81";

export const POLICEWORKER_SOURCE_PAGES = [
  { path: "/หนาแรก", section: "อัปเดตล่าสุดจากหน้าแรก", isHome: true },
  { path: "/กฎหมายระเบยบประกาศ", section: "กฎหมาย ระเบียบ ประกาศ ตร.", isHome: false },
  {
    path: "/กฎหมายระเบยบประกาศ/ระเบยบการตำรวจไมเกยวกบคด",
    section: "ระเบียบการตำรวจไม่เกี่ยวกับคดี",
    isHome: false,
  },
  {
    path: "/กฎหมายระเบยบประกาศ/ระเบยบการตำรวจเกยวกบคด",
    section: "ระเบียบการตำรวจเกี่ยวกับคดีและงานสอบสวน",
    isHome: false,
  },
  { path: "/งานอำนวยการ/งานวนย", section: "วินัยและการร้องทุกข์อุทธรณ์", isHome: false },
  { path: "/งานอำนวยการ/งานกำลงพล", section: "การแต่งตั้งและกำลังพล", isHome: false },
  { path: "/งานอำนวยการ/งานสารบรรณ", section: "งานสารบรรณและแนวทางปฏิบัติ ตร.", isHome: false },
  {
    path: "/งานอำนวยการ/งานจรยธรรมและจรรยาบรรณ",
    section: "จริยธรรมและจรรยาบรรณตำรวจ",
    isHome: false,
  },
  {
    path: "/คำสง-ตร-เรอง-กำหนดลกษณะงานและการมอบอำนาจหนาทความรบผ",
    section: "การมอบอำนาจหน้าที่และโครงสร้างบริหาร",
    isHome: false,
  },
  {
    path: "/แตงตงประจำป/แตงตง-วาระประจำป-2569",
    section: "การแต่งตั้งและกำลังพล",
    isHome: false,
  },
  {
    path: "/งานปฏบตการตางๆ/งานสอบสวน",
    section: "ระเบียบการตำรวจเกี่ยวกับคดีและงานสอบสวน",
    isHome: false,
  },
  {
    path: "/งานปฏบตการตางๆ/งานจราจร",
    section: "กฎหมาย ระเบียบ ประกาศ ตร.",
    isHome: false,
  },
] as const;

export const PRIORITY_REGULATIONS: PoliceWorkerRegulationItem[] = [
  {
    id: "police-order-515-2569",
    title:
      "คำสั่งสำนักงานตำรวจแห่งชาติ ที่ ๕๑๕/๒๕๖๙ ลงวันที่ ๒๔ พฤศจิกายน ๒๕๖๙ เรื่อง การมอบอำนาจการดำเนินการทางวินัย การสั่งให้ข้าราชการตำรวจออกจากราชการ และกำหนดแนวทางปฏิบัติ (ยกเลิกคำสั่ง ตร. ที่ ๔๓๖/๒๕๔๘)",
    shortTitle: "คำสั่ง ตร. ที่ ๕๑๕/๒๕๖๙ มอบอำนาจทางวินัย (ใหม่ล่าสุด)",
    category: "วินัยและการร้องทุกข์อุทธรณ์",
    year: 2569,
    dateIssued: "2569-11-24",
    sourceUrl: "/library?act=tr-order-515-2569",
    localFile: "public/documents/laws/tr_order_515_2569.pdf",
    summary:
      "คำสั่ง ตร. ยกเลิกคำสั่ง ที่ ๔๓๖/๒๕๔๘ และกำหนดการมอบอำนาจดำเนินการทางวินัยและสั่งให้ออกจากราชการใหม่ครบ ๒๐ ข้อ ให้สอดคล้องกับ พ.ร.บ.ตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ และกฎ ก.ตร. วินัย พ.ศ. ๒๕๖๙ (มีผลตั้งแต่ ๒๔ พ.ย. ๒๕๖๙)",
    isNew: true,
    badgeText: "NEW ๒๔ พ.ย. ๒๕๖๙",
    authority: "พล.ต.อ.กิตติ์รัฐ พันธุ์เพ็ชร์ ผบ.ตร.",
  },
  {
    id: "police-circular-v7-2562",
    title:
      "หนังสือ ตร. ที่ ๐๐๒๙.๑๓๒/ว ๗ ลงวันที่ ๓๑ มกราคม ๒๕๖๒ เรื่อง แนวทางปฏิบัติในการตรวจสอบคนต่างด้าว (เฉพาะเนื้อหาหนังสือ หน้า ๒–๑๓)",
    shortTitle: "หนังสือ ตร. ว ๗/๒๕๖๒ แนวทางปฏิบัติในการตรวจสอบคนต่างด้าว",
    category: "ระเบียบการตำรวจเกี่ยวกับคดีและงานสอบสวน",
    year: 2562,
    dateIssued: "2562-01-31",
    sourceUrl: "/library?act=tr-circular-v7-2562",
    localFile: "public/documents/laws/tr_circular_v7_2562.pdf",
    summary:
      "แนวทางปฏิบัติในการตรวจสอบคนต่างด้าว ๖ ข้อหลัก ครอบคลุมลักษณะการตรวจ หลักเกณฑ์ผู้ได้รับการยกเว้น พฤติการณ์ต้องสงสัย ขั้นตอนการตรวจหนังสือเดินทาง ๔.๑–๔.๒๔ การประสาน สตม. และข้อพึงระวังทางวินัยและกฎหมาย",
    isNew: true,
    badgeText: "PDF ต้นฉบับ ๑๒ หน้า",
    authority: "พล.ต.อ.จักรทิพย์ ชัยจินดา ผบ.ตร.",
  },
  {
    id: "police-circular-2456-2569",
    title:
      "บันทึกข้อความ ตร. ที่ ๐๐๐๙.๒๓๑/ว ๒๔๕๖ ลงวันที่ ๒๒ ต.ค. ๖๙ เรื่อง การแต่งตั้งข้าราชการตำรวจระดับ รอง ผบก. ลงมาถึง สว. วาระประจำปี ๒๕๖๙",
    shortTitle: "ว ๒๔๕๖ (๒๒ ต.ค. ๖๙) แต่งตั้ง รอง ผบก. ลงมาถึง สว. วาระ ๒๕๖๙",
    category: "การแต่งตั้งและกำลังพล",
    year: 2569,
    dateIssued: "2569-10-22",
    sourceUrl: "/documents/circular_2456_2569.pdf",
    localFile: "public/documents/circular_2456_2569.pdf",
    summary:
      "หนังสือเวียน ตร. กำหนดหลักเกณฑ์ วิธีพิจารณา กลั่นกรอง และปฏิทินการแต่งตั้งข้าราชการตำรวจระดับ รอง ผบก. ลงมาถึง สว. ประจำปี ๒๕๖๙ ตาม พ.ร.บ.ตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ และกฎ ก.ตร. ว่าด้วยการแต่งตั้งฯ พ.ศ. ๒๕๖๗",
    isNew: true,
    badgeText: "NEW ๒๒ ต.ค. ๖๙",
    authority: "พล.ต.อ.สำราญ นวลมา ผบ.ตร.",
  },
  {
    id: "discipline-regulation-2569",
    title: "กฎ ก.ตร. ว่าด้วยการดำเนินการทางวินัย พ.ศ. ๒๕๖๙ (๑๒ ต.ค. ๖๙)",
    shortTitle: "กฎ ก.ตร. วินัย ๒๕๖๙ (ฉบับใหม่ล่าสุด)",
    category: "วินัยและการร้องทุกข์อุทธรณ์",
    year: 2569,
    dateIssued: "2569-10-12",
    sourceUrl: "https://drive.google.com/file/d/19LZd1pbMTrF5nOZAtmjcqv-mQH_n5AR6/view",
    localFile: "public/documents/laws/ktr_discipline_2569.pdf",
    summary:
      "กฎ ก.ตร. ออกตามความใน พ.ร.บ.ตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ ว่าด้วยหลักเกณฑ์ วิธีการ และระยะเวลาการดำเนินการทางวินัย การสืบสวนข้อเท็จจริง และการสอบสวนพิจารณาโทษข้าราชการตำรวจ (ฉบับสมบูรณ์ ๙๑ หน้า)",
    isNew: true,
    badgeText: "NEW ล่าสุด 2569",
    authority: "ก.ตร. / สำนักงานตำรวจแห่งชาติ",
  },
  {
    id: "police-order-424-2569",
    title:
      "คำสั่ง ตร. ที่ ๔๒๔/๒๕๖๙ ลง ๑ ต.ค. ๖๙ เรื่อง กำหนดลักษณะงานและการมอบอำนาจหน้าที่ความรับผิดชอบให้ รอง ผบ.ตร. และ ผู้ช่วย ผบ.ตร.",
    shortTitle: "คำสั่ง ตร. ที่ ๔๒๔/๒๕๖๙ มอบอำนาจหน้าที่ รอง ผบ.ตร. และ ผู้ช่วย ผบ.ตร.",
    category: "การมอบอำนาจหน้าที่และโครงสร้างบริหาร",
    year: 2569,
    dateIssued: "2569-10-01",
    sourceUrl: "https://drive.google.com/file/d/1j7fi3Dl2QaI8gKGUFIt0gngsF___20iu/view",
    summary:
      "คำสั่ง ตร. แบ่งมอบสายงานบังคับบัญชาด้านความมั่นคง กฎหมายและคดี ป้องกันปราบปราม สืบสวน กิจการพิเศษ และบริหารงานบุคคล ประจำปีงบประมาณ ๒๕๗๐",
    isNew: true,
    badgeText: "NEW ล่าสุด 2569",
    authority: "พล.ต.อ.สำราญ นวลมา ผบ.ตร.",
  },
  {
    id: "police-policy-2570",
    title:
      "พล.ต.อ.สำราญ นวลมา ผบ.ตร. มอบนโยบายการปฏิบัติราชการ ตร. ประจำปีงบประมาณ ๒๕๗๐ (๙ ต.ค. ๖๙)",
    shortTitle: "นโยบาย ผบ.ตร. ประจำปีงบประมาณ ๒๕๗๐",
    category: "นโยบายและแผนยุทธศาสตร์ ตร.",
    year: 2570,
    dateIssued: "2569-10-09",
    sourceUrl: "https://drive.google.com/drive/folders/11f86a9G8YzD51-c73PKeECmBB0qAXlhG",
    summary:
      "แนวทางและวิสัยทัศน์การขับเคลื่อนสำนักงานตำรวจแห่งชาติ ประจำปีงบประมาณ ๒๕๗๐ ภายใต้การบริหารของ พล.ต.อ.สำราญ นวลมา ผบ.ตร.",
    isNew: true,
    badgeText: "NEW ล่าสุด 2570",
    authority: "พล.ต.อ.สำราญ นวลมา ผบ.ตร.",
  },
  {
    id: "royal-decree-gpc-remuneration-2567",
    title:
      "พระราชกฤษฎีกาเงินประจำตำแหน่งและประโยชน์ตอบแทนอย่างอื่นของกรรมการพิทักษ์ระบบคุณธรรมข้าราชการตำรวจ พ.ศ. ๒๕๖๗",
    shortTitle: "พ.ร.ฎ.เงินประจำตำแหน่งและประโยชน์ตอบแทน ก.พ.ค.ตร. ๒๕๖๗",
    category: "ก.พ.ค.ตร. และการพิทักษ์ระบบคุณธรรม",
    year: 2567,
    dateIssued: "2567-01-01",
    sourceUrl: "https://drive.google.com/file/d/1PydpnYR8478sh3mSKl5sy5kmqxsKo5xg/view",
    summary:
      "พระราชกฤษฎีกากำหนดเงินประจำตำแหน่ง ค่าตอบแทน และสิทธิประโยชน์ของกรรมการพิทักษ์ระบบคุณธรรมข้าราชการตำรวจ (ก.พ.ค.ตร.) ตาม พ.ร.บ.ตำรวจแห่งชาติ พ.ศ. ๒๕๖๕",
    isNew: false,
    badgeText: "ก.พ.ค.ตร. โดยตรง",
    authority: "ราชกิจจานุเบกษา / ก.พ.ค.ตร.",
  },
];

const JUNK_TEXTS = new Set([
  "new",
  "คลิก",
  "คลิกที่นี่",
  "ที่นี่",
  "ดาวน์โหลด",
  "download",
  "อ่านเพิ่มเติม",
  "รายละเอียด",
  "ดูเพิ่มเติม",
  "เปิดดู",
  "link",
  "pdf",
]);

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, "&")
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function toArabicDigits(str: string): string {
  const thai = "๐๑๒๓๔๕๖๗๘๙";
  return str.replace(/[๐-๙]/g, (ch) => String(thai.indexOf(ch)));
}

export function extractGoogleResourceKey(rawUrl: string): string | null {
  const fileMatch = rawUrl.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  if (fileMatch) return `gdrive-file:${fileMatch[1]}`;
  const openMatch = rawUrl.match(/drive\.google\.com\/open\?[^#]*\bid=([a-zA-Z0-9_-]+)/i);
  if (openMatch) return `gdrive-file:${openMatch[1]}`;
  const folderMatch = rawUrl.match(/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([a-zA-Z0-9_-]+)/i);
  if (folderMatch) return `gdrive-folder:${folderMatch[1]}`;
  const docMatch = rawUrl.match(/docs\.google\.com\/(document|spreadsheets|presentation)\/d\/([a-zA-Z0-9_-]+)/i);
  if (docMatch) return `gdocs-${docMatch[1].toLowerCase()}:${docMatch[2]}`;
  return null;
}

/**
 * Resolves any local `/documents/...` PDF or external Google Drive / Google Docs URL
 * into safe iframe-embeddable preview, direct open, and download URLs.
 */
export function resolvePdfViewerInfo(rawUrl: string): PdfViewerInfo {
  const url = (rawUrl || "").trim();

  // 1. Local static PDFs under /documents/
  if (url.startsWith("/documents/")) {
    return {
      embedUrl: `${url}#view=FitH&toolbar=1&navpanes=0`,
      openUrl: url,
      downloadUrl: url,
      canvasFetchUrl: url,
      canEmbed: true,
      sourceKind: "local",
      badgeLabel: "ไฟล์ต้นฉบับราชกิจจานุเบกษา / ทางการ",
    };
  }

  // 2. Google Drive file (/file/d/<ID>/... or /open?id=<ID>)
  const driveFileId =
    url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i)?.[1] ||
    url.match(/drive\.google\.com\/open\?[^#]*\bid=([a-zA-Z0-9_-]+)/i)?.[1];
  if (driveFileId) {
    return {
      embedUrl: `https://drive.google.com/file/d/${driveFileId}/preview`,
      openUrl: `https://drive.google.com/file/d/${driveFileId}/view`,
      downloadUrl: `https://drive.google.com/uc?export=download&id=${driveFileId}`,
      canvasFetchUrl: `/api/thai-law/pdf-proxy?kind=gdrive&id=${encodeURIComponent(driveFileId)}`,
      canEmbed: true,
      sourceKind: "google_drive",
      badgeLabel: "ไฟล์ PDF จาก PoliceWorker.one (Google Drive)",
    };
  }

  // 3. Google Drive folder
  const driveFolderId = url.match(
    /drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([a-zA-Z0-9_-]+)/i
  )?.[1];
  if (driveFolderId) {
    return {
      embedUrl: `https://drive.google.com/embeddedfolderview?id=${driveFolderId}#list`,
      openUrl: `https://drive.google.com/drive/folders/${driveFolderId}`,
      downloadUrl: null,
      canvasFetchUrl: null,
      canEmbed: true,
      sourceKind: "google_drive_folder",
      badgeLabel: "โฟลเดอร์เอกสารจาก PoliceWorker.one (Google Drive)",
    };
  }

  // 4. Google Docs / Sheets / Slides
  const googleDocMatch = url.match(
    /docs\.google\.com\/(document|spreadsheets|presentation)\/d\/([a-zA-Z0-9_-]+)/i
  );
  if (googleDocMatch) {
    const kind = googleDocMatch[1].toLowerCase();
    const docId = googleDocMatch[2];
    const exportUrl =
      kind === "document" || kind === "spreadsheets"
        ? `https://docs.google.com/${kind}/d/${docId}/export?format=pdf`
        : null;
    const proxyKind =
      kind === "document" ? "gdocs" : kind === "spreadsheets" ? "gsheets" : null;
    return {
      embedUrl: `https://docs.google.com/${kind}/d/${docId}/preview`,
      openUrl: url,
      downloadUrl: exportUrl,
      canvasFetchUrl: proxyKind
        ? `/api/thai-law/pdf-proxy?kind=${proxyKind}&id=${encodeURIComponent(docId)}`
        : null,
      canEmbed: true,
      sourceKind: "google_docs",
      badgeLabel: "เอกสารออนไลน์จาก PoliceWorker.one (Google Docs)",
    };
  }

  // 5. Fallback external HTTPS/HTTP PDF or link (only HTTPS PDFs can embed safely inside HTTPS pages)
  const isSafeHttp = /^https?:\/\//i.test(url);
  const safeUrl = isSafeHttp ? url : POLICEWORKER_LAWS_URL;
  const isHttpsPdf = /^https:\/\//i.test(safeUrl) && /\.pdf(\?|$)/i.test(safeUrl);
  return {
    embedUrl: safeUrl,
    openUrl: safeUrl,
    downloadUrl: /\.pdf(\?|$)/i.test(safeUrl) ? safeUrl : null,
    canvasFetchUrl: null,
    canEmbed: isHttpsPdf,
    sourceKind: "external",
    badgeLabel: "เอกสารอ้างอิงภายนอก",
  };
}

export function categorizeRegulation(title: string, defaultSection: string): string {
  const t = title.toLowerCase();
  if (t.includes("ก.พ.ค.ตร.") || t.includes("พิทักษ์ระบบคุณธรรม")) {
    return "ก.พ.ค.ตร. และการพิทักษ์ระบบคุณธรรม";
  }
  if (
    t.includes("วินัย") ||
    t.includes("อุทธรณ์") ||
    t.includes("ร้องทุกข์") ||
    t.includes("ลงโทษ") ||
    t.includes("สอบสวนพิจารณา")
  ) {
    return "วินัยและการร้องทุกข์อุทธรณ์";
  }
  if (
    t.includes("แต่งตั้ง") ||
    t.includes("กำลังพล") ||
    t.includes("ลำดับอาวุโส") ||
    t.includes("คุณสมบัติและลักษณะต้องห้าม")
  ) {
    return "การแต่งตั้งและกำลังพล";
  }
  if (
    t.includes("มอบอำนาจ") ||
    t.includes("มอบหมาย") ||
    t.includes("กำหนดลักษณะงาน") ||
    t.includes("แบ่งส่วนราชการ")
  ) {
    return "การมอบอำนาจหน้าที่และโครงสร้างบริหาร";
  }
  if (t.includes("นโยบาย") || t.includes("ยุทธศาสตร์") || t.includes("ผบ.ตร.")) {
    return "นโยบายและแผนยุทธศาสตร์ ตร.";
  }
  if (t.includes("จริยธรรม") || t.includes("จรรยาบรรณ")) {
    return "จริยธรรมและจรรยาบรรณตำรวจ";
  }
  if (t.includes("สารบรรณ") || t.includes("งานสารบรรณ")) {
    return "งานสารบรรณและแนวทางปฏิบัติ ตร.";
  }
  if (t.includes("ไม่เกี่ยวกับคดี")) {
    return "ระเบียบการตำรวจไม่เกี่ยวกับคดี";
  }
  if (
    t.includes("เกี่ยวกับคดี") ||
    t.includes("สอบสวน") ||
    t.includes("ป.วิ.อาญา") ||
    t.includes("ป.อาญา") ||
    t.includes("คดีอาญา")
  ) {
    return "ระเบียบการตำรวจเกี่ยวกับคดีและงานสอบสวน";
  }
  return defaultSection || "กฎหมาย ระเบียบ ประกาศ ตร.";
}

export function extractRegulationYear(title: string): number {
  const normalized = toArabicDigits(title);
  const fullYear = normalized.match(/\b(25\d{2}|24\d{2})\b/);
  if (fullYear) {
    const yr = parseInt(fullYear[1], 10);
    if (yr >= 2470 && yr <= 2580) return yr;
  }
  const shortThaiDate = normalized.match(/(?:ต\.ค\.|พ\.ย\.|ธ\.ค\.|ม\.ค\.|ก\.พ\.|มี\.ค\.|เม\.ย\.|พ\.ค\.|มิ\.ย\.|ก\.ค\.|ส\.ค\.|ก\.ย\.)\s*(6[0-9]|7[0-5])\b/);
  if (shortThaiDate) {
    return 2500 + parseInt(shortThaiDate[1], 10);
  }
  return 2567;
}

export function extractPoliceWorkerLinksFromHtml(
  html: string,
  pageMeta: { path: string; section: string; isHome: boolean }
): Array<{ title: string; href: string; section: string; isHome: boolean; sourcePage: string }> {
  const results: Array<{
    title: string;
    href: string;
    section: string;
    isHome: boolean;
    sourcePage: string;
  }> = [];
  const anchorRe = /<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;

  while ((match = anchorRe.exec(html)) !== null) {
    const rawHref = decodeHtmlEntities(match[1]).trim();
    if (!/(?:drive\.google\.com|docs\.google\.com|\.pdf(?:$|\?))/i.test(rawHref)) {
      continue;
    }

    const cleanedText = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, " "))
      .replace(/\uFFFD/g, "")
      .replace(/\s+/g, " ")
      .trim();

    if (!cleanedText || cleanedText.length < 6) continue;
    const lower = cleanedText.toLowerCase();
    if (JUNK_TEXTS.has(lower)) continue;
    // Skip bare short dates like "1 ต.ค.69" or "(12 ต.ค.69)"
    if (/^\(?\d{1,2}\s*[ก-ฮ.]+\s*\d{2,4}\)?$/.test(cleanedText)) continue;

    results.push({
      title: cleanedText,
      href: rawHref,
      section: pageMeta.section,
      isHome: pageMeta.isHome,
      sourcePage: `${POLICEWORKER_BASE_URL}${encodeURI(pageMeta.path)}`,
    });
  }

  return results;
}

export function mergeRegulationItems(
  liveEntries: Array<{
    title: string;
    href: string;
    section: string;
    isHome: boolean;
    sourcePage: string;
  }>
): PoliceWorkerRegulationItem[] {
  const items: PoliceWorkerRegulationItem[] = [];
  const seenKeys = new Set<string>();
  const seenTitles = new Set<string>();

  for (const priority of PRIORITY_REGULATIONS) {
    items.push(priority);
    const key = extractGoogleResourceKey(priority.sourceUrl) || priority.sourceUrl;
    seenKeys.add(key);
    seenTitles.add(priority.title.replace(/\s+/g, "").toLowerCase());
  }

  let seq = 1;
  for (const entry of liveEntries) {
    const resourceKey = extractGoogleResourceKey(entry.href) || entry.href;
    const normTitle = entry.title.replace(/\s+/g, "").toLowerCase();

    if (seenKeys.has(resourceKey) || seenTitles.has(normTitle)) {
      continue;
    }

    seenKeys.add(resourceKey);
    seenTitles.add(normTitle);

    const year = extractRegulationYear(entry.title);
    const category = categorizeRegulation(entry.title, entry.section);
    const hasNewTag = entry.isHome || /\bnew\b/i.test(entry.title) || year >= 2568;
    const displayTitle = entry.title.replace(/\s+NEW$/i, "").trim();
    const slug = displayTitle
      .slice(0, 36)
      .replace(/[^a-zA-Z0-9\u0E00-\u0E7F]/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "")
      .toLowerCase();

    items.push({
      id: `pw-${seq++}-${slug || "doc"}`,
      title: displayTitle,
      shortTitle: displayTitle.length > 68 ? `${displayTitle.slice(0, 65)}...` : displayTitle,
      category,
      year,
      sourceUrl: entry.href,
      summary: `เอกสารกฎหมาย/ระเบียบ ตร. ดึงสดจาก PoliceWorker.one หมวด "${category}" (ปี พ.ศ. ${year}) — เปิดอ่าน PDF ในหน้าเว็บได้ทันที`,
      isNew: hasNewTag,
      badgeText: entry.isHome
        ? "อัปเดตหน้าแรก"
        : year >= 2569
          ? `ปี ${year}`
          : category.includes("วินัย")
            ? "วินัย ตร."
            : null,
      authority: "สำนักงานตำรวจแห่งชาติ / PoliceWorker.one",
      sourcePage: entry.sourcePage,
      fromLiveSync: true,
    });
  }

  return items;
}

const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
let cachedLiveResult: { data: PoliceWorkerSyncResult; expiresAt: number } | null = null;

export async function getLivePoliceWorkerCatalog(options?: {
  forceRefresh?: boolean;
  timeoutMs?: number;
}): Promise<PoliceWorkerSyncResult> {
  const now = Date.now();
  if (!options?.forceRefresh && cachedLiveResult && cachedLiveResult.expiresAt > now) {
    return cachedLiveResult.data;
  }

  const timeoutMs = options?.timeoutMs ?? 8000;
  const collected: Array<{
    title: string;
    href: string;
    section: string;
    isHome: boolean;
    sourcePage: string;
  }> = [];
  let pagesSynced = 0;

  const pageResults = await Promise.all(
    POLICEWORKER_SOURCE_PAGES.map(async (page) => {
      const targetUrl = `${POLICEWORKER_BASE_URL}${encodeURI(page.path)}`;
      try {
        const res = await fetch(targetUrl, {
          headers: {
            "User-Agent": "Mozilla/5.0 (compatible; GPC-LegalLibrary/2.0)",
            Accept: "text/html,application/xhtml+xml",
          },
          signal: AbortSignal.timeout(timeoutMs),
          cache: "no-store",
        });
        if (!res.ok) return [];
        const html = await res.text();
        pagesSynced += 1;
        return extractPoliceWorkerLinksFromHtml(html, page);
      } catch {
        return [];
      }
    })
  );

  for (const list of pageResults) {
    collected.push(...list);
  }

  if (pagesSynced > 0 && collected.length >= 20) {
    const items = mergeRegulationItems(collected);
    const result: PoliceWorkerSyncResult = {
      items,
      total: items.length,
      source: "live",
      fetchedAt: new Date().toISOString(),
      pagesSynced,
      totalPages: POLICEWORKER_SOURCE_PAGES.length,
      liveItemCount: collected.length,
    };
    cachedLiveResult = { data: result, expiresAt: now + CACHE_TTL_MS };
    return result;
  }

  const fallbackItems = bundledSnapshot as PoliceWorkerRegulationItem[];
  return {
    items: fallbackItems,
    total: fallbackItems.length,
    source: "snapshot",
    fetchedAt: new Date().toISOString(),
    pagesSynced: 0,
    totalPages: POLICEWORKER_SOURCE_PAGES.length,
    liveItemCount: 0,
  };
}

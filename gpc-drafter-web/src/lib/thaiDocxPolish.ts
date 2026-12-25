import PizZip from "pizzip";

const NBSP = "\u00a0";

const THAI_MONTH_RE =
  "(?:มกราคม|กุมภาพันธ์|มีนาคม|เมษายน|พฤษภาคม|มิถุนายน|กรกฎาคม|สิงหาคม|กันยายน|ตุลาคม|พฤศจิกายน|ธันวาคม)";

const ATOMIC_DATE_RE = new RegExp(`([๐-๙0-9]{1,2}) (${THAI_MONTH_RE}) ([๐-๙0-9]{4})`, "g");
const ATOMIC_REF_RE =
  /(พ\.ศ\.|มาตรา|ข้อ|ครั้งที่|ลำดับที่|รุ่นที่|ฉบับที่|(?<=\s)ว) ([๐-๙0-9]+(?:\/[๐-๙0-9]+)?)/g;
const ATOMIC_SUBCLAUSE_RE = /([๐-๙0-9]+) (\([๐-๙0-9ก-ฮ]\))/g;
const ATOMIC_UNIT_RE =
  /([๐-๙0-9]+) (ราย|ตำแหน่ง|หลักสูตร|ปี|วัน|คะแนน|ฉบับ|แผ่น|ประการ|กลุ่ม|ครั้ง)/g;
const STANDALONE_ORDER_RE = /(?<=\s)(ที่) ([๑๒๓๔๕๖๗๘๙0-9]+)(?=\s|$|และ)/g;

/**
 * Applies clean Thai official typography and short atomic non-breaking spaces so
 * Microsoft Word's Thai line breaker + Thai Distribute never orphan date digits,
 * statutory numbers, or quantity units across line breaks.
 */
export function polishThaiTypography(text: string): string {
  if (!text) return text;
  let out = text;

  // Normalize accidental double spaces in body prose, preserving deliberate form blanks
  if (!out.includes("     ") && !out.includes("พุทธศักราช") && !out.includes("........")) {
    out = out.replace(/ {2,}/g, " ");
  }

  // Keep Thai date "๒ ตุลาคม ๒๕๖๙" together (regular space stays before day after "ลงวันที่")
  out = out.replace(ATOMIC_DATE_RE, `$1${NBSP}$2${NBSP}$3`);
  // Keep "พ.ศ. ๒๕๖๕", "มาตรา ๖๐", "ข้อ ๔๗", "ครั้งที่ ๘/๒๕๖๙", "ลำดับที่ ๗๖", "ว ๑๐๔"
  out = out.replace(ATOMIC_REF_RE, `$1${NBSP}$2`);
  // Keep short sub-clause "(๒)" glued to section number
  out = out.replace(ATOMIC_SUBCLAUSE_RE, `$1${NBSP}$2`);
  // Keep number + unit pairs ("๒๘๑ ราย", "๔ หลักสูตร", "๑๐ ปี") together
  out = out.replace(ATOMIC_UNIT_RE, `$1${NBSP}$2`);
  // Keep standalone "ที่ ๑" / "ที่ ๒" together without touching "ลงวันที่"
  if (out.length > 15) {
    out = out.replace(STANDALONE_ORDER_RE, `$1${NBSP}$2`);
  }

  return out;
}

function unescapeXml(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");
}

function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const LATIN_SEGMENT_RE = /([A-Za-z][A-Za-z0-9_.\s:/\-]*[A-Za-z0-9]|[A-Za-z])/g;
const LATIN_EXACT_RE = /^(?:[A-Za-z][A-Za-z0-9_.\s:/\-]*[A-Za-z0-9]|[A-Za-z])$/;
const LANG_TAG = '<w:lang w:val="en-US" w:eastAsia="en-US" w:bidi="th-TH"/>';

function upgradeRunXml(runXml: string): string {
  // Preserve drawing / image / field runs; ensure field runs carry th-TH lang
  if (
    runXml.includes("<w:drawing>") ||
    runXml.includes("<w:pict>") ||
    runXml.includes("<w:fldChar") ||
    runXml.includes("<w:instrText")
  ) {
    if (runXml.includes("<w:rPr>") && !runXml.includes("<w:lang ")) {
      return runXml.replace("</w:rPr>", `<w:cs/>${LANG_TAG}</w:rPr>`);
    }
    return runXml;
  }

  const rprMatch = runXml.match(/<w:rPr>([\s\S]*?)<\/w:rPr>/);
  const tMatch = runXml.match(/<w:t([^>]*)>([\s\S]*?)<\/w:t>/);
  if (!tMatch) return runXml;

  const rprInner = rprMatch ? rprMatch[1] : "";
  const rawText = tMatch[2];

  // Clean docx-js noisy explicit false flags and normalize true flags
  let rprClean = rprInner
    .replace(/<w:(?:b|bCs|i|iCs) w:val="false"\/>/g, "")
    .replace(/<w:b w:val="true"\/>/g, "<w:b/>")
    .replace(/<w:bCs w:val="true"\/>/g, "<w:bCs/>")
    .replace(/<w:i w:val="true"\/>/g, "<w:i/>")
    .replace(/<w:iCs w:val="true"\/>/g, "<w:iCs/>")
    .replace(/<w:lang[^/]*\/>/g, "")
    .replace(/<w:cs\s*\/>/g, "")
    .replace(/\s+w:hint="cs"/g, "");

  const polished = polishThaiTypography(unescapeXml(rawText));
  const parts = polished.split(LATIN_SEGMENT_RE).filter((p) => p.length > 0);
  if (parts.length === 0) return runXml;

  // Strict ECMA-376 CT_RPr sequence: ... -> sz -> szCs -> ... -> cs -> lang
  return parts
    .map((part) => {
      if (LATIN_EXACT_RE.test(part)) {
        const rprLat = `${rprClean}${LANG_TAG}`;
        return `<w:r><w:rPr>${rprLat}</w:rPr><w:t xml:space="preserve">${escapeXml(part)}</w:t></w:r>`;
      }
      const rprTh = rprClean.replace(/(<w:rFonts[^>]*?)(\/>)/, '$1 w:hint="cs"$2') + `<w:cs/>${LANG_TAG}`;
      return `<w:r><w:rPr>${rprTh}</w:rPr><w:t xml:space="preserve">${escapeXml(part)}</w:t></w:r>`;
    })
    .join("");
}

function upgradeThaiDistributePPr(pprXml: string, fontFamily: string, sizeHalfPt: number): string {
  const innerMatch = pprXml.match(/^<w:pPr>([\s\S]*?)<\/w:pPr>$/);
  if (!innerMatch) return pprXml;
  let inner = innerMatch[1];
  if (!inner.includes('w:val="thaiDistribute"')) return pprXml;

  // Ensure explicit w:lineRule="auto" on spacing
  inner = inner.replace(/(<w:spacing[^>]*w:line="[0-9]+")(?![^>]*w:lineRule)(\/>)/, '$1 w:lineRule="auto"$2');
  // Remove misplaced widowControl / rPr before reinserting in strict ECMA-376 CT_PPr order
  inner = inner.replace(/<w:widowControl\s*\/>/g, "").replace(/<w:rPr>[\s\S]*?<\/w:rPr>/g, "");

  const pprRpr =
    `<w:rPr>` +
    `<w:rFonts w:ascii="${fontFamily}" w:hAnsi="${fontFamily}" w:cs="${fontFamily}"/>` +
    `<w:sz w:val="${sizeHalfPt}"/><w:szCs w:val="${sizeHalfPt}"/><w:cs/>${LANG_TAG}` +
    `</w:rPr>`;

  // Strict ECMA-376 order: widowControl -> spacing -> ind -> jc -> rPr
  return `<w:pPr><w:widowControl/>${inner}${pprRpr}</w:pPr>`;
}

/**
 * Upgrades a docx-js / Word Buffer to native Microsoft Word Thai Complex Script OOXML:
 * - Enables Word's built-in Thai dictionary word-breaker (MSSP7TH) and Thai Distributed Justification
 * - Eliminates false English red squiggles and stretched/detached Thai vowels/tone marks
 * - Splits Thai (<w:cs/>) vs Latin runs cleanly and preserves atomic Thai dates/numbers via NBSP
 */
export function upgradeDocxBufferToNativeThai(
  inputBuffer: Buffer,
  options?: { fontFamily?: string; sizePt?: number },
): Buffer {
  const fontFamily = options?.fontFamily || "TH SarabunPSK";
  const sizeHalfPt = Math.round((options?.sizePt ?? 18) * 2);

  const zip = new PizZip(inputBuffer);

  // 1. word/styles.xml — inject w:lang bidi="th-TH" in docDefaults
  const stylesFile = zip.file("word/styles.xml");
  if (stylesFile) {
    let xml = stylesFile.asText();
    const defaultRpr =
      `<w:rPrDefault><w:rPr>` +
      `<w:rFonts w:ascii="${fontFamily}" w:cs="${fontFamily}" w:eastAsia="${fontFamily}" w:hAnsi="${fontFamily}"/>` +
      `<w:sz w:val="${sizeHalfPt}"/><w:szCs w:val="${sizeHalfPt}"/>${LANG_TAG}` +
      `</w:rPr></w:rPrDefault>`;
    if (/<w:rPrDefault>[\s\S]*?<\/w:rPrDefault>/.test(xml)) {
      xml = xml.replace(/<w:rPrDefault>[\s\S]*?<\/w:rPrDefault>/, defaultRpr);
    } else if (xml.includes("<w:docDefaults>")) {
      xml = xml.replace("<w:docDefaults>", `<w:docDefaults>${defaultRpr}`);
    }
    zip.file("word/styles.xml", xml);
  }

  // 2. word/settings.xml — enable Thai line-breaking rules, OpenType, and th-TH themeFontLang
  const settingsFile = zip.file("word/settings.xml");
  if (settingsFile) {
    let xml = settingsFile.asText();
    const compatBlock =
      `<w:compat>` +
      `<w:applyBreakingRules/>` +
      `<w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/>` +
      `<w:compatSetting w:name="overrideTableStyleFontSizeAndJustification" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/>` +
      `<w:compatSetting w:name="enableOpenTypeFeatures" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/>` +
      `<w:compatSetting w:name="doNotFlipMirrorIndents" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/>` +
      `<w:compatSetting w:name="differentiateMultirowTableHeaders" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/>` +
      `<w:compatSetting w:name="useWord2013TrackBottomHyphenation" w:uri="http://schemas.microsoft.com/office/word" w:val="0"/>` +
      `</w:compat>`;

    if (/<w:compat>[\s\S]*?<\/w:compat>/.test(xml)) {
      xml = xml.replace(/<w:compat>[\s\S]*?<\/w:compat>/, compatBlock);
    } else {
      xml = xml.replace("</w:settings>", `${compatBlock}</w:settings>`);
    }
    if (!xml.includes("<w:characterSpacingControl")) {
      if (xml.includes("<w:defaultTabStop")) {
        xml = xml.replace("<w:defaultTabStop", '<w:characterSpacingControl w:val="doNotCompress"/><w:defaultTabStop');
      } else {
        xml = xml.replace("</w:settings>", '<w:characterSpacingControl w:val="doNotCompress"/></w:settings>');
      }
    }
    if (!xml.includes("<w:themeFontLang")) {
      xml = xml.replace("</w:settings>", '<w:themeFontLang w:val="en-US" w:bidi="th-TH"/></w:settings>');
    }
    zip.file("word/settings.xml", xml);
  }

  // 3. word/document.xml and word/header*.xml — Thai Complex Script runs + strict ECMA-376 pPr
  for (const name of Object.keys(zip.files)) {
    if (name === "word/document.xml" || /^word\/header\d*\.xml$/.test(name)) {
      const f = zip.file(name);
      if (!f) continue;
      let xml = f.asText();
      xml = xml.replace(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g, (m) => upgradeRunXml(m));
      if (name === "word/document.xml") {
        xml = xml.replace(/<w:pPr>[\s\S]*?<\/w:pPr>/g, (m) =>
          upgradeThaiDistributePPr(m, fontFamily, sizeHalfPt),
        );
        xml = xml.replace(/<w:pgSz w:w="11907" w:h="16840"\/>/g, '<w:pgSz w:w="11907" w:h="16840" w:code="9"/>');
      }
      zip.file(name, xml);
    }
  }

  return zip.generate({
    type: "nodebuffer",
    compression: "DEFLATE",
  });
}

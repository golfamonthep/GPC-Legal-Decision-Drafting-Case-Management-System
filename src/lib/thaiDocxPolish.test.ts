import test from "node:test";
import assert from "node:assert/strict";
import PizZip from "pizzip";
import { AlignmentType, Document, Packer, Paragraph, TextRun } from "docx";
import { polishThaiTypography, upgradeDocxBufferToNativeThai } from "./export/thaiDocxPolish";

test("polishThaiTypography keeps atomic Thai dates/statutes/units unbroken without gluing lead-in words", () => {
  const sample =
    "มีหนังสือลงวันที่ ๒ ตุลาคม ๒๕๖๙ อ้าง พ.ร.บ.ตำรวจแห่งชาติ พ.ศ. ๒๕๖๕ มาตรา ๖๐ (๒) แต่งตั้งจำนวน ๒๘๑ ราย ต่อคู่กรณี ที่ ๑ และ ที่ ๒";
  const polished = polishThaiTypography(sample);

  // Regular space between ลงวันที่ and ๒ so Thai line-breaking can break cleanly before the date
  assert.ok(polished.includes("ลงวันที่ ๒\u00A0ตุลาคม\u00A0๒๕๖๙"));
  assert.equal(polished.includes("ลงวันที่\u00A0๒"), false);
  // Atomic NBSP inside พ.ศ. + year, มาตรา + section + sub-item, number + unit, standalone ที่ ๑ / ที่ ๒
  assert.ok(polished.includes("พ.ศ.\u00A0๒๕๖๕"));
  assert.ok(polished.includes("มาตรา\u00A0๖๐\u00A0(๒)"));
  assert.ok(polished.includes("๒๘๑\u00A0ราย"));
  assert.ok(polished.includes(" ที่\u00A0๑ "));
  assert.ok(polished.includes(" ที่\u00A0๒"));
  // Never injects ZWSP
  assert.equal(polished.includes("\u200B"), false);
});

test("upgradeDocxBufferToNativeThai injects Word native Thai CS, breaking rules, script splitting, and ECMA-376 order", async () => {
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            alignment: AlignmentType.THAI_DISTRIBUTE,
            children: [
              new TextRun({
                text: "ผู้ร้องทุกข์ได้รับวุฒิบัตร CGIA เมื่อวันที่ ๒ ตุลาคม ๒๕๖๙ ตาม พ.ศ. ๒๕๖๕",
                font: "TH SarabunPSK",
                size: 36,
              }),
            ],
          }),
        ],
      },
    ],
  });

  const rawBuf = await Packer.toBuffer(doc);
  const upgradedBuf = upgradeDocxBufferToNativeThai(rawBuf, {
    fontFamily: "TH SarabunPSK",
    sizePt: 18,
  });

  const zip = new PizZip(upgradedBuf);
  const stylesXml = zip.file("word/styles.xml")?.asText() || "";
  const settingsXml = zip.file("word/settings.xml")?.asText() || "";
  const docXml = zip.file("word/document.xml")?.asText() || "";

  // 1. styles.xml declares Complex Script Thai font + bidi th-TH
  assert.ok(stylesXml.includes('w:bidi="th-TH"'));
  assert.ok(stylesXml.includes('w:cs="TH SarabunPSK"'));
  assert.ok(stylesXml.includes('w:szCs w:val="36"'));

  // 2. settings.xml enables Word Thai breaking rules, OpenType, and themeFontLang bidi=th-TH
  assert.ok(settingsXml.includes("<w:applyBreakingRules/>"));
  assert.ok(settingsXml.includes('<w:characterSpacingControl w:val="doNotCompress"/>'));
  assert.ok(settingsXml.includes('w:bidi="th-TH"'));
  assert.ok(settingsXml.includes('w:name="enableOpenTypeFeatures"'));

  // 3. document.xml splits Thai runs (<w:cs/>) from Latin runs (CGIA without <w:cs/>)
  assert.ok(docXml.includes("ผู้ร้องทุกข์ได้รับวุฒิบัตร"));
  assert.ok(docXml.includes("CGIA"));
  const latinRunMatch = docXml.match(/<w:r>(?:(?!<\/w:r>).)*CGIA(?:(?!<\/w:r>).)*<\/w:r>/);
  assert.ok(latinRunMatch, "Expected dedicated Latin run for CGIA");
  assert.equal(latinRunMatch[0].includes("<w:cs/>"), false, "Latin run must not carry <w:cs/>");

  const thaiRunMatch = docXml.match(/<w:r>(?:(?!<\/w:r>).)*ผู้ร้องทุกข์(?:(?!<\/w:r>).)*<\/w:r>/);
  assert.ok(thaiRunMatch, "Expected dedicated Thai run");
  assert.ok(thaiRunMatch[0].includes("<w:cs/>"));
  assert.ok(thaiRunMatch[0].includes('w:hint="cs"'));
  assert.ok(thaiRunMatch[0].includes('w:bidi="th-TH"'));

  // 4. Strict ECMA-376 child ordering: <w:widowControl/> before <w:jc>, and <w:cs/> before <w:lang>
  const pPrMatch = docXml.match(/<w:pPr>[\s\S]*?<\/w:pPr>/);
  assert.ok(pPrMatch);
  const pPr = pPrMatch[0];
  assert.ok(pPr.includes("<w:widowControl/>"));
  assert.ok(pPr.includes('w:val="thaiDistribute"'));
  assert.ok(
    pPr.indexOf("<w:widowControl/>") < pPr.indexOf('<w:jc w:val="thaiDistribute"/>'),
    "<w:widowControl/> must precede <w:jc/> per ECMA-376",
  );
  assert.ok(
    thaiRunMatch[0].indexOf("<w:cs/>") < thaiRunMatch[0].indexOf("<w:lang "),
    "<w:cs/> must precede <w:lang/> inside <w:rPr> per ECMA-376",
  );

  // 5. Atomic NBSP inside date preserved in XML without gluing เมื่อวันที่
  assert.ok(docXml.includes("เมื่อวันที่ ๒\u00A0ตุลาคม\u00A0๒๕๖๙"));
  assert.equal(docXml.includes("เมื่อวันที่\u00A0๒"), false);
});

import fs from "fs/promises";
import path from "path";
import {
  AlignmentType,
  BorderStyle,
  Document,
  Header,
  ImageRun,
  NumberFormat,
  Packer,
  PageNumber,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from "docx";
import { assembleFullPreviewModel } from "./draftComposer";
import { toThaiDigits } from "./proofreader";
import type { IntakeCase } from "./types";

const FONT_NAME = "TH SarabunPSK";
const CM = 567; // 1 cm = ~567 twips
export const REQUIRED_COMMITTEE_SIGNER_COUNT = 7;

const NO_BORDERS = {
  top: { style: BorderStyle.NONE, size: 0, color: "auto" },
  bottom: { style: BorderStyle.NONE, size: 0, color: "auto" },
  left: { style: BorderStyle.NONE, size: 0, color: "auto" },
  right: { style: BorderStyle.NONE, size: 0, color: "auto" },
  insideHorizontal: { style: BorderStyle.NONE, size: 0, color: "auto" },
  insideVertical: { style: BorderStyle.NONE, size: 0, color: "auto" },
};

function makeRun(
  text: string,
  opts: { sizePt?: number; bold?: boolean; italics?: boolean } = {},
): TextRun {
  const size = Math.round((opts.sizePt ?? 18) * 2);
  return new TextRun({
    text: toThaiDigits(text),
    font: {
      name: FONT_NAME,
      ascii: FONT_NAME,
      hAnsi: FONT_NAME,
      cs: FONT_NAME,
      eastAsia: FONT_NAME,
    },
    size,
    bold: opts.bold ?? false,
    italics: opts.italics ?? false,
  });
}

function makeBodyParagraph(
  text: string,
  opts: {
    indentCm?: number;
    beforePt?: number;
    afterPt?: number;
    bold?: boolean;
    italics?: boolean;
  } = {},
): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.THAI_DISTRIBUTE,
    indent: { firstLine: Math.round((opts.indentCm ?? 1.25) * CM) },
    spacing: {
      before: Math.round((opts.beforePt ?? 0) * 20),
      after: Math.round((opts.afterPt ?? 4) * 20),
      line: 276, // 1.15x
    },
    children: [makeRun(text, { sizePt: 18, bold: opts.bold, italics: opts.italics })],
  });
}

async function loadGarudaBuffer(overridePath?: string): Promise<Buffer | null> {
  const candidates = overridePath
    ? [overridePath]
    : [
        path.join(process.cwd(), "public", "garuda.png"),
        path.join(process.cwd(), "public", "documents", "garuda.png"),
      ];
  for (const p of candidates) {
    try {
      return await fs.readFile(p);
    } catch {
      // try next
    }
  }
  return null;
}

export interface DocxBuildOptions {
  garudaPath?: string;
  requireGaruda?: boolean;
  strictCommitteeCount?: boolean;
}

export async function buildOfficialDecisionDocxBuffer(
  caseData: IntakeCase,
  options: DocxBuildOptions = {},
): Promise<{
  buffer: Buffer;
  filename: string;
  skippedPendingBlocks: number;
  warnings: string[];
}> {
  const model = assembleFullPreviewModel(caseData);
  const hdr = model.header;
  const closing = model.closingSkeleton;
  const warnings: string[] = [];

  // GPC-23: Verify required official Garuda emblem asset before exporting
  const garudaBuf = await loadGarudaBuffer(options.garudaPath);
  if (!garudaBuf) {
    if (options.requireGaruda !== false) {
      throw new Error("ไม่พบไฟล์ตราครุฑ (public/garuda.png) กรุณาตรวจสอบไฟล์ระบบก่อนส่งออก Word");
    }
    warnings.push("ไม่พบไฟล์ตราครุฑ (public/garuda.png)");
  }

  // GPC-23: Check standard 7-commissioner signature block completeness
  const members = closing.committeeMembers || [];
  if (members.length !== REQUIRED_COMMITTEE_SIGNER_COUNT) {
    const msg = `จำนวนกรรมการผู้ลงนามในสำนวนมี ${toThaiDigits(String(members.length))} ท่าน (มาตรฐาน ก.พ.ค.ตร. กำหนด ๗ ท่าน)`;
    if (options.strictCommitteeCount) {
      throw new Error(msg);
    }
    warnings.push(msg);
  }

  // Top 3-column borderless table: [spacer] | [Garuda + คำวินิจฉัย] | [เรื่องดำ / เรื่องแดง]
  const centerChildren: Paragraph[] = [];
  if (garudaBuf) {
    centerChildren.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: 40 },
        children: [
          new ImageRun({
            type: "png",
            data: garudaBuf,
            transformation: { width: 92, height: 98 },
          }),
        ],
      }),
    );
  }
  centerChildren.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 40, after: 0 },
      children: [makeRun(hdr.heading, { sizePt: 22, bold: true })],
    }),
  );

  const topTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: NO_BORDERS,
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 28, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.TOP,
            children: [new Paragraph({ children: [] })],
          }),
          new TableCell({
            width: { size: 34, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.TOP,
            children: centerChildren,
          }),
          new TableCell({
            width: { size: 38, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.TOP,
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                spacing: { before: 560, after: 40 },
                children: [makeRun(hdr.blackDisplay, { sizePt: 18 })],
              }),
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                spacing: { before: 0, after: 0 },
                children: [makeRun(hdr.redDisplay, { sizePt: 18 })],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  // Party block borderless 2-column table
  const makePartyRow = (leftText: string, rightText: string, indentCm = 1.6, boldLeft = false) =>
    new TableRow({
      children: [
        new TableCell({
          width: { size: 68, type: WidthType.PERCENTAGE },
          children: [
            new Paragraph({
              indent: { left: Math.round(indentCm * CM) },
              spacing: { before: 40, after: 40, line: 264 },
              children: [makeRun(leftText, { sizePt: 18, bold: boldLeft })],
            }),
          ],
        }),
        new TableCell({
          width: { size: 32, type: WidthType.PERCENTAGE },
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              spacing: { before: 40, after: 40, line: 264 },
              children: [makeRun(rightText, { sizePt: 18 })],
            }),
          ],
        }),
      ],
    });

  const partyTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: NO_BORDERS,
    rows: [
      makePartyRow(hdr.petitionerName, hdr.petitionerRole, 1.6, false),
      makePartyRow("ระหว่าง", "", 0, true),
      ...hdr.respondents.map((r) => makePartyRow(r.name, r.role, 1.6, false)),
    ],
  });

  // GPC-13: Exclude unconfirmed procedural suggestion blocks from exported Word!
  const confirmedBlocks = model.narrativeBlocks.filter((b) => !b.pendingConfirmation);
  const skippedPendingBlocks = model.narrativeBlocks.length - confirmedBlocks.length;
  if (skippedPendingBlocks > 0) {
    warnings.push(
      `ข้ามข้อความเชื่อมที่ยังไม่ยืนยัน ${toThaiDigits(String(skippedPendingBlocks))} รายการ (กรุณายืนยันในแท็บ ๓ หากต้องการรวมใน Word)`,
    );
  }

  const narrativeParagraphs: Paragraph[] = [];
  if (!confirmedBlocks.length) {
    narrativeParagraphs.push(
      makeBodyParagraph(
        "[ยังไม่มีเอกสารที่นำเข้าสู่ฉบับร่าง กรุณาอัปโหลดไฟล์ PDF และกดนำเข้าต่อท้ายฉบับร่าง]",
        { italics: true },
      ),
    );
  } else {
    for (const blk of confirmedBlocks) {
      const isTrans = blk.blockType === "transition" || blk.blockType === "multi_respondent_intro";
      blk.paragraphs.forEach((pTxt, idx) => {
        narrativeParagraphs.push(
          makeBodyParagraph(pTxt, {
            beforePt: idx === 0 && !isTrans ? 6 : 2,
            afterPt: 4,
          }),
        );
      });
    }
  }

  // 7-Commissioner Signature Table
  const sigTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: NO_BORDERS,
    rows: members.map(
      (mem) =>
        new TableRow({
          children: [
            new TableCell({
              width: { size: 66, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 560, after: 0, line: 252 },
                  children: [makeRun(mem.name || "", { sizePt: 18 })],
                }),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 0, after: 80, line: 252 },
                  children: [makeRun(mem.role || "", { sizePt: 18 })],
                }),
              ],
            }),
            new TableCell({
              width: { size: 34, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  alignment: AlignmentType.LEFT,
                  spacing: { before: 560, after: 0 },
                  children: mem.extra ? [makeRun(mem.extra, { sizePt: 18 })] : [],
                }),
              ],
            }),
          ],
        }),
    ),
  });

  const doc = new Document({
    styles: {
      default: {
        document: {
          run: {
            font: {
              name: FONT_NAME,
              ascii: FONT_NAME,
              hAnsi: FONT_NAME,
              cs: FONT_NAME,
              eastAsia: FONT_NAME,
            },
            size: 36, // 18 pt
          },
        },
      },
    },
    sections: [
      {
        properties: {
          titlePage: true,
          page: {
            size: { width: Math.round(21.0 * CM), height: Math.round(29.7 * CM) },
            margin: {
              top: Math.round(2.5 * CM),
              bottom: Math.round(3.2 * CM),
              left: Math.round(3.0 * CM),
              right: Math.round(2.2 * CM),
              header: Math.round(1.0 * CM),
              footer: Math.round(1.5 * CM),
            },
            // GPC-23: Format Word page numbers as Thai digits (๒, ๓, ...)
            pageNumbers: {
              start: 1,
              formatType: NumberFormat.THAI_NUMBERS,
            },
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    font: {
                      name: FONT_NAME,
                      ascii: FONT_NAME,
                      hAnsi: FONT_NAME,
                      cs: FONT_NAME,
                    },
                    size: 32,
                  }),
                ],
              }),
            ],
          }),
          first: new Header({ children: [new Paragraph({ children: [] })] }),
        },
        children: [
          topTable,
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 80, after: 80 },
            children: [makeRun(hdr.committeeTitle, { sizePt: 18, bold: true })],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 240 },
            children: [makeRun(hdr.dateLine, { sizePt: 18 })],
          }),
          partyTable,
          new Paragraph({
            alignment: AlignmentType.THAI_DISTRIBUTE,
            spacing: { before: 240, after: 200, line: 276 },
            children: [
              makeRun("เรื่อง  ", { sizePt: 18, bold: true }),
              makeRun(hdr.subject, { sizePt: 18 }),
            ],
          }),
          ...narrativeParagraphs,
          makeBodyParagraph(closing.meetingLine, {
            beforePt: 12,
            afterPt: 6,
            italics: !closing.meetingConfirmed,
          }),
          makeBodyParagraph(closing.issuesPlaceholder, { beforePt: 4, afterPt: 6 }),
          makeBodyParagraph(closing.lawPlaceholder, { beforePt: 4, afterPt: 6, italics: true }),
          makeBodyParagraph(closing.factPlaceholder, { beforePt: 4, afterPt: 6, italics: true }),
          makeBodyParagraph(closing.verdictPlaceholder, { beforePt: 6, afterPt: 8, bold: true }),
          makeBodyParagraph(closing.courtRight, { beforePt: 4, afterPt: 18 }),
          sigTable,
        ],
      },
    ],
  });

  const buffer = await Packer.toBuffer(doc);
  const safeName =
    (caseData.petitionerName || caseData.id)
      .replace(/[\\/:*?"<>|\s]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48) || caseData.id;
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}_${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}`;
  const filename = `ร่างคำวินิจฉัย_${safeName}_${stamp}.docx`;
  return { buffer, filename, skippedPendingBlocks, warnings };
}

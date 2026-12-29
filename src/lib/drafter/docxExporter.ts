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
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from "docx";
import { INTERNAL_MARKER_REGEX } from "../../../shared/gpc-drafting-policy.mjs";
import { assembleFullPreviewModel } from "./draftComposer";
import { toThaiDigits } from "./proofreader";
import { checkDecisionStructure, lintStatuteCitations } from "./statuteRegistry";
import { upgradeDocxBufferToNativeThai } from "../export/thaiDocxPolish";
import type { ExportMode, IntakeCase } from "./types";

const FONT_NAME = "TH SarabunPSK";
const CM = 567; // 1 cm = ~567 twips
// Usable A4 text width: 21.0cm - 3.0cm left - 2.2cm right = 15.8cm = 8959 twips
const USABLE_WIDTH_DXA = Math.round(15.8 * CM);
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

async function loadPublicAsset(filename: string, overridePath?: string): Promise<Buffer | null> {
  const candidates = overridePath
    ? [overridePath]
    : [
        path.join(process.cwd(), "public", filename),
        path.join(process.cwd(), "public", "documents", filename),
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
  exportMode?: ExportMode;
  includeDraftStatusBanner?: boolean;
}

export interface ExportValidationResult {
  canExport: boolean;
  exportMode: ExportMode;
  blockers: string[];
  warnings: string[];
}

/**
 * Validates a case before exporting Word (.docx).
 * - `working_draft`: allowed for continued review; reports all warnings without silently omitting items.
 * - `signing_ready`: enforces strict server-side checks (no unreviewed blocks, no pending confirmations,
 *   no internal bracket markers, no unresolved statute citations, no missing statutory elements or party mix-ups).
 */
export function validateDecisionForExport(
  caseData: IntakeCase,
  exportMode: ExportMode = "working_draft",
): ExportValidationResult {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const blocks = caseData.draftBlocks || [];

  const pendingBlocks = blocks.filter((b) => b.pendingConfirmation);
  if (pendingBlocks.length > 0) {
    const msg = `มีข้อความเชื่อมกระบวนพิจารณาที่ยังไม่ยืนยัน ${toThaiDigits(String(pendingBlocks.length))} รายการ (${pendingBlocks.map((b) => b.title).join(", ")})`;
    if (exportMode === "signing_ready") blockers.push(msg);
    else warnings.push(msg);
  }

  const unreviewedBlocks = blocks.filter((b) => b.reviewStatus === "unreviewed");
  if (unreviewedBlocks.length > 0) {
    const msg = `มีบล็อกที่ยังไม่ผ่านการตรวจรับรองโดยผู้รับผิดชอบ ${toThaiDigits(String(unreviewedBlocks.length))} ส่วน (${unreviewedBlocks.map((b) => b.title).join(", ")})`;
    if (exportMode === "signing_ready") blockers.push(msg);
    else warnings.push(msg);
  }

  for (const blk of blocks) {
    const markerRe = new RegExp(INTERNAL_MARKER_REGEX.source, "g");
    const markers = Array.from((blk.content || "").matchAll(markerRe), (m) => m[0]);
    if (markers.length > 0) {
      const msg = `พบข้อความรอตรวจภายในในส่วน "${blk.title}": ${markers[0]}`;
      if (exportMode === "signing_ready") blockers.push(msg);
      else warnings.push(msg);
    }

    const citeIssues = lintStatuteCitations(blk.content || "");
    if (citeIssues.length > 0) {
      const msg = `ส่วน "${blk.title}" มีการอ้างข้อกฎหมายที่ยังไม่พบในคลัง: ${citeIssues.map((c) => c.raw).join(", ")}`;
      if (exportMode === "signing_ready") blockers.push(msg);
      else warnings.push(msg);
    }

    const blockerNotes = (blk.reviewNotes || []).filter((n) => n.severity === "blocker");
    if (blockerNotes.length > 0 && blk.reviewStatus !== "reviewed") {
      const msg = `ส่วน "${blk.title}" มีประเด็นรอตรวจสำคัญค้างอยู่: ${blockerNotes.map((n) => n.title).join("; ")}`;
      if (exportMode === "signing_ready") blockers.push(msg);
      else warnings.push(msg);
    }
  }

  const structure = checkDecisionStructure(caseData);
  if (structure.missingRequired.length > 0) {
    const msg = `องค์ประกอบขั้นต่ำตาม${structure.ruleRef} ยังไม่ครบ: ${structure.missingRequired.join(", ")}`;
    if (exportMode === "signing_ready") blockers.push(msg);
    else warnings.push(msg);
  }
  if (structure.wrongPartyTermHits.length > 0) {
    const msg = `พบคำเรียกคู่กรณีไม่ตรงประเภทเรื่อง (${structure.wrongPartyTermHits.join(", ")})`;
    if (exportMode === "signing_ready") blockers.push(msg);
    else warnings.push(msg);
  }

  if (!(caseData.meetingNo || "").trim() || !(caseData.meetingDateText || "").trim()) {
    const msg = "ยังไม่ได้ระบุครั้งที่ประชุมและวันที่ประชุม ก.พ.ค.ตร. ในหัวเรื่องสำนวน";
    if (exportMode === "signing_ready") blockers.push(msg);
    else warnings.push(msg);
  }

  return {
    canExport: exportMode === "working_draft" || blockers.length === 0,
    exportMode,
    blockers,
    warnings,
  };
}

export class ExportBlockedError extends Error {
  blockers: string[];
  code = "EXPORT_SIGNING_BLOCKED";
  constructor(blockers: string[]) {
    super(`ยังไม่สามารถส่งออกฉบับเสนอลงนามได้ เนื่องจากมีรายการค้างตรวจ ${toThaiDigits(String(blockers.length))} รายการ`);
    this.blockers = blockers;
  }
}

export async function buildOfficialDecisionDocxBuffer(
  caseData: IntakeCase,
  options: DocxBuildOptions = {},
): Promise<{
  buffer: Buffer;
  filename: string;
  skippedPendingBlocks: number;
  warnings: string[];
  exportMode: ExportMode;
}> {
  const exportMode: ExportMode = options.exportMode || "working_draft";
  const validation = validateDecisionForExport(caseData, exportMode);
  if (!validation.canExport) {
    throw new ExportBlockedError(validation.blockers);
  }

  const model = assembleFullPreviewModel(caseData);
  const hdr = model.header;
  const closing = model.closingSkeleton;
  const warnings: string[] = [...validation.warnings];

  // GPC-23: Verify required official Garuda emblem asset before exporting
  const [garudaBuf, circleBuf, braceBuf] = await Promise.all([
    loadPublicAsset("garuda.png", options.garudaPath),
    loadPublicAsset("circle-mark.png"),
    loadPublicAsset("brace-left.png"),
  ]);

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

  // Official Header (Page 1):
  // Left top: ◯ คำวินิจฉัย | Center: Garuda ONLY | Right lower: Bold เรื่องดำ / เรื่องแดง
  const topLeftRuns: Array<ImageRun | TextRun> = [];
  if (circleBuf) {
    topLeftRuns.push(
      new ImageRun({
        type: "png",
        data: circleBuf,
        transformation: { width: 15, height: 15 },
      }),
      makeRun(`  ${hdr.heading}`, { sizePt: 18 }),
    );
  } else {
    topLeftRuns.push(makeRun(`○  ${hdr.heading}`, { sizePt: 18 }));
  }

  const centerChildren: Paragraph[] = [];
  if (garudaBuf) {
    centerChildren.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: 0 },
        children: [
          new ImageRun({
            type: "png",
            data: garudaBuf,
            transformation: { width: 92, height: 98 },
          }),
        ],
      }),
    );
  } else {
    centerChildren.push(new Paragraph({ children: [] }));
  }

  const topTable = new Table({
    width: { size: USABLE_WIDTH_DXA, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: [2509, 3046, 3404],
    borders: NO_BORDERS,
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 28, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.TOP,
            children: [
              new Paragraph({
                alignment: AlignmentType.LEFT,
                spacing: { before: 40, after: 0 },
                children: topLeftRuns,
              }),
            ],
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
                spacing: { before: 960, after: 40 },
                children: [makeRun(hdr.blackDisplay, { sizePt: 18, bold: true })],
              }),
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                spacing: { before: 0, after: 0 },
                children: [makeRun(hdr.redDisplay, { sizePt: 18, bold: true })],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  // Official 5-column borderless party block with "ระหว่าง" + tall left curly brace "{"
  // Col 1 (13%): ระหว่าง (rowSpan all) | Col 2 (5%): tall brace { (rowSpan all)
  // Col 3 (44%): Party name | Col 4 (10%): ที่ ๑ / ที่ ๒ | Col 5 (28%): ผู้ร้องทุกข์ / คู่กรณีในการร้องทุกข์
  const totalPartyRows = 2 + hdr.respondents.length; // petitioner + spacer + respondents
  const braceHeightPx = Math.max(96, totalPartyRows * 26);

  const partyRows: TableRow[] = [];

  // Row 1: Petitioner (includes rowSpan cells for "ระหว่าง" and tall brace)
  partyRows.push(
    new TableRow({
      children: [
        new TableCell({
          width: { size: 12, type: WidthType.PERCENTAGE },
          rowSpan: totalPartyRows,
          verticalAlign: VerticalAlign.CENTER,
          children: [
            new Paragraph({
              alignment: AlignmentType.LEFT,
              spacing: { before: 0, after: 0 },
              children: [makeRun("ระหว่าง", { sizePt: 18, bold: true })],
            }),
          ],
        }),
        new TableCell({
          width: { size: 5, type: WidthType.PERCENTAGE },
          rowSpan: totalPartyRows,
          verticalAlign: VerticalAlign.CENTER,
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 0, after: 0 },
              children: braceBuf
                ? [
                    new ImageRun({
                      type: "png",
                      data: braceBuf,
                      transformation: { width: 15, height: braceHeightPx },
                    }),
                  ]
                : [makeRun("{", { sizePt: 48 })],
            }),
          ],
        }),
        new TableCell({
          width: { size: 46, type: WidthType.PERCENTAGE },
          verticalAlign: VerticalAlign.TOP,
          children: [
            new Paragraph({
              spacing: { before: 20, after: 20, line: 264 },
              children: [makeRun(hdr.petitionerName, { sizePt: 18 })],
            }),
          ],
        }),
        new TableCell({
          width: { size: 10, type: WidthType.PERCENTAGE },
          children: [new Paragraph({ spacing: { before: 20, after: 20 }, children: [] })],
        }),
        new TableCell({
          width: { size: 27, type: WidthType.PERCENTAGE },
          verticalAlign: VerticalAlign.TOP,
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              spacing: { before: 20, after: 20, line: 264 },
              children: [makeRun(hdr.petitionerRole, { sizePt: 18 })],
            }),
          ],
        }),
      ],
    }),
  );

  // Row 2: Blank middle spacer so the center point of "{" aligns directly with "ระหว่าง"
  partyRows.push(
    new TableRow({
      children: [
        new TableCell({
          width: { size: 46, type: WidthType.PERCENTAGE },
          children: [new Paragraph({ spacing: { before: 120, after: 120 }, children: [] })],
        }),
        new TableCell({
          width: { size: 10, type: WidthType.PERCENTAGE },
          children: [new Paragraph({ spacing: { before: 120, after: 120 }, children: [] })],
        }),
        new TableCell({
          width: { size: 27, type: WidthType.PERCENTAGE },
          children: [new Paragraph({ spacing: { before: 120, after: 120 }, children: [] })],
        }),
      ],
    }),
  );

  // Rows 3..N: Respondents with aligned ที่ ๑ / ที่ ๒ and คู่กรณีในการร้องทุกข์ on last row
  for (const r of hdr.respondents) {
    partyRows.push(
      new TableRow({
        children: [
          new TableCell({
            width: { size: 46, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.TOP,
            children: [
              new Paragraph({
                spacing: { before: 20, after: 20, line: 264 },
                children: [makeRun(r.name, { sizePt: 18 })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 10, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.TOP,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 20, after: 20, line: 264 },
                children: r.orderLabel ? [makeRun(r.orderLabel, { sizePt: 18 })] : [],
              }),
            ],
          }),
          new TableCell({
            width: { size: 27, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.TOP,
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                spacing: { before: 20, after: 20, line: 264 },
                children: r.role ? [makeRun(r.role, { sizePt: 18 })] : [],
              }),
            ],
          }),
        ],
      }),
    );
  }

  const partyTable = new Table({
    width: { size: USABLE_WIDTH_DXA, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: [1075, 448, 4121, 896, 2419],
    borders: NO_BORDERS,
    rows: partyRows,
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

  const establishedFactsParagraphs: Paragraph[] =
    model.establishedFactsBlocks.length > 0
      ? model.establishedFactsBlocks.flatMap((blk) =>
          blk.paragraphs.map((pTxt, idx) =>
            makeBodyParagraph(pTxt, { beforePt: idx === 0 ? 10 : 2, afterPt: 6 }),
          ),
        )
      : [
          makeBodyParagraph(closing.establishedFactsPlaceholder, {
            beforePt: 10,
            afterPt: 6,
            italics: true,
          }),
        ];

  const decisionStageParagraphs: Paragraph[] =
    model.decisionStageBlocks.length > 0
      ? [
          makeBodyParagraph(closing.issuesLeadIn, { beforePt: 6, afterPt: 6 }),
          ...model.decisionStageBlocks.flatMap((blk) =>
            blk.paragraphs.map((pTxt, idx) =>
              makeBodyParagraph(pTxt, {
                beforePt: idx === 0 ? 8 : 2,
                afterPt: blk.blockType === "verdict" ? 8 : 6,
                bold: blk.blockType === "verdict" && idx === 0 && pTxt.startsWith("จึงวินิจฉัย"),
              }),
            ),
          ),
        ]
      : [
          makeBodyParagraph(closing.issuesPlaceholder, { beforePt: 4, afterPt: 6 }),
          makeBodyParagraph(closing.lawPlaceholder, { beforePt: 4, afterPt: 6, italics: true }),
          makeBodyParagraph(closing.factPlaceholder, { beforePt: 4, afterPt: 6, italics: true }),
          makeBodyParagraph(closing.verdictPlaceholder, { beforePt: 6, afterPt: 8, bold: true }),
        ];

  // Official 7-Commissioner Signature Table:
  // LEFT-ALIGNED printed name & role on the left, clean open space on the right for handwritten signatures
  const sigTable = new Table({
    width: { size: USABLE_WIDTH_DXA, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: [5196, 3763],
    borders: NO_BORDERS,
    rows: members.map(
      (mem) =>
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: 58, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  alignment: AlignmentType.LEFT,
                  keepNext: true,
                  spacing: { before: 520, after: 20, line: 252 },
                  children: [makeRun(mem.name || "", { sizePt: 18 })],
                }),
                new Paragraph({
                  alignment: AlignmentType.LEFT,
                  spacing: { before: 0, after: 140, line: 252 },
                  children: [makeRun(mem.role || "", { sizePt: 18 })],
                }),
              ],
            }),
            new TableCell({
              width: { size: 42, type: WidthType.PERCENTAGE },
              children: [new Paragraph({ spacing: { before: 520, after: 0 }, children: [] })],
            }),
          ],
        }),
    ),
  });

  const extraClosingParagraphs: Paragraph[] = [];
  if (closing.unableToSignNote) {
    extraClosingParagraphs.push(
      makeBodyParagraph(`หมายเหตุ (ข้อ ๑๘ วรรคสาม / ข้อ ๕๒ วรรคสาม): ${closing.unableToSignNote}`, {
        beforePt: 10,
        afterPt: 6,
      }),
    );
  }
  for (const op of closing.dissentingOpinions || []) {
    extraClosingParagraphs.push(
      makeBodyParagraph(`ความเห็นแย้งของ ${op.memberName}: ${op.text}`, {
        beforePt: 8,
        afterPt: 6,
      }),
    );
  }

  const draftStatusParagraphs: Paragraph[] =
    exportMode === "working_draft" && options.includeDraftStatusBanner
      ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 100 },
            children: [
              makeRun("— ฉบับร่างเพื่อตรวจทาน (ยังมิใช่ฉบับเสนอลงนาม) —", {
                sizePt: 14,
                italics: true,
              }),
            ],
          }),
        ]
      : [];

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
          ...draftStatusParagraphs,
          topTable,
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 120, after: 80 },
            children: [makeRun(hdr.committeeTitle, { sizePt: 18, bold: true })],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            indent: { left: Math.round(1.8 * CM) },
            spacing: { before: 0, after: 220 },
            children: [makeRun(hdr.dateLine, { sizePt: 18 })],
          }),
          partyTable,
          new Paragraph({
            alignment: AlignmentType.THAI_DISTRIBUTE,
            indent: { left: Math.round(1.35 * CM), hanging: Math.round(1.35 * CM) },
            spacing: { before: 220, after: 200, line: 276 },
            children: [
              makeRun("เรื่อง  ", { sizePt: 18, bold: true }),
              makeRun(hdr.subject, { sizePt: 18 }),
            ],
          }),
          ...narrativeParagraphs,
          ...establishedFactsParagraphs,
          makeBodyParagraph(closing.meetingLine, {
            beforePt: 8,
            afterPt: 6,
            italics: !closing.meetingConfirmed,
          }),
          ...decisionStageParagraphs,
          makeBodyParagraph(closing.courtRight, { beforePt: 4, afterPt: 18 }),
          sigTable,
          ...extraClosingParagraphs,
        ],
      },
    ],
  });

  const rawBuffer = await Packer.toBuffer(doc);
  const buffer = upgradeDocxBufferToNativeThai(rawBuffer, { fontFamily: FONT_NAME, sizePt: 18 });
  const safeName =
    (caseData.petitionerName || caseData.id)
      .replace(/[\\/:*?"<>|\s]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48) || caseData.id;
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}_${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}`;
  const prefixLabel = exportMode === "signing_ready" ? "คำวินิจฉัย_เสนอลงนาม" : "ร่างคำวินิจฉัย";
  const filename = `${prefixLabel}_${safeName}_${stamp}.docx`;
  return { buffer, filename, skippedPendingBlocks, warnings, exportMode };
}

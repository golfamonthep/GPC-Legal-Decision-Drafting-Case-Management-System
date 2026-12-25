import type { OfficialPreviewModel } from "./draftComposer";
import { toThaiDigits } from "./proofreader";

// True A4 page at 96 DPI (21.0 cm x 29.7 cm = 794 px x 1123 px)
// Matches docxExporter.ts official margins:
// Top 2.5 cm (94 px), Bottom 3.2 cm (121 px), Left 3.0 cm (113 px), Right 2.2 cm (83 px)
export const A4_WIDTH_PX = 794;
export const A4_HEIGHT_PX = 1123;
export const A4_PAD_TOP = 94;
export const A4_PAD_BOTTOM = 121;
export const A4_PAD_LEFT = 113;
export const A4_PAD_RIGHT = 83;
export const A4_HEADER_TOP = 38; // 1.0 cm header offset for Thai page numbers (๒, ๓, ...)
export const A4_CONTENT_WIDTH = A4_WIDTH_PX - A4_PAD_LEFT - A4_PAD_RIGHT; // 598 px
export const A4_CONTENT_HEIGHT = A4_HEIGHT_PX - A4_PAD_TOP - A4_PAD_BOTTOM; // 908 px
// 8 px bottom buffer prevents Thai descenders (ุ, ู, ฎ, ฏ) from touching/clipping page edge
export const A4_USABLE_FLOW_HEIGHT = A4_CONTENT_HEIGHT - 8; // 900 px
export const A4_LINE_HEIGHT_PX = 32; // exact integer line-height for 18 pt (24 px) TH SarabunPSK

export type A4FlowItem =
  | {
      kind: "header";
      key: string;
      marginTopPx: number;
      marginBottomPx: number;
    }
  | {
      kind: "emptyNotice";
      key: string;
      marginTopPx: number;
      marginBottomPx: number;
    }
  | {
      kind: "paragraph";
      key: string;
      text: string;
      continued: boolean;
      splitAfter: boolean;
      justifyLastLine?: boolean;
      marginTopPx: number;
      marginBottomPx: number;
    }
  | {
      kind: "pendingHeader";
      key: string;
      marginTopPx: number;
      marginBottomPx: number;
    }
  | {
      kind: "pendingParagraph";
      key: string;
      text: string;
      continued: boolean;
      splitAfter: boolean;
      justifyLastLine?: boolean;
      isLastInBlock: boolean;
      marginTopPx: number;
      marginBottomPx: number;
    }
  | {
      kind: "verdictBox";
      key: string;
      marginTopPx: number;
      marginBottomPx: number;
    }
  | {
      kind: "signature";
      key: string;
      memberIndex: number;
      name: string;
      role: string;
      marginTopPx: number;
      marginBottomPx: number;
    };

export interface A4Page {
  pageNumber: number;
  pageNumberThai: string; // "" on page 1 (titlePage), "๒", "๓", ... on pages 2+
  items: A4FlowItem[];
}

export interface A4Measurer {
  /** Height in px of an item's content box (excluding marginTopPx and marginBottomPx). */
  measureItemHeight(item: A4FlowItem): number;
  /** Height in px of a paragraph/pendingParagraph with given text and continuation state (excluding margins). */
  measureTextHeight(text: string, opts: { continued: boolean; pending?: boolean }): number;
}

const STICKY_TRAILING_RE = /^[\sฯๆ)\]\}”’".,;:!?%]+$/;

/**
 * Splits Thai/English text into word-safe tokens so page breaks never slice inside
 * a Thai syllable/vowel/tone mark or orphan closing punctuation onto a new page.
 */
export function segmentThaiForPagination(text: string): string[] {
  if (!text) return [];
  let rawTokens: string[] = [];

  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter("th", { granularity: "word" });
    for (const seg of segmenter.segment(text)) {
      if (seg.segment) rawTokens.push(seg.segment);
    }
  } else {
    rawTokens =
      text.match(/[\u0E00-\u0E7F][\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]*|\s+|[^\s\u0E00-\u0E7F]+/g) || [
        text,
      ];
  }

  const merged: string[] = [];
  for (const tok of rawTokens) {
    if (merged.length > 0 && STICKY_TRAILING_RE.test(tok)) {
      merged[merged.length - 1] += tok;
    } else {
      merged.push(tok);
    }
  }
  return merged;
}

export function buildInitialFlowItems(preview: OfficialPreviewModel): A4FlowItem[] {
  const items: A4FlowItem[] = [
    { kind: "header", key: "official-header", marginTopPx: 0, marginBottomPx: 14 },
  ];

  if (preview.narrativeBlocks.length === 0) {
    items.push({
      kind: "emptyNotice",
      key: "empty-notice",
      marginTopPx: 12,
      marginBottomPx: 12,
    });
  } else {
    for (const blk of preview.narrativeBlocks) {
      if (blk.pendingConfirmation) {
        items.push({
          kind: "pendingHeader",
          key: `${blk.id}_hdr`,
          marginTopPx: 10,
          marginBottomPx: 0,
        });
        blk.paragraphs.forEach((p, i) => {
          const isLast = i === blk.paragraphs.length - 1;
          items.push({
            kind: "pendingParagraph",
            key: `${blk.id}_p_${i}`,
            text: p,
            continued: false,
            splitAfter: false,
            isLastInBlock: isLast,
            marginTopPx: 0,
            marginBottomPx: isLast ? 10 : 0,
          });
        });
      } else {
        blk.paragraphs.forEach((p, i) => {
          items.push({
            kind: "paragraph",
            key: `${blk.id}_p_${i}`,
            text: p,
            continued: false,
            splitAfter: false,
            marginTopPx: 0,
            marginBottomPx: 6,
          });
        });
      }
    }
  }

  if (preview.establishedFactsBlocks.length > 0) {
    for (const blk of preview.establishedFactsBlocks) {
      blk.paragraphs.forEach((p, i) => {
        items.push({
          kind: "paragraph",
          key: `${blk.id}_p_${i}`,
          text: p,
          continued: false,
          splitAfter: false,
          marginTopPx: i === 0 ? 14 : 0,
          marginBottomPx: 6,
        });
      });
    }
  } else {
    items.push({
      kind: "paragraph",
      key: "closing-established-facts",
      text: preview.closingSkeleton.establishedFactsPlaceholder,
      continued: false,
      splitAfter: false,
      marginTopPx: 14,
      marginBottomPx: 6,
    });
  }

  items.push({
    kind: "paragraph",
    key: "closing-meeting",
    text: preview.closingSkeleton.meetingLine,
    continued: false,
    splitAfter: false,
    marginTopPx: 8,
    marginBottomPx: 6,
  });

  if (preview.decisionStageBlocks.length > 0) {
    items.push({
      kind: "paragraph",
      key: "closing-issues-lead",
      text: preview.closingSkeleton.issuesLeadIn,
      continued: false,
      splitAfter: false,
      marginTopPx: 6,
      marginBottomPx: 6,
    });
    for (const blk of preview.decisionStageBlocks) {
      blk.paragraphs.forEach((p, i) => {
        items.push({
          kind: "paragraph",
          key: `${blk.id}_p_${i}`,
          text: p,
          continued: false,
          splitAfter: false,
          marginTopPx: i === 0 ? 8 : 0,
          marginBottomPx: 6,
        });
      });
    }
  } else {
    items.push({
      kind: "verdictBox",
      key: "closing-verdict",
      marginTopPx: 12,
      marginBottomPx: 12,
    });
  }

  items.push({
    kind: "paragraph",
    key: "closing-court-right",
    text: preview.closingSkeleton.courtRight,
    continued: false,
    splitAfter: false,
    marginTopPx: 4,
    marginBottomPx: 16,
  });

  preview.closingSkeleton.committeeMembers.forEach((m, i) => {
    items.push({
      kind: "signature",
      key: `sig_${i}`,
      memberIndex: i,
      name: m.name,
      role: m.role,
      marginTopPx: i === 0 ? 28 : 38,
      marginBottomPx: 0,
    });
  });

  return items;
}

function makePage(pageNumber: number, items: A4FlowItem[]): A4Page {
  return {
    pageNumber,
    pageNumberThai: pageNumber === 1 ? "" : toThaiDigits(String(pageNumber)),
    items,
  };
}

/**
 * Paginates official decision flow items onto exact A4 sheets.
 * - Top margins collapse at the start of a new page (matching Word).
 * - Long Thai paragraphs split cleanly across page boundaries on word boundaries
 *   with flush-left continuation on the next page and orphan protection (< 2 lines).
 * - Commissioner signature blocks stay intact (cantSplit) per official layout.
 */
export function paginateFlowItems(
  initialItems: A4FlowItem[],
  measurer: A4Measurer,
  pageCapacityPx: number = A4_USABLE_FLOW_HEIGHT,
): A4Page[] {
  const queue: A4FlowItem[] = [...initialItems];
  const pages: A4Page[] = [];
  let currentItems: A4FlowItem[] = [];
  let usedHeight = 0;

  const commitPage = () => {
    if (currentItems.length === 0) return;
    pages.push(makePage(pages.length + 1, currentItems));
    currentItems = [];
    usedHeight = 0;
  };

  let guardSteps = 0;
  const maxSteps = Math.max(200, initialItems.length * 40);

  while (queue.length > 0 && guardSteps < maxSteps) {
    guardSteps += 1;
    const item = queue.shift()!;
    const isPageStart = currentItems.length === 0;
    const topGap = isPageStart ? 0 : item.marginTopPx;
    const adjustedItem: A4FlowItem =
      topGap === item.marginTopPx ? item : { ...item, marginTopPx: 0 };

    const boxHeight = Math.max(0, measurer.measureItemHeight(adjustedItem));

    // Prevent pendingHeader banner from stranding alone at bottom of a page
    if (
      adjustedItem.kind === "pendingHeader" &&
      !isPageStart &&
      usedHeight + topGap + boxHeight + A4_LINE_HEIGHT_PX * 2 > pageCapacityPx
    ) {
      commitPage();
      queue.unshift(item);
      continue;
    }

    if (usedHeight + topGap + boxHeight <= pageCapacityPx) {
      currentItems.push(adjustedItem);
      usedHeight += topGap + boxHeight + adjustedItem.marginBottomPx;
      continue;
    }

    // Overflow: handle splittable Thai text paragraphs
    if (adjustedItem.kind === "paragraph" || adjustedItem.kind === "pendingParagraph") {
      const availableH = pageCapacityPx - usedHeight - topGap;
      const lineH = adjustedItem.kind === "pendingParagraph" ? 28 : A4_LINE_HEIGHT_PX;

      // Orphan guard: if fewer than 2 lines remain on a non-empty page, move whole paragraph to next page
      if (!isPageStart && availableH < lineH * 2) {
        commitPage();
        queue.unshift(item);
        continue;
      }

      const tokens = segmentThaiForPagination(adjustedItem.text);
      if (tokens.length <= 1) {
        if (!isPageStart) {
          commitPage();
          queue.unshift(item);
          continue;
        }
        // Single huge token on empty page — place without looping
        currentItems.push(adjustedItem);
        usedHeight += boxHeight + adjustedItem.marginBottomPx;
        continue;
      }

      const isPending = adjustedItem.kind === "pendingParagraph";
      let lo = 1;
      let hi = tokens.length - 1;
      let bestK = 0;

      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const candidate = tokens.slice(0, mid).join("").trimEnd();
        const h = measurer.measureTextHeight(candidate, {
          continued: adjustedItem.continued,
          pending: isPending,
        });
        if (h <= availableH) {
          bestK = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }

      if (bestK === 0) {
        if (!isPageStart) {
          commitPage();
          queue.unshift(item);
          continue;
        }
        // Fallback: force at least 1 token on empty page to guarantee termination
        bestK = 1;
      }

      const headText = tokens.slice(0, bestK).join("").trimEnd();
      const tailText = tokens.slice(bestK).join("").trimStart();

      if (!tailText) {
        currentItems.push(adjustedItem);
        usedHeight += topGap + boxHeight + adjustedItem.marginBottomPx;
        continue;
      }

      // Only apply text-align-last: justify when next token isn't an abnormally long unbroken string
      const nextTokenLen = (tokens[bestK] || "").trim().length;
      const justifyLastLine = nextTokenLen > 0 && nextTokenLen <= 24;

      if (adjustedItem.kind === "paragraph") {
        currentItems.push({
          ...adjustedItem,
          text: headText,
          splitAfter: true,
          justifyLastLine,
          marginBottomPx: 0,
        });
        commitPage();
        queue.unshift({
          kind: "paragraph",
          key: `${adjustedItem.key}_c${guardSteps}`,
          text: tailText,
          continued: true,
          splitAfter: false,
          marginTopPx: 0,
          marginBottomPx: item.marginBottomPx,
        });
      } else {
        currentItems.push({
          ...adjustedItem,
          text: headText,
          splitAfter: true,
          justifyLastLine,
          isLastInBlock: false,
          marginBottomPx: 0,
        });
        commitPage();
        queue.unshift({
          kind: "pendingParagraph",
          key: `${adjustedItem.key}_c${guardSteps}`,
          text: tailText,
          continued: true,
          splitAfter: false,
          isLastInBlock: adjustedItem.isLastInBlock,
          marginTopPx: 0,
          marginBottomPx: item.marginBottomPx,
        });
      }
      continue;
    }

    // Atomic item (header, emptyNotice, verdictBox, signature): move intact to next page if current has content
    if (!isPageStart) {
      commitPage();
      queue.unshift(item);
      continue;
    }

    // Already at top of empty page — place intact
    currentItems.push(adjustedItem);
    usedHeight += boxHeight + adjustedItem.marginBottomPx;
  }

  commitPage();

  if (pages.length === 0) {
    pages.push(makePage(1, initialItems));
  }

  return pages;
}

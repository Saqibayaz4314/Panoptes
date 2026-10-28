/**
 * Feature 4 (f4-02) — minimal zero-dependency PDF writer (PDF 1.4).
 *
 * Emits multi-page PDFs using base-14 fonts (Helvetica / Helvetica-Bold),
 * filled rectangles, thin separator lines, and left-aligned text. Content
 * streams are Flate-compressed via node:zlib (a runtime builtin — no npm
 * dependency). This is intentionally SMALL: enough for a clean executive
 * report on Vercel serverless without pulling in a heavy PDF library.
 *
 * Layout model: the writer owns a list of content streams (one per page).
 * `newPage()` starts a fresh stream; everything appended after it lands on
 * that page. Callers track their own y-cursor.
 *
 * PDF coordinate space: origin bottom-left, y grows upward.
 */

import { deflateSync } from "node:zlib";

export const PAGE_WIDTH = 595.28; // A4
export const PAGE_HEIGHT = 841.89;

export interface PdfTextOptions {
  bold?: boolean;
  size?: number;
  color?: [number, number, number]; // RGB, 0..1
}

/** Round to 2 decimals (compact content streams). */
function fmt(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/**
 * PDF literal strings use StandardEncoding with the base-14 fonts: escape
 * backslash/parens, collapse newlines, and replace anything outside
 * printable ASCII with "?" (emoji/typographic chars would render as garbage).
 */
export function escapePdfText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/\r?\n/g, " ")
    .replace(/[^\x20-\x7E]/g, "?");
}

export class PdfWriter {
  private pages: string[][] = [[]];

  private get current(): string[] {
    return this.pages[this.pages.length - 1];
  }

  /** Start a fresh page; subsequent drawing lands on it. */
  newPage(): void {
    this.pages.push([]);
  }

  get pageCount(): number {
    return this.pages.length;
  }

  /** Draw left-aligned text. (x, y) is the baseline start. */
  text(x: number, y: number, value: string, opts: PdfTextOptions = {}): void {
    const size = opts.size ?? 11;
    const font = opts.bold ? "/F2" : "/F1";
    const [r, g, b] = opts.color ?? [0.12, 0.16, 0.22];
    this.current.push(
      `BT ${font} ${fmt(size)} Tf ${fmt(r)} ${fmt(g)} ${fmt(b)} rg ` +
        `1 0 0 1 ${fmt(x)} ${fmt(y)} Tm (${escapePdfText(value)}) Tj ET`
    );
  }

  /** Filled rectangle (y is the BOTTOM edge). */
  rect(
    x: number,
    y: number,
    w: number,
    h: number,
    color: [number, number, number]
  ): void {
    const [r, g, b] = color;
    this.current.push(
      `${fmt(r)} ${fmt(g)} ${fmt(b)} rg ${fmt(x)} ${fmt(y)} ${fmt(w)} ${fmt(h)} re f`
    );
  }

  /** Thin separator line in light gray. */
  line(x1: number, y1: number, x2: number, y2: number): void {
    this.current.push(
      `0.88 0.9 0.93 RG ${fmt(x1)} ${fmt(y1)} m ${fmt(x2)} ${fmt(y2)} l S`
    );
  }

  build(): Buffer {
    const pageCount = this.pages.length;

    // Object numbering:
    //   1             catalog
    //   2             pages
    //   3..2+N        page objects
    //   (3+N)..(2+2N) content streams
    //   3+2N          font F1 (Helvetica)
    //   4+2N          font F2 (Helvetica-Bold)
    const contentStart = 2 + pageCount + 1;
    const font1Num = 2 + pageCount * 2 + 1;
    const font2Num = font1Num + 1;

    const defs: Buffer[] = [];

    const kidList = Array.from(
      { length: pageCount },
      (_, i) => `${3 + i} 0 R`
    ).join(" ");
    defs.push(
      Buffer.from(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`, "ascii")
    );
    defs.push(
      Buffer.from(
        `2 0 obj\n<< /Type /Pages /Kids [${kidList}] /Count ${pageCount} >>\nendobj\n`,
        "ascii"
      )
    );

    for (let i = 0; i < pageCount; i++) {
      const contentNum = contentStart + i;
      defs.push(
        Buffer.from(
          `${3 + i} 0 obj\n` +
            `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] ` +
            `/Resources << /Font << /F1 ${font1Num} 0 R /F2 ${font2Num} 0 R >> >> ` +
            `/Contents ${contentNum} 0 R >>\nendobj\n`,
          "ascii"
        )
      );
    }

    for (let i = 0; i < pageCount; i++) {
      const stream = deflateSync(
        Buffer.from(this.pages[i].join("\n"), "ascii")
      );
      // ONE defs entry per object: push() adds each argument separately,
      // which would corrupt the xref table with phantom offsets.
      defs.push(
        Buffer.concat([
          Buffer.from(
            `${contentStart + i} 0 obj\n` +
              `<< /Length ${stream.length} /Filter /FlateDecode >>\nstream\n`,
            "ascii"
          ),
          stream,
          Buffer.from(`\nendstream\nendobj\n`, "ascii"),
        ])
      );
    }

    defs.push(
      Buffer.from(
        `${font1Num} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`,
        "ascii"
      )
    );
    defs.push(
      Buffer.from(
        `${font2Num} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n`,
        "ascii"
      )
    );

    // Assemble body and record byte offsets for the xref table.
    const parts: Buffer[] = [Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "binary")];
    const offsets: number[] = [];
    let cursor = parts[0].length;
    for (const def of defs) {
      offsets.push(cursor);
      cursor += def.length;
      parts.push(def);
    }

    const objectCount = defs.length;
    const xrefStart = cursor;
    let xref = `xref\n0 ${objectCount + 1}\n0000000000 65535 f \n`;
    for (const off of offsets) {
      xref += `${String(off).padStart(10, "0")} 00000 n \n`;
    }
    xref +=
      `trailer\n<< /Size ${objectCount + 1} /Root 1 0 R >>\n` +
      `startxref\n${xrefStart}\n%%EOF\n`;
    parts.push(Buffer.from(xref, "ascii"));

    return Buffer.concat(parts);
  }
}

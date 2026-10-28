/**
 * Feature 4 (f4-02) — zero-dependency PDF writer, structure tests.
 *
 * A PDF is valid only when its cross-reference table points at real object
 * headers, the trailer resolves the catalog, and every content stream
 * inflates back to the drawing ops. These tests assert exactly that.
 */

import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { PdfWriter, escapePdfText } from "@/lib/reports/pdfWriter";

/** Collect every `stream\n...\nendstream` payload, inflated to text. */
function contentStreams(pdf: Buffer): string[] {
  const s = pdf.toString("latin1");
  const out: string[] = [];
  const re = /stream\n([\s\S]*?)\nendstream/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    out.push(inflateSync(Buffer.from(m[1], "latin1")).toString("latin1"));
  }
  return out;
}

function xrefOffsets(pdf: Buffer): number[] {
  const s = pdf.toString("latin1");
  const start = Number(/startxref\n(\d+)/.exec(s)?.[1]);
  const table = s.slice(start);
  const offsets: number[] = [];
  for (const line of table.split("\n")) {
    const m = /^(\d{10}) 00000 n/.exec(line);
    if (m) offsets.push(Number(m[1]));
  }
  return offsets;
}

describe("PdfWriter", () => {
  it("emits a structurally valid single-page PDF", () => {
    const w = new PdfWriter();
    w.text(48, 800, "Hello (world) \\ backslash");
    w.rect(0, 0, 595.28, 80, [0.1, 0.2, 0.3]);
    w.line(48, 100, 400, 100);

    const pdf = w.build();

    expect(pdf.subarray(0, 8).toString("ascii")).toBe("%PDF-1.4");
    expect(pdf.toString("latin1").trimEnd().endsWith("%%EOF")).toBe(true);

    // Every xref entry must land on a real object header.
    const offsets = xrefOffsets(pdf);
    expect(offsets.length).toBe(6); // catalog, pages, page, content, F1, F2
    offsets.forEach((off, i) => {
      expect(pdf.subarray(off, off + 12).toString("latin1")).toContain(
        `${i + 1} 0 obj`
      );
    });

    // The trailer resolves the catalog as the root object.
    const s = pdf.toString("latin1");
    expect(s).toContain("/Root 1 0 R");
    expect(s).toContain("/Size 7");

    // Content stream inflates to the drawing ops.
    const [content] = contentStreams(pdf);
    expect(content).toContain("/F1 11 Tf");
    expect(content).toContain("(Hello \\(world\\) \\\\ backslash) Tj");
    expect(content).toContain("0.1 0.2 0.3 rg 0 0 595.28 80 re f");
    expect(content).toContain("400 100 l S");
  });

  it("emits one page object + content stream per page", () => {
    const w = new PdfWriter();
    w.text(48, 800, "page one");
    w.newPage();
    w.text(48, 800, "page two");
    w.newPage();
    w.text(48, 800, "page three");

    const pdf = w.build();
    const s = pdf.toString("latin1");

    expect(w.pageCount).toBe(3);
    expect(s).toContain("/Count 3");
    expect(s).toContain("/Kids [3 0 R 4 0 R 5 0 R]");
    expect(s).toContain("/Size 11"); // 3 pages + 3 streams + 2 fonts + 2 core

    const streams = contentStreams(pdf);
    expect(streams).toHaveLength(3);
    expect(streams[0]).toContain("(page one) Tj");
    expect(streams[1]).toContain("(page two) Tj");
    expect(streams[2]).toContain("(page three) Tj");

    const offsets = xrefOffsets(pdf);
    expect(offsets.length).toBe(10);
    offsets.forEach((off, i) => {
      expect(pdf.subarray(off, off + 12).toString("latin1")).toContain(
        `${i + 1} 0 obj`
      );
    });
  });

  it("uses the bold font for bold text", () => {
    const w = new PdfWriter();
    w.text(0, 0, "bold", { bold: true, size: 14 });

    const [content] = contentStreams(w.build());
    expect(content).toContain("/F2 14 Tf");
  });
});

describe("escapePdfText", () => {
  it("escapes parentheses, backslashes and newlines", () => {
    expect(escapePdfText("a (b) c")).toBe("a \\(b\\) c");
    expect(escapePdfText("back\\slash")).toBe("back\\\\slash");
    expect(escapePdfText("line1\nline2")).toBe("line1 line2");
  });

  it("replaces non-ASCII characters (emoji, typographic)", () => {
    expect(escapePdfText("1000")).toBe("1000");
    expect(escapePdfText("savings")).toBe("savings");
    expect(escapePdfText("caf\u00E9")).toBe("caf?"); // é is not printable ASCII
    expect(escapePdfText("\u20B9")).toBe("?");
    expect(escapePdfText("\u2601")).toBe("?");
  });
});

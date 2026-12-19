import { HTMLElement, parse as parseHtml } from "node-html-parser";

/**
 * Document parsing for the knowledge base (docs/ARCHITECTURE.md §10). Every format becomes a
 * flat list of heading and text blocks with page numbers where the format has pages; the
 * chunker then follows the headings and clause numbers.
 */

export type Block =
  | { kind: "heading"; level: number; text: string; page: number | null }
  | { kind: "text"; text: string; page: number | null };

export interface ParsedDocument {
  blocks: Block[];
  pageCount: number | null;
}

export const SUPPORTED_TYPES = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "text/html": "html",
  "text/plain": "text",
  "text/markdown": "text",
} as const;
export type SupportedKind = (typeof SUPPORTED_TYPES)[keyof typeof SUPPORTED_TYPES];

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

export class UnsupportedDocumentError extends Error {}

export function kindOf(mimeType: string, fileName: string): SupportedKind {
  const byMime = SUPPORTED_TYPES[mimeType.split(";")[0]!.trim() as keyof typeof SUPPORTED_TYPES];
  if (byMime) return byMime;
  const ext = fileName.toLowerCase().split(".").pop();
  if (ext === "pdf") return "pdf";
  if (ext === "docx") return "docx";
  if (ext === "html" || ext === "htm") return "html";
  if (ext === "txt" || ext === "md") return "text";
  throw new UnsupportedDocumentError(`Unsupported file type: ${mimeType || fileName}`);
}

export async function parseDocument(bytes: Uint8Array, mimeType: string, fileName: string): Promise<ParsedDocument> {
  switch (kindOf(mimeType, fileName)) {
    case "pdf":
      return parsePdf(bytes);
    case "docx":
      return parseDocx(bytes);
    case "html":
      return { blocks: htmlBlocks(new TextDecoder().decode(bytes)), pageCount: null };
    case "text":
      return { blocks: textBlocks(new TextDecoder().decode(bytes), null), pageCount: null };
  }
}

// ---------------------------------------------------------------------------------------------
// Headings from numbering: "3.3.8 IT Incident Management", "المادة الخامسة", "## Scope".

const NUMBERED = /^((?:\d+|[\u0660-\u0669]+)(?:[.\u066B](?:\d+|[\u0660-\u0669]+)){0,4})[.)]?\s+(\S.{1,150})$/u;
const ARABIC_SECTION = /^(الباب|الفصل|المادة|القسم|الجزء|الملحق)\s+\S.{0,80}$/u;
const MARKDOWN = /^(#{1,6})\s+(.+)$/;
const SENTENCE_END = /[.:;،؛]$/u;

/** Returns the heading level of a line, or null when it reads like body text. */
export function headingLevel(line: string): number | null {
  const text = line.trim();
  if (!text || text.length > 160) return null;
  const md = MARKDOWN.exec(text);
  if (md) return md[1]!.length;
  const numbered = NUMBERED.exec(text);
  if (numbered) {
    const parts = numbered[1]!.split(/[.\u066B]/).length;
    // "1. The bank shall …" is a list item, not a heading: single numbers must be short and unpunctuated.
    if (parts === 1 && (text.length > 80 || SENTENCE_END.test(text))) return null;
    if (parts > 1 && /[.;،؛]$/u.test(text)) return null;
    return parts;
  }
  if (ARABIC_SECTION.test(text) && !SENTENCE_END.test(text)) return 1;
  return null;
}

function cleanHeading(line: string): string {
  return line.trim().replace(MARKDOWN, "$2").trim();
}

/** Lines to blocks: blank lines separate paragraphs; heading-like lines become headings. */
export function textBlocks(text: string, page: number | null): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    const joined = para.join(" ").replace(/\s+/g, " ").trim();
    if (joined) blocks.push({ kind: "text", text: joined, page });
    para = [];
  };
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    const level = headingLevel(line);
    if (level != null) {
      flush();
      blocks.push({ kind: "heading", level, text: cleanHeading(line), page });
    } else if (/^[-•*·▪]\s+/u.test(line)) {
      flush();
      para.push(line.replace(/^[-•*·▪]\s+/u, "- "));
      flush();
    } else para.push(line);
  }
  flush();
  return blocks;
}

// ---------------------------------------------------------------------------------------------
// PDF (unpdf, a pdf.js build that runs in Node without native code)

async function parsePdf(bytes: Uint8Array): Promise<ParsedDocument> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  const blocks = text.flatMap((pageText, i) => textBlocks(pageText, i + 1));
  return { blocks, pageCount: totalPages };
}

// ---------------------------------------------------------------------------------------------
// DOCX (mammoth → semantic HTML) and HTML

async function parseDocx(bytes: Uint8Array): Promise<ParsedDocument> {
  const mammoth = await import("mammoth");
  const { value } = await mammoth.default.convertToHtml({ buffer: Buffer.from(bytes) });
  return { blocks: htmlBlocks(value), pageCount: null };
}

const BLOCK_SELECTOR = "h1,h2,h3,h4,h5,h6,p,li,pre,blockquote,td,th,dt,dd";
const DROP_SELECTOR = "script,style,noscript,nav,header,footer,aside,form,svg,template";

export function htmlBlocks(html: string): Block[] {
  const root = parseHtml(html, { blockTextElements: { script: false, style: false, pre: true } });
  for (const el of root.querySelectorAll(DROP_SELECTOR)) el.remove();
  const main = root.querySelector("main, article, [role=main]") ?? root;
  const blocks: Block[] = [];
  for (const el of main.querySelectorAll(BLOCK_SELECTOR)) {
    if (hasBlockAncestor(el)) continue;
    const text = el.textContent.replace(/\s+/g, " ").trim();
    if (!text) continue;
    const tag = el.tagName.toLowerCase();
    if (/^h[1-6]$/.test(tag)) blocks.push({ kind: "heading", level: Number(tag[1]), text, page: null });
    else {
      const level = tag === "p" ? headingLevel(text) : null;
      if (level != null) blocks.push({ kind: "heading", level, text, page: null });
      else blocks.push({ kind: "text", text: tag === "li" ? `- ${text}` : text, page: null });
    }
  }
  return blocks;
}

function hasBlockAncestor(el: HTMLElement): boolean {
  let parent = el.parentNode;
  while (parent && parent instanceof HTMLElement) {
    if (parent.tagName && /^(H[1-6]|P|LI|PRE|BLOCKQUOTE|TD|TH|DT|DD)$/.test(parent.tagName)) return true;
    parent = parent.parentNode;
  }
  return false;
}

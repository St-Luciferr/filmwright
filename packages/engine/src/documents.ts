import { execFile } from "node:child_process";
import fsp from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { inflateRawSync } from "node:zlib";
import { childEnv } from "./env";

/**
 * The words in a script or plan somebody attached.
 *
 * A run reads plain text, so a Word or PDF file is turned into it once, when it
 * is added. A file that cannot be read is then refused in the form, not found
 * out in the middle of a paid run.
 */
const run = promisify(execFile);

/** About 30,000 words: more than any one video uses, and still readable in one session. */
export const MAX_DOC_CHARS = 200_000;
export const MAX_DOC_BYTES = 20_000_000;
const MAX_XML = 50_000_000;

/** Why a file cannot be used, in words for the person. */
export class Unreadable extends Error {}

function decode(bytes: Buffer): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Saved by an older Windows program.
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** One file out of a zip, or null when it is not in there. */
function unzipped(zip: Buffer, name: string): Buffer | null {
  const end = zip.lastIndexOf(Buffer.from("PK\x05\x06", "latin1"));
  if (end < 0) return null;
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0 && zip.readUInt32LE(at) === 0x02014b50; left--) {
    const nameLength = zip.readUInt16LE(at + 28);
    if (zip.toString("utf8", at + 46, at + 46 + nameLength) === name) {
      const from = zip.readUInt32LE(at + 42);
      const start = from + 30 + zip.readUInt16LE(from + 26) + zip.readUInt16LE(from + 28);
      const body = zip.subarray(start, start + zip.readUInt32LE(at + 20));
      return zip.readUInt16LE(at + 10) === 0 ? body : inflateRawSync(body, { maxOutputLength: MAX_XML });
    }
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return null;
}

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescape = (s: string): string =>
  s.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi, (all, hex?: string, dec?: string, named?: string) => {
    if (named) return ENTITY[named.toLowerCase()]!;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

/**
 * A Word document's words, with its headings, and each table row on one line:
 * a shot list is usually a table. Deleted text and comments are not in it.
 */
function wordText(xml: string): string {
  let out = "";
  let cell = 0;
  let old = 0;
  for (const [tag, text] of xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<[^>]+>/g)) {
    // Drawings are there twice, the second time for old versions of Word.
    if (tag.startsWith("<mc:Fallback")) old += tag.endsWith("/>") ? 0 : 1;
    else if (tag === "</mc:Fallback>") old--;
    else if (old > 0) continue;
    else if (text !== undefined) out += unescape(text);
    else if (/^<w:pStyle [^>]*w:val="(?:Title|Heading ?1)"/i.test(tag)) out += "# ";
    else if (/^<w:pStyle [^>]*w:val="Heading/i.test(tag)) out += "## ";
    else if (tag === "<w:tab/>") out += "\t";
    else if (/^<w:(?:br|cr)\b/.test(tag)) out += cell ? " " : "\n";
    else if (tag === "</w:p>") out += cell ? " " : "\n";
    else if (/^<w:tc[ >]/.test(tag)) cell++;
    else if (tag === "</w:tc>") {
      cell--;
      out = `${out.trimEnd()} | `;
    } else if (tag === "</w:tr>") out = `${out.replace(/[ |]+$/, "")}\n`;
  }
  return out;
}

async function pdfText(file: string): Promise<string> {
  try {
    const { stdout } = await run("pdftotext", ["-q", "-enc", "UTF-8", "-nopgbrk", file, "-"], {
      timeout: 60_000,
      maxBuffer: MAX_XML,
      env: childEnv(),
    });
    return stdout;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Unreadable("Reading a PDF needs pdftotext, from Poppler, which is not installed here. Save it as Word or plain text instead.");
    }
    throw new Unreadable("That PDF could not be opened. If it has a password, save a copy without one.");
  }
}

export async function documentText(file: string): Promise<string> {
  const ext = path.extname(file).toLowerCase();
  let text: string;
  if (ext === ".pdf") text = await pdfText(file);
  else if (ext === ".docx") {
    let xml: Buffer | null = null;
    try {
      xml = unzipped(await fsp.readFile(file), "word/document.xml");
    } catch {
      // Cut short or damaged: the same answer as a file that is not Word at all.
    }
    if (!xml) throw new Unreadable("That is not a Word document this can open. Save it again as .docx, or as plain text.");
    text = wordText(xml.toString("utf8"));
  } else {
    text = decode(await fsp.readFile(file));
    if (text.includes("\0")) throw new Unreadable("That is not a text file.");
  }
  text = text.replace(/\r\n?/g, "\n").replace(/[ \t]+$/gm, "").replace(/\n{4,}/g, "\n\n\n").trim();
  if (!text) {
    throw new Unreadable(ext === ".pdf" ? "There is no text in that PDF: its pages are pictures. Attach the text instead." : "There is no text in that file.");
  }
  if (text.length > MAX_DOC_CHARS) {
    throw new Unreadable(`That is ${text.length.toLocaleString("en")} characters of text, and one file can have ${MAX_DOC_CHARS.toLocaleString("en")}. Attach only the part this video is about.`);
  }
  return text;
}

/** Counted by the language's own rules, since some do not put spaces between words. */
export function countWords(text: string): number {
  let n = 0;
  for (const part of new Intl.Segmenter(undefined, { granularity: "word" }).segment(text)) if (part.isWordLike) n++;
  return n;
}

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { extractText, getDocumentProxy } from "unpdf";
import { AppConfig } from "./config.ts";
import {
  computeSha256,
  normalizeWhitespace,
  resolveSafeChildPath,
  sanitizeFilename,
  validateUploadedFile,
} from "./helpers.ts";

export class DocumentProcessingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DocumentProcessingError";
  }
}

export interface ChunkMetadata {
  document_id: string;
  filename: string;
  file_type: "pdf" | "txt";
  file_hash: string;
  page: number; // 1-based for PDF, -1 for TXT
  chunk_index: number;
  uploaded_at: string;
}

export interface DocumentChunk {
  chunk_id: string;
  text: string;
  metadata: ChunkMetadata;
}

export interface ProcessedDocument {
  document_id: string;
  filename: string;
  file_type: "pdf" | "txt";
  file_hash: string;
  file_size: number;
  page_count: number | null;
  chunks: DocumentChunk[];
  uploaded_at: string;
}

/**
 * Extract readable text from each page of a PDF document using unpdf.
 */
export async function extractPdfPages(
  fileBytes: Buffer,
  filename: string
): Promise<{ pages: Array<[number, string]>; totalPages: number }> {
  const uint8 = new Uint8Array(fileBytes.buffer, fileBytes.byteOffset, fileBytes.byteLength).slice();

  let pdf;
  try {
    pdf = await getDocumentProxy(uint8);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes("password")) {
      throw new DocumentProcessingError(
        `PDF '${filename}' is password-protected and cannot be processed.`
      );
    }
    throw new DocumentProcessingError(
      `Could not read PDF '${filename}'. The file may be corrupted or encrypted.`
    );
  }

  let extraction;
  try {
    extraction = await extractText(pdf, { mergePages: false });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new DocumentProcessingError(
      `Failed extracting text from '${filename}': ${msg}`
    );
  }

  const totalPages = extraction.totalPages;
  if (!totalPages || totalPages <= 0) {
    throw new DocumentProcessingError(`PDF '${filename}' contains no pages.`);
  }

  const pages: Array<[number, string]> = [];
  for (let i = 0; i < extraction.text.length; i += 1) {
    const cleaned = normalizeWhitespace(extraction.text[i] || "");
    if (cleaned) {
      pages.push([i + 1, cleaned]);
    }
  }

  if (pages.length === 0) {
    throw new DocumentProcessingError(
      `No readable text was found in '${filename}'. It may be a scanned/image-only PDF.`
    );
  }

  return { pages, totalPages };
}

/**
 * Decode plain-text bytes safely with UTF-8 fallback to Latin-1.
 */
export function extractTxtContent(fileBytes: Buffer, filename: string): string {
  let raw: string;
  try {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    raw = decoder.decode(fileBytes);
  } catch {
    try {
      raw = fileBytes.toString("latin1");
    } catch {
      throw new DocumentProcessingError(`Unable to decode text file '${filename}'.`);
    }
  }

  // Strip UTF-8 BOM if present
  if (raw.charCodeAt(0) === 0xfeff) {
    raw = raw.slice(1);
  }

  const cleaned = normalizeWhitespace(raw);
  if (!cleaned) {
    throw new DocumentProcessingError(`Text file '${filename}' contains no readable text.`);
  }
  return cleaned;
}

/**
 * Extract full plain text from an uploaded PDF or TXT file (reused by both modules).
 */
export async function extractFullDocumentText(
  filename: string,
  fileBytes: Buffer
): Promise<{ safeName: string; fileType: "pdf" | "txt"; text: string; pageCount: number | null }> {
  const safeName = sanitizeFilename(filename);
  const check = validateUploadedFile(safeName, fileBytes, AppConfig.maxFileSizeMb, AppConfig.allowedExtensions);
  if (!check.valid) {
    throw new DocumentProcessingError(check.error);
  }

  const ext = path.extname(safeName).toLowerCase().slice(1);
  if (ext === "pdf") {
    const { pages, totalPages } = await extractPdfPages(fileBytes, safeName);
    const merged = pages
      .map(([pageNum, pageText]) => (pages.length > 1 ? `--- Page ${pageNum} ---\n${pageText}` : pageText))
      .join("\n\n");
    return { safeName, fileType: "pdf", text: merged, pageCount: totalPages };
  }

  const txt = extractTxtContent(fileBytes, safeName);
  return { safeName, fileType: "txt", text: txt, pageCount: null };
}

/**
 * Merge small splits together up to chunkSize with trailing chunkOverlap.
 */
function mergeSplits(
  splits: string[],
  separator: string,
  chunkSize: number,
  chunkOverlap: number
): string[] {
  const docs: string[] = [];
  const current: string[] = [];
  let total = 0;
  const sepLen = separator.length;

  for (const piece of splits) {
    const len = piece.length;
    if (total + len + (current.length > 0 ? sepLen : 0) > chunkSize) {
      if (current.length > 0) {
        const doc = current.join(separator).trim();
        if (doc) docs.push(doc);
        while (
          total > chunkOverlap ||
          (total + len + (current.length > 0 ? sepLen : 0) > chunkSize && total > 0)
        ) {
          const removed = current.shift();
          if (!removed) break;
          total -= removed.length + (current.length > 0 ? sepLen : 0);
        }
      }
    }
    current.push(piece);
    total += len + (current.length > 1 ? sepLen : 0);
  }

  if (current.length > 0) {
    const doc = current.join(separator).trim();
    if (doc) docs.push(doc);
  }

  return docs;
}

function recursiveSplit(
  text: string,
  separators: string[],
  chunkSize: number,
  chunkOverlap: number
): string[] {
  const finalChunks: string[] = [];
  let separator = separators[separators.length - 1] ?? "";
  let remainingSeparators: string[] = [];

  for (let i = 0; i < separators.length; i += 1) {
    const sep = separators[i];
    if (sep === "") {
      separator = "";
      remainingSeparators = [];
      break;
    }
    if (text.includes(sep)) {
      separator = sep;
      remainingSeparators = separators.slice(i + 1);
      break;
    }
  }

  const splits = separator === "" ? Array.from(text) : text.split(separator);
  const goodSplits: string[] = [];

  for (const s of splits) {
    if (s.length < chunkSize) {
      goodSplits.push(s);
    } else {
      if (goodSplits.length > 0) {
        finalChunks.push(...mergeSplits(goodSplits, separator, chunkSize, chunkOverlap));
        goodSplits.length = 0;
      }
      if (remainingSeparators.length === 0) {
        // Hard slice fallback preserving overlap
        const step = Math.max(1, chunkSize - chunkOverlap);
        for (let start = 0; start < s.length; start += step) {
          const slice = s.slice(start, start + chunkSize).trim();
          if (slice) finalChunks.push(slice);
          if (start + chunkSize >= s.length) break;
        }
      } else {
        finalChunks.push(...recursiveSplit(s, remainingSeparators, chunkSize, chunkOverlap));
      }
    }
  }

  if (goodSplits.length > 0) {
    finalChunks.push(...mergeSplits(goodSplits, separator, chunkSize, chunkOverlap));
  }

  return finalChunks;
}

/**
 * Split text into overlapping chunks matching LangChain's RecursiveCharacterTextSplitter behavior.
 */
export function splitTextRecursively(
  text: string,
  chunkSize: number = AppConfig.chunkSize,
  chunkOverlap: number = AppConfig.chunkOverlap
): string[] {
  if (!Number.isFinite(chunkSize) || chunkSize <= 0) {
    throw new Error("chunk_size must be greater than zero.");
  }
  if (!Number.isFinite(chunkOverlap) || chunkOverlap < 0 || chunkOverlap >= chunkSize) {
    throw new Error("chunk_overlap must be >= 0 and smaller than chunk_size.");
  }

  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= chunkSize) return [trimmed];

  const separators = ["\n\n", "\n", ". ", " ", ""];
  return recursiveSplit(trimmed, separators, chunkSize, chunkOverlap)
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length > 0);
}

/**
 * Validate, extract, optionally persist, and recursively chunk an uploaded PDF or TXT file.
 */
export async function processDocument(options: {
  filename: string;
  fileBytes: Buffer;
  chunkSize?: number;
  chunkOverlap?: number;
  saveToDisk?: boolean;
}): Promise<ProcessedDocument> {
  const {
    filename,
    fileBytes,
    chunkSize = AppConfig.chunkSize,
    chunkOverlap = AppConfig.chunkOverlap,
    saveToDisk = true,
  } = options;

  const safeName = sanitizeFilename(filename);
  const check = validateUploadedFile(
    safeName,
    fileBytes,
    AppConfig.maxFileSizeMb,
    AppConfig.allowedExtensions
  );
  if (!check.valid) {
    throw new DocumentProcessingError(check.error);
  }

  const ext = path.extname(safeName).toLowerCase().slice(1) as "pdf" | "txt";
  const fileHash = computeSha256(fileBytes);
  const documentId = `doc_${fileHash.slice(0, 12)}`;
  const uploadedAt = new Date().toISOString();

  const chunks: DocumentChunk[] = [];
  const seenIds = new Set<string>();
  let chunkIndex = 0;
  let pageCount: number | null = null;

  if (ext === "pdf") {
    const extracted = await extractPdfPages(fileBytes, safeName);
    pageCount = extracted.totalPages;
    for (const [pageNum, pageText] of extracted.pages) {
      const pageChunks = splitTextRecursively(pageText, chunkSize, chunkOverlap);
      for (const rawChunk of pageChunks) {
        const chunkText = rawChunk.trim();
        if (!chunkText) continue;
        const suffix = crypto.randomBytes(3).toString("hex");
        const chunkId = `${documentId}_p${pageNum}_c${chunkIndex}_${suffix}`;
        if (seenIds.has(chunkId)) {
          throw new DocumentProcessingError(`Duplicate chunk ID generated: ${chunkId}`);
        }
        seenIds.add(chunkId);
        chunks.push({
          chunk_id: chunkId,
          text: chunkText,
          metadata: {
            document_id: documentId,
            filename: safeName,
            file_type: "pdf",
            file_hash: fileHash,
            page: pageNum,
            chunk_index: chunkIndex,
            uploaded_at: uploadedAt,
          },
        });
        chunkIndex += 1;
      }
    }
  } else {
    const txtContent = extractTxtContent(fileBytes, safeName);
    const txtChunks = splitTextRecursively(txtContent, chunkSize, chunkOverlap);
    for (const rawChunk of txtChunks) {
      const chunkText = rawChunk.trim();
      if (!chunkText) continue;
      const suffix = crypto.randomBytes(3).toString("hex");
      const chunkId = `${documentId}_c${chunkIndex}_${suffix}`;
      if (seenIds.has(chunkId)) {
        throw new DocumentProcessingError(`Duplicate chunk ID generated: ${chunkId}`);
      }
      seenIds.add(chunkId);
      chunks.push({
        chunk_id: chunkId,
        text: chunkText,
        metadata: {
          document_id: documentId,
          filename: safeName,
          file_type: "txt",
          file_hash: fileHash,
          page: -1,
          chunk_index: chunkIndex,
          uploaded_at: uploadedAt,
        },
      });
      chunkIndex += 1;
    }
  }

  if (chunks.length === 0) {
    throw new DocumentProcessingError(`No text chunks could be created from '${safeName}'.`);
  }

  if (saveToDisk) {
    AppConfig.ensureDirectories();
    const targetPath = resolveSafeChildPath(AppConfig.uploadsDir, `${documentId}_${safeName}`);
    if (targetPath) {
      fs.writeFileSync(targetPath, fileBytes);
    }
  }

  console.info(
    `[DocumentProcessor] '${safeName}' | type=${ext} | pages=${pageCount ?? 1} | chunks=${chunks.length}`
  );

  return {
    document_id: documentId,
    filename: safeName,
    file_type: ext,
    file_hash: fileHash,
    file_size: fileBytes.length,
    page_count: pageCount,
    chunks,
    uploaded_at: uploadedAt,
  };
}

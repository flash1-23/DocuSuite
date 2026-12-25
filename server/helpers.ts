import crypto from "node:crypto";
import path from "node:path";

/**
 * Strip directory components and replace unsafe characters in filenames.
 */
export function sanitizeFilename(filename: string | undefined): string {
  const base = path.basename((filename || "document.txt").replace(/\\/g, "/"));
  const cleaned = base.replace(/[^\w.\- ()]/g, "_").trim();
  if (!cleaned || cleaned === "." || cleaned === "..") {
    return "document.txt";
  }
  return cleaned;
}

/**
 * Compute a SHA-256 hex digest for deduplicating uploaded documents.
 */
export function computeSha256(content: Buffer | Uint8Array): string {
  return crypto.createHash("sha256").update(content).digest("hex");
}

/**
 * Check whether a filename ends with a supported extension.
 */
export function isAllowedExtension(
  filename: string,
  allowedExtensions: readonly string[] = [".pdf", ".txt"]
): boolean {
  const ext = path.extname(filename).toLowerCase();
  return allowedExtensions.some((item) => item.toLowerCase() === ext);
}

/**
 * Validate uploaded file extension, non-empty body, size limits, and PDF magic header.
 */
export function validateUploadedFile(
  filename: string,
  fileBytes: Buffer,
  maxFileSizeMb = 15,
  allowedExtensions: readonly string[] = [".pdf", ".txt"]
): { valid: true } | { valid: false; error: string } {
  if (!filename || !filename.trim()) {
    return { valid: false, error: "Filename is missing." };
  }

  if (!isAllowedExtension(filename, allowedExtensions)) {
    const allowedStr = allowedExtensions.join(", ");
    return {
      valid: false,
      error: `Unsupported file type. Allowed formats: ${allowedStr}.`,
    };
  }

  if (!fileBytes || fileBytes.length === 0) {
    return {
      valid: false,
      error: `'${filename}' is empty and cannot be processed.`,
    };
  }

  const maxBytes = maxFileSizeMb * 1024 * 1024;
  if (fileBytes.length > maxBytes) {
    return {
      valid: false,
      error: `'${filename}' exceeds the maximum allowed size of ${maxFileSizeMb} MB.`,
    };
  }

  const ext = path.extname(filename).toLowerCase();
  if (ext === ".pdf") {
    const header = fileBytes.subarray(0, 5).toString("ascii");
    if (header !== "%PDF-") {
      return {
        valid: false,
        error: `'${filename}' is not a valid PDF document (invalid header).`,
      };
    }
  }

  return { valid: true };
}

/**
 * Clean extracted document text while keeping paragraph boundaries.
 */
export function normalizeWhitespace(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\x00/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Format byte size into a compact human-readable label.
 */
export function formatFileSize(numBytes: number): string {
  if (numBytes < 1024) return `${numBytes} B`;
  if (numBytes < 1024 * 1024) return `${(numBytes / 1024).toFixed(1)} KB`;
  return `${(numBytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Ensure a user question is non-empty and within length limits.
 */
export function validateQuestion(
  question: unknown,
  maxLength = 2000
): { valid: true; cleaned: string } | { valid: false; error: string } {
  if (typeof question !== "string" || !question.trim()) {
    return { valid: false, error: "Please enter a question before submitting." };
  }
  const cleaned = question.trim();
  if (cleaned.length > maxLength) {
    return {
      valid: false,
      error: `Questions must be ${maxLength} characters or fewer.`,
    };
  }
  return { valid: true, cleaned };
}

/**
 * Ensure resolved path remains strictly confined inside baseDir.
 */
export function resolveSafeChildPath(baseDir: string, childName: string): string | null {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, childName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

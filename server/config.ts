import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";

dotenv.config();

const BASE_DIR = path.resolve(process.cwd());

const PLACEHOLDER_KEYS = new Set([
  "",
  "your_gemini_api_key_here",
  "my_gemini_api_key",
  "replace_with_your_api_key",
]);

function parseBoundedInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

export const SUPPORTED_CATEGORIES = ["invoice", "resume"] as const;
export type ExtractionCategory = (typeof SUPPORTED_CATEGORIES)[number];

export const AppConfig = {
  appName: "DocuSuite",
  geminiModel: (process.env.GEMINI_MODEL || "gemini-helium").trim() || "gemini-helium",
  embeddingModel: (process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-2").trim() || "gemini-embedding-2",

  // Module 1: DocuMind AI defaults
  chunkSize: parseBoundedInt(process.env.CHUNK_SIZE, 1000, 300, 3000),
  chunkOverlap: parseBoundedInt(process.env.CHUNK_OVERLAP, 200, 0, 600),
  defaultTopK: parseBoundedInt(process.env.TOP_K_RESULTS, 4, 1, 8),
  maxFileSizeMb: parseBoundedInt(process.env.MAX_FILE_SIZE_MB, 15, 1, 50),
  allowedExtensions: [".pdf", ".txt"] as const,
  notFoundMessage: "I couldn't find this information in the uploaded documents.",

  // Module 2: Structured LLM JSON Extractor defaults
  maxDocumentChars: parseBoundedInt(process.env.MAX_DOCUMENT_CHARS, 25000, 1000, 100000),
  maxValidationRetries: parseBoundedInt(process.env.MAX_VALIDATION_RETRIES, 1, 0, 2),
  supportedCategories: SUPPORTED_CATEGORIES,

  // Local storage paths
  dataDir: path.join(BASE_DIR, "data"),
  uploadsDir: path.join(BASE_DIR, "data", "uploads"),
  vectorStoreFile: path.join(BASE_DIR, "data", "vector_store.json"),
  samplesDir: path.join(BASE_DIR, "data", "samples"),

  // Server runtime
  port: parseBoundedInt(process.env.PORT, 3000, 1, 65535),

  getGeminiApiKey(): string | null {
    const rawKey = (process.env.GEMINI_API_KEY || "").trim();
    if (PLACEHOLDER_KEYS.has(rawKey.toLowerCase())) {
      return null;
    }
    return rawKey;
  },

  hasApiKey(): boolean {
    return this.getGeminiApiKey() !== null;
  },

  ensureDirectories(): void {
    fs.mkdirSync(this.uploadsDir, { recursive: true });
    fs.mkdirSync(this.dataDir, { recursive: true });
  },
} as const;

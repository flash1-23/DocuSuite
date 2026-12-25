import express, { type NextFunction, type Request, type Response } from "express";
import fs from "node:fs";
import multer from "multer";
import path from "node:path";
import { createServer as createViteServer } from "vite";
import { AppConfig, SUPPORTED_CATEGORIES, type ExtractionCategory } from "./server/config.ts";
import {
  DocumentProcessingError,
  extractFullDocumentText,
  processDocument,
} from "./server/documentProcessor.ts";
import { EmbeddingError, EmbeddingService } from "./server/embeddings.ts";
import {
  ExtractionError,
  convertToJson,
  extractInvoice,
  extractResume,
  validateExtractedData,
} from "./server/extractor.ts";
import { RAGPipeline, RAGPipelineError, type ChatTurn } from "./server/ragPipeline.ts";
import { SAMPLE_DOCUMENTS } from "./server/samples.ts";
import { SCHEMA_REGISTRY } from "./server/schemas.ts";
import { PersistentVectorStore, VectorStoreError } from "./server/vectorStore.ts";

AppConfig.ensureDirectories();

const vectorStore = new PersistentVectorStore(AppConfig.vectorStoreFile);
const embeddingService = new EmbeddingService(AppConfig.embeddingModel);
const ragPipeline = new RAGPipeline({
  embeddingService,
  vectorStore,
  modelName: AppConfig.geminiModel,
});

const globalInFlightHashes = new Set<string>();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: AppConfig.maxFileSizeMb * 1024 * 1024,
    files: 10,
  },
});

function isCategory(value: string): value is ExtractionCategory {
  return (SUPPORTED_CATEGORIES as readonly string[]).includes(value);
}

function handleUploadMiddleware(fieldName: string, multiple: boolean) {
  const middleware = multiple ? upload.array(fieldName, 10) : upload.single(fieldName);
  return (req: Request, res: Response, next: NextFunction) => {
    middleware(req, res, (err: unknown) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) {
        if (err.code === "LIMIT_FILE_SIZE") {
          return res.status(413).json({
            error: `File exceeds the maximum allowed size of ${AppConfig.maxFileSizeMb} MB.`,
          });
        }
        return res.status(400).json({ error: `Upload error: ${err.message}` });
      }
      return res.status(400).json({ error: "Failed to process uploaded file." });
    });
  };
}

function parseBoundedSetting(raw: unknown, fallback: number, min: number, max: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(Math.max(Math.round(num), min), max);
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: "512kb" }));

  // Shared non-secret configuration endpoint
  app.get("/api/config", (_req: Request, res: Response) => {
    res.json({
      appName: AppConfig.appName,
      geminiModel: AppConfig.geminiModel,
      embeddingModel: AppConfig.embeddingModel,
      hasApiKey: AppConfig.hasApiKey(),
      defaults: {
        chunkSize: AppConfig.chunkSize,
        chunkOverlap: AppConfig.chunkOverlap,
        topK: AppConfig.defaultTopK,
        maxFileSizeMb: AppConfig.maxFileSizeMb,
        maxDocumentChars: AppConfig.maxDocumentChars,
        maxValidationRetries: AppConfig.maxValidationRetries,
      },
      stats: {
        documentCount: vectorStore.listDocuments().length,
        chunkCount: vectorStore.countChunks(),
      },
    });
  });

  // =========================================================
  // MODULE 1: Document Assistant (RAG + Vector Store)
  // =========================================================

  app.get("/api/rag/documents", (_req: Request, res: Response) => {
    try {
      const documents = vectorStore.listDocuments();
      res.json({
        documents,
        total_chunks: vectorStore.countChunks(),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to list documents.";
      res.status(500).json({ error: message });
    }
  });

  app.post(
    "/api/rag/documents",
    handleUploadMiddleware("files", true),
    async (req: Request, res: Response) => {
      const uploadedFiles = (req.files as Express.Multer.File[] | undefined) ?? [];
      if (uploadedFiles.length === 0) {
        return res.status(400).json({ error: "Please select at least one PDF or TXT file." });
      }

      const chunkSize = parseBoundedSetting(req.body?.chunk_size, AppConfig.chunkSize, 300, 3000);
      const chunkOverlap = parseBoundedSetting(
        req.body?.chunk_overlap,
        AppConfig.chunkOverlap,
        0,
        600
      );

      if (chunkOverlap >= chunkSize) {
        return res.status(400).json({
          error: "Chunk overlap must be smaller than chunk size.",
        });
      }

      const results: Array<{
        filename: string;
        status: "indexed" | "duplicate" | "error";
        chunks_added?: number;
        document_id?: string;
        message: string;
      }> = [];

      const inFlightHashes = new Set<string>();

      for (const file of uploadedFiles) {
        let activeHash: string | null = null;
        try {
          const processed = await processDocument({
            filename: file.originalname,
            fileBytes: file.buffer,
            chunkSize,
            chunkOverlap,
            saveToDisk: true,
          });

          if (
            vectorStore.documentExists(processed.file_hash) ||
            inFlightHashes.has(processed.file_hash) ||
            globalInFlightHashes.has(processed.file_hash)
          ) {
            console.info(
              `[Indexing] Skipped duplicate or in-flight document: ${processed.filename} (${processed.document_id})`
            );
            results.push({
              filename: processed.filename,
              status: "duplicate",
              document_id: processed.document_id,
              message: `Skipped duplicate: ${processed.filename}`,
            });
            continue;
          }

          activeHash = processed.file_hash;
          inFlightHashes.add(activeHash);
          globalInFlightHashes.add(activeHash);

          const chunkIds = processed.chunks.map((c) => c.chunk_id);
          const texts = processed.chunks.map((c) => c.text);
          const metadatas = processed.chunks.map((c) => c.metadata);

          console.info(
            `[Indexing] Processing '${processed.filename}' | docId=${processed.document_id} | pages=${processed.page_count ?? 1} | chunks=${processed.chunks.length}`
          );

          const vectors = await embeddingService.embedDocuments(texts);

          if (
            vectors.length !== processed.chunks.length ||
            vectors.length !== chunkIds.length ||
            vectors.length !== metadatas.length
          ) {
            throw new EmbeddingError(
              `Embedding count mismatch for '${processed.filename}': chunks=${processed.chunks.length}, ids=${chunkIds.length}, metadatas=${metadatas.length}, embeddings=${vectors.length}.`,
              502
            );
          }

          const inserted = vectorStore.addDocument(processed, vectors);

          if (inserted > 0) {
            results.push({
              filename: processed.filename,
              status: "indexed",
              chunks_added: inserted,
              document_id: processed.document_id,
              message: `Indexed ${processed.filename} (${inserted} chunks)`,
            });
          } else {
            results.push({
              filename: processed.filename,
              status: "duplicate",
              document_id: processed.document_id,
              message: `Skipped duplicate: ${processed.filename}`,
            });
          }
        } catch (err) {
          console.error(
            `[Indexing] Failed for '${file.originalname}':`,
            err instanceof Error ? err.message : String(err)
          );
          if (
            err instanceof DocumentProcessingError ||
            err instanceof EmbeddingError ||
            err instanceof VectorStoreError
          ) {
            results.push({
              filename: file.originalname,
              status: "error",
              message: err.message,
            });
          } else {
            results.push({
              filename: file.originalname,
              status: "error",
              message: "Unexpected error while processing this document.",
            });
          }
        } finally {
          if (activeHash) {
            inFlightHashes.delete(activeHash);
            globalInFlightHashes.delete(activeHash);
          }
        }
      }

      const anySuccess = results.some((r) => r.status === "indexed" || r.status === "duplicate");
      res.status(anySuccess ? 200 : 400).json({
        results,
        documents: vectorStore.listDocuments(),
        total_chunks: vectorStore.countChunks(),
      });
    }
  );

  app.delete("/api/rag/documents/:documentId", (req: Request, res: Response) => {
    const documentId = String(req.params.documentId || "").trim();
    if (!documentId || !/^doc_[a-f0-9]{12}$/.test(documentId)) {
      return res.status(400).json({ error: "Invalid document identifier." });
    }
    try {
      const removed = vectorStore.deleteDocument(documentId);
      res.json({
        removed_chunks: removed,
        documents: vectorStore.listDocuments(),
        total_chunks: vectorStore.countChunks(),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to delete document.";
      res.status(500).json({ error: message });
    }
  });

  app.delete("/api/rag/documents", (_req: Request, res: Response) => {
    try {
      vectorStore.clearAll();
      res.json({
        documents: [],
        total_chunks: 0,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to clear documents.";
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/rag/search", async (req: Request, res: Response) => {
    try {
      const query = typeof req.body?.query === "string" ? req.body.query.trim() : "";
      if (!query) {
        return res.status(400).json({ error: "Search query cannot be empty." });
      }
      const topK = parseBoundedSetting(req.body?.top_k, AppConfig.defaultTopK, 1, 8);
      const documentId =
        typeof req.body?.document_id === "string" && req.body.document_id.trim()
          ? req.body.document_id.trim()
          : undefined;
      const results = await ragPipeline.retrieve(query, topK, documentId);
      res.json({ results });
    } catch (err) {
      if (err instanceof EmbeddingError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      const message = err instanceof Error ? err.message : "Semantic search failed.";
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/rag/ask", async (req: Request, res: Response) => {
    try {
      const question = req.body?.question;
      const topK = parseBoundedSetting(req.body?.top_k, AppConfig.defaultTopK, 1, 8);
      const documentId =
        typeof req.body?.document_id === "string" && req.body.document_id.trim()
          ? req.body.document_id.trim()
          : undefined;

      const rawHistory = Array.isArray(req.body?.chat_history) ? req.body.chat_history : [];
      const chatHistory: ChatTurn[] = rawHistory
        .filter(
          (item: unknown): item is { role: "user" | "assistant"; content: string } =>
            Boolean(item) &&
            typeof item === "object" &&
            ((item as { role?: string }).role === "user" ||
              (item as { role?: string }).role === "assistant") &&
            typeof (item as { content?: unknown }).content === "string"
        )
        .slice(-6);

      const response = await ragPipeline.answerQuestion({
        question,
        topK,
        chatHistory,
        documentId,
      });

      res.json(response);
    } catch (err) {
      if (err instanceof RAGPipelineError || err instanceof EmbeddingError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      if (err instanceof VectorStoreError) {
        return res.status(500).json({ error: err.message });
      }
      res.status(500).json({
        error: "An unexpected error occurred while answering your question.",
      });
    }
  });

  // =========================================================
  // MODULE 2: Structured LLM JSON Extractor
  // =========================================================

  app.get("/api/extractor/sample/:category", (req: Request, res: Response) => {
    const normalized = String(req.params.category || "").trim().toLowerCase();
    if (!isCategory(normalized)) {
      return res.status(400).json({
        error: "Unsupported document category. Use 'invoice' or 'resume'.",
      });
    }
    res.json({
      category: normalized,
      text: SAMPLE_DOCUMENTS[normalized],
    });
  });

  app.post(
    "/api/extractor/parse-file",
    handleUploadMiddleware("file", false),
    async (req: Request, res: Response) => {
      const file = req.file;
      if (!file) {
        return res.status(400).json({ error: "Please select a PDF or TXT file to upload." });
      }
      try {
        const extracted = await extractFullDocumentText(file.originalname, file.buffer);
        const truncated = extracted.text.length > AppConfig.maxDocumentChars;
        res.json({
          filename: extracted.safeName,
          file_type: extracted.fileType,
          page_count: extracted.pageCount,
          char_count: extracted.text.length,
          truncated,
          text: truncated
            ? extracted.text.slice(0, AppConfig.maxDocumentChars)
            : extracted.text,
        });
      } catch (err) {
        if (err instanceof DocumentProcessingError) {
          return res.status(400).json({ error: err.message });
        }
        res.status(500).json({ error: "Failed to extract text from the uploaded file." });
      }
    }
  );

  app.post("/api/extractor/extract", async (req: Request, res: Response) => {
    const payload = req.body;
    if (!payload || typeof payload !== "object") {
      return res.status(400).json({ error: "Request body must be a valid JSON object." });
    }

    const category = String(payload.category ?? "").trim().toLowerCase();
    if (!isCategory(category)) {
      return res.status(400).json({
        error: "Unsupported document category. Select 'invoice' or 'resume'.",
        code: "INVALID_CATEGORY",
      });
    }

    try {
      const result =
        category === "invoice"
          ? await extractInvoice(payload.document_text)
          : await extractResume(payload.document_text);
      return res.status(200).json(result);
    } catch (err) {
      if (err instanceof ExtractionError) {
        return res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
          validation_errors: err.validationErrors,
        });
      }
      return res.status(500).json({
        error: "An unexpected server error occurred while processing the document.",
        code: "INTERNAL_ERROR",
      });
    }
  });

  app.post("/api/extractor/download", (req: Request, res: Response) => {
    const payload = req.body;
    if (!payload || typeof payload !== "object") {
      return res.status(400).json({ error: "Invalid download request." });
    }

    const category = String(payload.category ?? "").trim().toLowerCase();
    const jsonText = payload.json_text;

    if (!isCategory(category)) {
      return res.status(400).json({ error: "Unsupported document category." });
    }
    if (typeof jsonText !== "string" || !jsonText.trim()) {
      return res.status(400).json({ error: "No JSON content available to download." });
    }

    try {
      const validated = validateExtractedData(jsonText, SCHEMA_REGISTRY[category]);
      const formatted = convertToJson(validated);
      const filename = `extracted_${category}.json`;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      return res.status(200).send(formatted);
    } catch (err) {
      if (err instanceof ExtractionError) {
        return res.status(422).json({
          error: err.message,
          validation_errors: err.validationErrors,
        });
      }
      return res.status(500).json({ error: "Failed to prepare JSON download." });
    }
  });

  // Fallback for unknown API routes
  app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({ error: "API endpoint not found." });
  });

  // Vite dev middleware or production static build
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  app.listen(AppConfig.port, "0.0.0.0", () => {
    console.log(`DocuSuite server running on http://localhost:${AppConfig.port}`);
  });
}

createApp().catch((err) => {
  console.error("Fatal server startup error:", err);
  process.exit(1);
});

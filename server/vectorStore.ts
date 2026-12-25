import fs from "node:fs";
import path from "node:path";
import { AppConfig } from "./config.ts";
import type { ChunkMetadata, DocumentChunk, ProcessedDocument } from "./documentProcessor.ts";

export class VectorStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VectorStoreError";
  }
}

export interface RetrievedChunk {
  chunk_id: string;
  text: string;
  filename: string;
  page: number | null;
  chunk_index: number;
  score: number;
  document_id: string;
}

export interface IndexedDocumentSummary {
  document_id: string;
  filename: string;
  file_type: "pdf" | "txt";
  file_hash: string;
  file_size: number;
  page_count: number | null;
  chunk_count: number;
  uploaded_at: string;
}

interface StoredRecord {
  chunk_id: string;
  text: string;
  metadata: ChunkMetadata;
  embedding: number[];
}

interface StoredDocumentInfo {
  document_id: string;
  filename: string;
  file_type: "pdf" | "txt";
  file_hash: string;
  file_size: number;
  page_count: number | null;
  uploaded_at: string;
}

interface VectorStoreSnapshot {
  version: number;
  dimension: number | null;
  documents: Record<string, StoredDocumentInfo>;
  records: StoredRecord[];
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0 || !Number.isFinite(denom)) return 0;
  const raw = dot / denom;
  return Math.max(0, Math.min(1, raw));
}

/**
 * Persistent local vector store mirroring ChromaVectorStore semantics:
 * SHA-256 deduplication, strict payload validation, cosine similarity search,
 * per-document deletion, and full collection clear.
 */
export class PersistentVectorStore {
  public readonly filePath: string;
  private snapshot: VectorStoreSnapshot;

  constructor(filePath: string = AppConfig.vectorStoreFile) {
    this.filePath = path.resolve(filePath);
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    this.snapshot = this.loadFromDisk();
  }

  private loadFromDisk(): VectorStoreSnapshot {
    if (!fs.existsSync(this.filePath)) {
      return { version: 1, dimension: null, documents: {}, records: [] };
    }
    try {
      const raw = fs.readFileSync(this.filePath, "utf-8");
      const parsed = JSON.parse(raw) as Partial<VectorStoreSnapshot>;
      if (!parsed || !Array.isArray(parsed.records) || typeof parsed.documents !== "object" || parsed.documents === null) {
        return { version: 1, dimension: null, documents: {}, records: [] };
      }
      return {
        version: 1,
        dimension: typeof parsed.dimension === "number" ? parsed.dimension : null,
        documents: parsed.documents,
        records: parsed.records,
      };
    } catch {
      throw new VectorStoreError("Failed to read persistent vector store from disk.");
    }
  }

  private persist(): void {
    const tempPath = `${this.filePath}.tmp`;
    try {
      fs.writeFileSync(tempPath, JSON.stringify(this.snapshot), "utf-8");
      fs.renameSync(tempPath, this.filePath);
    } catch (err) {
      try {
        if (fs.existsSync(tempPath)) {
          fs.unlinkSync(tempPath);
        }
      } catch {
        // Ignore cleanup failure
      }
      const msg = err instanceof Error ? err.message : String(err);
      throw new VectorStoreError(`Failed to persist vector store: ${msg}`);
    }
  }

  private validateInsertionPayload(
    chunks: DocumentChunk[],
    ids: string[],
    texts: string[],
    metadatas: ChunkMetadata[],
    embeddings: number[][],
    label: string
  ): number {
    if (
      chunks.length !== ids.length ||
      chunks.length !== texts.length ||
      chunks.length !== metadatas.length ||
      chunks.length !== embeddings.length
    ) {
      console.error(
        `[VectorStore] Insertion count mismatch for '${label}': chunks=${chunks.length}, ids=${ids.length}, texts=${texts.length}, metadatas=${metadatas.length}, embeddings=${embeddings.length}`
      );
      throw new VectorStoreError(
        `Insertion count mismatch for '${label}': chunks=${chunks.length}, ids=${ids.length}, texts=${texts.length}, metadatas=${metadatas.length}, embeddings=${embeddings.length}.`
      );
    }

    const seenIds = new Set<string>(this.snapshot.records.map((r) => r.chunk_id));
    const seenVecRefs = new Set<number[]>();
    let expectedDim: number | null = null;

    for (let i = 0; i < chunks.length; i += 1) {
      const id = ids[i];
      if (!id || seenIds.has(id)) {
        throw new VectorStoreError(
          `Duplicate or empty chunk ID detected before inserting '${label}': ${id}`
        );
      }
      seenIds.add(id);

      if (typeof texts[i] !== "string" || !texts[i].trim()) {
        throw new VectorStoreError(`Empty chunk text at index ${i} for '${label}'.`);
      }

      if (!metadatas[i] || metadatas[i].chunk_index === undefined) {
        throw new VectorStoreError(`Missing chunk metadata at index ${i} for '${label}'.`);
      }

      const vec = embeddings[i];
      if (!Array.isArray(vec) || vec.length === 0) {
        throw new VectorStoreError(`Empty embedding vector at index ${i} for '${label}'.`);
      }
      if (seenVecRefs.has(vec)) {
        throw new VectorStoreError(
          `Shared/duplicated embedding vector reference at index ${i} for '${label}'.`
        );
      }
      seenVecRefs.add(vec);

      for (let d = 0; d < vec.length; d += 1) {
        if (typeof vec[d] !== "number" || !Number.isFinite(vec[d])) {
          throw new VectorStoreError(
            `Non-finite embedding value at index ${i}, dim ${d} for '${label}'.`
          );
        }
      }

      if (expectedDim === null) {
        expectedDim = vec.length;
      } else if (vec.length !== expectedDim) {
        throw new VectorStoreError(
          `Embedding dimension mismatch for '${label}' at index ${i}: expected ${expectedDim}, got ${vec.length}.`
        );
      }
    }

    if (
      this.snapshot.dimension !== null &&
      expectedDim !== null &&
      this.snapshot.records.length > 0 &&
      expectedDim !== this.snapshot.dimension
    ) {
      throw new VectorStoreError(
        `Embedding dimension mismatch against existing index: expected ${this.snapshot.dimension}, got ${expectedDim}.`
      );
    }

    return expectedDim ?? this.snapshot.dimension ?? 0;
  }

  documentExists(fileHash: string): boolean {
    if (!fileHash) return false;
    return Object.values(this.snapshot.documents).some((doc) => doc.file_hash === fileHash);
  }

  addDocument(document: ProcessedDocument, embeddings: number[][]): number {
    if (
      this.documentExists(document.file_hash) ||
      Boolean(this.snapshot.documents[document.document_id])
    ) {
      console.info(`[VectorStore] Skipped duplicate document '${document.filename}' (${document.document_id})`);
      return 0;
    }

    const ids = document.chunks.map((c) => c.chunk_id);
    const texts = document.chunks.map((c) => c.text);
    const metadatas = document.chunks.map((c) => ({ ...c.metadata }));

    const dim = this.validateInsertionPayload(
      document.chunks,
      ids,
      texts,
      metadatas,
      embeddings,
      document.filename
    );

    const newRecords: StoredRecord[] = document.chunks.map((_chunk, i) => ({
      chunk_id: ids[i],
      text: texts[i],
      metadata: metadatas[i],
      embedding: embeddings[i].slice(),
    }));

    this.snapshot.documents[document.document_id] = {
      document_id: document.document_id,
      filename: document.filename,
      file_type: document.file_type,
      file_hash: document.file_hash,
      file_size: document.file_size,
      page_count: document.page_count,
      uploaded_at: document.uploaded_at,
    };
    this.snapshot.records.push(...newRecords);
    if (dim > 0) {
      this.snapshot.dimension = dim;
    }
    this.persist();
    console.info(
      `[VectorStore] Inserted '${document.filename}' | records=${newRecords.length} | dimensions=${dim}`
    );
    return newRecords.length;
  }

  similaritySearch(
    queryEmbedding: number[],
    topK: number = AppConfig.defaultTopK,
    documentId?: string
  ): RetrievedChunk[] {
    if (this.snapshot.records.length === 0) return [];

    const candidates = documentId
      ? this.snapshot.records.filter((rec) => rec.metadata.document_id === documentId)
      : this.snapshot.records;

    if (candidates.length === 0) return [];

    const nResults = Math.max(1, Math.min(Math.floor(topK), candidates.length));

    const scored = candidates.map((rec) => ({
      record: rec,
      similarity: cosineSimilarity(queryEmbedding, rec.embedding),
    }));

    scored.sort((a, b) => b.similarity - a.similarity);

    return scored.slice(0, nResults).map(({ record, similarity }) => ({
      chunk_id: record.chunk_id,
      text: record.text,
      filename: record.metadata.filename || "Unknown",
      page: typeof record.metadata.page === "number" && record.metadata.page > 0 ? record.metadata.page : null,
      chunk_index: record.metadata.chunk_index,
      score: Number(similarity.toFixed(4)),
      document_id: record.metadata.document_id,
    }));
  }

  listDocuments(): IndexedDocumentSummary[] {
    const counts = new Map<string, number>();
    for (const rec of this.snapshot.records) {
      const id = rec.metadata.document_id;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }

    const summaries: IndexedDocumentSummary[] = Object.values(this.snapshot.documents).map((doc) => ({
      document_id: doc.document_id,
      filename: doc.filename,
      file_type: doc.file_type,
      file_hash: doc.file_hash,
      file_size: doc.file_size,
      page_count: doc.page_count,
      chunk_count: counts.get(doc.document_id) ?? 0,
      uploaded_at: doc.uploaded_at,
    }));

    summaries.sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at));
    return summaries;
  }

  countChunks(): number {
    return this.snapshot.records.length;
  }

  deleteDocument(documentId: string): number {
    if (!documentId) return 0;
    const before = this.snapshot.records.length;
    this.snapshot.records = this.snapshot.records.filter(
      (rec) => rec.metadata.document_id !== documentId
    );
    delete this.snapshot.documents[documentId];
    if (this.snapshot.records.length === 0) {
      this.snapshot.dimension = null;
    }
    const removed = before - this.snapshot.records.length;
    this.persist();
    return removed;
  }

  clearAll(): void {
    this.snapshot = { version: 1, dimension: null, documents: {}, records: [] };
    this.persist();
  }
}

import { AppConfig } from "./config.ts";
import { classifyGeminiError, getGeminiClient, withTransientRetry } from "./gemini.ts";

export class EmbeddingError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 500) {
    super(message);
    this.name = "EmbeddingError";
    this.statusCode = statusCode;
  }
}

export interface EmbedContentPart {
  text: string;
}

export interface EmbedContentObject {
  parts: EmbedContentPart[];
}

export interface EmbedClientLike {
  models: {
    embedContent(params: {
      model: string;
      contents: EmbedContentObject[];
    }): Promise<{
      embeddings?: Array<{ values?: number[] }>;
      embedding?: { values?: number[] };
    }>;
  };
}

/**
 * Convert a single text chunk into an explicit Content object so @google/genai
 * sends one distinct EmbedContentRequest per chunk rather than collapsing a
 * flat string[] into multiple parts of a single Content request.
 */
export function toEmbedContentObject(text: string): EmbedContentObject {
  return { parts: [{ text }] };
}

/**
 * L2-normalize a vector into a fresh array so dot product equals cosine similarity
 * and no vector array reference is ever shared across chunks.
 */
export function normalizeVector(vector: number[]): number[] {
  let sumSq = 0;
  for (let i = 0; i < vector.length; i += 1) {
    sumSq += vector[i] * vector[i];
  }
  const norm = Math.sqrt(sumSq);
  if (!Number.isFinite(norm) || norm === 0) {
    return vector.slice();
  }
  return vector.map((v) => v / norm);
}

/**
 * Ensure an embedding vector is non-empty, finite, and matches expected dimensionality.
 */
export function validateVector(
  vector: number[] | undefined,
  index: number,
  expectedDim: number | null
): number {
  if (!Array.isArray(vector) || vector.length === 0) {
    throw new EmbeddingError(`Received an empty embedding vector at index ${index}.`, 502);
  }
  for (let i = 0; i < vector.length; i += 1) {
    const val = vector[i];
    if (typeof val !== "number" || !Number.isFinite(val)) {
      throw new EmbeddingError(
        `Non-finite embedding value at chunk index ${index}, dim ${i}.`,
        502
      );
    }
  }
  if (expectedDim !== null && vector.length !== expectedDim) {
    throw new EmbeddingError(
      `Inconsistent embedding dimensions at index ${index}: expected ${expectedDim}, received ${vector.length}.`,
      502
    );
  }
  return vector.length;
}

/**
 * Extract the embeddings array from either `response.embeddings` (batch/array shape)
 * or `response.embedding` (single-object shape).
 */
function extractEmbeddingEntries(response: {
  embeddings?: Array<{ values?: number[] }>;
  embedding?: { values?: number[] };
}): Array<{ values?: number[] }> {
  if (Array.isArray(response?.embeddings)) {
    return response.embeddings;
  }
  if (response?.embedding && Array.isArray(response.embedding.values)) {
    return [response.embedding];
  }
  return [];
}

/**
 * Embedding service backed by Gemini Embedding 2 (normalized vectors for cosine search).
 *
 * Uses an array of distinct Content objects (`[{ parts: [{ text }] }, ...]`) so
 * `@google/genai`'s `batchEmbedContents` endpoint produces exactly one embedding per chunk.
 * If an upstream response returns a mismatched count for a multi-item batch, falls back
 * to controlled-concurrency single-chunk requests so every chunk receives its own real
 * embedding — never duplicating one vector across chunks.
 */
export class EmbeddingService {
  public readonly modelName: string;
  private readonly clientOverride?: EmbedClientLike;

  constructor(modelName: string = AppConfig.embeddingModel, clientOverride?: EmbedClientLike) {
    this.modelName = modelName;
    this.clientOverride = clientOverride;
  }

  private getClient(): EmbedClientLike {
    if (this.clientOverride) return this.clientOverride;
    return getGeminiClient() as unknown as EmbedClientLike;
  }

  private async embedSingleText(
    client: EmbedClientLike,
    text: string,
    index: number
  ): Promise<number[]> {
    let response;
    try {
      response = await withTransientRetry(() =>
        client.models.embedContent({
          model: this.modelName,
          contents: [toEmbedContentObject(text)],
        })
      );
    } catch (err) {
      const classified = classifyGeminiError(err);
      throw new EmbeddingError(
        `Failed to embed chunk ${index + 1}: ${classified.message}`,
        classified.statusCode
      );
    }

    const entries = extractEmbeddingEntries(response);
    if (entries.length !== 1) {
      throw new EmbeddingError(
        `Embedding response count mismatch for chunk ${index + 1} (sent 1, received ${entries.length}).`,
        502
      );
    }

    const values = entries[0]?.values;
    validateVector(values, index, null);
    return values as number[];
  }

  private async embedIndividually(
    client: EmbedClientLike,
    texts: string[],
    startIndex: number,
    concurrency = 3
  ): Promise<number[][]> {
    const results: number[][] = new Array(texts.length);
    const workerCount = Math.max(1, Math.min(concurrency, texts.length));
    let cursor = 0;

    const worker = async (): Promise<void> => {
      while (true) {
        const localIdx = cursor;
        cursor += 1;
        if (localIdx >= texts.length) break;
        const vec = await this.embedSingleText(
          client,
          texts[localIdx],
          startIndex + localIdx
        );
        results[localIdx] = vec;
      }
    };

    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    return results;
  }

  async embedDocuments(
    texts: readonly string[],
    batchSize = 32,
    fallbackConcurrency = 3
  ): Promise<number[][]> {
    if (texts.length === 0) return [];

    const cleaned: string[] = [];
    for (let i = 0; i < texts.length; i += 1) {
      const text = texts[i];
      if (typeof text !== "string" || !text.trim()) {
        throw new EmbeddingError(`One or more document chunks are empty (index ${i}).`, 400);
      }
      cleaned.push(text.trim());
    }

    const safeBatchSize = Math.max(1, Math.floor(batchSize));
    const allVectors: number[][] = [];
    const seenVectorRefs = new Set<number[]>();
    let expectedDim: number | null = null;
    const client = this.getClient();

    console.info(
      `[Embeddings] Embedding ${cleaned.length} chunk(s) with model '${this.modelName}' (batchSize=${safeBatchSize})`
    );

    for (let start = 0; start < cleaned.length; start += safeBatchSize) {
      const batch = cleaned.slice(start, start + safeBatchSize);
      const batchContents = batch.map(toEmbedContentObject);
      let response;
      try {
        response = await withTransientRetry(() =>
          client.models.embedContent({
            model: this.modelName,
            contents: batchContents,
          })
        );
      } catch (err) {
        const classified = classifyGeminiError(err);
        throw new EmbeddingError(classified.message, classified.statusCode);
      }

      const entries = extractEmbeddingEntries(response);
      let rawBatchVectors: number[][];

      if (entries.length === batch.length) {
        rawBatchVectors = entries.map((entry, idx) => {
          const values = entry?.values;
          validateVector(values, start + idx, expectedDim);
          return values as number[];
        });
      } else if (batch.length > 1) {
        console.warn(
          `[Embeddings] Batch returned ${entries.length} embedding(s) for ${batch.length} chunk(s); falling back to controlled per-chunk requests (concurrency=${fallbackConcurrency}).`
        );
        rawBatchVectors = await this.embedIndividually(
          client,
          batch,
          start,
          fallbackConcurrency
        );
      } else {
        throw new EmbeddingError(
          `Embedding response count did not match batch size (sent ${batch.length}, received ${entries.length}).`,
          502
        );
      }

      if (rawBatchVectors.length !== batch.length) {
        throw new EmbeddingError(
          `Embedding response count did not match batch size (sent ${batch.length}, received ${rawBatchVectors.length}).`,
          502
        );
      }

      for (let i = 0; i < rawBatchVectors.length; i += 1) {
        const raw = rawBatchVectors[i];
        expectedDim = validateVector(raw, start + i, expectedDim);
        const normalized = normalizeVector(raw);
        if (seenVectorRefs.has(normalized)) {
          throw new EmbeddingError(
            `Duplicate embedding vector reference detected at index ${start + i}.`,
            502
          );
        }
        seenVectorRefs.add(normalized);
        allVectors.push(normalized);
      }
    }

    if (allVectors.length !== cleaned.length) {
      throw new EmbeddingError(
        `Total embeddings (${allVectors.length}) did not match chunk count (${cleaned.length}).`,
        502
      );
    }

    console.info(
      `[Embeddings] Completed: sent=${cleaned.length}, received=${allVectors.length}, dimensions=${expectedDim ?? 0}`
    );
    return allVectors;
  }

  async embedQuery(query: string): Promise<number[]> {
    if (typeof query !== "string" || !query.trim()) {
      throw new EmbeddingError("Query text cannot be empty.", 400);
    }

    const client = this.getClient();
    const rawVector = await this.embedSingleText(client, query.trim(), 0);
    return normalizeVector(rawVector);
  }
}

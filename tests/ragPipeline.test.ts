import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AppConfig } from "../server/config.ts";
import type { EmbeddingService } from "../server/embeddings.ts";
import {
  RAGPipeline,
  RAGPipelineError,
  type InteractionsClientLike,
} from "../server/ragPipeline.ts";
import type { PersistentVectorStore, RetrievedChunk } from "../server/vectorStore.ts";

function sampleChunk(): RetrievedChunk {
  return {
    chunk_id: "doc1_p2_c0",
    text: "The warranty period is 24 months from the purchase date.",
    filename: "manual.pdf",
    page: 2,
    chunk_index: 0,
    score: 0.92,
    document_id: "doc1",
  };
}

function makeFakeEmbedder(): EmbeddingService {
  return {
    async embedQuery() {
      return [0.1, 0.2, 0.3];
    },
  } as unknown as EmbeddingService;
}

function makeFakeStore(chunkCount: number, chunks: RetrievedChunk[]): PersistentVectorStore {
  return {
    countChunks: () => chunkCount,
    similaritySearch: () => chunks,
  } as unknown as PersistentVectorStore;
}

function makeFakeClient(outputText: string): InteractionsClientLike {
  return {
    interactions: {
      async create() {
        return { output_text: outputText };
      },
    },
  };
}

describe("RAGPipeline", () => {
  it("returns grounded answer with source citations", async () => {
    const pipeline = new RAGPipeline({
      embeddingService: makeFakeEmbedder(),
      vectorStore: makeFakeStore(1, [sampleChunk()]),
      clientOverride: makeFakeClient("The warranty lasts 24 months (manual.pdf, p. 2)."),
    });

    const result = await pipeline.answerQuestion({
      question: "How long is the warranty?",
      topK: 4,
    });

    assert.ok(result.answer.includes("24 months"));
    assert.equal(result.not_found, false);
    assert.equal(result.sources.length, 1);
    assert.equal(result.sources[0].filename, "manual.pdf");
    assert.equal(result.sources[0].page, 2);
  });

  it("flags unsupported questions with not_found=true", async () => {
    const pipeline = new RAGPipeline({
      embeddingService: makeFakeEmbedder(),
      vectorStore: makeFakeStore(1, [sampleChunk()]),
      clientOverride: makeFakeClient(AppConfig.notFoundMessage),
    });

    const result = await pipeline.answerQuestion({
      question: "What is the CEO's favorite color?",
    });

    assert.equal(result.answer, AppConfig.notFoundMessage);
    assert.equal(result.not_found, true);
  });

  it("rejects queries when no documents are indexed", async () => {
    const pipeline = new RAGPipeline({
      embeddingService: makeFakeEmbedder(),
      vectorStore: makeFakeStore(0, []),
      clientOverride: makeFakeClient("ignored"),
    });

    await assert.rejects(
      () => pipeline.answerQuestion({ question: "Summarize the report" }),
      (err: unknown) =>
        err instanceof RAGPipelineError && err.message.includes("No documents are indexed")
    );
  });

  it("rejects blank questions", async () => {
    const pipeline = new RAGPipeline({
      embeddingService: makeFakeEmbedder(),
      vectorStore: makeFakeStore(1, [sampleChunk()]),
      clientOverride: makeFakeClient("ignored"),
    });

    await assert.rejects(
      () => pipeline.answerQuestion({ question: "   " }),
      /Please enter a question/
    );
  });
});

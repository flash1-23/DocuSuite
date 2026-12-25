import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  EmbeddingError,
  EmbeddingService,
  type EmbedClientLike,
  type EmbedContentObject,
} from "../server/embeddings.ts";

function makeMockClient(vectors: number[][]): EmbedClientLike {
  return {
    models: {
      async embedContent() {
        return {
          embeddings: vectors.map((values) => ({ values })),
        };
      },
    },
  };
}

describe("EmbeddingService", () => {
  it("sends explicit Content objects (one per chunk) so batch embedding returns 1:1 vectors", async () => {
    const receivedContents: EmbedContentObject[] = [];
    const client: EmbedClientLike = {
      models: {
        async embedContent({ contents }) {
          receivedContents.push(...contents);
          return {
            embeddings: contents.map((_, idx) => ({
              values: [idx + 1, (idx + 1) * 2, 0.5],
            })),
          };
        },
      },
    };

    const nineChunks = Array.from({ length: 9 }, (_, i) => `Chunk ${i + 1} content`);
    const service = new EmbeddingService("gemini-embedding-2", client);
    const vectors = await service.embedDocuments(nineChunks);

    assert.equal(receivedContents.length, 9);
    assert.deepEqual(receivedContents[0], { parts: [{ text: "Chunk 1 content" }] });
    assert.deepEqual(receivedContents[8], { parts: [{ text: "Chunk 9 content" }] });
    assert.equal(vectors.length, 9);
    // Ensure distinct normalized vectors for every chunk
    assert.notDeepEqual(vectors[0], vectors[8]);
    assert.equal(new Set(vectors).size, 9);
  });

  it("returns normalized vectors for document chunks", async () => {
    const client = makeMockClient([
      [3, 4],
      [0, 5],
    ]);
    const service = new EmbeddingService("mock-model", client);
    const vectors = await service.embedDocuments(["first chunk", "second chunk"]);

    assert.equal(vectors.length, 2);
    assert.equal(vectors[0].length, 2);
    assert.ok(Math.abs(vectors[0][0] - 0.6) < 1e-6);
    assert.ok(Math.abs(vectors[0][1] - 0.8) < 1e-6);
    assert.ok(Math.abs(vectors[1][1] - 1.0) < 1e-6);
  });

  it("falls back to controlled per-chunk requests if a multi-chunk batch returns only 1 embedding", async () => {
    const calls: number[] = [];
    const client: EmbedClientLike = {
      models: {
        async embedContent({ contents }) {
          calls.push(contents.length);
          if (contents.length > 1) {
            // Simulate broken batch response returning only 1 combined embedding
            return { embeddings: [{ values: [9, 9, 9] }] };
          }
          const text = contents[0].parts[0].text;
          const num = Number(text.replace(/\D+/g, "")) || 1;
          return { embeddings: [{ values: [num, 1, 0] }] };
        },
      },
    };

    const nineChunks = Array.from({ length: 9 }, (_, i) => `Section ${i + 1}`);
    const service = new EmbeddingService("mock-model", client);
    const vectors = await service.embedDocuments(nineChunks, 32, 3);

    // 1 failed batch attempt + 9 individual chunk requests
    assert.equal(calls[0], 9);
    assert.equal(calls.length, 10);
    assert.equal(vectors.length, 9);

    // Verify exact ordering preserved and no embedding duplicated across chunks
    for (let i = 0; i < 9; i += 1) {
      const expectedNorm = Math.hypot(i + 1, 1);
      assert.ok(Math.abs(vectors[i][0] - (i + 1) / expectedNorm) < 1e-6);
      assert.ok(Math.abs(vectors[i][1] - 1 / expectedNorm) < 1e-6);
    }
    assert.equal(new Set(vectors.map((v) => v.join(","))).size, 9);
  });

  it("supports single-object response.embedding format", async () => {
    const client: EmbedClientLike = {
      models: {
        async embedContent() {
          return { embedding: { values: [0, 3, 4] } };
        },
      },
    };
    const service = new EmbeddingService("mock-model", client);
    const vector = await service.embedQuery("Single embedding object test");
    assert.deepEqual(vector, [0, 0.6, 0.8]);
  });

  it("rejects empty chunks", async () => {
    const service = new EmbeddingService("mock-model", makeMockClient([]));
    await assert.rejects(
      () => service.embedDocuments(["valid text", "   "]),
      EmbeddingError
    );
  });

  it("embeds a query into a single normalized vector", async () => {
    const service = new EmbeddingService("mock-model", makeMockClient([[2, 0, 0]]));
    const vector = await service.embedQuery("What is RAG?");
    assert.deepEqual(vector, [1, 0, 0]);
  });

  it("rejects blank query input", async () => {
    const service = new EmbeddingService("mock-model", makeMockClient([]));
    await assert.rejects(() => service.embedQuery("   "), EmbeddingError);
  });

  it("rejects inconsistent vector dimensions", async () => {
    const service = new EmbeddingService(
      "mock-model",
      makeMockClient([
        [0.1, 0.2],
        [0.1, 0.2, 0.3],
      ])
    );
    await assert.rejects(
      () => service.embedDocuments(["a", "b"]),
      /Inconsistent embedding dimensions/
    );
  });

  it("rejects single-chunk response mismatch instead of guessing", async () => {
    const client: EmbedClientLike = {
      models: {
        async embedContent() {
          return { embeddings: [] };
        },
      },
    };
    const service = new EmbeddingService("mock-model", client);
    await assert.rejects(
      () => service.embedDocuments(["only chunk"]),
      /count did not match batch size/
    );
  });
});

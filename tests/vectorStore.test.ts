import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { processDocument } from "../server/documentProcessor.ts";
import { PersistentVectorStore } from "../server/vectorStore.ts";

function withTempStore(fn: (store: PersistentVectorStore) => Promise<void> | void) {
  return async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "docusuite-vs-"));
    try {
      const store = new PersistentVectorStore(path.join(tmpDir, "store.json"));
      await fn(store);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  };
}

describe("PersistentVectorStore", () => {
  it(
    "adds, searches, deduplicates, and deletes documents",
    withTempStore(async (store) => {
      const doc = await processDocument({
        filename: "policy.txt",
        fileBytes: Buffer.from(
          "Employees receive 20 paid vacation days per calendar year.",
          "utf-8"
        ),
        chunkSize: 500,
        chunkOverlap: 50,
        saveToDisk: false,
      });

      const inserted = store.addDocument(doc, [[1, 0, 0]]);
      assert.equal(inserted, 1);
      assert.equal(store.countChunks(), 1);
      assert.equal(store.documentExists(doc.file_hash), true);

      // Duplicate content must be skipped
      const dupInserted = store.addDocument(doc, [[1, 0, 0]]);
      assert.equal(dupInserted, 0);
      assert.equal(store.countChunks(), 1);

      // Semantic search retrieves the indexed chunk
      const matches = store.similaritySearch([0.99, 0.01, 0], 2);
      assert.equal(matches.length, 1);
      assert.equal(matches[0].filename, "policy.txt");
      assert.ok(matches[0].score > 0.9);

      // Delete removes both document and chunks
      const removed = store.deleteDocument(doc.document_id);
      assert.equal(removed, 1);
      assert.equal(store.countChunks(), 0);
      assert.deepEqual(store.listDocuments(), []);
    })
  );

  it(
    "clears all indexed documents",
    withTempStore(async (store) => {
      const docA = await processDocument({
        filename: "a.txt",
        fileBytes: Buffer.from("Alpha document text."),
        saveToDisk: false,
      });
      const docB = await processDocument({
        filename: "b.txt",
        fileBytes: Buffer.from("Beta document text."),
        saveToDisk: false,
      });

      store.addDocument(docA, [[1, 0, 0]]);
      store.addDocument(docB, [[0, 1, 0]]);
      assert.equal(store.countChunks(), 2);
      assert.equal(store.listDocuments().length, 2);

      store.clearAll();
      assert.equal(store.countChunks(), 0);
      assert.deepEqual(store.listDocuments(), []);
    })
  );

  it(
    "rejects insertion when chunk count and embedding count do not match",
    withTempStore(async (store) => {
      const doc = await processDocument({
        filename: "multi.txt",
        fileBytes: Buffer.from("Paragraph content for chunking. ".repeat(60)),
        chunkSize: 300,
        chunkOverlap: 50,
        saveToDisk: false,
      });
      assert.ok(doc.chunks.length >= 2);
      assert.throws(
        () => store.addDocument(doc, [[1, 0, 0]]),
        /Insertion count mismatch/
      );
      assert.equal(store.countChunks(), 0);
    })
  );

  it(
    "rejects duplicated vector array references across multiple chunks",
    withTempStore(async (store) => {
      const doc = await processDocument({
        filename: "shared.txt",
        fileBytes: Buffer.from("Distinct chunk content. ".repeat(60)),
        chunkSize: 300,
        chunkOverlap: 50,
        saveToDisk: false,
      });
      assert.ok(doc.chunks.length >= 2);
      const shared = [1, 0, 0];
      const badVectors = doc.chunks.map(() => shared);
      assert.throws(
        () => store.addDocument(doc, badVectors),
        /Shared\/duplicated embedding vector reference/
      );
      assert.equal(store.countChunks(), 0);
    })
  );
});

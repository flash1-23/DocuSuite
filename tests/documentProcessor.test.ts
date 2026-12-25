import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DocumentProcessingError,
  extractTxtContent,
  processDocument,
  splitTextRecursively,
} from "../server/documentProcessor.ts";

describe("documentProcessor", () => {
  it("normalizes whitespace and strips null bytes from TXT", () => {
    const raw = Buffer.from("Hello world.\r\n\r\n\r\nThis is   a test.\x00", "utf-8");
    const result = extractTxtContent(raw, "sample.txt");
    assert.ok(result.includes("Hello world."));
    assert.ok(result.includes("This is   a test."));
    assert.ok(!result.includes("\x00"));
    assert.ok(!result.includes("\n\n\n"));
  });

  it("rejects blank TXT files", () => {
    assert.throws(
      () => extractTxtContent(Buffer.from("   \n\t  ", "utf-8"), "empty.txt"),
      DocumentProcessingError
    );
  });

  it("splits long text recursively respecting chunk bounds", () => {
    const paragraph =
      "Retrieval-Augmented Generation grounds responses in uploaded documents. ";
    const longText = paragraph.repeat(40).trim();
    const chunks = splitTextRecursively(longText, 300, 50);

    assert.ok(chunks.length > 2);
    assert.ok(chunks.every((chunk) => chunk.length <= 300));
  });

  it("validates overlap is smaller than chunk size", () => {
    assert.throws(() => splitTextRecursively("Short text", 100, 100), Error);
  });

  it("processes TXT documents preserving metadata and unique chunk IDs", async () => {
    const content = Buffer.from(
      "Section 1: Overview.\n\n" +
        "DocuMind AI uses persistent vector storage. ".repeat(25),
      "utf-8"
    );

    const doc = await processDocument({
      filename: "overview.txt",
      fileBytes: content,
      chunkSize: 350,
      chunkOverlap: 50,
      saveToDisk: false,
    });

    assert.equal(doc.filename, "overview.txt");
    assert.equal(doc.file_type, "txt");
    assert.ok(doc.chunks.length >= 2);
    assert.ok(doc.chunks.every((c) => c.metadata.filename === "overview.txt"));
    assert.ok(doc.chunks.every((c) => c.metadata.file_hash === doc.file_hash));
    assert.equal(new Set(doc.chunks.map((c) => c.chunk_id)).size, doc.chunks.length);
  });

  it("rejects unsupported file extensions", async () => {
    await assert.rejects(
      () =>
        processDocument({
          filename: "notes.docx",
          fileBytes: Buffer.from("binary content"),
          saveToDisk: false,
        }),
      /Unsupported file type/
    );
  });

  it("rejects PDFs with invalid header", async () => {
    await assert.rejects(
      () =>
        processDocument({
          filename: "broken.pdf",
          fileBytes: Buffer.from("NOT_A_PDF"),
          saveToDisk: false,
        }),
      /invalid header/
    );
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  INVOICE_FEW_SHOT_EXAMPLES,
  RESUME_FEW_SHOT_EXAMPLES,
  buildInvoicePrompt,
  buildResumePrompt,
  buildRetryPrompt,
} from "../server/prompts.ts";
import { InvoiceSchema, ResumeSchema } from "../server/schemas.ts";

describe("extraction prompts", () => {
  it("keeps invoice few-shot examples strictly valid against InvoiceSchema", () => {
    assert.ok(INVOICE_FEW_SHOT_EXAMPLES.length >= 2);
    for (const example of INVOICE_FEW_SHOT_EXAMPLES) {
      assert.ok(example.input.trim().length > 0);
      const parsed = InvoiceSchema.parse(example.output);
      assert.ok(parsed.invoice_number !== null);
    }
  });

  it("keeps resume few-shot examples strictly valid against ResumeSchema", () => {
    assert.ok(RESUME_FEW_SHOT_EXAMPLES.length >= 2);
    for (const example of RESUME_FEW_SHOT_EXAMPLES) {
      assert.ok(example.input.trim().length > 0);
      const parsed = ResumeSchema.parse(example.output);
      assert.ok(parsed.full_name !== null);
    }
  });

  it("injects target document text into invoice prompt", () => {
    const doc = "Invoice #999 from Acme Co total $250";
    const prompt = buildInvoicePrompt(doc);
    assert.ok(prompt.includes(doc));
    assert.ok(prompt.includes("### TARGET DOCUMENT"));
    assert.ok(prompt.includes("NEVER copy any value from the examples"));
  });

  it("injects target document text into resume prompt", () => {
    const doc = "Jordan Lee - Software Developer - Python, SQL";
    const prompt = buildResumePrompt(doc);
    assert.ok(prompt.includes(doc));
    assert.ok(prompt.includes("linkedin_url"));
    assert.ok(prompt.includes("github_url"));
  });

  it("rejects empty document inputs", () => {
    assert.throws(() => buildInvoicePrompt("   "), Error);
    assert.throws(() => buildResumePrompt(""), Error);
  });

  it("includes validation errors and original document in retry prompt", () => {
    const prompt = buildRetryPrompt(
      "Invoice #1",
      '{"bad": true}',
      '[{"field": "bad", "message": "Unrecognized key"}]'
    );
    assert.ok(prompt.includes("Unrecognized key"));
    assert.ok(prompt.includes("Invoice #1"));
  });
});

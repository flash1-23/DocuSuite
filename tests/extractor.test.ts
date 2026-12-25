import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ExtractionError,
  convertToJson,
  extractInvoice,
  extractResume,
  validateExtractedData,
} from "../server/extractor.ts";
import type { InteractionsClientLike } from "../server/ragPipeline.ts";
import { InvoiceSchema } from "../server/schemas.ts";

class MockGeminiClient implements InteractionsClientLike {
  private queue: string[];
  public calls = 0;

  constructor(responses: string[]) {
    this.queue = [...responses];
  }

  interactions = {
    create: async () => {
      const next = this.queue.shift();
      if (next === undefined) {
        throw new Error("Unexpected extra Gemini call.");
      }
      this.calls += 1;
      return { output_text: next };
    },
  };
}

describe("extractor", () => {
  it("extracts and validates an invoice JSON response", async () => {
    const payload = {
      invoice_number: "INV-2025-01",
      invoice_date: "2025-10-01",
      due_date: "2025-10-31",
      seller_name: "Acme SaaS Inc.",
      seller_address: "100 Main St",
      seller_email: "ar@acmesaas.com",
      buyer_name: "Beta Corp",
      buyer_address: "200 Oak Ave",
      currency: "USD",
      subtotal: 500.0,
      tax_amount: 50.0,
      discount: 0.0,
      total_amount: 550.0,
      payment_status: "Paid",
      payment_method: "Card",
      line_items: [
        {
          description: "Monthly Plan",
          quantity: 1.0,
          unit_price: 500.0,
          tax_rate: 10.0,
          line_total: 500.0,
        },
      ],
    };

    const client = new MockGeminiClient([JSON.stringify(payload)]);
    const result = await extractInvoice("Invoice INV-2025-01 total $550", {
      clientOverride: client,
    });

    assert.equal(result.validated, true);
    assert.equal(result.retried, false);
    assert.equal(result.filename, "extracted_invoice.json");
    assert.equal(JSON.parse(result.json_text).invoice_number, "INV-2025-01");
  });

  it("extracts and validates a resume JSON response", async () => {
    const payload = {
      full_name: "Maya Patel",
      email: "maya@example.com",
      phone_number: null,
      address: "Mumbai, India",
      professional_summary: "Data engineer.",
      skills: ["Python", "SQL"],
      education: [],
      work_experience: [],
      projects: [],
      certifications: [],
      languages: ["English"],
      linkedin_url: null,
      github_url: null,
    };

    const client = new MockGeminiClient([JSON.stringify(payload)]);
    const result = await extractResume("Maya Patel - Data engineer", {
      clientOverride: client,
    });

    assert.equal(result.validated, true);
    assert.equal(result.filename, "extracted_resume.json");
    assert.equal(result.data.full_name, "Maya Patel");
  });

  it("rejects empty document input before calling Gemini", async () => {
    const client = new MockGeminiClient([]);
    await assert.rejects(
      () => extractInvoice("   ", { clientOverride: client }),
      (err: unknown) => err instanceof ExtractionError && err.code === "EMPTY_INPUT"
    );
    assert.equal(client.calls, 0);
  });

  it("fails cleanly after bounded retries on invalid JSON", async () => {
    const client = new MockGeminiClient(["not json", "still broken {"]);
    await assert.rejects(
      () => extractInvoice("Invoice #42", { clientOverride: client, maxRetries: 1 }),
      (err: unknown) => err instanceof ExtractionError && err.code === "INVALID_JSON"
    );
    assert.equal(client.calls, 2);
  });

  it("recovers via automatic retry on schema validation failure", async () => {
    const first = JSON.stringify({ invoice_number: "INV-9", unexpected: 123 });
    const second = JSON.stringify({ invoice_number: "INV-9", line_items: [] });
    const client = new MockGeminiClient([first, second]);

    const result = await extractInvoice("Invoice #9", {
      clientOverride: client,
      maxRetries: 1,
    });

    assert.equal(result.validated, true);
    assert.equal(result.retried, true);
    assert.equal(result.attempts, 2);
  });

  it("rejects unexpected keys in validateExtractedData", () => {
    assert.throws(
      () => validateExtractedData('{"invoice_number":"INV-1","rogue":true}', InvoiceSchema),
      (err: unknown) =>
        err instanceof ExtractionError && err.code === "SCHEMA_VALIDATION_ERROR"
    );
  });

  it("serializes validated models to clean indented JSON", () => {
    const model = InvoiceSchema.parse({ invoice_number: "INV-55", currency: "USD" });
    const formatted = convertToJson(model);
    assert.ok(!formatted.includes("```"));
    assert.ok(formatted.includes("\n  "));
    assert.equal(JSON.parse(formatted).invoice_number, "INV-55");
  });
});

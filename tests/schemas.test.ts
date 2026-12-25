import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { InvoiceItemSchema, InvoiceSchema, ResumeSchema } from "../server/schemas.ts";

describe("Invoice & Resume schemas", () => {
  it("validates a complete invoice payload", () => {
    const payload = {
      invoice_number: "INV-1001",
      invoice_date: "2025-11-18",
      due_date: "2025-12-18",
      seller_name: "Meridian Data Labs",
      seller_address: "Pune, India",
      seller_email: "billing@meridiandatalabs.in",
      buyer_name: "Kestrel Logistics",
      buyer_address: "Austin, TX",
      currency: "USD",
      subtotal: 1000.0,
      tax_amount: 100.0,
      discount: 50.0,
      total_amount: 1050.0,
      payment_status: "Pending",
      payment_method: "Wire Transfer",
      line_items: [
        {
          description: "API Integration",
          quantity: 1,
          unit_price: 1000,
          tax_rate: 10,
          line_total: 1000,
        },
      ],
    };

    const invoice = InvoiceSchema.parse(payload);
    assert.equal(invoice.invoice_number, "INV-1001");
    assert.equal(invoice.total_amount, 1050.0);
    assert.equal(invoice.line_items.length, 1);
  });

  it("defaults missing optional invoice fields cleanly", () => {
    const invoice = InvoiceSchema.parse({ invoice_number: "MIN-01" });
    assert.equal(invoice.seller_email, null);
    assert.equal(invoice.subtotal, null);
    assert.deepEqual(invoice.line_items, []);
  });

  it("rejects invalid invoice email", () => {
    assert.equal(InvoiceSchema.safeParse({ seller_email: "not-an-email" }).success, false);
  });

  it("forbids unexpected extra keys on invoice", () => {
    assert.equal(
      InvoiceSchema.safeParse({ invoice_number: "INV-1", extra_field: "nope" }).success,
      false
    );
  });

  it("rejects strings and booleans for numeric fields", () => {
    assert.equal(InvoiceSchema.safeParse({ total_amount: "1200.00" }).success, false);
    assert.equal(
      InvoiceItemSchema.safeParse({ description: "Item", quantity: true }).success,
      false
    );
  });

  it("validates a complete resume payload", () => {
    const payload = {
      full_name: "Rohan Deshmukh",
      email: "rohan.deshmukh@example.com",
      phone_number: "+91 97654 32109",
      address: "Bengaluru, India",
      professional_summary: "Python and Generative AI engineer.",
      skills: ["Python", "Flask", "Pydantic"],
      education: [
        {
          institution: "VIT Pune",
          degree: "B.Tech",
          field_of_study: "Computer Science",
          start_date: "2019",
          end_date: "2023",
          grade_or_cgpa: "8.94/10",
        },
      ],
      work_experience: [
        {
          company: "Clearbridge Systems",
          job_title: "Associate AI Engineer",
          start_date: "2023",
          end_date: "Present",
          responsibilities: ["Built structured extraction APIs."],
        },
      ],
      projects: [
        {
          project_name: "ContractLens",
          description: "Structured JSON extractor.",
          technologies_used: ["Python", "Gemini"],
        },
      ],
      certifications: ["GCP ACE"],
      languages: ["English", "Hindi"],
      linkedin_url: "https://linkedin.com/in/rohandeshmukh-ai",
      github_url: "https://github.com/rohandeshmukh",
    };

    const resume = ResumeSchema.parse(payload);
    assert.equal(resume.full_name, "Rohan Deshmukh");
    assert.equal(resume.projects.length, 1);
  });

  it("defaults missing optional resume fields cleanly", () => {
    const resume = ResumeSchema.parse({});
    assert.equal(resume.full_name, null);
    assert.deepEqual(resume.skills, []);
    assert.deepEqual(resume.education, []);
  });

  it("rejects invalid email and non-http URLs on resume", () => {
    assert.equal(ResumeSchema.safeParse({ email: "bad@@example" }).success, false);
    assert.equal(
      ResumeSchema.safeParse({ github_url: "javascript:alert(1)" }).success,
      false
    );
  });

  it("forbids unexpected extra keys on resume", () => {
    assert.equal(
      ResumeSchema.safeParse({ full_name: "Alex", salary_expectation: 90000 }).success,
      false
    );
  });
});

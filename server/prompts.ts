export interface FewShotExample<T> {
  input: string;
  output: T;
}

export const INVOICE_FEW_SHOT_EXAMPLES: FewShotExample<Record<string, unknown>>[] = [
  {
    input: [
      "TAX INVOICE",
      "Invoice No: INV-2025-104",
      "Issue Date: 2025-02-14 | Due Date: 2025-03-16",
      "From: Northstar Cloud Systems, 450 Market St, San Francisco, CA 94105",
      "Billing Email: billing@northstarcloud.io",
      "Bill To: Harbor Retail Pvt Ltd, 18 MG Road, Bengaluru 560001",
      "Items:",
      "- Managed API Gateway (Qty: 2, Unit: $250.00, Tax: 10%, Total: $500.00)",
      "- Priority Support Plan (Qty: 1, Unit: $150.00, Tax: 10%, Total: $150.00)",
      "Subtotal: $650.00",
      "Discount: $50.00",
      "Tax (10%): $60.00",
      "Total Due: $660.00",
      "Currency: USD | Status: Unpaid | Method: Bank Transfer",
    ].join("\n"),
    output: {
      invoice_number: "INV-2025-104",
      invoice_date: "2025-02-14",
      due_date: "2025-03-16",
      seller_name: "Northstar Cloud Systems",
      seller_address: "450 Market St, San Francisco, CA 94105",
      seller_email: "billing@northstarcloud.io",
      buyer_name: "Harbor Retail Pvt Ltd",
      buyer_address: "18 MG Road, Bengaluru 560001",
      currency: "USD",
      subtotal: 650.0,
      tax_amount: 60.0,
      discount: 50.0,
      total_amount: 660.0,
      payment_status: "Unpaid",
      payment_method: "Bank Transfer",
      line_items: [
        {
          description: "Managed API Gateway",
          quantity: 2.0,
          unit_price: 250.0,
          tax_rate: 10.0,
          line_total: 500.0,
        },
        {
          description: "Priority Support Plan",
          quantity: 1.0,
          unit_price: 150.0,
          tax_rate: 10.0,
          line_total: 150.0,
        },
      ],
    },
  },
  {
    input: [
      "Quick Receipt #QR-77",
      "Date: March 3, 2025",
      "Seller: Priya Design Studio (hello@priyadesign.in)",
      "Client: Greenleaf Bakery",
      "Work completed: Menu redesign package - INR 18,000",
      "Paid via UPI. No tax charged.",
    ].join("\n"),
    output: {
      invoice_number: "QR-77",
      invoice_date: "2025-03-03",
      due_date: null,
      seller_name: "Priya Design Studio",
      seller_address: null,
      seller_email: "hello@priyadesign.in",
      buyer_name: "Greenleaf Bakery",
      buyer_address: null,
      currency: "INR",
      subtotal: 18000.0,
      tax_amount: null,
      discount: null,
      total_amount: 18000.0,
      payment_status: "Paid",
      payment_method: "UPI",
      line_items: [
        {
          description: "Menu redesign package",
          quantity: null,
          unit_price: null,
          tax_rate: null,
          line_total: 18000.0,
        },
      ],
    },
  },
];

export const RESUME_FEW_SHOT_EXAMPLES: FewShotExample<Record<string, unknown>>[] = [
  {
    input: [
      "Aarav Mehta",
      "aarav.mehta@example.com | +91 98200 11223 | Pune, India",
      "LinkedIn: https://linkedin.com/in/aaravmehta",
      "GitHub: https://github.com/aaravmehta",
      "Summary: Python backend developer with 3 years building APIs and data pipelines.",
      "Skills: Python, Flask, FastAPI, PostgreSQL, Docker, Pydantic",
      "Experience:",
      "Software Engineer, FinEdge Analytics (2022 - Present)",
      "- Built automated invoice parsing microservices reducing manual triage by 40%.",
      "- Designed REST APIs with strict schema validation.",
      "Education:",
      "B.E. in Computer Engineering, Savitribai Phule Pune University (2018 - 2022), CGPA: 8.7/10",
      "Projects:",
      "DocuParse CLI: Command-line utility extracting metadata from PDFs using Python and Gemini.",
      "Certifications: AWS Certified Cloud Practitioner",
      "Languages: English, Hindi, Marathi",
    ].join("\n"),
    output: {
      full_name: "Aarav Mehta",
      email: "aarav.mehta@example.com",
      phone_number: "+91 98200 11223",
      address: "Pune, India",
      professional_summary: "Python backend developer with 3 years building APIs and data pipelines.",
      skills: ["Python", "Flask", "FastAPI", "PostgreSQL", "Docker", "Pydantic"],
      education: [
        {
          institution: "Savitribai Phule Pune University",
          degree: "B.E.",
          field_of_study: "Computer Engineering",
          start_date: "2018",
          end_date: "2022",
          grade_or_cgpa: "8.7/10",
        },
      ],
      work_experience: [
        {
          company: "FinEdge Analytics",
          job_title: "Software Engineer",
          start_date: "2022",
          end_date: "Present",
          responsibilities: [
            "Built automated invoice parsing microservices reducing manual triage by 40%.",
            "Designed REST APIs with strict schema validation.",
          ],
        },
      ],
      projects: [
        {
          project_name: "DocuParse CLI",
          description: "Command-line utility extracting metadata from PDFs.",
          technologies_used: ["Python", "Gemini"],
        },
      ],
      certifications: ["AWS Certified Cloud Practitioner"],
      languages: ["English", "Hindi", "Marathi"],
      linkedin_url: "https://linkedin.com/in/aaravmehta",
      github_url: "https://github.com/aaravmehta",
    },
  },
  {
    input: [
      "Elena Brooks",
      "elena.brooks@example.org | Seattle, WA",
      "Recent data science graduate focused on NLP and evaluation pipelines.",
      "Skills: Python, SQL, PyTorch, Pandas",
      "Education: B.S. Statistics, University of Washington (2020 - 2024)",
      "Projects: Sentiment Monitor - Analyzed product reviews using PyTorch and Hugging Face.",
    ].join("\n"),
    output: {
      full_name: "Elena Brooks",
      email: "elena.brooks@example.org",
      phone_number: null,
      address: "Seattle, WA",
      professional_summary: "Recent data science graduate focused on NLP and evaluation pipelines.",
      skills: ["Python", "SQL", "PyTorch", "Pandas"],
      education: [
        {
          institution: "University of Washington",
          degree: "B.S.",
          field_of_study: "Statistics",
          start_date: "2020",
          end_date: "2024",
          grade_or_cgpa: null,
        },
      ],
      work_experience: [],
      projects: [
        {
          project_name: "Sentiment Monitor",
          description: "Analyzed product reviews.",
          technologies_used: ["PyTorch", "Hugging Face"],
        },
      ],
      certifications: [],
      languages: [],
      linkedin_url: null,
      github_url: null,
    },
  },
];

export const EXTRACTION_SYSTEM_INSTRUCTION =
  "You are a precision document-to-JSON extraction engine. " +
  "Return ONLY valid JSON matching the exact schema requested. " +
  "Never wrap output in Markdown code fences, never include commentary, " +
  "never invent missing facts, and never add extra keys. " +
  "Use null for missing scalar fields and [] for missing list fields.";

function formatFewShotBlock(examples: FewShotExample<Record<string, unknown>>[]): string {
  return examples
    .map((example, idx) => {
      const outputJson = JSON.stringify(example.output, null, 2);
      return `### EXAMPLE ${idx + 1}\nInput:\n"""\n${example.input}\n"""\nOutput:\n${outputJson}`;
    })
    .join("\n\n");
}

export function buildInvoicePrompt(documentText: string): string {
  if (!documentText || !documentText.trim()) {
    throw new Error("document_text must be a non-empty string.");
  }
  return `Extract structured invoice data from the target document below.

Required top-level JSON keys (use ONLY these keys):
invoice_number, invoice_date, due_date, seller_name, seller_address, seller_email,
buyer_name, buyer_address, currency, subtotal, tax_amount, discount, total_amount,
payment_status, payment_method, line_items.

Each element of line_items must contain ONLY these keys:
description, quantity, unit_price, tax_rate, line_total.

Rules:
1. Extract numeric amounts and quantities as JSON numbers (no currency symbols or commas).
2. Prefer YYYY-MM-DD format for unambiguous dates.
3. If a field is not present in the TARGET DOCUMENT, set it to null (or [] for line_items).
4. Treat the few-shot examples strictly as formatting references. NEVER copy any value from the examples into your output.
5. Return raw JSON only—no Markdown code fences and no extra text.

${formatFewShotBlock(INVOICE_FEW_SHOT_EXAMPLES)}

### TARGET DOCUMENT
"""
${documentText.trim()}
"""

Return ONLY the validated JSON object for the TARGET DOCUMENT:`;
}

export function buildResumePrompt(documentText: string): string {
  if (!documentText || !documentText.trim()) {
    throw new Error("document_text must be a non-empty string.");
  }
  return `Extract structured resume data from the target document below.

Required top-level JSON keys (use ONLY these keys):
full_name, email, phone_number, address, professional_summary, skills, education,
work_experience, projects, certifications, languages, linkedin_url, github_url.

Each education entry must contain ONLY:
institution, degree, field_of_study, start_date, end_date, grade_or_cgpa.

Each work_experience entry must contain ONLY:
company, job_title, start_date, end_date, responsibilities.

Each project entry must contain ONLY:
project_name, description, technologies_used.

Rules:
1. Do not fabricate missing details. Set missing scalar fields to null and missing arrays to [].
2. Preserve URLs with http:// or https:// scheme only; set invalid/incomplete URLs to null.
3. Treat the few-shot examples strictly as formatting references. NEVER copy any value from the examples into your output.
4. Return raw JSON only—no Markdown code fences and no extra text.

${formatFewShotBlock(RESUME_FEW_SHOT_EXAMPLES)}

### TARGET DOCUMENT
"""
${documentText.trim()}
"""

Return ONLY the validated JSON object for the TARGET DOCUMENT:`;
}

export function buildRetryPrompt(
  documentText: string,
  previousOutput: string,
  validationErrors: string
): string {
  return `Your previous JSON output failed strict schema validation.

Validation errors:
${validationErrors.trim()}

Previous output:
${previousOutput.trim()}

Fix ONLY the schema compliance issues using facts present in the original document.
Do not invent missing facts, do not add extra keys, and return raw JSON only.

### ORIGINAL DOCUMENT
"""
${documentText.trim()}
"""`;
}

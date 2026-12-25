import type { ExtractionCategory } from "./config.ts";

export const SAMPLE_DOCUMENTS: Record<ExtractionCategory, string> = {
  invoice: `MERIDIAN DATA LABS PRIVATE LIMITED
Tax Invoice

Invoice Number: MDL-2025-0892
Invoice Date: 18 Nov 2025
Due Date: 18 Dec 2025

Billed By:
Meridian Data Labs Private Limited
Tower B, 7th Floor, Magarpatta Cybercity, Pune, Maharashtra 411028
Email: accounts@meridiandatalabs.in

Billed To:
Kestrel Logistics Group
210 Commerce Way, Suite 400, Austin, TX 78701

Currency: USD
Payment Terms: Net 30 | Method: Wire Transfer | Payment Status: Pending

Line Items:
1. Custom Document Extraction API Integration | Qty: 1 | Unit Price: $4,200.00 | Tax: 10% | Line Total: $4,200.00
2. Prompt Engineering & Evaluation Harness Setup | Qty: 20 hrs | Unit Price: $95.00 | Tax: 10% | Line Total: $1,900.00
3. Annual Cloud Schema Validation License | Qty: 1 | Unit Price: $650.00 | Tax: 10% | Line Total: $650.00

Subtotal: $6,750.00
Promotional Discount: $250.00
Tax Total (10%): $650.00
Grand Total Amount Due: $7,150.00

Please include invoice number MDL-2025-0892 on your wire remittance advice.`,

  resume: `ROHAN DESHMUKH
Email: rohan.deshmukh@example.com
Phone: +91 97654 32109
Location: Bengaluru, Karnataka, India
LinkedIn: https://linkedin.com/in/rohandeshmukh-ai
GitHub: https://github.com/rohandeshmukh

PROFESSIONAL SUMMARY
Generative AI and Python engineer with 2.5 years of hands-on experience designing REST APIs,
structured LLM extraction workflows, and automated validation pipelines using Gemini, LangChain,
and Pydantic. Passionate about reliable production AI systems.

TECHNICAL SKILLS
Python, Flask, FastAPI, LangChain, Google Gemini API, Pydantic, PostgreSQL, Redis, Docker, Pytest, Git, SQL

WORK EXPERIENCE
Associate AI Engineer | Clearbridge Systems | Jun 2023 – Present
- Built a Gemini-powered document parsing pipeline processing 4,000+ vendor invoices monthly with strict Pydantic schema enforcement.
- Implemented few-shot prompt templates and bounded validation retry loops, lifting first-pass JSON accuracy from 82% to 97%.
- Exposed clean Flask REST endpoints consumed by internal finance dashboards.

Python Intern | Vertex Cloud Works | Jan 2023 – May 2023
- Automated nightly ETL jobs in Python and PostgreSQL, reducing manual reporting effort by 6 hours per week.
- Wrote Pytest unit tests covering input validation and error handling paths.

EDUCATION
Bachelor of Technology in Computer Science & Engineering
Vishwakarma Institute of Technology, Pune | 2019 – 2023 | CGPA: 8.94 / 10

PROJECTS
ContractLens JSON Extractor
Developed an LLM-based extraction utility converting unstructured legal and billing text into validated JSON schemas.
Technologies: Python, google-genai, Pydantic, Flask, Pytest

CareerGraph Resume Matcher
Built a semantic matching tool comparing parsed resume JSON against job requirement specs with cosine similarity.
Technologies: Python, Embeddings, FastAPI, Docker

CERTIFICATIONS
- Google Cloud Associate Cloud Engineer
- DeepLearning.AI Generative AI with LLMs

LANGUAGES
English, Hindi, Marathi`,
};

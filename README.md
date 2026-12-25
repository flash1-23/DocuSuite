# DocuSuite – Document Assistant & Structured JSON Extractor

DocuSuite unifies two document intelligence applications into one full-stack TypeScript web platform powered by a single server-side **Google Gemini (`@google/genai`)** configuration:

1. **Module 1 – Document Assistant (DocuMind AI)**: Multi-document PDF/TXT ingestion, recursive text chunking, dense vector embeddings (`gemini-embedding-2`), persistent local vector storage with SHA-256 deduplication, direct semantic search, and grounded RAG question answering (`gemini-helium`) with verifiable source citations.
2. **Module 2 – Structured JSON Extractor**: PDF/TXT file upload or raw text input, few-shot parameterized prompting for **invoices** and **resumes**, strict schema validation rejecting unexpected keys (Zod equivalent of Pydantic v2 `extra="forbid"`), bounded automatic retry on validation failure, interactive JSON/preview tabs, and validated JSON download.

---

## Key Capabilities

### Module 1 – Document Assistant
- Upload multiple `.pdf` and `.txt` files (up to 15 MB each) with extension, empty-file, size, and `%PDF-` header validation.
- Page-aware PDF text extraction (`unpdf`) and UTF-8 / Latin-1 TXT decoding.
- Recursive character chunking (`["\n\n", "\n", ". ", " ", ""]`) with configurable `chunk_size` (300–3000) and `chunk_overlap` (0–600).
- Normalized vector embeddings using `gemini-embedding-2` with finiteness and dimension-consistency validation.
- Persistent vector storage (`data/vector_store.json`) with SHA-256 content deduplication, atomic writes, document filtering, per-document deletion, and full clear.
- Grounded RAG pipeline using `gemini-helium` with strict hallucination guardrail (`"I couldn't find this information in the uploaded documents."`), expandable **Source References** (filename, page, chunk index, cosine similarity), and direct **Semantic Search** tab.

### Module 2 – Structured JSON Extractor
- Supports both **Invoice** (`Invoice` + `InvoiceItem`) and **Resume** (`Resume` + `Education` + `WorkExperience` + `Project`) schemas.
- Upload a PDF/TXT document to automatically extract text into the workspace, paste text directly, or load bundled sample documents.
- Two realistic few-shot examples per category embedded in parameterized prompt templates.
- Strict server-side schema validation (`extra="forbid"` via Zod `.strict()`), email regex validation, `http://`/`https://` URL checks, and strict numeric type checks (rejects booleans and numeric strings).
- Bounded automatic correction retry loop when JSON parsing or schema validation fails.
- Toggle between **Formatted JSON** and **Structured Preview**, copy to clipboard, or download re-validated JSON (`extracted_invoice.json` / `extracted_resume.json`).

---

## Project Structure

```text
├── server.ts                       # Unified Express API server + Vite middleware
├── server/
│   ├── config.ts                   # Single centralized config & env loader
│   ├── gemini.ts                   # Shared @google/genai client & error classifier
│   ├── helpers.ts                  # Validation, sanitization, SHA-256, safe paths
│   ├── documentProcessor.ts        # PDF/TXT extraction & recursive chunking
│   ├── embeddings.ts               # Gemini Embedding 2 wrapper & normalization
│   ├── vectorStore.ts              # Persistent local cosine vector store
│   ├── ragPipeline.ts              # Grounded RAG orchestration & prompt builder
│   ├── schemas.ts                  # Strict Zod + JSON Schemas (Invoice & Resume)
│   ├── prompts.ts                  # Few-shot extraction prompt templates
│   ├── extractor.ts                # Structured extraction engine & retry loop
│   └── samples.ts                  # Bundled sample invoice & resume documents
├── src/
│   ├── App.tsx                     # Unified responsive dashboard shell
│   ├── index.css                   # Tailwind v4 theme & typography
│   ├── types.ts                    # Shared frontend types & helpers
│   └── components/
│       ├── DocumentAssistantView.tsx
│       ├── JsonExtractorView.tsx
│       └── StructuredPreview.tsx
└── tests/
    ├── documentProcessor.test.ts
    ├── embeddings.test.ts
    ├── vectorStore.test.ts
    ├── ragPipeline.test.ts
    ├── schemas.test.ts
    ├── prompts.test.ts
    └── extractor.test.ts
```

---

## Environment Configuration

Configure `GEMINI_API_KEY` via **Settings > Secrets** (or `.env` locally). See `.env.example` for optional overrides:

- `GEMINI_API_KEY` — Required Gemini API key (server-side only).
- `GEMINI_MODEL` — Text/JSON model (default: `gemini-helium`).
- `GEMINI_EMBEDDING_MODEL` — Embedding model (default: `gemini-embedding-2`).
- `CHUNK_SIZE` / `CHUNK_OVERLAP` / `TOP_K_RESULTS` / `MAX_FILE_SIZE_MB` — RAG defaults.
- `MAX_DOCUMENT_CHARS` / `MAX_VALIDATION_RETRIES` — Extractor defaults.

---

## Commands

```bash
npm run dev      # Start unified Express + Vite server on port 3000
npm run test     # Run all automated unit tests (offline, mocked Gemini)
npm run lint     # TypeScript type-check
npm run build    # Build production frontend bundle
```

---

## API Endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/config` | Returns non-secret defaults and library stats |
| `GET` | `/api/rag/documents` | Lists indexed documents and total vector chunks |
| `POST` | `/api/rag/documents` | Uploads, chunks, embeds, and indexes PDF/TXT files |
| `DELETE` | `/api/rag/documents/:documentId` | Removes a single document and its chunks |
| `DELETE` | `/api/rag/documents` | Clears all indexed documents and chunks |
| `POST` | `/api/rag/search` | Direct cosine similarity search across indexed chunks |
| `POST` | `/api/rag/ask` | Grounded RAG question answering with source citations |
| `GET` | `/api/extractor/sample/:category` | Returns sample `invoice` or `resume` text |
| `POST` | `/api/extractor/parse-file` | Extracts text from uploaded PDF/TXT for extraction |
| `POST` | `/api/extractor/extract` | Runs few-shot Gemini extraction + strict validation |
| `POST` | `/api/extractor/download` | Re-validates JSON and returns file attachment |

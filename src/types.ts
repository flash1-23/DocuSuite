export type ActiveModule = "assistant" | "extractor";
export type ExtractionCategory = "invoice" | "resume";

export interface AppConfigResponse {
  appName: string;
  geminiModel: string;
  embeddingModel: string;
  hasApiKey: boolean;
  defaults: {
    chunkSize: number;
    chunkOverlap: number;
    topK: number;
    maxFileSizeMb: number;
    maxDocumentChars: number;
    maxValidationRetries: number;
  };
  stats: {
    documentCount: number;
    chunkCount: number;
  };
}

export interface IndexedDocumentSummary {
  document_id: string;
  filename: string;
  file_type: "pdf" | "txt";
  file_hash: string;
  file_size: number;
  page_count: number | null;
  chunk_count: number;
  uploaded_at: string;
}

export interface RetrievedChunk {
  chunk_id: string;
  text: string;
  filename: string;
  page: number | null;
  chunk_index: number;
  score: number;
  document_id: string;
}

export interface UploadFileResult {
  filename: string;
  status: "indexed" | "duplicate" | "error";
  chunks_added?: number;
  document_id?: string;
  message: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: RetrievedChunk[];
  notFound?: boolean;
  isError?: boolean;
}

export interface ValidationIssue {
  field: string;
  message: string;
  type: string;
}

export interface InvoiceItem {
  description: string;
  quantity: number | null;
  unit_price: number | null;
  tax_rate: number | null;
  line_total: number | null;
}

export interface InvoiceData {
  invoice_number: string | null;
  invoice_date: string | null;
  due_date: string | null;
  seller_name: string | null;
  seller_address: string | null;
  seller_email: string | null;
  buyer_name: string | null;
  buyer_address: string | null;
  currency: string | null;
  subtotal: number | null;
  tax_amount: number | null;
  discount: number | null;
  total_amount: number | null;
  payment_status: string | null;
  payment_method: string | null;
  line_items: InvoiceItem[];
}

export interface EducationEntry {
  institution: string;
  degree: string | null;
  field_of_study: string | null;
  start_date: string | null;
  end_date: string | null;
  grade_or_cgpa: string | null;
}

export interface WorkExperienceEntry {
  company: string;
  job_title: string | null;
  start_date: string | null;
  end_date: string | null;
  responsibilities: string[];
}

export interface ProjectEntry {
  project_name: string;
  description: string | null;
  technologies_used: string[];
}

export interface ResumeData {
  full_name: string | null;
  email: string | null;
  phone_number: string | null;
  address: string | null;
  professional_summary: string | null;
  skills: string[];
  education: EducationEntry[];
  work_experience: WorkExperienceEntry[];
  projects: ProjectEntry[];
  certifications: string[];
  languages: string[];
  linkedin_url: string | null;
  github_url: string | null;
}

export interface ExtractionResponse {
  category: ExtractionCategory;
  filename: string;
  data: InvoiceData | ResumeData;
  json_text: string;
  validated: boolean;
  retried: boolean;
  attempts: number;
}

export function formatBytes(numBytes: number): string {
  if (numBytes < 1024) return `${numBytes} B`;
  if (numBytes < 1024 * 1024) return `${(numBytes / 1024).toFixed(1)} KB`;
  return `${(numBytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function isSafeHttpUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

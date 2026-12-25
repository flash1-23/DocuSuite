import { ZodError, type z } from "zod";
import { AppConfig, type ExtractionCategory } from "./config.ts";
import { classifyGeminiError, getGeminiClient, withTransientRetry } from "./gemini.ts";
import {
  EXTRACTION_SYSTEM_INSTRUCTION,
  buildInvoicePrompt,
  buildResumePrompt,
  buildRetryPrompt,
} from "./prompts.ts";
import type { InteractionsClientLike } from "./ragPipeline.ts";
import {
  InvoiceSchema,
  JSON_SCHEMA_REGISTRY,
  ResumeSchema,
  type Invoice,
  type Resume,
} from "./schemas.ts";

export interface ValidationIssue {
  field: string;
  message: string;
  type: string;
}

export class ExtractionError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly validationErrors: ValidationIssue[];

  constructor(
    message: string,
    code = "EXTRACTION_ERROR",
    statusCode = 500,
    validationErrors: ValidationIssue[] = []
  ) {
    super(message);
    this.name = "ExtractionError";
    this.code = code;
    this.statusCode = statusCode;
    this.validationErrors = validationErrors;
  }
}

export interface ExtractionResult<T = Invoice | Resume> {
  category: ExtractionCategory;
  filename: string;
  data: T;
  json_text: string;
  validated: true;
  retried: boolean;
  attempts: number;
}

/**
 * Remove accidental ```json ... ``` Markdown fences from model output.
 */
export function stripMarkdownFences(rawText: string): string {
  const cleaned = rawText.trim();
  const match = cleaned.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : cleaned;
}

function formatZodErrors(err: ZodError): ValidationIssue[] {
  return err.issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.join(".") : "root",
    message: issue.message,
    type: issue.code,
  }));
}

export function validateDocumentInput(documentText: unknown): string {
  if (typeof documentText !== "string" || !documentText.trim()) {
    throw new ExtractionError(
      "Document text cannot be empty. Upload a file, paste text, or load a sample document first.",
      "EMPTY_INPUT",
      400
    );
  }
  const cleaned = documentText.trim();
  if (cleaned.length > AppConfig.maxDocumentChars) {
    throw new ExtractionError(
      `Document exceeds the maximum allowed length of ${AppConfig.maxDocumentChars.toLocaleString()} characters.`,
      "INPUT_TOO_LONG",
      400
    );
  }
  return cleaned;
}

export function validateExtractedData<T>(response: unknown, schema: z.ZodType<T>): T {
  let payload: unknown;

  if (typeof response === "string") {
    const cleaned = stripMarkdownFences(response);
    if (!cleaned) {
      throw new ExtractionError("Model returned empty output after cleanup.", "EMPTY_RESPONSE", 502);
    }
    try {
      payload = JSON.parse(cleaned);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Syntax error";
      throw new ExtractionError(
        `Model response was not valid JSON (${msg}).`,
        "INVALID_JSON",
        422
      );
    }
  } else if (response && typeof response === "object" && !Array.isArray(response)) {
    payload = response;
  } else {
    throw new ExtractionError(
      "Extracted payload must be a JSON object or JSON string.",
      "INVALID_JSON",
      422
    );
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new ExtractionError(
      "Extracted JSON root value must be an object.",
      "SCHEMA_VALIDATION_ERROR",
      422
    );
  }

  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new ExtractionError(
      "Extracted JSON failed strict schema validation.",
      "SCHEMA_VALIDATION_ERROR",
      422,
      formatZodErrors(parsed.error)
    );
  }
  return parsed.data;
}

export function convertToJson(validatedData: unknown): string {
  return JSON.stringify(validatedData, null, 2);
}

async function sendPromptToGemini(
  prompt: string,
  category: ExtractionCategory,
  clientOverride?: InteractionsClientLike,
  model?: string
): Promise<string> {
  const client = clientOverride ?? (getGeminiClient() as unknown as InteractionsClientLike);
  const activeModel = model ?? AppConfig.geminiModel;

  let interaction;
  try {
    interaction = await withTransientRetry(() =>
      client.interactions.create({
        model: activeModel,
        input: prompt,
        system_instruction: EXTRACTION_SYSTEM_INSTRUCTION,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: JSON_SCHEMA_REGISTRY[category],
        },
      })
    );
  } catch (err) {
    const classified = classifyGeminiError(err);
    throw new ExtractionError(classified.message, classified.code, classified.statusCode);
  }

  const rawText = (interaction.output_text ?? "").trim();
  if (!rawText) {
    throw new ExtractionError(
      "Gemini returned an empty response. Try simplifying the document or retrying.",
      "EMPTY_RESPONSE",
      502
    );
  }
  return rawText;
}

async function runExtractionPipeline<T>(options: {
  category: ExtractionCategory;
  documentText: unknown;
  schema: z.ZodType<T>;
  promptBuilder: (text: string) => string;
  clientOverride?: InteractionsClientLike;
  maxRetries?: number;
}): Promise<ExtractionResult<T>> {
  const cleanedDoc = validateDocumentInput(options.documentText);
  const retriesAllowed = Math.min(
    Math.max(options.maxRetries ?? AppConfig.maxValidationRetries, 0),
    2
  );

  let prompt = options.promptBuilder(cleanedDoc);
  let lastError: ExtractionError | null = null;
  let attempts = 0;

  for (let attempt = 0; attempt <= retriesAllowed; attempt += 1) {
    attempts = attempt + 1;
    const rawOutput = await sendPromptToGemini(
      prompt,
      options.category,
      options.clientOverride
    );

    try {
      const validated = validateExtractedData(rawOutput, options.schema);
      return {
        category: options.category,
        filename: `extracted_${options.category}.json`,
        data: validated,
        json_text: convertToJson(validated),
        validated: true,
        retried: attempt > 0,
        attempts,
      };
    } catch (err) {
      if (!(err instanceof ExtractionError)) throw err;
      if (err.code !== "INVALID_JSON" && err.code !== "SCHEMA_VALIDATION_ERROR") {
        throw err;
      }
      lastError = err;
      if (attempt < retriesAllowed) {
        const errorSummary =
          err.validationErrors.length > 0
            ? JSON.stringify(err.validationErrors, null, 2)
            : err.message;
        prompt = buildRetryPrompt(cleanedDoc, rawOutput, errorSummary);
      }
    }
  }

  throw lastError ?? new ExtractionError("Extraction failed validation.", "SCHEMA_VALIDATION_ERROR", 422);
}

export function extractInvoice(
  documentText: unknown,
  options?: { clientOverride?: InteractionsClientLike; maxRetries?: number }
): Promise<ExtractionResult<Invoice>> {
  return runExtractionPipeline({
    category: "invoice",
    documentText,
    schema: InvoiceSchema,
    promptBuilder: buildInvoicePrompt,
    clientOverride: options?.clientOverride,
    maxRetries: options?.maxRetries,
  });
}

export function extractResume(
  documentText: unknown,
  options?: { clientOverride?: InteractionsClientLike; maxRetries?: number }
): Promise<ExtractionResult<Resume>> {
  return runExtractionPipeline({
    category: "resume",
    documentText,
    schema: ResumeSchema,
    promptBuilder: buildResumePrompt,
    clientOverride: options?.clientOverride,
    maxRetries: options?.maxRetries,
  });
}
